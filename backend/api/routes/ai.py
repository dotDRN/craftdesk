import asyncio
import json
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from api.dependencies import get_ai_service, get_db
from retrieval.chunker import estimate_token_count
from services.ai_service import AIService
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
from services.web_search_service import web_search_service
from api.schemas.ai import (
    RewriteRequest,
    ChatRequest,
    InteractRequest,
    InteractContinueRequest,
)
from ai.tools.registry import tool_registry
from ai.capabilities.registry import REMEMBER_PREFIX_REGEX, parse_memory_statement
from ai.options import AIRequestOptions
from ai.operations import get_operation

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
            await ai_service.get_active_provider()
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
        provider = await ai_service.get_active_provider()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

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
        embed_fn = getattr(provider, "embed", None)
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
        if has_project and assembled is not None:
            yield f"data: {json.dumps({'type': 'context_manifest', 'sources': [s.to_dict() for s in assembled.sources], 'retrieval_mode': assembled.retrieval_mode, 'total_tokens': assembled.total_tokens})}\n\n"
        collected_tokens: list[str] = []
        stream_iter = None
        try:
            stream_iter = provider.generate_stream(
                prompt,
                system_prompt=EDIT_SYSTEM_PROMPT,
                options=AIRequestOptions(
                    temperature=temperature, num_ctx=12288, think=False
                ),
            )
            async for token in stream_iter:
                if await request.is_disconnected():
                    return
                collected_tokens.append(token)
                yield f"data: {json.dumps({'type': 'token', 'content': token})}\n\n"

            if await request.is_disconnected():
                return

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
                    content="".join(collected_tokens),
                    task_type="edit",
                    active_document_path=req.active_doc_path,
                    context_receipt=receipt_dict,
                )
                saved_msg_id = asst_msg.id
                await db.commit()

            done_evt = {"type": "done"}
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
                await db.commit()
                yield f"data: {json.dumps({'type': 'done', 'conversation_id': conv.id, 'message_id': saved_msg.id})}\n\n"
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
        provider = await ai_service.get_active_provider()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    assembled = None
    effective_context = req.context

    web_results = None
    if req.allow_web_search:
        distilled_q = web_search_service.distill_query(rag_query)
        web_results = await web_search_service.search(distilled_q, max_results=4)

    num_ctx = DEFAULT_MODEL_CONTEXT_WINDOW
    response_reserve = 2048
    usable_input_budget = num_ctx - response_reserve

    raw_non_system_messages = [
        {"role": m.role, "content": m.content}
        for m in req.messages
        if m.role != "system"
    ]

    has_document_context = bool(
        has_project
        or (req.context and req.context.strip())
        or (req.active_document_excerpt and req.active_document_excerpt.strip())
        or web_results
    )
    history_cap = 3000 if has_document_context else int(usable_input_budget * 0.75)
    non_system_messages = trim_chat_history_to_budget(
        raw_non_system_messages, max_tokens=history_cap
    )
    history_tokens = sum(
        estimate_token_count(m.get("content", "")) + 6 for m in non_system_messages
    )
    context_budget = max(3500, usable_input_budget - history_tokens - 350)

    if (
        has_project
        or (req.context and req.context.strip())
        or (req.active_document_excerpt and req.active_document_excerpt.strip())
        or web_results
        or (req.conversation_id and req.conversation_id.strip())
    ):
        embed_fn = getattr(provider, "embed", None)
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
            active_doc_path=req.active_doc_path,
            active_range=active_range,
            embed_fn=embed_fn,
            active_document_excerpt=req.active_document_excerpt,
            conversation_id=req.conversation_id,
            web_results=web_results,
            max_token_budget=context_budget,
            existing_message_contents=[m["content"] for m in non_system_messages],
            context_window=num_ctx,
        )
        has_attachments = bool(assembled.attached_files_block)
        effective_context = (
            assembled.system_context
            if has_attachments
            else (assembled.formatted_context or req.context or None)
        )
    else:
        has_attachments = False

    system_parts = []
    if effective_context:
        max_ctx_chars = 48000 if assembled is not None else 12000
        bounded_context = ai_service.prompt_builder.truncate_context(
            effective_context, max_chars=max_ctx_chars
        )
        if bounded_context:
            system_parts.append(UNIVERSAL_SYSTEM_PROMPT)
            system_parts.append(f"Context:\n{bounded_context}")
    elif req.active_document_excerpt and req.active_document_excerpt.strip():
        doc_label = req.active_doc_path or "Active Document"
        system_parts.append(UNIVERSAL_SYSTEM_PROMPT)
        system_parts.append(
            f"Active Document ({doc_label}):\n{req.active_document_excerpt.strip()[:6000]}"
        )

    for m in req.messages:
        if m.role == "system":
            system_parts.append(m.content)

    system_prompt = "\n\n".join(system_parts) if system_parts else None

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

    if not non_system_messages:
        prompt = ""
    elif len(non_system_messages) == 1 and non_system_messages[0]["role"] == "user":
        prompt = non_system_messages[0]["content"]
    else:
        prompt = "\n\n".join(
            f"{m['role'].capitalize()}: {m['content']}" for m in non_system_messages
        )

    if req.temperature is not None:
        temperature = req.temperature
    elif has_document_context or has_attachments:
        temperature = 0.25
    else:
        temperature = 0.7

    prompt_tokens = (
        (estimate_token_count(system_prompt) + 6 if system_prompt else 0)
        + sum(estimate_token_count(m.get("content", "")) + 6 for m in non_system_messages)
    )
    usage_percent = round(min(100.0, (prompt_tokens / num_ctx) * 100.0), 1)
    coverage_percent = assembled.coverage_percent if assembled is not None else 100.0
    is_truncated = assembled.truncated if assembled is not None else False
    file_coverage = assembled.file_coverage if assembled is not None else []
    context_tokens = assembled.total_tokens if assembled is not None else 0

    async def event_generator():
        yield f"data: {json.dumps({'type': 'start'})}\n\n"
        if req.include_context_usage:
            yield f"data: {json.dumps({'type': 'context_usage', 'prompt_tokens': prompt_tokens, 'context_tokens': context_tokens, 'history_tokens': history_tokens, 'context_window': num_ctx, 'usage_percent': usage_percent, 'coverage_percent': coverage_percent, 'truncated': is_truncated, 'file_coverage': file_coverage})}\n\n"
        if has_project and assembled is not None:
            yield f"data: {json.dumps({'type': 'context_manifest', 'sources': [s.to_dict() for s in assembled.sources], 'retrieval_mode': assembled.retrieval_mode, 'total_tokens': assembled.total_tokens, 'prompt_tokens': prompt_tokens, 'context_window': num_ctx, 'usage_percent': usage_percent, 'coverage_percent': coverage_percent, 'truncated': is_truncated, 'file_coverage': file_coverage})}\n\n"
        if web_results:
            yield f"data: {json.dumps({'type': 'web_sources', 'results': [w.to_dict() for w in web_results]})}\n\n"
        collected_tokens: list[str] = []
        stream_iter = None
        try:
            chat_options = AIRequestOptions(
                temperature=temperature, num_ctx=num_ctx, think=False
            )
            if hasattr(provider, "chat_stream"):
                chat_messages = []
                if system_prompt:
                    chat_messages.append({"role": "system", "content": system_prompt})
                chat_messages.extend(non_system_messages)
                stream_iter = provider.chat_stream(
                    chat_messages,
                    options=chat_options,
                )
            else:
                stream_iter = provider.generate_stream(
                    prompt,
                    system_prompt=system_prompt,
                    options=chat_options,
                )

            async for token in stream_iter:
                if await request.is_disconnected():
                    return
                collected_tokens.append(token)
                yield f"data: {json.dumps({'type': 'token', 'content': token})}\n\n"

            if await request.is_disconnected():
                return

            resolved_conv_id = req.conversation_id
            saved_msg_id = None
            if (req.conversation_id or req.project_id) and user_msgs:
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
                    task_type="answer",
                    active_document_path=req.active_doc_path,
                )
                asst_msg = await conversation_service.append_message(
                    db,
                    conversation_id=conv.id,
                    project_id=req.project_id,
                    role="assistant",
                    content="".join(collected_tokens),
                    task_type="answer",
                    active_document_path=req.active_doc_path,
                    context_receipt=receipt_dict,
                )
                saved_msg_id = asst_msg.id
                await db.commit()

            done_evt = {"type": "done"}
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
