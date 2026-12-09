import asyncio
import json
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from api.dependencies import get_ai_service, get_db
from retrieval.chunker import estimate_token_count
from services.ai_service import AIService
from services.chat_modes import resolve_chat_mode
from services.context_assembler import (
    DEFAULT_MODEL_CONTEXT_WINDOW,
    context_assembler,
    format_user_message_with_attachments,
    sanitize_chat_history_for_attachments,
)
from services.conversation_service import conversation_service
from services.orchestrator_service import (
    EDIT_SYSTEM_PROMPT,
    UNIVERSAL_SYSTEM_PROMPT,
    orchestrator_service,
)
from services.project_service import project_service
from services.prompt_budgeter import (
    PromptBudgeter,
    active_stream_tracker,
    estimate_json_tokens,
    estimate_messages_tokens,
    token_calibrator,
)
from services.server_tool_executor import server_tool_executor
from services.web_search_service import web_search_service
from api.schemas.ai import (
    RewriteRequest,
    ChatRequest,
    InteractRequest,
    InteractContinueRequest,
)
from ai.providers.exceptions import (
    AIProviderCreditsExhaustedError,
    AIProviderRateLimitError,
    AllModelsExhaustedError,
    ToolCallingUnsupportedError,
)
from ai.tools.registry import tool_registry
from ai.capabilities.registry import REMEMBER_PREFIX_REGEX, parse_memory_statement
from ai.options import AIRequestOptions
from ai.operations import get_operation
from services.ai_routing import (
    build_model_switched_event,
    get_embedding_fn_compat,
    handle_failover_exception,
    record_usage_and_quota_event,
    resolve_candidates_compat,
)

ai_router = APIRouter(prefix="/api/ai", tags=["ai"])
router = ai_router


@ai_router.get("/capabilities")
async def list_capabilities_endpoint():
    """Returns all registered universal AI capabilities."""
    return {"capabilities": orchestrator_service.registry.list_capabilities()}


@ai_router.get("/tools")
async def list_tools_endpoint():
    """Returns all registered autonomous AI editor and workspace file tools."""
    return {
        "tools": [
            {
                "name": spec.name,
                "description": spec.description,
                "category": spec.category,
                "permission_domain": spec.permission_domain,
                "is_read_only": spec.is_read_only,
                "is_destructive": spec.is_destructive,
            }
            for spec in tool_registry.list_specs()
        ]
    }


@ai_router.post("/interact")
async def interact_endpoint(
    req: InteractRequest,
    request: Request,
    ai_service: AIService = Depends(get_ai_service),
    db: AsyncSession = Depends(get_db),
):
    """Universal AI Orchestrator endpoint supporting all intents, 5-tier memory, web research, and proposals."""
    plan = orchestrator_service.classify(req)
    if plan.capability_id != "remember":
        try:
            await resolve_candidates_compat(
                ai_service,
                db,
                provider_id=getattr(req, "provider_id", None),
                model=getattr(req, "model", None),
                surface="interaction_bar",
            )
        except AllModelsExhaustedError as exc:
            raise HTTPException(
                status_code=429,
                detail={
                    "code": "all_models_exhausted",
                    "message": str(exc),
                    "next_reset_at": exc.next_reset_at,
                    "details": exc.details,
                },
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

    async def event_generator():
        try:
            async for sse_chunk in orchestrator_service.stream_interaction(
                session=db,
                req=req,
                ai_service=ai_service,
                is_disconnected=request.is_disconnected,
            ):
                yield sse_chunk
        except (asyncio.CancelledError, GeneratorExit):
            return
        except Exception as exc:
            yield f"data: {json.dumps({'type': 'error', 'message': str(exc)})}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@ai_router.post("/interact/continue")
async def interact_continue_endpoint(
    req: InteractContinueRequest,
    request: Request,
    ai_service: AIService = Depends(get_ai_service),
    db: AsyncSession = Depends(get_db),
):
    """Continues a multi-step agent interaction after client-executed tool results."""
    try:
        await ai_service.get_active_provider()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    async def event_generator():
        try:
            async for sse_chunk in orchestrator_service.continue_agent_interaction(
                session=db,
                req=req,
                ai_service=ai_service,
                is_disconnected=request.is_disconnected,
            ):
                yield sse_chunk
        except (asyncio.CancelledError, GeneratorExit):
            return
        except Exception as exc:
            yield f"data: {json.dumps({'type': 'error', 'message': str(exc)})}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@ai_router.post("/rewrite")
async def rewrite_endpoint(
    req: RewriteRequest,
    request: Request,
    ai_service: AIService = Depends(get_ai_service),
    db: AsyncSession = Depends(get_db),
):
    """Streams rewritten selection via Server-Sent Events (SSE), with optional project RAG."""
    op_id = req.operation or "rewrite"
    op_def = get_operation(op_id)
    if not op_def:
        raise HTTPException(status_code=400, detail=f"Invalid operation: {op_id}")

    try:
        candidates = await resolve_candidates_compat(
            ai_service,
            db,
            provider_id=getattr(req, "provider_id", None),
            model=getattr(req, "model", None),
            surface="rewrite",
        )
    except AllModelsExhaustedError as exc:
        raise HTTPException(
            status_code=429,
            detail={
                "code": "all_models_exhausted",
                "message": str(exc),
                "next_reset_at": exc.next_reset_at,
                "details": exc.details,
            },
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    active_candidate = candidates[0]
    provider = active_candidate.provider

    temperature = (
        req.temperature
        if req.temperature is not None
        else op_def.default_temperature
    )

    assembled = None
    effective_context = req.context or ""
    has_project = bool(req.project_id and req.project_id.strip())
    if (
        has_project
        or (req.context and req.context.strip())
        or (req.conversation_id and req.conversation_id.strip())
    ):
        embed_fn = await get_embedding_fn_compat(ai_service, provider)
        active_range = (
            (req.active_selection_start, req.active_selection_end)
            if req.active_selection_start is not None
            and req.active_selection_end is not None
            and req.active_selection_end > req.active_selection_start
            else None
        )
        rag_query = f"{req.instruction or ''} {req.selection[:300]}".strip()
        assembled = await context_assembler.assemble(
            session=db,
            query=rag_query,
            project_id=req.project_id if has_project else None,
            explicit_context=req.context,
            active_doc_path=req.active_doc_path,
            active_range=active_range,
            embed_fn=embed_fn,
            conversation_id=req.conversation_id,
        )
        effective_context = assembled.formatted_context or req.context or ""

    max_ctx_chars = 48000 if assembled is not None else 12000

    try:
        if op_def.id == "rewrite":
            instruction = (
                req.instruction.strip()
                if req.instruction and req.instruction.strip()
                else "Improve phrasing, prose rhythm, and sensory details."
            )
            prompt = ai_service.prompt_builder.build_prompt(
                op_def.template_name,
                selection=req.selection,
                instruction=instruction,
                context=effective_context,
                max_context_chars=max_ctx_chars,
            )
        else:
            prompt = ai_service.prompt_builder.build_prompt(
                op_def.template_name,
                selection=req.selection,
                context=effective_context,
                max_context_chars=max_ctx_chars,
            )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Prompt build error: {exc}")

    async def event_generator():
        yield f"data: {json.dumps({'type': 'start'})}\n\n"
        if active_candidate.is_fallback:
            switch_evt = build_model_switched_event(
                from_provider_id=getattr(req, "provider_id", None),
                from_model=getattr(req, "model", None),
                to_candidate=active_candidate,
                reason="Primary model is currently in cooldown or budget reached.",
                reset_at=None,
            )
            yield f"data: {json.dumps(switch_evt)}\n\n"
        if has_project and assembled is not None:
            yield f"data: {json.dumps({'type': 'context_manifest', 'sources': [s.to_dict() for s in assembled.sources], 'retrieval_mode': assembled.retrieval_mode, 'total_tokens': assembled.total_tokens})}\n\n"
        collected_tokens: list[str] = []
        stream_iter = None
        cand_idx = 0
        used_candidate = active_candidate
        try:
            while cand_idx < len(candidates):
                used_candidate = candidates[cand_idx]
                cur_provider = used_candidate.provider
                cur_ctx = used_candidate.context_window
                stream_iter = None
                try:
                    stream_iter = cur_provider.generate_stream(
                        prompt,
                        system_prompt=EDIT_SYSTEM_PROMPT,
                        options=AIRequestOptions(
                            temperature=temperature, num_ctx=cur_ctx, think=False
                        ),
                    )
                    async for token in stream_iter:
                        if await request.is_disconnected():
                            return
                        collected_tokens.append(token)
                        yield f"data: {json.dumps({'type': 'token', 'content': token})}\n\n"
                    break
                except (AIProviderRateLimitError, AIProviderCreditsExhaustedError) as exc:
                    if not collected_tokens:
                        next_cand = candidates[cand_idx + 1] if cand_idx + 1 < len(candidates) else None
                        switch_evt, exhausted_err = await handle_failover_exception(
                            db,
                            exc=exc,
                            failed_candidate=used_candidate,
                            next_candidate=next_cand,
                        )
                        if switch_evt is not None:
                            yield f"data: {json.dumps(switch_evt)}\n\n"
                            cand_idx += 1
                            continue
                        assert exhausted_err is not None
                        yield f"data: {json.dumps({'type': 'error', 'code': 'all_models_exhausted', 'message': str(exhausted_err), 'next_reset_at': exhausted_err.next_reset_at, 'details': exhausted_err.details})}\n\n"
                        return
                    raise
                finally:
                    if stream_iter is not None and hasattr(stream_iter, "aclose"):
                        try:
                            await stream_iter.aclose()
                        except Exception:
                            pass
                    stream_iter = None

            if await request.is_disconnected():
                return

            full_text = "".join(collected_tokens)
            quota_evt = await record_usage_and_quota_event(
                db,
                provider=used_candidate.provider,
                provider_config=used_candidate.config,
                model=used_candidate.model,
                surface="rewrite",
                fallback_prompt_tokens=estimate_token_count(prompt),
                fallback_completion_tokens=estimate_token_count(full_text),
            )
            if quota_evt is not None:
                yield f"data: {json.dumps(quota_evt)}\n\n"

            resolved_conv_id = req.conversation_id
            saved_msg_id = None
            if req.conversation_id or req.project_id:
                conv = await conversation_service.get_or_create_conversation(
                    db,
                    conversation_id=req.conversation_id,
                    project_id=req.project_id,
                    title=f"Edit ({op_def.id})",
                )
                resolved_conv_id = conv.id
                await conversation_service.append_message(
                    db,
                    conversation_id=conv.id,
                    project_id=req.project_id,
                    role="user",
                    content=f"[{op_def.id}] {req.instruction or ''}: {req.selection[:200]}",
                    task_type="edit",
                    active_document_path=req.active_doc_path,
                )
                receipt_dict = (
                    {
                        "retrieval_mode": assembled.retrieval_mode,
                        "total_tokens": assembled.total_tokens,
                        "sources": [s.to_dict() for s in assembled.sources],
                    }
                    if assembled
                    else {}
                )
                asst_msg = await conversation_service.append_message(
                    db,
                    conversation_id=conv.id,
                    project_id=req.project_id,
                    role="assistant",
                    content=full_text,
                    task_type="edit",
                    active_document_path=req.active_doc_path,
                    context_receipt=receipt_dict,
                )
                saved_msg_id = asst_msg.id
                await db.commit()

            done_evt: dict[str, object] = {"type": "done"}
            if used_candidate.config is not None:
                done_evt["provider_id"] = getattr(used_candidate.config, "id", None)
                done_evt["model"] = used_candidate.model
            if resolved_conv_id:
                done_evt["conversation_id"] = resolved_conv_id
            if saved_msg_id:
                done_evt["message_id"] = saved_msg_id
            yield f"data: {json.dumps(done_evt)}\n\n"
        except (asyncio.CancelledError, GeneratorExit):
            return
        except Exception as exc:
            yield f"data: {json.dumps({'type': 'error', 'message': str(exc)})}\n\n"
        finally:
            if stream_iter is not None and hasattr(stream_iter, "aclose"):
                try:
                    await stream_iter.aclose()
                except Exception:
                    pass

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


def trim_chat_history_to_budget(
    messages: list[dict[str, str]],
    max_tokens: int,
) -> list[dict[str, str]]:
    """Keeps the latest user turn and most recent prior turns within max_tokens."""
    if not messages:
        return []
    kept: list[dict[str, str]] = [messages[-1]]
    used = estimate_token_count(messages[-1].get("content", "")) + 6
    for msg in reversed(messages[:-1]):
        cost = estimate_token_count(msg.get("content", "")) + 6
        if used + cost > max_tokens:
            break
        kept.append(msg)
        used += cost
    kept.reverse()
    return kept


@ai_router.post("/chat")
async def chat_endpoint(
    req: ChatRequest,
    request: Request,
    ai_service: AIService = Depends(get_ai_service),
    db: AsyncSession = Depends(get_db),
):
    """Streams conversational AI responses via Server-Sent Events (SSE), with optional project RAG."""
    user_msgs = [m.content for m in req.messages if m.role == "user"]
    rag_query = user_msgs[-1] if user_msgs else req.messages[-1].content
    has_project = bool(req.project_id and req.project_id.strip())

    # Deterministic Story Canon fast-path when user types "Remember: ..." in AI Chat
    if has_project and user_msgs and REMEMBER_PREFIX_REGEX.match(rag_query.strip()):
        cat, subj, content = parse_memory_statement(rag_query.strip())

        async def remember_generator():
            yield f"data: {json.dumps({'type': 'start'})}\n\n"
            try:
                clean_pid = req.project_id.strip()  # type: ignore[union-attr]
                mem = await project_service.upsert_memory(
                    session=db,
                    project_id=clean_pid,
                    category=cat,
                    subject=subj,
                    content=content,
                    authority="user_confirmed",
                    source_type="manual",
                )
                mem_payload = {
                    "id": mem.id,
                    "project_id": mem.project_id,
                    "category": mem.category,
                    "subject": mem.subject,
                    "content": mem.content,
                    "authority": mem.authority,
                    "status": mem.status,
                    "supersedes_id": mem.supersedes_id,
                }
                yield f"data: {json.dumps({'type': 'memory_saved', 'memory': mem_payload})}\n\n"
                ack_msg = f"Saved to Story Canon — **[{cat.upper()}: {subj}]**: {content}"
                if mem.supersedes_id:
                    ack_msg += " *(Updated and superseded previous rule)*"
                yield f"data: {json.dumps({'type': 'token', 'content': ack_msg})}\n\n"

                saved_msg_id = None
                resolved_conv_id = None
                if not req.is_temporary:
                    conv = await conversation_service.get_or_create_conversation(
                        db,
                        conversation_id=req.conversation_id,
                        project_id=clean_pid,
                        title=rag_query[:60],
                    )
                    await conversation_service.append_message(
                        db,
                        conversation_id=conv.id,
                        project_id=clean_pid,
                        role="user",
                        content=rag_query,
                        task_type="remember",
                        authority_tier="user_confirmed",
                        active_document_path=req.active_doc_path,
                    )
                    saved_msg = await conversation_service.append_message(
                        db,
                        conversation_id=conv.id,
                        project_id=clean_pid,
                        role="assistant",
                        content=ack_msg,
                        task_type="remember",
                        authority_tier="user_confirmed",
                        active_document_path=req.active_doc_path,
                    )
                    resolved_conv_id = conv.id
                    saved_msg_id = saved_msg.id
                    await db.commit()
                done_payload: dict[str, object] = {"type": "done"}
                if resolved_conv_id:
                    done_payload["conversation_id"] = resolved_conv_id
                if saved_msg_id:
                    done_payload["message_id"] = saved_msg_id
                yield f"data: {json.dumps(done_payload)}\n\n"
            except Exception as exc:
                yield f"data: {json.dumps({'type': 'error', 'message': str(exc)})}\n\n"

        return StreamingResponse(
            remember_generator(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    try:
        candidates = await resolve_candidates_compat(
            ai_service,
            db,
            provider_id=getattr(req, "provider_id", None),
            model=getattr(req, "model", None),
            surface="chat",
        )
    except AllModelsExhaustedError as exc:
        raise HTTPException(
            status_code=429,
            detail={
                "code": "all_models_exhausted",
                "message": str(exc),
                "next_reset_at": exc.next_reset_at,
                "details": exc.details,
            },
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    active_candidate = candidates[0]
    provider = active_candidate.provider
    num_ctx = active_candidate.context_window

    assembled = None
    effective_context = req.context
    has_explicit_attachments = bool(
        (req.context and req.context.strip())
        or (req.temporary_context and req.temporary_context.strip())
    )
    mode_spec = resolve_chat_mode(
        req.chat_mode,
        rag_query,
        has_attachments=has_explicit_attachments,
    )

    web_results = None
    if bool(req.allow_web_search or mode_spec.force_web_search):
        distilled_q = web_search_service.distill_query(rag_query)
        web_results = await web_search_service.search(distilled_q, max_results=4)

    provider_key = token_calibrator.provider_key(provider)
    openai_tools = (
        tool_registry.to_openai_tools(categories=["memory_read"])
        if has_project
        else []
    )
    tool_schema_tokens = (
        estimate_json_tokens(openai_tools, provider_key=provider_key)
        if openai_tools
        else 0
    )

    chat_alloc = PromptBudgeter.allocate_chat_budgets(
        context_window=num_ctx,
        has_attachments=has_explicit_attachments,
        tool_schema_tokens=tool_schema_tokens,
    )

    raw_non_system_messages = [
        {"role": m.role, "content": m.content}
        for m in req.messages
        if m.role != "system"
    ]

    existing_conv = None
    if not req.is_temporary and req.conversation_id and req.conversation_id.strip():
        existing_conv = await conversation_service.get_conversation(
            db,
            req.conversation_id.strip(),
            project_id=req.project_id if has_project else None,
        )

    summarized_offset = (
        int(existing_conv.summarized_up_to_seq or 0) if existing_conv else 0
    )
    if 0 < summarized_offset < len(raw_non_system_messages):
        unsummarized_raw = raw_non_system_messages[summarized_offset:]
    else:
        unsummarized_raw = raw_non_system_messages

    raw_unsummarized_tokens = estimate_messages_tokens(
        unsummarized_raw, provider_key=provider_key
    )
    needs_compaction = bool(
        not req.is_temporary
        and has_project
        and len(unsummarized_raw) > 6
        and raw_unsummarized_tokens >= int(chat_alloc.history_budget * 0.70)
    )

    has_document_context = bool(
        has_project
        or has_explicit_attachments
        or (req.active_document_excerpt and req.active_document_excerpt.strip())
        or web_results
    )
    context_budget = max(
        3500,
        chat_alloc.static_prefix_budget + chat_alloc.rag_and_attachments_budget,
    )

    if (
        has_project
        or has_explicit_attachments
        or (req.active_document_excerpt and req.active_document_excerpt.strip())
        or web_results
    ):
        embed_fn = await get_embedding_fn_compat(ai_service, provider)
        active_range = (
            (req.active_selection_start, req.active_selection_end)
            if req.active_selection_start is not None
            and req.active_selection_end is not None
            and req.active_selection_end > req.active_selection_start
            else None
        )
        assembled = await context_assembler.assemble(
            session=db,
            query=rag_query,
            project_id=req.project_id if has_project else None,
            explicit_context=req.context,
            temporary_context=req.temporary_context,
            active_doc_path=req.active_doc_path,
            active_range=active_range,
            embed_fn=embed_fn,
            active_document_excerpt=req.active_document_excerpt,
            conversation_id=None if req.is_temporary else req.conversation_id,
            web_results=web_results,
            max_token_budget=context_budget,
            existing_message_contents=[m["content"] for m in unsummarized_raw],
            context_window=num_ctx,
            include_recent_chat=False,
        )
        has_attachments = bool(assembled.attached_files_block)
        effective_context = (
            assembled.system_context
            if has_attachments
            else (assembled.formatted_context or req.context or req.temporary_context or None)
        )
    else:
        has_attachments = False

    if req.temperature is not None:
        temperature = req.temperature
    elif mode_spec.is_explicit:
        temperature = mode_spec.default_temperature
    elif has_document_context or has_attachments:
        temperature = 0.25
    else:
        temperature = 0.7

    explicit_system_msgs = [m.content for m in req.messages if m.role == "system" and m.content.strip()]

    async def event_generator():
        yield f"data: {json.dumps({'type': 'start'})}\n\n"
        if active_candidate.is_fallback:
            switch_evt = build_model_switched_event(
                from_provider_id=getattr(req, "provider_id", None),
                from_model=getattr(req, "model", None),
                to_candidate=active_candidate,
                reason="Primary model is currently in cooldown or budget reached.",
                reset_at=None,
            )
            yield f"data: {json.dumps(switch_evt)}\n\n"

        working_history = list(unsummarized_raw)
        rolling_summary = (
            (existing_conv.rolling_summary or "").strip() if existing_conv else ""
        )

        if needs_compaction and has_project:
            yield f"data: {json.dumps({'type': 'status', 'phase': 'compacting', 'message': 'Compacting earlier turns...'})}\n\n"
            comp_conv = existing_conv or await conversation_service.get_or_create_conversation(
                db,
                conversation_id=req.conversation_id,
                project_id=req.project_id,
                title=user_msgs[0][:60] if user_msgs else "Conversation",
            )
            utility_provider = (
                await ai_service.get_utility_provider()
                if hasattr(ai_service, "get_utility_provider")
                else provider
            )
            to_compact = working_history[:-6]
            rolling_summary = (
                await conversation_service.compact_conversation_history(
                    db,
                    comp_conv,
                    to_compact,
                    utility_provider=utility_provider,
                    summarized_count_override=summarized_offset + len(to_compact),
                )
            ).strip()
            working_history = working_history[-6:]

        non_system_messages = trim_chat_history_to_budget(
            working_history, max_tokens=chat_alloc.history_budget
        )
        history_tokens = estimate_messages_tokens(
            non_system_messages, provider_key=provider_key
        )

        if assembled and assembled.attached_files_block:
            non_system_messages = sanitize_chat_history_for_attachments(
                non_system_messages, True
            )
            for idx in range(len(non_system_messages) - 1, -1, -1):
                if non_system_messages[idx]["role"] == "user":
                    non_system_messages[idx] = {
                        "role": "user",
                        "content": format_user_message_with_attachments(
                            non_system_messages[idx]["content"],
                            assembled.attached_files_block,
                            assembled.attached_filenames,
                        ),
                    }
                    break

        # Build strictly prefix-stable 3-zone system_prompt:
        # Zone 1: Role + Mode + Static Prefix (Rules, Always-On Canon, Tier 0 Manifest, Permanent Pins) + Custom System
        # Zone 2: Semi-Stable Middle (Rolling Thread Summary)
        # Zone 3: Volatile Tail (Attachment Manifest + Volatile RAG/Temp/Focus Context)
        zone1_parts: list[str] = []
        zone2_parts: list[str] = []
        zone3_parts: list[str] = []

        if assembled is not None:
            zone1_parts.append(UNIVERSAL_SYSTEM_PROMPT)
            if mode_spec.is_explicit or mode_spec.name != "ask":
                zone1_parts.append(mode_spec.system_instruction)
            if assembled.static_prefix_context and assembled.static_prefix_context.strip():
                zone1_parts.append(assembled.static_prefix_context.strip())
            elif effective_context and not assembled.volatile_context:
                bounded_fallback = ai_service.prompt_builder.truncate_context(
                    effective_context, max_chars=48000
                )
                if bounded_fallback:
                    zone1_parts.append(f"Context:\n{bounded_fallback}")
            zone1_parts.extend(explicit_system_msgs)

            if rolling_summary:
                zone2_parts.append(f"=== EARLIER THREAD SUMMARY ===\n{rolling_summary}")

            if assembled.attached_files_block:
                manifest_names = (
                    ", ".join(assembled.attached_filenames)
                    if assembled.attached_filenames
                    else "attached documents"
                )
                zone3_parts.append(
                    f"=== ATTACHED & PINNED CONTEXT FILES (PROVIDED IN USER MESSAGE) ===\n"
                    f"Included files: {manifest_names}"
                )
            if assembled.volatile_context and assembled.volatile_context.strip():
                bounded_volatile = ai_service.prompt_builder.truncate_context(
                    assembled.volatile_context, max_chars=48000
                )
                if bounded_volatile:
                    zone3_parts.append(bounded_volatile)
        elif effective_context:
            bounded_context = ai_service.prompt_builder.truncate_context(
                effective_context, max_chars=12000
            )
            if bounded_context:
                zone1_parts.append(UNIVERSAL_SYSTEM_PROMPT)
                if mode_spec.is_explicit or mode_spec.name != "ask":
                    zone1_parts.append(mode_spec.system_instruction)
                zone1_parts.extend(explicit_system_msgs)
                if rolling_summary:
                    zone2_parts.append(f"=== EARLIER THREAD SUMMARY ===\n{rolling_summary}")
                zone3_parts.append(f"Context:\n{bounded_context}")
        elif req.active_document_excerpt and req.active_document_excerpt.strip():
            doc_label = req.active_doc_path or "Active Document"
            zone1_parts.append(UNIVERSAL_SYSTEM_PROMPT)
            if mode_spec.is_explicit or mode_spec.name != "ask":
                zone1_parts.append(mode_spec.system_instruction)
            zone1_parts.extend(explicit_system_msgs)
            if rolling_summary:
                zone2_parts.append(f"=== EARLIER THREAD SUMMARY ===\n{rolling_summary}")
            zone3_parts.append(
                f"Active Document ({doc_label}):\n{req.active_document_excerpt.strip()[:6000]}"
            )
        else:
            if mode_spec.is_explicit or mode_spec.name != "ask" or explicit_system_msgs or rolling_summary:
                if mode_spec.is_explicit or mode_spec.name != "ask":
                    zone1_parts.append(mode_spec.system_instruction)
                zone1_parts.extend(explicit_system_msgs)
                if rolling_summary:
                    zone2_parts.append(f"=== EARLIER THREAD SUMMARY ===\n{rolling_summary}")

        system_parts = zone1_parts + zone2_parts + zone3_parts
        system_prompt = "\n\n".join(p for p in system_parts if p and p.strip()) or None

        if not non_system_messages:
            prompt = ""
        elif len(non_system_messages) == 1 and non_system_messages[0]["role"] == "user":
            prompt = non_system_messages[0]["content"]
        else:
            prompt = "\n\n".join(
                f"{m['role'].capitalize()}: {m['content']}" for m in non_system_messages
            )

        prompt_tokens = (
            (estimate_token_count(system_prompt) + 6 if system_prompt else 0)
            + history_tokens
            + tool_schema_tokens
        )
        usage_percent = round(min(100.0, (prompt_tokens / max(1, num_ctx)) * 100.0), 1)
        coverage_percent = assembled.coverage_percent if assembled is not None else 100.0
        is_truncated = assembled.truncated if assembled is not None else False
        file_coverage = assembled.file_coverage if assembled is not None else []
        context_tokens = assembled.total_tokens if assembled is not None else 0

        if req.include_context_usage:
            yield f"data: {json.dumps({'type': 'context_usage', 'prompt_tokens': prompt_tokens, 'context_tokens': context_tokens, 'history_tokens': history_tokens, 'context_window': num_ctx, 'usage_percent': usage_percent, 'coverage_percent': coverage_percent, 'truncated': is_truncated, 'file_coverage': file_coverage})}\n\n"
        if has_project and assembled is not None:
            yield f"data: {json.dumps({'type': 'context_manifest', 'sources': [s.to_dict() for s in assembled.sources], 'retrieval_mode': assembled.retrieval_mode, 'total_tokens': assembled.total_tokens, 'prompt_tokens': prompt_tokens, 'context_window': num_ctx, 'usage_percent': usage_percent, 'coverage_percent': coverage_percent, 'truncated': is_truncated, 'file_coverage': file_coverage})}\n\n"
        if web_results:
            yield f"data: {json.dumps({'type': 'web_sources', 'results': [w.to_dict() for w in web_results]})}\n\n"

        collected_tokens: list[str] = []
        stream_iter = None
        cand_idx = 0
        used_candidate = active_candidate
        try:
            chat_messages: list[dict[str, object]] = []
            if system_prompt:
                chat_messages.append({"role": "system", "content": system_prompt})
            chat_messages.extend(non_system_messages)

            reported_prompt_tokens: int | None = None
            cur_provider_key = provider_key
            while cand_idx < len(candidates):
                used_candidate = candidates[cand_idx]
                cur_provider = used_candidate.provider
                cur_num_ctx = used_candidate.context_window
                cur_provider_key = token_calibrator.provider_key(cur_provider)
                used_tools_stream = False
                fallback_to_plain = False
                reported_prompt_tokens = None

                try:
                    if has_project and openai_tools and hasattr(cur_provider, "chat_with_tools_stream"):
                        used_tools_stream = True
                        loop_messages = list(chat_messages)
                        for _step in range(3):
                            step_text: list[str] = []
                            step_tool_calls: list[dict[str, object]] = []
                            tool_opts = AIRequestOptions(
                                temperature=temperature,
                                num_ctx=cur_num_ctx,
                                think=False,
                                tools=openai_tools,
                            )
                            try:
                                async with active_stream_tracker.track():
                                    stream_iter = cur_provider.chat_with_tools_stream(
                                        loop_messages, openai_tools, options=tool_opts
                                    )
                                    async for ev in stream_iter:
                                        if await request.is_disconnected():
                                            return
                                        ev_type = getattr(ev, "type", "")
                                        if ev_type == "text" and getattr(ev, "text", ""):
                                            step_text.append(ev.text)
                                            collected_tokens.append(ev.text)
                                            yield f"data: {json.dumps({'type': 'token', 'content': ev.text})}\n\n"
                                        elif ev_type == "tool_call" and getattr(ev, "tool_name", ""):
                                            step_tool_calls.append(
                                                {
                                                    "id": getattr(ev, "tool_call_id", "") or f"call_{len(step_tool_calls)+1}",
                                                    "name": ev.tool_name,
                                                    "arguments": getattr(ev, "arguments", None) or {},
                                                }
                                            )
                                        elif ev_type == "usage" and getattr(ev, "prompt_tokens", None):
                                            reported_prompt_tokens = int(ev.prompt_tokens)
                            except ToolCallingUnsupportedError:
                                fallback_to_plain = True
                                break
                            finally:
                                if stream_iter is not None and hasattr(stream_iter, "aclose"):
                                    try:
                                        await stream_iter.aclose()
                                    except Exception:
                                        pass
                                stream_iter = None

                            if not step_tool_calls:
                                break

                            loop_messages.append(
                                {
                                    "role": "assistant",
                                    "content": "".join(step_text),
                                    "tool_calls": [
                                        {
                                            "id": tc["id"],
                                            "type": "function",
                                            "function": {
                                                "name": tc["name"],
                                                "arguments": json.dumps(tc["arguments"]),
                                            },
                                        }
                                        for tc in step_tool_calls
                                    ],
                                }
                            )
                            for tc in step_tool_calls:
                                tc_name = str(tc["name"])
                                status_msg = f"Checking {tc_name.replace('_', ' ')}..."
                                yield f"data: {json.dumps({'type': 'status', 'phase': 'tool', 'message': status_msg})}\n\n"
                                result_str = await server_tool_executor.execute(
                                    session=db,
                                    project_id=req.project_id or "",
                                    tool_name=tc_name,
                                    arguments=tc["arguments"],  # type: ignore[arg-type]
                                    exclude_conversation_id=req.conversation_id,
                                )
                                loop_messages.append(
                                    {
                                        "role": "tool",
                                        "tool_call_id": tc["id"],
                                        "name": tc_name,
                                        "content": result_str,
                                    }
                                )

                    if not used_tools_stream or (fallback_to_plain and not collected_tokens):
                        chat_options = AIRequestOptions(
                            temperature=temperature, num_ctx=cur_num_ctx, think=False
                        )
                        async with active_stream_tracker.track():
                            if hasattr(cur_provider, "chat_stream"):
                                stream_iter = cur_provider.chat_stream(
                                    chat_messages,
                                    options=chat_options,
                                )
                            else:
                                stream_iter = cur_provider.generate_stream(
                                    prompt,
                                    system_prompt=system_prompt,
                                    options=chat_options,
                                )

                            async for token in stream_iter:
                                if await request.is_disconnected():
                                    return
                                collected_tokens.append(token)
                                yield f"data: {json.dumps({'type': 'token', 'content': token})}\n\n"
                    break
                except (AIProviderRateLimitError, AIProviderCreditsExhaustedError) as exc:
                    if not collected_tokens:
                        next_cand = candidates[cand_idx + 1] if cand_idx + 1 < len(candidates) else None
                        switch_evt, exhausted_err = await handle_failover_exception(
                            db,
                            exc=exc,
                            failed_candidate=used_candidate,
                            next_candidate=next_cand,
                        )
                        if switch_evt is not None:
                            yield f"data: {json.dumps(switch_evt)}\n\n"
                            cand_idx += 1
                            continue
                        assert exhausted_err is not None
                        yield f"data: {json.dumps({'type': 'error', 'code': 'all_models_exhausted', 'message': str(exhausted_err), 'next_reset_at': exhausted_err.next_reset_at, 'details': exhausted_err.details})}\n\n"
                        return
                    raise

            if reported_prompt_tokens is None:
                u = getattr(used_candidate.provider, "last_usage", None)
                if isinstance(u, dict) and u.get("prompt_tokens"):
                    reported_prompt_tokens = int(u["prompt_tokens"])
            if reported_prompt_tokens:
                token_calibrator.record_actual(cur_provider_key, prompt_tokens, reported_prompt_tokens)

            if await request.is_disconnected():
                return

            full_reply = "".join(collected_tokens)
            quota_evt = await record_usage_and_quota_event(
                db,
                provider=used_candidate.provider,
                provider_config=used_candidate.config,
                model=used_candidate.model,
                surface="chat",
                fallback_prompt_tokens=prompt_tokens,
                fallback_completion_tokens=estimate_token_count(full_reply),
            )
            if quota_evt is not None:
                yield f"data: {json.dumps(quota_evt)}\n\n"

            resolved_conv_id = None if req.is_temporary else req.conversation_id
            saved_msg_id = None
            if not req.is_temporary and (req.conversation_id or req.project_id) and user_msgs:
                conv = await conversation_service.get_or_create_conversation(
                    db,
                    conversation_id=req.conversation_id,
                    project_id=req.project_id,
                    title=user_msgs[-1][:60],
                )
                resolved_conv_id = conv.id
                receipt_dict = (
                    {
                        "retrieval_mode": assembled.retrieval_mode,
                        "total_tokens": assembled.total_tokens,
                        "sources": [s.to_dict() for s in assembled.sources],
                    }
                    if assembled
                    else {}
                )
                await conversation_service.append_message(
                    db,
                    conversation_id=conv.id,
                    project_id=req.project_id,
                    role="user",
                    content=user_msgs[-1],
                    task_type=mode_spec.name,
                    active_document_path=req.active_doc_path,
                )
                asst_msg = await conversation_service.append_message(
                    db,
                    conversation_id=conv.id,
                    project_id=req.project_id,
                    role="assistant",
                    content=full_reply,
                    task_type=mode_spec.name,
                    active_document_path=req.active_doc_path,
                    context_receipt=receipt_dict,
                )
                saved_msg_id = asst_msg.id
                await db.commit()

            done_evt: dict[str, object] = {"type": "done"}
            if used_candidate.config is not None:
                done_evt["provider_id"] = getattr(used_candidate.config, "id", None)
                done_evt["model"] = used_candidate.model
            if resolved_conv_id and not req.is_temporary:
                done_evt["conversation_id"] = resolved_conv_id
            if saved_msg_id and not req.is_temporary:
                done_evt["message_id"] = saved_msg_id
            yield f"data: {json.dumps(done_evt)}\n\n"
        except (asyncio.CancelledError, GeneratorExit):
            return
        except Exception as exc:
            yield f"data: {json.dumps({'type': 'error', 'message': str(exc)})}\n\n"
        finally:
            if stream_iter is not None and hasattr(stream_iter, "aclose"):
                try:
                    await stream_iter.aclose()
                except Exception:
                    pass

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
