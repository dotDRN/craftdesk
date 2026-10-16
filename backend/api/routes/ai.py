import json
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse

from api.dependencies import get_ai_service
from services.ai_service import AIService
from api.schemas.ai import RewriteRequest, ChatRequest
from ai.options import AIRequestOptions
from ai.operations import get_operation

ai_router = APIRouter(prefix="/api/ai", tags=["ai"])
router = ai_router


@ai_router.post("/rewrite")
async def rewrite_endpoint(
    req: RewriteRequest,
    ai_service: AIService = Depends(get_ai_service),
):
    """Streams rewritten selection via Server-Sent Events (SSE)."""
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

    try:
        if op_def.id == "rewrite":
            prompt = ai_service.prompt_builder.build_prompt(
                op_def.template_name,
                selection=req.selection,
                instruction=req.instruction,
                context=req.context or "",
            )
        else:
            prompt = ai_service.prompt_builder.build_prompt(
                op_def.template_name,
                selection=req.selection,
                context=req.context or "",
            )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Prompt build error: {exc}")

    async def event_generator():
        yield f"data: {json.dumps({'type': 'start'})}\n\n"
        try:
            async for token in provider.generate_stream(
                prompt,
                options=AIRequestOptions(temperature=temperature),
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
):
    """Streams conversational AI responses via Server-Sent Events (SSE)."""
    try:
        provider = await ai_service.get_active_provider()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    system_parts = []
    if req.context:
        system_parts.append(f"Context:\n{req.context}")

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

    async def event_generator():
        yield f"data: {json.dumps({'type': 'start'})}\n\n"
        try:
            async for token in provider.generate_stream(
                prompt,
                system_prompt=system_prompt,
                options=AIRequestOptions(temperature=req.temperature),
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
