import json
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from api.dependencies import get_ai_service, get_db
from services.ai_service import AIService
from services.context_assembler import context_assembler
from api.schemas.ai import RewriteRequest, ChatRequest
from ai.options import AIRequestOptions
from ai.operations import get_operation

ai_router = APIRouter(prefix="/api/ai", tags=["ai"])
router = ai_router


@ai_router.post("/rewrite")
async def rewrite_endpoint(
    req: RewriteRequest,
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
        )
        effective_context = assembled.formatted_context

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
            )
        else:
            prompt = ai_service.prompt_builder.build_prompt(
                op_def.template_name,
                selection=req.selection,
                context=effective_context,
            )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Prompt build error: {exc}")

    async def event_generator():
        yield f"data: {json.dumps({'type': 'start'})}\n\n"
        if assembled is not None:
            yield f"data: {json.dumps({'type': 'context_manifest', 'sources': [s.to_dict() for s in assembled.sources], 'retrieval_mode': assembled.retrieval_mode, 'total_tokens': assembled.total_tokens})}\n\n"
        try:
            async for token in provider.generate_stream(
                prompt,
                options=AIRequestOptions(temperature=temperature, think=False),
            ):
                yield f"data: {json.dumps({'type': 'token', 'content': token})}\n\n"
            yield f"data: {json.dumps({'type': 'done'})}\n\n"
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


@ai_router.post("/chat")
async def chat_endpoint(
    req: ChatRequest,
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
    if req.project_id and req.project_id.strip():
        embed_fn = getattr(provider, "embed", None)
        active_range = (
            (req.active_selection_start, req.active_selection_end)
            if req.active_selection_start is not None
            and req.active_selection_end is not None
            else None
        )
        user_msgs = [m.content for m in req.messages if m.role == "user"]
        rag_query = user_msgs[-1] if user_msgs else req.messages[-1].content
        assembled = await context_assembler.assemble(
            session=db,
            query=rag_query,
            project_id=req.project_id,
            explicit_context=req.context,
            active_doc_path=req.active_doc_path,
            active_range=active_range,
            embed_fn=embed_fn,
        )
        effective_context = assembled.formatted_context or None

    system_parts = []
    if effective_context:
        bounded_context = ai_service.prompt_builder.truncate_context(effective_context)
        if bounded_context:
            system_parts.append(f"Context:\n{bounded_context}")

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
        try:
            async for token in provider.generate_stream(
                prompt,
                system_prompt=system_prompt,
                options=AIRequestOptions(temperature=temperature, think=False),
            ):
                yield f"data: {json.dumps({'type': 'token', 'content': token})}\n\n"
            yield f"data: {json.dumps({'type': 'done'})}\n\n"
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
