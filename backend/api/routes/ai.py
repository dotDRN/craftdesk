import asyncio
import json
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from api.dependencies import get_ai_service, get_db
from services.ai_service import AIService
from services.context_assembler import context_assembler
from services.conversation_service import conversation_service
from services.orchestrator_service import orchestrator_service
from services.web_search_service import web_search_service
from api.schemas.ai import RewriteRequest, ChatRequest, InteractRequest
from ai.options import AIRequestOptions
from ai.operations import get_operation

ai_router = APIRouter(prefix="/api/ai", tags=["ai"])
router = ai_router


@ai_router.get("/capabilities")
async def list_capabilities_endpoint():
    """Returns all registered universal AI capabilities."""
    return {"capabilities": orchestrator_service.registry.list_capabilities()}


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
    if req.project_id and req.project_id.strip():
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
            project_id=req.project_id,
            explicit_context=req.context,
            active_doc_path=req.active_doc_path,
            active_range=active_range,
            embed_fn=embed_fn,
            conversation_id=req.conversation_id,
        )
        effective_context = assembled.formatted_context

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
        if assembled is not None:
            yield f"data: {json.dumps({'type': 'context_manifest', 'sources': [s.to_dict() for s in assembled.sources], 'retrieval_mode': assembled.retrieval_mode, 'total_tokens': assembled.total_tokens})}\n\n"
        collected_tokens: list[str] = []
        stream_iter = None
        try:
            stream_iter = provider.generate_stream(
                prompt,
                options=AIRequestOptions(temperature=temperature, think=False),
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
                asst_msg = await conversation_service.append_message(
                    db,
                    conversation_id=conv.id,
                    project_id=req.project_id,
                    role="assistant",
                    content="".join(collected_tokens),
                    task_type="edit",
                    active_document_path=req.active_doc_path,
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


@ai_router.post("/chat")
async def chat_endpoint(
    req: ChatRequest,
    request: Request,
    ai_service: AIService = Depends(get_ai_service),
    db: AsyncSession = Depends(get_db),
):
    """Streams conversational AI responses via Server-Sent Events (SSE), with optional project RAG."""
    try:
        provider = await ai_service.get_active_provider()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    assembled = None
    effective_context = req.context
    user_msgs = [m.content for m in req.messages if m.role == "user"]
    rag_query = user_msgs[-1] if user_msgs else req.messages[-1].content

    web_results = None
    if req.allow_web_search:
        distilled_q = web_search_service.distill_query(rag_query)
        web_results = await web_search_service.search(distilled_q, max_results=4)

    if req.project_id and req.project_id.strip():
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
            project_id=req.project_id,
            explicit_context=req.context,
            active_doc_path=req.active_doc_path,
            active_range=active_range,
            embed_fn=embed_fn,
            active_document_excerpt=req.active_document_excerpt,
            conversation_id=req.conversation_id,
            web_results=web_results,
        )
        effective_context = assembled.formatted_context or None

    system_parts = []
    if effective_context:
        max_ctx_chars = 48000 if assembled is not None else 12000
        bounded_context = ai_service.prompt_builder.truncate_context(
            effective_context, max_chars=max_ctx_chars
        )
        if bounded_context:
            if assembled is not None:
                system_parts.append(
                    "You are the Universal AI Creative Studio Assistant with full access to the user's entire workspace.\n"
                    "You can read and analyze data from ALL workspace files and documents (including .docx, .md, .txt, and other files listed in the Workspace Document Inventory and Retrieved Workspace Passages), "
                    "all AI Chat & Interaction Bar conversations (in Recent Conversation Memory and Relevant Past Discussions), "
                    "Confirmed Story Canon, and Pinned Context.\n"
                    "Use the provided workspace inventory, retrieved passages from other documents, and conversation history to answer directly and cite relevant file names or chapters."
                )
            system_parts.append(f"Context:\n{bounded_context}")
    elif req.active_document_excerpt and req.active_document_excerpt.strip():
        doc_label = req.active_doc_path or "Active Document"
        system_parts.append(
            f"Active Document ({doc_label}):\n{req.active_document_excerpt.strip()[:6000]}"
        )

    for m in req.messages:
        if m.role == "system":
            system_parts.append(m.content)

    system_prompt = "\n\n".join(system_parts) if system_parts else None

    # Construct conversation prompt from non-system messages
    non_system_messages = [m for m in req.messages if m.role != "system"]
    if not non_system_messages:
        prompt = ""
    elif len(non_system_messages) == 1 and non_system_messages[0].role == "user":
        prompt = non_system_messages[0].content
    else:
        prompt = "\n\n".join(
            f"{m.role.capitalize()}: {m.content}" for m in non_system_messages
        )

    temperature = req.temperature if req.temperature is not None else 0.7

    async def event_generator():
        yield f"data: {json.dumps({'type': 'start'})}\n\n"
        if assembled is not None:
            yield f"data: {json.dumps({'type': 'context_manifest', 'sources': [s.to_dict() for s in assembled.sources], 'retrieval_mode': assembled.retrieval_mode, 'total_tokens': assembled.total_tokens})}\n\n"
        collected_tokens: list[str] = []
        stream_iter = None
        try:
            if hasattr(provider, "chat_stream"):
                chat_messages = []
                if system_prompt:
                    chat_messages.append({"role": "system", "content": system_prompt})
                for m in non_system_messages:
                    chat_messages.append({"role": m.role, "content": m.content})
                stream_iter = provider.chat_stream(
                    chat_messages,
                    options=AIRequestOptions(temperature=temperature, think=False),
                )
            else:
                stream_iter = provider.generate_stream(
                    prompt,
                    system_prompt=system_prompt,
                    options=AIRequestOptions(temperature=temperature, think=False),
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
