import asyncio
import json
import re
from typing import Any, AsyncGenerator, Awaitable, Callable, Dict, List, Optional
from sqlalchemy.ext.asyncio import AsyncSession

from ai.capabilities.registry import CapabilityPlan, capability_registry
from ai.operations import get_operation
from ai.options import AIRequestOptions
from api.schemas.ai import InteractRequest
from services.ai_service import AIService
from services.context_assembler import AssembledContext, context_assembler
from services.conversation_service import conversation_service
from services.project_service import project_service
from services.web_search_service import (
    WebSearchCallback,
    WebSearchResultItem,
    web_search_service,
)

PROPOSAL_TAG_REGEX = re.compile(
    r"<proposal(?:\s+[^>]*)?>(.*?)</proposal>", re.IGNORECASE | re.DOTALL
)


class OrchestratorService:
    """Universal AI Decision Maker & Pipeline Orchestrator.

    Unifies all workspace surfaces (Bottom AI Interaction Bar, Selection Menu, Chat View)
    under a single capability-routed, 5-tier memory-grounded streaming pipeline.
    """

    def __init__(self) -> None:
        self.registry = capability_registry
        self.assembler = context_assembler
        self.web_search = web_search_service

    def classify(self, req: InteractRequest) -> CapabilityPlan:
        return self.registry.resolve(req)

    async def stream_interaction(
        self,
        session: Optional[AsyncSession],
        req: InteractRequest,
        ai_service: AIService,
        search_fn: Optional[WebSearchCallback] = None,
        is_disconnected: Optional[Callable[[], Awaitable[bool]]] = None,
    ) -> AsyncGenerator[str, None]:
        plan = self.classify(req)

        # 1. Fast-path: deterministic "remember" (Story Canon upsert) without needing LLM generation
        if (
            plan.capability_id == "remember"
            and plan.extracted_memory is not None
            and session is not None
            and req.project_id
            and req.project_id.strip()
        ):
            cat, subj, content = plan.extracted_memory
            yield f"data: {json.dumps({'type': 'start', 'task_type': 'remember', 'tools_used': plan.tools_used})}\n\n"
            yield f"data: {json.dumps({'type': 'intent', 'capability': 'remember', 'emits_proposal': False, 'tools_used': plan.tools_used})}\n\n"
            try:
                mem = await project_service.upsert_memory(
                    session=session,
                    project_id=req.project_id.strip(),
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
                ack_msg = (
                    f"Saved to Story Canon — **[{cat.upper()}: {subj}]**: {content}"
                )
                if mem.supersedes_id:
                    ack_msg += " *(Updated and superseded previous rule)*"
                yield f"data: {json.dumps({'type': 'token', 'content': ack_msg})}\n\n"

                # Record in conversation history if active
                conv = await conversation_service.get_or_create_conversation(
                    session=session,
                    conversation_id=req.conversation_id,
                    project_id=req.project_id.strip(),
                )
                await conversation_service.append_message(
                    session=session,
                    conversation_id=conv.id,
                    project_id=req.project_id.strip(),
                    role="user",
                    content=req.prompt,
                    task_type="remember",
                    authority_tier="user_confirmed",
                )
                saved_msg = await conversation_service.append_message(
                    session=session,
                    conversation_id=conv.id,
                    project_id=req.project_id.strip(),
                    role="assistant",
                    content=ack_msg,
                    task_type="remember",
                    authority_tier="user_confirmed",
                )
                await session.commit()
                yield f"data: {json.dumps({'type': 'done', 'conversation_id': conv.id, 'message_id': saved_msg.id})}\n\n"
                return
            except Exception as exc:
                yield f"data: {json.dumps({'type': 'error', 'message': str(exc)})}\n\n"
                return

        # 2. Resolve active AI provider
        try:
            provider = await ai_service.get_active_provider()
        except ValueError as exc:
            yield f"data: {json.dumps({'type': 'error', 'message': str(exc)})}\n\n"
            return

        # Emit start & intent immediately so client stream opens before RAG / web search
        yield f"data: {json.dumps({'type': 'start', 'task_type': plan.capability_id, 'tools_used': plan.tools_used})}\n\n"
        yield f"data: {json.dumps({'type': 'intent', 'capability': plan.capability_id, 'emits_proposal': plan.emits_proposal, 'proposal_operation': plan.proposal_operation, 'needs_web_search': plan.needs_web_search, 'tools_used': plan.tools_used})}\n\n"

        if is_disconnected is not None and await is_disconnected():
            return

        # 3. Execute Online Web Search tool if planned
        web_results: List[WebSearchResultItem] = []
        if plan.needs_web_search:
            search_q = plan.web_search_query or req.prompt
            selection_hint = (
                req.editor_scope.selected_text if req.editor_scope else None
            )
            distilled_q = self.web_search.distill_query(search_q, selection_hint)
            web_results = await self.web_search.search(
                distilled_q, max_results=4, search_fn=search_fn
            )

        if is_disconnected is not None and await is_disconnected():
            return

        # 4. Extract Editor Scope & Assemble 5-Tier Universal Context
        scope = req.editor_scope
        selected_text = (scope.selected_text or "").strip() if scope else ""
        active_doc_path = scope.document_path if scope else None
        active_excerpt = scope.active_document_excerpt if scope else None
        active_range = (
            (scope.selection_start, scope.selection_end)
            if scope
            and scope.selection_start is not None
            and scope.selection_end is not None
            and scope.selection_end > scope.selection_start
            else None
        )

        explicit_parts: List[str] = []
        if scope and (scope.surrounding_before or scope.surrounding_after):
            surrounding_block = (
                f"[Surrounding Editor Text ({active_doc_path or 'Active Document'})]:\n"
                f"{scope.surrounding_before or ''}\n"
                f"[Active Cursor / Selection]\n"
                f"{scope.surrounding_after or ''}"
            )
            explicit_parts.append(surrounding_block)
        if req.explicit_context and req.explicit_context.strip():
            explicit_parts.append(req.explicit_context.strip())

        combined_explicit = "\n\n".join(explicit_parts) if explicit_parts else None

        rag_query = f"{req.prompt} {selected_text[:300]}".strip()
        embed_fn = getattr(provider, "embed", None)

        assembled: Optional[AssembledContext] = None
        effective_context = combined_explicit or ""

        if (
            (req.project_id and req.project_id.strip())
            or web_results
            or combined_explicit
            or active_excerpt
        ):
            assembled = await self.assembler.assemble(
                session=session,
                query=rag_query,
                project_id=req.project_id,
                conversation_id=req.conversation_id,
                explicit_context=combined_explicit,
                active_doc_path=active_doc_path,
                active_range=active_range,
                active_document_excerpt=active_excerpt,
                include_recent_chat=plan.needs_recent_chat,
                web_results=web_results,
                embed_fn=embed_fn,
            )
            effective_context = assembled.formatted_context

        if is_disconnected is not None and await is_disconnected():
            return

        # 5. Build prompt / structured messages based on capability
        prompt_str = ""
        system_prompt: Optional[str] = None
        chat_messages: Optional[List[Dict[str, str]]] = None

        if plan.capability_id == "edit" and selected_text:
            op_id = plan.operation_id or "rewrite"
            op_def = get_operation(op_id) or get_operation("rewrite")
            template_name = op_def.template_name if op_def else "rewrite"
            instruction = req.prompt.strip() or (
                "Improve phrasing, prose rhythm, and sensory details."
            )
            if template_name == "rewrite":
                prompt_str = ai_service.prompt_builder.build_prompt(
                    template_name,
                    max_context_chars=48000,
                    selection=selected_text,
                    instruction=instruction,
                    context=effective_context,
                )
            else:
                # If user gave a custom instruction alongside a preset operation, append it to context
                enriched_ctx = (
                    f"{effective_context}\n\n# Additional User Direction\n{instruction}".strip()
                    if instruction
                    else effective_context
                )
                prompt_str = ai_service.prompt_builder.build_prompt(
                    template_name,
                    max_context_chars=48000,
                    selection=selected_text,
                    context=enriched_ctx,
                )
        elif plan.capability_id == "create":
            system_prompt = (
                "You are an expert fiction and creative writing co-author.\n"
                "Draft the requested scene or passage grounded in the provided project canon, "
                "workspace documents, surrounding manuscript context, and conversation history.\n"
                "Output ONLY the newly drafted prose to be inserted at the cursor. "
                "Do not include conversational filler or introductory commentary."
            )
            if effective_context:
                system_prompt += f"\n\n<workspace_context>\n{effective_context}\n</workspace_context>"
            prompt_str = req.prompt.strip()
            chat_messages = [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": prompt_str},
            ]
        else:
            # Conversational / Research / Analyze / Retrieve capability
            sys_blocks = [
                "You are the Universal AI Creative Studio Assistant with full access to the user's entire workspace.\n"
                "You can read and analyze data from ALL workspace files and documents (including .docx, .md, .txt, and other files listed in the Workspace Document Inventory and Retrieved Workspace Passages), "
                "all AI Chat conversations (in Recent Conversation Memory and Relevant Past Discussions), "
                "Confirmed Story Canon, Pinned Context, and Online Research.\n"
                "Never claim that you can only see the active document or cannot check other files or AI chat conversations—use the provided workspace inventory, retrieved passages from other documents, and conversation history to answer directly and cite relevant file names or chapters."
            ]
            if selected_text:
                sys_blocks.append(
                    f"=== CURRENTLY SELECTED TEXT IN EDITOR ({active_doc_path or 'Active Tab'}) ===\n"
                    f"{selected_text}"
                )
            if plan.allow_auto_proposal_tag and selected_text:
                sys_blocks.append(
                    "If the user is asking you to revise or rewrite the selected text, "
                    "wrap the complete revised text inside <proposal>...</proposal> tags."
                )
            if effective_context:
                sys_blocks.append(f"Context:\n{effective_context}")

            if req.messages:
                for m in req.messages:
                    if m.role == "system":
                        sys_blocks.append(m.content)

            system_prompt = "\n\n".join(sys_blocks)

            chat_messages = [{"role": "system", "content": system_prompt}]
            if req.messages:
                non_sys = [m for m in req.messages if m.role != "system"]
                for m in non_sys:
                    chat_messages.append({"role": m.role, "content": m.content})
                if len(non_sys) == 1 and non_sys[0].role == "user":
                    prompt_str = non_sys[0].content
                else:
                    prompt_str = "\n\n".join(
                        f"{m.role.capitalize()}: {m.content}" for m in non_sys
                    )
            else:
                chat_messages.append({"role": "user", "content": req.prompt})
                prompt_str = req.prompt

        # 6. Stream SSE response events
        if assembled is not None:
            yield f"data: {json.dumps({'type': 'context_manifest', 'sources': [s.to_dict() for s in assembled.sources], 'retrieval_mode': assembled.retrieval_mode, 'total_tokens': assembled.total_tokens})}\n\n"

        if web_results:
            yield f"data: {json.dumps({'type': 'web_sources', 'results': [w.to_dict() for w in web_results]})}\n\n"

        accumulated_tokens: List[str] = []
        options = AIRequestOptions(
            temperature=plan.temperature,
            num_ctx=12288,
            think=False,
        )

        stream_iter = None
        try:
            if (
                chat_messages is not None
                and plan.capability_id != "edit"
                and hasattr(provider, "chat_stream")
            ):
                stream_iter = provider.chat_stream(chat_messages, options=options)
            else:
                stream_iter = provider.generate_stream(
                    prompt_str,
                    system_prompt=system_prompt,
                    options=options,
                )

            async for token in stream_iter:
                if is_disconnected is not None and await is_disconnected():
                    return
                accumulated_tokens.append(token)
                yield f"data: {json.dumps({'type': 'token', 'content': token})}\n\n"
        except (asyncio.CancelledError, GeneratorExit):
            return
        except Exception as exc:
            yield f"data: {json.dumps({'type': 'error', 'message': str(exc)})}\n\n"
            return
        finally:
            if stream_iter is not None and hasattr(stream_iter, "aclose"):
                try:
                    await stream_iter.aclose()
                except Exception:
                    pass

        if is_disconnected is not None and await is_disconnected():
            return

        full_output = "".join(accumulated_tokens).strip()
        proposal_payload: Optional[Dict[str, Any]] = None

        if plan.emits_proposal:
            proposal_payload = {
                "operation_type": plan.proposal_operation or "replace_selection",
                "original_text": selected_text,
                "proposed_text": full_output,
                "rationale": f"Applied '{plan.operation_id or plan.capability_id}' grounded in project context.",
                "document_path": active_doc_path,
            }
            yield f"data: {json.dumps({'type': 'proposal', **proposal_payload})}\n\n"
        elif plan.allow_auto_proposal_tag and "<proposal" in full_output:
            tag_match = PROPOSAL_TAG_REGEX.search(full_output)
            if tag_match:
                extracted_prop = tag_match.group(1).strip()
                rationale_part = PROPOSAL_TAG_REGEX.sub("", full_output).strip()
                proposal_payload = {
                    "operation_type": "replace_selection",
                    "original_text": selected_text,
                    "proposed_text": extracted_prop,
                    "rationale": rationale_part[:240] or "Suggested revision from AI assistant.",
                    "document_path": active_doc_path,
                }
                yield f"data: {json.dumps({'type': 'proposal', **proposal_payload})}\n\n"

        # 7. Persist interaction into Universal SQLite Episodic Memory
        resolved_conv_id = req.conversation_id or (
            assembled.conversation_id if assembled else None
        )
        saved_msg_id: Optional[str] = None

        if session is not None and (
            (req.project_id and req.project_id.strip())
            or (resolved_conv_id and resolved_conv_id.strip())
        ):
            try:
                conv = await conversation_service.get_or_create_conversation(
                    session=session,
                    conversation_id=resolved_conv_id,
                    project_id=req.project_id,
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
                    session=session,
                    conversation_id=conv.id,
                    project_id=req.project_id,
                    role="user",
                    content=req.prompt,
                    task_type=plan.capability_id,
                    active_document_path=active_doc_path,
                )
                asst_msg = await conversation_service.append_message(
                    session=session,
                    conversation_id=conv.id,
                    project_id=req.project_id,
                    role="assistant",
                    content=full_output,
                    task_type=plan.capability_id,
                    active_document_path=active_doc_path,
                    context_receipt=receipt_dict,
                    proposal=proposal_payload,
                )
                saved_msg_id = asst_msg.id
                await session.commit()
            except Exception:
                pass

        done_event: Dict[str, Any] = {"type": "done"}
        if resolved_conv_id:
            done_event["conversation_id"] = resolved_conv_id
        if saved_msg_id:
            done_event["message_id"] = saved_msg_id
        yield f"data: {json.dumps(done_event)}\n\n"


orchestrator_service = OrchestratorService()
