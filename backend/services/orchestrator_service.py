import asyncio
import json
import re
import uuid
from typing import Any, AsyncGenerator, Awaitable, Callable, Dict, List, Optional, Tuple
from sqlalchemy.ext.asyncio import AsyncSession

from ai.capabilities.registry import CapabilityPlan, capability_registry
from ai.operations import get_operation
from ai.options import AIRequestOptions
from ai.providers.exceptions import (
    AIProviderCreditsExhaustedError,
    AIProviderRateLimitError,
    AllModelsExhaustedError,
    ToolCallingUnsupportedError,
)
from ai.tools.content_sanitizer import sanitize_tool_arguments
from ai.tools.registry import tool_registry
from api.schemas.ai import InteractContinueRequest, InteractRequest
from retrieval.chunker import estimate_token_count
from services.agent_session_service import AgentRunSession, agent_session_service
from services.ai_routing import (
    build_model_switched_event,
    get_embedding_fn_compat,
    handle_failover_exception,
    record_usage_and_quota_event,
    resolve_candidates_compat,
    resolve_pinned_compat,
)
from services.ai_service import AIService, ResolvedCandidate
from services.context_assembler import (
    AssembledContext,
    context_assembler,
    format_user_message_with_attachments,
    sanitize_chat_history_for_attachments,
)
from services.conversation_service import conversation_service
from services.intent_evaluator import intent_evaluator
from services.project_service import project_service
from services.prompt_budgeter import (
    PromptBudgeter,
    active_stream_tracker,
    estimate_json_tokens,
    estimate_messages_tokens,
    token_calibrator,
)
from services.server_tool_executor import server_tool_executor
from services.structured_context import (
    IntentPacket,
    StructuredContextPacket,
    StructuredPromptBuilder,
    format_agent_user_turn,
)
from services.web_search_service import (
    WebSearchCallback,
    WebSearchResultItem,
    web_search_service,
)
from services.runtime_settings_service import get_cached_runtime_settings

PROPOSAL_TAG_REGEX = re.compile(
    r"<proposal(?:\s+[^>]*)?>(.*?)</proposal>", re.IGNORECASE | re.DOTALL
)

UNIVERSAL_SYSTEM_PROMPT = (
    "You are the Universal AI Creative Studio Assistant with full, direct access to the user's entire workspace, "
    "attached/uploaded context files, pinned files, open editor documents, Story Canon, and all AI Chat & Interaction Bar conversations.\n"
    "All files attached in chat, uploaded to the Context Window, or pinned from the workspace have ALREADY been extracted to plain text "
    "(including .docx, .md, .txt, .rtf, and .html) and are provided directly below under sections such as "
    "\"=== ATTACHED & PINNED CONTEXT FILES (EXTRACTED FULL TEXT) ===\", \"=== FILE: ... ===\", \"=== PINNED FILE: ... ===\", "
    "\"=== OPEN WORKSPACE TAB: ... ===\", \"=== ACTIVE EDITOR DOCUMENT ... ===\", and \"=== RETRIEVED WORKSPACE PASSAGES ===\", "
    "as well as inside <attached_context_files> in the user message when present.\n"
    "When <attached_context_files> is present in the user message, phrases like \"the attached file\", \"the context file\", "
    "\"the uploaded file\", or \"the pinned file\" refer FIRST AND FOREMOST to the files inside <attached_context_files>.\n"
    "NEVER claim you cannot access, open, or read attached files, context files, external files, workspace files, or past AI chat conversations "
    "when their content is provided. Read the provided text directly, answer thoroughly, and cite exact filenames or sections.\n"
    "GROUNDING & ACCURACY RULES:\n"
    "1. Answer ONLY from the exact text provided in <attached_context_files> and the labeled context sections above. "
    "Do NOT fabricate, extrapolate, or guess facts, names, dates, numbers, or quotes.\n"
    "2. Double-check every specific number, name, date, and quote verbatim against the source text before writing it.\n"
    "3. Keep facts separated by filename and never conflate details across different files.\n"
    "4. If a requested detail is absent or falls inside an omitted/truncated section, state explicitly that it is not visible in the provided excerpt."
)

EDIT_SYSTEM_PROMPT = (
    "You are an expert fiction editor and writing assistant. "
    "Rewrite ONLY the provided selection according to the instruction. "
    "Actively use facts, Story Canon, pinned files, workspace passages, and prior conversation memory "
    "from the Additional Context when relevant to the instruction; do NOT invent facts outside the selection or context. "
    "Output ONLY the rewritten text without introductory phrases or commentary."
)

AGENT_SYSTEM_PROMPT = (
    "You are an autonomous AI Document Editor & Workspace File Manager inside a Google Docs-style writing studio.\n"
    "You have direct tool access to write and edit blocks inside the open document (insert_blocks, replace_block, replace_block_range, "
    "replace_document, delete_blocks, find_and_replace, format_blocks, format_inline, reorder_blocks, insert_table, update_table, "
    "manage_bookmark, insert_link, insert_special_block, toggle_checklist_item, list_bookmarks) "
    "and to read or manage workspace files.\n"
    "CRITICAL RULES:\n"
    "1. To write, summarize into the file, draft, add, edit, or format content inside the active document, you MUST invoke an editor tool (e.g., insert_blocks, insert_table, insert_special_block, format_blocks, or replace_document). Writing prose directly in your chat reply does NOT edit the file!\n"
    "2. Only respond in plain chat text without calling tools if the user is strictly asking a read-only question.\n"
    "3. Reference exact block IDs ('b0', 'b1', ...) from ACTIVE DOCUMENT BLOCKS. When the file has only an empty paragraph [b0], use replace_block(block_id='b0', ...) or insert_blocks(anchor_block_id='b0', position='after', ...).\n"
    "4. When <attached_context_files> is present in the user message, read its exact contents and ground your written summary or edits directly in it.\n"
    "5. If you need another workspace file, bookmarks, or unread blocks first, call read_file, list_bookmarks, or read_document_blocks.\n"
    "6. After calling tools, provide a brief 1-2 sentence confirmation of what you changed in the file."
)

IN_FILE_WRITE_INTENT_REGEX = re.compile(
    r"\b(?:write|summarize|summarise|draft|add|insert|edit|rewrite|revise|polish|tighten|"
    r"expand|condense|fix|format|convert|bold|italic|underline|subscript|superscript|highlight|heading|h[1-6]|bullet|"
    r"list|checklist|callout|footnote|table|bookmark|hyperlink|link|divider|page\s+break|toc|"
    r"quote|align|center|reorder|reorganize|rearrange|restructure|replace|delete|remove|put|create|toggle)\b",
    re.IGNORECASE,
)

READ_ONLY_QUESTION_REGEX = re.compile(
    r"^(?:what|why|how|when|where|who|which|does|do|did|is|are|was|were|can\s+you\s+explain|tell\s+me|list|show)\b",
    re.IGNORECASE,
)


def _looks_like_in_file_write_request(prompt: str) -> bool:
    clean = (prompt or "").strip()
    if not clean:
        return False
    if clean.endswith("?") and READ_ONLY_QUESTION_REGEX.match(clean):
        return False
    return bool(IN_FILE_WRITE_INTENT_REGEX.search(clean))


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

                # Record in conversation history if active and persist_to_chat is enabled
                if req.persist_to_chat:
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
                else:
                    yield f"data: {json.dumps({'type': 'done'})}\n\n"
                return
            except Exception as exc:
                yield f"data: {json.dumps({'type': 'error', 'message': str(exc)})}\n\n"
                return

        # 2. Resolve ordered AI candidate chain & real context window
        try:
            candidates = await resolve_candidates_compat(
                ai_service,
                session,
                provider_id=getattr(req, "provider_id", None),
                model=getattr(req, "model", None),
                surface="interaction_bar",
            )
        except AllModelsExhaustedError as exc:
            yield f"data: {json.dumps({'type': 'error', 'code': 'all_models_exhausted', 'message': str(exc), 'next_reset_at': exc.next_reset_at, 'details': exc.details})}\n\n"
            return
        except ValueError as exc:
            yield f"data: {json.dumps({'type': 'error', 'message': str(exc)})}\n\n"
            return

        active_candidate = candidates[0]
        provider = active_candidate.provider
        resolved_context_window = active_candidate.context_window

        # Emit start & intent immediately so client stream opens before RAG / web search
        yield f"data: {json.dumps({'type': 'start', 'task_type': plan.capability_id, 'tools_used': plan.tools_used, 'provider_id': getattr(active_candidate.config, 'id', None), 'model': active_candidate.model})}\n\n"
        if active_candidate.is_fallback:
            switch_evt = build_model_switched_event(
                from_provider_id=getattr(req, "provider_id", None),
                from_model=getattr(req, "model", None),
                to_candidate=active_candidate,
                reason="Primary model is currently in cooldown or budget reached.",
                reset_at=None,
            )
            yield f"data: {json.dumps(switch_evt)}\n\n"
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
                distilled_q,
                max_results=get_cached_runtime_settings().web_search_max_results,
                search_fn=search_fn,
            )

        if is_disconnected is not None and await is_disconnected():
            return

        # 4. Extract Editor Scope & Assemble Prefix-Stable Context
        scope = req.editor_scope
        selected_text = (scope.selected_text or "").strip() if scope else ""
        active_doc_path = scope.document_path if scope else None
        active_excerpt = scope.active_document_excerpt if scope else None
        has_doc_blocks = bool(scope and scope.document_blocks)
        active_range = (
            (scope.selection_start, scope.selection_end)
            if scope
            and scope.selection_start is not None
            and scope.selection_end is not None
            and scope.selection_end > scope.selection_start
            else None
        )

        explicit_parts: List[str] = []
        # Skip duplicate surrounding_before/after when structured document_blocks already capture the document
        if not has_doc_blocks and scope and (scope.surrounding_before or scope.surrounding_after):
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
        temp_context = (
            req.temporary_context.strip()
            if getattr(req, "temporary_context", None) and req.temporary_context.strip()
            else None
        )

        rag_query = f"{req.prompt} {selected_text[:300]}".strip()
        embed_fn = await get_embedding_fn_compat(ai_service, provider)

        # Compute deterministic token budget from real provider context window
        if plan.is_agentic:
            _, excluded_domains_pre, _ = self._compute_permission_flags(req.permissions)
            est_tools = tool_registry.to_openai_tools(
                categories=plan.tool_categories,
                excluded_domains=excluded_domains_pre,
            )
            agent_alloc = PromptBudgeter.allocate_agent_budgets(
                context_window=resolved_context_window,
                tool_schema_tokens=estimate_json_tokens(est_tools),
            )
            max_rag_budget = max(
                1800,
                agent_alloc.max_input_tokens - agent_alloc.active_doc_blocks_budget - 600,
            )
        else:
            chat_alloc = PromptBudgeter.allocate_chat_budgets(
                context_window=resolved_context_window,
                has_attachments=bool(combined_explicit or temp_context),
            )
            max_rag_budget = max(2400, chat_alloc.static_prefix_budget + chat_alloc.rag_and_attachments_budget)

        assembled: Optional[AssembledContext] = None
        effective_context = combined_explicit or ""

        # For agentic Interaction Bar runs, keep chat memory isolated unless explicitly requested
        include_recent_chat_flag = (
            bool(getattr(req, "include_recent_chat", False))
            if plan.is_agentic
            else plan.needs_recent_chat
        )

        if (
            (req.project_id and req.project_id.strip())
            or web_results
            or combined_explicit
            or temp_context
            or (active_excerpt and not has_doc_blocks)
        ):
            existing_msgs = [
                m.content for m in (req.messages or []) if m.role != "system" and m.content
            ]
            assembled = await self.assembler.assemble(
                session=session,
                query=rag_query,
                project_id=req.project_id,
                conversation_id=req.conversation_id,
                explicit_context=combined_explicit,
                temporary_context=temp_context,
                active_doc_path=active_doc_path,
                active_range=active_range,
                active_document_excerpt=active_excerpt,
                include_recent_chat=include_recent_chat_flag,
                skip_active_doc_excerpt=has_doc_blocks,
                web_results=web_results,
                max_token_budget=max_rag_budget,
                embed_fn=embed_fn,
                existing_message_contents=existing_msgs,
                context_window=resolved_context_window,
            )
            effective_context = assembled.formatted_context

        if is_disconnected is not None and await is_disconnected():
            return

        # 4b. Agentic Tool-Calling Pipeline (in-file edits & workspace file management)
        if plan.is_agentic:
            async for sse_chunk in self._stream_agent_interaction(
                session=session,
                req=req,
                plan=plan,
                provider=provider,
                candidates=candidates,
                embed_fn=embed_fn,
                assembled=assembled,
                effective_context=effective_context,
                active_doc_path=active_doc_path,
                selected_text=selected_text,
                context_window=resolved_context_window,
                is_disconnected=is_disconnected,
            ):
                yield sse_chunk
            return

        # 5. Build prompt / structured messages based on capability
        prompt_str = ""
        system_prompt: Optional[str] = None
        chat_messages: Optional[List[Dict[str, str]]] = None

        if plan.capability_id == "edit" and selected_text:
            system_prompt = EDIT_SYSTEM_PROMPT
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
            if assembled and assembled.attached_files_block:
                prompt_str = format_user_message_with_attachments(
                    prompt_str,
                    assembled.attached_files_block,
                    assembled.attached_filenames,
                )
            chat_messages = [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": prompt_str},
            ]
        else:
            # Conversational / Research / Analyze / Retrieve capability
            sys_blocks = [UNIVERSAL_SYSTEM_PROMPT]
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
            has_attachments = bool(assembled and assembled.attached_files_block)
            sys_context = (
                assembled.system_context
                if (has_attachments and assembled and assembled.system_context)
                else effective_context
            )
            if sys_context:
                sys_blocks.append(f"Context:\n{sys_context}")

            if req.messages:
                for m in req.messages:
                    if m.role == "system":
                        sys_blocks.append(m.content)

            system_prompt = "\n\n".join(sys_blocks)

            chat_messages = [{"role": "system", "content": system_prompt}]
            if req.messages:
                non_sys = [
                    {"role": m.role, "content": m.content}
                    for m in req.messages
                    if m.role != "system"
                ]
                if req.prompt and req.prompt.strip() and (
                    not non_sys
                    or non_sys[-1]["role"] != "user"
                    or non_sys[-1]["content"].strip() != req.prompt.strip()
                ):
                    non_sys.append({"role": "user", "content": req.prompt})
            else:
                non_sys = [{"role": "user", "content": req.prompt}]

            if has_attachments:
                non_sys = sanitize_chat_history_for_attachments(non_sys, True)
                for idx in range(len(non_sys) - 1, -1, -1):
                    if non_sys[idx]["role"] == "user":
                        non_sys[idx] = {
                            "role": "user",
                            "content": format_user_message_with_attachments(
                                non_sys[idx]["content"],
                                assembled.attached_files_block,  # type: ignore[union-attr]
                                assembled.attached_filenames,  # type: ignore[union-attr]
                            ),
                        }
                        break

            chat_messages.extend(non_sys)
            if len(non_sys) == 1 and non_sys[0]["role"] == "user":
                prompt_str = non_sys[0]["content"]
            else:
                prompt_str = "\n\n".join(
                    f"{m['role'].capitalize()}: {m['content']}" for m in non_sys
                )

        # 6. Stream SSE response events
        if assembled is not None:
            yield f"data: {json.dumps({'type': 'context_manifest', 'sources': [s.to_dict() for s in assembled.sources], 'retrieval_mode': assembled.retrieval_mode, 'total_tokens': assembled.total_tokens, 'context_window': assembled.context_window, 'coverage_percent': assembled.coverage_percent, 'truncated': assembled.truncated, 'file_coverage': assembled.file_coverage})}\n\n"

        if web_results:
            yield f"data: {json.dumps({'type': 'web_sources', 'results': [w.to_dict() for w in web_results]})}\n\n"

        accumulated_tokens: List[str] = []
        cand_idx = 0
        while cand_idx < len(candidates):
            active_candidate = candidates[cand_idx]
            provider = active_candidate.provider
            resolved_context_window = active_candidate.context_window
            options = AIRequestOptions(
                temperature=plan.temperature,
                num_ctx=resolved_context_window,
                think=False,
            )

            stream_iter = None
            provider_key = token_calibrator.provider_key(provider)
            est_prompt_tokens = (
                estimate_messages_tokens(chat_messages, provider_key=provider_key)
                if chat_messages is not None
                else estimate_messages_tokens(
                    [{"role": "system", "content": system_prompt or ""}, {"role": "user", "content": prompt_str}],
                    provider_key=provider_key,
                )
            )
            try:
                async with active_stream_tracker.track():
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
                    usage_info = getattr(provider, "last_usage", None)
                    if isinstance(usage_info, dict) and usage_info.get("prompt_tokens"):
                        token_calibrator.record_actual(
                            provider_key, est_prompt_tokens, int(usage_info["prompt_tokens"])
                        )
                break
            except (asyncio.CancelledError, GeneratorExit):
                return
            except (AIProviderRateLimitError, AIProviderCreditsExhaustedError) as exc:
                if not accumulated_tokens:
                    next_cand = candidates[cand_idx + 1] if cand_idx + 1 < len(candidates) else None
                    switch_evt, exhausted_err = await handle_failover_exception(
                        session,
                        exc=exc,
                        failed_candidate=active_candidate,
                        next_candidate=next_cand,
                    )
                    if switch_evt is not None:
                        yield f"data: {json.dumps(switch_evt)}\n\n"
                        cand_idx += 1
                        continue
                    assert exhausted_err is not None
                    yield f"data: {json.dumps({'type': 'error', 'code': 'all_models_exhausted', 'message': str(exhausted_err), 'next_reset_at': exhausted_err.next_reset_at, 'details': exhausted_err.details})}\n\n"
                    return
                yield f"data: {json.dumps({'type': 'error', 'message': str(exc)})}\n\n"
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

        if req.persist_to_chat and session is not None and (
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

        quota_evt = await record_usage_and_quota_event(
            session,
            provider=provider,
            provider_config=active_candidate.config,
            model=active_candidate.model,
            surface="interaction_bar",
            fallback_prompt_tokens=est_prompt_tokens,
            fallback_completion_tokens=estimate_token_count(full_output),
        )
        if quota_evt is not None:
            yield f"data: {json.dumps(quota_evt)}\n\n"

        done_event: Dict[str, Any] = {"type": "done"}
        if active_candidate.config is not None:
            done_event["provider_id"] = getattr(active_candidate.config, "id", None)
            done_event["model"] = active_candidate.model
        if resolved_conv_id:
            done_event["conversation_id"] = resolved_conv_id
        if saved_msg_id:
            done_event["message_id"] = saved_msg_id
        yield f"data: {json.dumps(done_event)}\n\n"

    def _compute_permission_flags(
        self, permissions: Optional[Dict[str, Any]]
    ) -> Tuple[bool, List[str], int]:
        perms = permissions or {}
        turbo_mode = bool(perms.get("turboMode", False))
        max_steps = max(1, min(12, int(perms.get("maxAgentSteps") or 6)))
        if turbo_mode:
            return True, [], max_steps

        excluded: List[str] = []
        if perms.get("inFileEdits") == "disabled":
            excluded.append("inFileEdits")
        for domain in (
            "fileCreateAndOpen",
            "fileRenameAndMove",
            "editOtherFiles",
            "fileDelete",
            "folderDelete",
        ):
            if perms.get(domain) == "deny":
                excluded.append(domain)
        return False, excluded, max_steps

    def _should_require_confirmation(
        self,
        spec_domain: Optional[str],
        is_read_only: bool,
        is_destructive: bool,
        turbo_mode: bool,
        perms: Dict[str, Any],
    ) -> bool:
        if is_read_only or turbo_mode:
            return False
        if spec_domain == "inFileEdits":
            return perms.get("inFileEdits") == "review_first"
        if spec_domain:
            default_policy = "ask" if is_destructive else "allow"
            return perms.get(spec_domain, default_policy) == "ask"
        return is_destructive

    def _build_agent_system_prompt(
        self,
        req: InteractRequest,
        effective_context: str,
        active_doc_path: Optional[str],
        selected_text: str,
    ) -> str:
        sections: List[str] = [AGENT_SYSTEM_PROMPT]
        scope = req.editor_scope

        if active_doc_path:
            sections.append(f"ACTIVE FILE PATH: {active_doc_path}")
        else:
            sections.append("ACTIVE FILE PATH: (No file currently open)")

        if scope and scope.document_outline:
            outline_lines = [
                f"- [{o.get('block_id')}] ({o.get('type')}) {o.get('preview', '')}"
                for o in scope.document_outline[:80]
            ]
            sections.append("DOCUMENT OUTLINE:\n" + "\n".join(outline_lines))

        if scope and isinstance(scope.document_style, dict):
            b_ids = scope.document_style.get("bookmark_ids")
            if isinstance(b_ids, list) and b_ids:
                sections.append(
                    "BOOKMARKS: " + ", ".join(f"#{str(bid)}" for bid in b_ids[:60])
                )

        if scope and scope.document_blocks:
            block_lines = [
                f"[{b.get('id')}] ({b.get('type')}) {b.get('markdown', '')}"
                for b in scope.document_blocks
            ]
            sections.append("ACTIVE DOCUMENT BLOCKS:\n" + "\n".join(block_lines))
        elif scope and scope.active_document_excerpt:
            sections.append(
                f"ACTIVE DOCUMENT EXCERPT:\n{scope.active_document_excerpt[:12000]}"
            )

        if selected_text:
            sections.append(f"CURRENTLY SELECTED TEXT:\n{selected_text}")

        if req.workspace_tree:
            tree_lines = [
                f"[{item.get('type', 'file')}] {item.get('path', '')}"
                for item in req.workspace_tree[:150]
                if item.get("path")
            ]
            if tree_lines:
                sections.append("WORKSPACE FILES & FOLDERS:\n" + "\n".join(tree_lines))

        if effective_context and effective_context.strip():
            sections.append(f"PROJECT & WORKSPACE CONTEXT:\n{effective_context[:16000]}")

        return "\n\n".join(sections)

    async def _run_agent_llm_turn(
        self,
        *,
        provider: Any,
        messages: List[Dict[str, Any]],
        tool_categories: List[str],
        excluded_domains: List[str],
        use_fallback_mode: bool,
        turbo_mode: bool,
        perms: Dict[str, Any],
        temperature: float,
        allow_tools: bool = True,
        buffer_text: bool = False,
        tool_names: Optional[List[str]] = None,
        attached_filenames: Optional[List[str]] = None,
        user_prompt: str = "",
        context_window: int = 12288,
        is_disconnected: Optional[Callable[[], Awaitable[bool]]] = None,
    ) -> AsyncGenerator[Dict[str, Any], None]:
        """Executes a single LLM turn (native tool-calling or JSON fallback) and yields internal/SSE items."""
        openai_tools = (
            tool_registry.to_openai_tools(
                categories=tool_categories,
                excluded_domains=excluded_domains,
                tool_names=tool_names,
            )
            if allow_tools
            else []
        )

        text_chunks: List[str] = []
        raw_tool_calls: List[Dict[str, Any]] = []
        fallback_active = use_fallback_mode or not hasattr(
            provider, "chat_with_tools_stream"
        ) or not openai_tools
        provider_key = token_calibrator.provider_key(provider)
        est_prompt_tokens = estimate_messages_tokens(messages, provider_key=provider_key) + estimate_json_tokens(
            openai_tools, provider_key=provider_key
        )
        reported_prompt_tokens: Optional[int] = None

        if not fallback_active:
            stream_iter = None
            try:
                opts = AIRequestOptions(
                    temperature=temperature,
                    num_ctx=context_window,
                    think=False,
                    tools=openai_tools,
                )
                async with active_stream_tracker.track():
                    stream_iter = provider.chat_with_tools_stream(
                        messages, openai_tools, options=opts
                    )
                    async for ev in stream_iter:
                        if is_disconnected is not None and await is_disconnected():
                            return
                        if ev.type == "text" and ev.text:
                            text_chunks.append(ev.text)
                            if not buffer_text:
                                yield {"kind": "sse", "event": {"type": "token", "content": ev.text}}
                        elif ev.type == "tool_call" and ev.tool_name:
                            raw_tool_calls.append(
                                {
                                    "id": ev.tool_call_id or f"call_{uuid.uuid4().hex[:12]}",
                                    "name": ev.tool_name,
                                    "arguments": ev.arguments or {},
                                }
                            )
                        elif ev.type == "usage" and ev.prompt_tokens:
                            reported_prompt_tokens = int(ev.prompt_tokens)
            except ToolCallingUnsupportedError:
                fallback_active = True
                text_chunks.clear()
                raw_tool_calls.clear()
            finally:
                if stream_iter is not None and hasattr(stream_iter, "aclose"):
                    try:
                        await stream_iter.aclose()
                    except Exception:
                        pass

            if reported_prompt_tokens is None:
                u = getattr(provider, "last_usage", None)
                if isinstance(u, dict) and u.get("prompt_tokens"):
                    reported_prompt_tokens = int(u["prompt_tokens"])
            if reported_prompt_tokens:
                token_calibrator.record_actual(provider_key, est_prompt_tokens, reported_prompt_tokens)

            # Recover <tool_call> or <ai_commands> tags if a model leaked XML tool syntax into text
            if not fallback_active and not raw_tool_calls and text_chunks:
                combined_native_text = "".join(text_chunks)
                if "<tool_call" in combined_native_text or "<ai_commands" in combined_native_text:
                    recovered_prose, recovered_calls, _ = tool_registry.extract_fallback_commands(
                        combined_native_text
                    )
                    if recovered_calls:
                        text_chunks = [recovered_prose] if recovered_prose else []
                        for item in recovered_calls:
                            raw_tool_calls.append(
                                {
                                    "id": f"call_{uuid.uuid4().hex[:12]}",
                                    "name": item["name"],
                                    "arguments": item["arguments"],
                                }
                            )

        if fallback_active:
            fallback_messages = [dict(m) for m in messages]
            if allow_tools and openai_tools:
                docs = tool_registry.to_fallback_prompt_docs(
                    categories=tool_categories,
                    excluded_domains=excluded_domains,
                    tool_names=tool_names,
                )
                if fallback_messages and fallback_messages[0].get("role") == "system":
                    fallback_messages[0] = {
                        "role": "system",
                        "content": f"{fallback_messages[0]['content']}\n\n{docs}",
                    }
                else:
                    fallback_messages.insert(0, {"role": "system", "content": docs})

            raw_output = ""
            opts = AIRequestOptions(temperature=temperature, num_ctx=context_window, think=False)
            async with active_stream_tracker.track():
                if hasattr(provider, "chat_stream"):
                    stream_iter = provider.chat_stream(fallback_messages, options=opts)
                    try:
                        async for tok in stream_iter:
                            if is_disconnected is not None and await is_disconnected():
                                return
                            raw_output += tok
                    finally:
                        if hasattr(stream_iter, "aclose"):
                            try:
                                await stream_iter.aclose()
                            except Exception:
                                pass
                else:
                    flat_prompt = "\n\n".join(
                        f"{m.get('role', 'user').capitalize()}: {m.get('content', '')}"
                        for m in fallback_messages
                        if m.get("role") != "system"
                    )
                    sys_p = (
                        fallback_messages[0]["content"]
                        if fallback_messages and fallback_messages[0].get("role") == "system"
                        else None
                    )
                    stream_iter = provider.generate_stream(
                        flat_prompt, system_prompt=sys_p, options=opts
                    )
                    try:
                        async for tok in stream_iter:
                            if is_disconnected is not None and await is_disconnected():
                                return
                            raw_output += tok
                    finally:
                        if hasattr(stream_iter, "aclose"):
                            try:
                                await stream_iter.aclose()
                            except Exception:
                                pass

            prose, parsed_calls, parse_error = tool_registry.extract_fallback_commands(
                raw_output
            )
            # Single automatic JSON repair retry if model emitted malformed <ai_commands>
            if parse_error and allow_tools and hasattr(provider, "chat_stream"):
                repair_msgs = fallback_messages + [
                    {"role": "assistant", "content": raw_output},
                    {
                        "role": "user",
                        "content": (
                            "Your <ai_commands> JSON was invalid. "
                            "Output ONLY a valid JSON array inside <ai_commands>[...]</ai_commands>."
                        ),
                    },
                ]
                repaired = ""
                repair_iter = provider.chat_stream(repair_msgs, options=opts)
                try:
                    async for tok in repair_iter:
                        repaired += tok
                finally:
                    if hasattr(repair_iter, "aclose"):
                        try:
                            await repair_iter.aclose()
                        except Exception:
                            pass
                r_prose, r_calls, r_err = tool_registry.extract_fallback_commands(repaired)
                if not r_err and r_calls:
                    parsed_calls = r_calls
                    if r_prose:
                        prose = r_prose

            if prose:
                text_chunks.append(prose)
                if not buffer_text:
                    yield {"kind": "sse", "event": {"type": "token", "content": prose}}

            for item in parsed_calls:
                raw_tool_calls.append(
                    {
                        "id": f"call_{uuid.uuid4().hex[:12]}",
                        "name": item["name"],
                        "arguments": item["arguments"],
                    }
                )

        validated_calls: List[Dict[str, Any]] = []
        for raw_tc in raw_tool_calls:
            fn_name = raw_tc["name"]
            spec = tool_registry.get(fn_name)
            if not spec:
                continue
            try:
                clean_args = tool_registry.validate_call(fn_name, raw_tc["arguments"])
                clean_args = sanitize_tool_arguments(
                    spec.name,
                    clean_args,
                    attached_filenames=attached_filenames,
                    user_prompt=user_prompt,
                )
            except Exception as exc:
                yield {
                    "kind": "sse",
                    "event": {
                        "type": "agent_step",
                        "tool_name": fn_name,
                        "status": "error",
                        "message": f"Invalid arguments for {fn_name}: {exc}",
                    },
                }
                continue

            is_srv = server_tool_executor.is_server_tool(spec.name)
            requires_confirm = (
                False
                if is_srv
                else self._should_require_confirmation(
                    spec.permission_domain,
                    spec.is_read_only,
                    spec.is_destructive,
                    turbo_mode,
                    perms,
                )
            )
            call_payload = {
                "type": "tool_call",
                "call_id": raw_tc["id"],
                "tool_name": spec.name,
                "arguments": clean_args,
                "category": spec.category,
                "permission_domain": spec.permission_domain,
                "is_read_only": spec.is_read_only,
                "is_destructive": spec.is_destructive,
                "requires_confirmation": requires_confirm,
            }
            validated_calls.append({**call_payload, "id": raw_tc["id"], "is_server_tool": is_srv})
            if not is_srv:
                yield {"kind": "sse", "event": call_payload}

        # Append assistant turn to history for potential continuation
        assistant_msg: Dict[str, Any] = {
            "role": "assistant",
            "content": "".join(text_chunks),
        }
        if validated_calls and not fallback_active:
            assistant_msg["tool_calls"] = [
                {
                    "id": vc["id"],
                    "type": "function",
                    "function": {
                        "name": vc["tool_name"],
                        "arguments": vc["arguments"],
                    },
                }
                for vc in validated_calls
            ]

        yield {
            "kind": "turn_summary",
            "assistant_msg": assistant_msg,
            "validated_calls": validated_calls,
            "use_fallback_mode": fallback_active,
            "text": "".join(text_chunks),
        }

    async def _stream_agent_interaction(
        self,
        *,
        session: Optional[AsyncSession],
        req: InteractRequest,
        plan: CapabilityPlan,
        provider: Any,
        candidates: Optional[List[ResolvedCandidate]] = None,
        embed_fn: Optional[Any] = None,
        assembled: Optional[AssembledContext],
        effective_context: str,
        active_doc_path: Optional[str],
        selected_text: str,
        context_window: int = 12288,
        is_disconnected: Optional[Callable[[], Awaitable[bool]]] = None,
    ) -> AsyncGenerator[str, None]:
        turbo_mode, excluded_domains, max_steps = self._compute_permission_flags(
            req.permissions
        )
        perms = req.permissions or {}
        has_attachments = bool(assembled and (assembled.attached_files_block or (assembled.structured and assembled.structured.has_attachments)))
        attached_filenames = list(assembled.attached_filenames) if assembled else []

        structured_ctx = (
            assembled.structured
            if (assembled and assembled.structured is not None)
            else StructuredContextPacket(surrounding_context=effective_context or None)
        )
        if req.chat_reference_messages:
            ref_lines = [
                f"{m.role.capitalize()}: {m.content.strip()[:1200]}"
                for m in req.chat_reference_messages[-10:]
                if m.role != "system" and m.content and m.content.strip()
            ]
            if ref_lines:
                structured_ctx.ai_chat_reference = ref_lines

        # Evaluate 2-stage hybrid + semantic intent packet from structured context & spatial editor state
        intent_packet: IntentPacket = await intent_evaluator.evaluate(
            prompt=req.prompt,
            editor_scope=req.editor_scope,
            has_attachments=has_attachments,
            has_workspace_tree=bool(req.workspace_tree),
            workspace_tree=req.workspace_tree,
            provider=provider,
            embed_fn=embed_fn if embed_fn is not None else getattr(provider, "embed", None),
        )
        yield f"data: {json.dumps({'type': 'intent', 'capability': plan.capability_id, 'emits_proposal': plan.emits_proposal, 'proposal_operation': plan.proposal_operation, 'needs_web_search': plan.needs_web_search, 'tools_used': plan.tools_used, 'action_kind': intent_packet.action_kind, 'target_scope': intent_packet.target_scope, 'confidence': intent_packet.confidence})}\n\n"

        sys_prompt = StructuredPromptBuilder.build_system_prompt(
            intent=intent_packet,
            structured_ctx=structured_ctx,
            active_doc_path=active_doc_path,
            editor_scope=req.editor_scope,
            selected_text=selected_text,
            workspace_tree=req.workspace_tree,
            fallback_context_text=effective_context,
        )

        messages: List[Dict[str, Any]] = [{"role": "system", "content": sys_prompt}]
        non_sys_history: List[Dict[str, Any]] = []
        if req.messages:
            for m in req.messages[-6:]:
                if m.role != "system":
                    non_sys_history.append({"role": m.role, "content": m.content})
        if (
            not non_sys_history
            or non_sys_history[-1]["role"] != "user"
            or non_sys_history[-1]["content"].strip() != req.prompt.strip()
        ):
            non_sys_history.append({"role": "user", "content": req.prompt})

        if has_attachments and assembled:
            non_sys_history = sanitize_chat_history_for_attachments(
                non_sys_history, True
            )
            for idx in range(len(non_sys_history) - 1, -1, -1):
                if non_sys_history[idx]["role"] == "user":
                    non_sys_history[idx] = {
                        "role": "user",
                        "content": format_agent_user_turn(
                            non_sys_history[idx]["content"],
                            structured_ctx,
                            intent_packet,
                            attached_files_block=assembled.attached_files_block,
                            attached_filenames=attached_filenames,
                        ),
                    }
                    break

        messages.extend(non_sys_history)

        has_active_doc = bool(
            req.editor_scope
            and (req.editor_scope.document_path or req.editor_scope.document_blocks)
        )

        # Scope tools stably according to evaluated intent category & permissions (no per-turn tool_names jitter)
        if intent_packet.action_kind == "read_only_qa":
            effective_tool_categories = ["editor_read", "file_read"]
            effective_tool_names: Optional[List[str]] = None
            enforce_write_tool = False
        elif intent_packet.action_kind == "file_manage":
            effective_tool_categories = ["file_read", "file_write", "file_destructive"]
            effective_tool_names = None
            has_permitted_file_mutators = any(
                not spec.is_read_only
                for spec in tool_registry.list_specs(
                    categories=effective_tool_categories,
                    excluded_domains=excluded_domains,
                )
            )
            enforce_write_tool = has_permitted_file_mutators
        elif intent_packet.action_kind == "compound":
            merged_cats = list(
                dict.fromkeys(list(plan.tool_categories) + list(intent_packet.tool_categories))
            )
            effective_tool_categories = merged_cats
            effective_tool_names = None
            enforce_write_tool = (
                has_active_doc
                and "inFileEdits" not in excluded_domains
                and intent_packet.requires_write_tool
            )
        else:
            effective_tool_categories = (
                list(intent_packet.tool_categories)
                if intent_packet.tool_categories
                else list(plan.tool_categories)
            )
            # Keep tool schemas prefix-stable across consecutive edits (preferred_tools stay in TASK INTENT BRIEF)
            effective_tool_names = None
            enforce_write_tool = (
                has_active_doc
                and "inFileEdits" not in excluded_domains
                and intent_packet.requires_write_tool
                and intent_packet.action_kind
                in ("edit_existing", "insert_new", "replace_all", "format_only")
            )

        if session is not None and req.project_id and req.project_id.strip():
            if "memory_read" not in effective_tool_categories:
                effective_tool_categories = [*effective_tool_categories, "memory_read"]

        provider_key = token_calibrator.provider_key(provider)
        tools_for_budget = tool_registry.to_openai_tools(
            categories=effective_tool_categories,
            excluded_domains=excluded_domains,
            tool_names=effective_tool_names,
        )
        total_prompt_tokens = estimate_messages_tokens(
            messages, provider_key=provider_key
        ) + estimate_json_tokens(tools_for_budget, provider_key=provider_key)
        # Compact multi-turn history if total prompt approaches context window
        messages = PromptBudgeter.compact_tool_loop_messages(
            messages,
            max_input_tokens=max(2048, context_window - 1536),
            tool_schema_tokens=estimate_json_tokens(tools_for_budget, provider_key=provider_key),
            provider_key=provider_key,
        )

        if assembled is not None:
            usage_pct = round(min(100.0, (total_prompt_tokens / max(1, context_window)) * 100.0), 1)
            yield f"data: {json.dumps({'type': 'context_manifest', 'sources': [s.to_dict() for s in assembled.sources], 'retrieval_mode': assembled.retrieval_mode, 'total_tokens': assembled.total_tokens, 'prompt_tokens': total_prompt_tokens, 'context_window': context_window, 'usage_percent': usage_pct, 'coverage_percent': assembled.coverage_percent, 'truncated': assembled.truncated, 'file_coverage': assembled.file_coverage})}\n\n"

        candidate_list = candidates or [
            ResolvedCandidate(
                provider=provider,
                config=None,
                model=str(getattr(provider, "model", "") or "default"),
                context_window=context_window,
                quota_status={"status": "available"},
                is_fallback=False,
            )
        ]
        cand_idx = 0
        active_candidate = candidate_list[0]

        turn_summary: Optional[Dict[str, Any]] = None
        for _srv_hop in range(4):
            turn_summary = None
            while True:
                active_candidate = candidate_list[cand_idx]
                provider = active_candidate.provider
                context_window = active_candidate.context_window
                emitted_any = False
                try:
                    async for item in self._run_agent_llm_turn(
                        provider=provider,
                        messages=messages,
                        tool_categories=effective_tool_categories,
                        excluded_domains=excluded_domains,
                        use_fallback_mode=False,
                        turbo_mode=turbo_mode,
                        perms=perms,
                        temperature=plan.temperature,
                        allow_tools=True,
                        buffer_text=enforce_write_tool,
                        tool_names=effective_tool_names,
                        attached_filenames=attached_filenames,
                        user_prompt=req.prompt,
                        context_window=context_window,
                        is_disconnected=is_disconnected,
                    ):
                        if item["kind"] == "sse":
                            emitted_any = True
                            yield f"data: {json.dumps(item['event'])}\n\n"
                        elif item["kind"] == "turn_summary":
                            turn_summary = item
                    break
                except (asyncio.CancelledError, GeneratorExit):
                    return
                except (AIProviderRateLimitError, AIProviderCreditsExhaustedError) as exc:
                    if _srv_hop == 0 and not emitted_any:
                        next_cand = (
                            candidate_list[cand_idx + 1]
                            if cand_idx + 1 < len(candidate_list)
                            else None
                        )
                        switch_evt, exhausted_err = await handle_failover_exception(
                            session,
                            exc=exc,
                            failed_candidate=active_candidate,
                            next_candidate=next_cand,
                        )
                        if switch_evt is not None:
                            yield f"data: {json.dumps(switch_evt)}\n\n"
                            cand_idx += 1
                            continue
                        assert exhausted_err is not None
                        yield f"data: {json.dumps({'type': 'error', 'code': 'all_models_exhausted', 'message': str(exhausted_err), 'next_reset_at': exhausted_err.next_reset_at, 'details': exhausted_err.details})}\n\n"
                        return
                    yield f"data: {json.dumps({'type': 'error', 'message': str(exc)})}\n\n"
                    return
                except Exception as exc:
                    yield f"data: {json.dumps({'type': 'error', 'message': str(exc)})}\n\n"
                    return

            if is_disconnected is not None and await is_disconnected():
                return
            if not turn_summary:
                yield f"data: {json.dumps({'type': 'done'})}\n\n"
                return

            srv_calls = [c for c in turn_summary["validated_calls"] if c.get("is_server_tool")]
            cli_calls = [c for c in turn_summary["validated_calls"] if not c.get("is_server_tool")]
            if not srv_calls:
                break

            messages.append(turn_summary["assistant_msg"])
            obs_lines: List[str] = []
            for sc in srv_calls:
                tool_label = sc["tool_name"]
                status_payload = {"type": "status", "phase": "tool", "message": f"Checking {tool_label}..."}
                yield f"data: {json.dumps(status_payload)}\n\n"
                res_obj = await server_tool_executor.execute(
                    session=session,
                    project_id=req.project_id,
                    tool_name=sc["tool_name"],
                    arguments=sc["arguments"],
                    exclude_conversation_id=req.conversation_id,
                )
                payload_str = json.dumps(res_obj)
                if turn_summary["use_fallback_mode"]:
                    obs_lines.append(f"[{sc['tool_name']} result]: {payload_str[:4000]}")
                else:
                    messages.append(
                        {
                            "role": "tool",
                            "tool_call_id": sc["id"],
                            "name": sc["tool_name"],
                            "content": payload_str[:4000],
                        }
                    )
            if turn_summary["use_fallback_mode"] and obs_lines:
                messages.append({"role": "user", "content": "TOOL OBSERVATIONS:\n" + "\n".join(obs_lines)})

            if cli_calls:
                turn_summary["validated_calls"] = cli_calls
                break

            messages = PromptBudgeter.compact_tool_loop_messages(
                messages,
                max_input_tokens=max(2048, context_window - 1536),
                tool_schema_tokens=estimate_json_tokens(tools_for_budget, provider_key=provider_key),
                provider_key=provider_key,
            )

        # 1-shot corrective retry if the user asked to write/edit/format/manage files but LLM replied only in chat text
        if (
            enforce_write_tool
            and not turn_summary["validated_calls"]
            and (turn_summary.get("text") or "").strip()
        ):
            if intent_packet.action_kind == "file_manage":
                nudge_content = (
                    "You replied in chat text instead of calling a workspace file tool. "
                    "Do NOT edit document text or reply in prose alone — call the exact workspace tool "
                    "(create_file, rename_file, delete_file, move_file, delete_folder, create_folder, open_file) NOW."
                )
            elif "clear_document" in (intent_packet.preferred_tools or []):
                nudge_content = (
                    "You replied in chat text instead of clearing the active document. "
                    "Call clear_document NOW with empty arguments {}."
                )
            else:
                nudge_tools = ", ".join(intent_packet.preferred_tools[:4]) if intent_packet.preferred_tools else "insert_blocks, replace_block, replace_document"
                nudge_content = (
                    f"You replied in chat text instead of updating the active document ({intent_packet.action_kind}). "
                    f"Do NOT reply with prose alone — invoke the appropriate editor tool ({nudge_tools}) NOW "
                    "with clean, properly formatted content (no chat wrappers and no raw filenames in headings)."
                )
            retry_messages = messages + [
                turn_summary["assistant_msg"],
                {
                    "role": "user",
                    "content": nudge_content,
                },
            ]
            retry_summary: Optional[Dict[str, Any]] = None
            try:
                async for item in self._run_agent_llm_turn(
                    provider=provider,
                    messages=retry_messages,
                    tool_categories=effective_tool_categories,
                    excluded_domains=excluded_domains,
                    use_fallback_mode=turn_summary["use_fallback_mode"],
                    turbo_mode=turbo_mode,
                    perms=perms,
                    temperature=0.2,
                    allow_tools=True,
                    buffer_text=True,
                    tool_names=effective_tool_names,
                    attached_filenames=attached_filenames,
                    user_prompt=req.prompt,
                    context_window=context_window,
                    is_disconnected=is_disconnected,
                ):
                    if item["kind"] == "sse":
                        yield f"data: {json.dumps(item['event'])}\n\n"
                    elif item["kind"] == "turn_summary":
                        retry_summary = item
            except (asyncio.CancelledError, GeneratorExit):
                return
            except Exception:
                retry_summary = None

            if retry_summary and retry_summary["validated_calls"]:
                turn_summary = retry_summary
                messages = retry_messages
                retry_text = (retry_summary.get("text") or "").strip()
                if retry_text:
                    yield f"data: {json.dumps({'type': 'token', 'content': retry_text})}\n\n"
                    turn_summary["text"] = retry_text
                elif intent_packet.action_kind != "file_manage":
                    summary_msg = "Applied edits directly to the document."
                    yield f"data: {json.dumps({'type': 'token', 'content': summary_msg})}\n\n"
                    turn_summary["text"] = summary_msg
                else:
                    turn_summary["text"] = ""
            elif turn_summary.get("text"):
                yield f"data: {json.dumps({'type': 'token', 'content': turn_summary['text']})}\n\n"
        elif enforce_write_tool:
            buffered_text = (turn_summary.get("text") or "").strip()
            if buffered_text:
                yield f"data: {json.dumps({'type': 'token', 'content': buffered_text})}\n\n"
            elif turn_summary["validated_calls"] and intent_packet.action_kind != "file_manage":
                summary_msg = "Applied edits directly to the document."
                yield f"data: {json.dumps({'type': 'token', 'content': summary_msg})}\n\n"
                turn_summary["text"] = summary_msg

        messages.append(turn_summary["assistant_msg"])
        validated_calls = turn_summary["validated_calls"]
        has_read_calls = any(c["is_read_only"] for c in validated_calls)

        if has_read_calls and max_steps > 1:
            pending_ids = [c["id"] for c in validated_calls]
            run_sess = agent_session_service.create_session(
                messages=messages,
                tool_categories=effective_tool_categories,
                excluded_domains=excluded_domains,
                project_id=req.project_id,
                conversation_id=req.conversation_id
                or (assembled.conversation_id if assembled else None),
                active_doc_path=active_doc_path,
                original_prompt=req.prompt,
                max_steps=max_steps,
                use_fallback_mode=turn_summary["use_fallback_mode"],
                permissions=perms,
                pending_call_ids=pending_ids,
                attached_filenames=attached_filenames,
                tool_names=effective_tool_names,
                persist_to_chat=req.persist_to_chat,
                context_window=context_window,
                provider_id=getattr(active_candidate.config, "id", None) if active_candidate.config else None,
                model=active_candidate.model,
            )
            quota_evt = await record_usage_and_quota_event(
                session,
                provider=provider,
                provider_config=active_candidate.config,
                model=active_candidate.model,
                surface="interaction_bar",
                fallback_prompt_tokens=total_prompt_tokens,
                fallback_completion_tokens=estimate_token_count(turn_summary.get("text") or ""),
            )
            if quota_evt is not None:
                yield f"data: {json.dumps(quota_evt)}\n\n"
            yield f"data: {json.dumps({'type': 'awaiting_tool_results', 'run_id': run_sess.run_id, 'step': run_sess.step_count, 'max_steps': run_sess.max_steps, 'pending_call_ids': pending_ids})}\n\n"
            yield f"data: {json.dumps({'type': 'done', 'awaiting_continuation': True, 'run_id': run_sess.run_id, 'provider_id': run_sess.provider_id, 'model': run_sess.model})}\n\n"
            return

        # Single-turn agent completion — persist to episodic memory only when persist_to_chat is True
        full_output = turn_summary["text"] or (
            f"Executed {len(validated_calls)} workspace/editor command(s)."
            if validated_calls
            else ""
        )
        resolved_conv_id: Optional[str] = None
        saved_msg_id: Optional[str] = None
        if req.persist_to_chat:
            resolved_conv_id, saved_msg_id = await self._persist_agent_turn(
                session=session,
                project_id=req.project_id,
                conversation_id=req.conversation_id
                or (assembled.conversation_id if assembled else None),
                user_prompt=req.prompt,
                assistant_text=full_output,
                active_doc_path=active_doc_path,
                assembled=assembled,
            )

        quota_evt = await record_usage_and_quota_event(
            session,
            provider=provider,
            provider_config=active_candidate.config,
            model=active_candidate.model,
            surface="interaction_bar",
            fallback_prompt_tokens=total_prompt_tokens,
            fallback_completion_tokens=estimate_token_count(full_output),
        )
        if quota_evt is not None:
            yield f"data: {json.dumps(quota_evt)}\n\n"

        done_event: Dict[str, Any] = {"type": "done"}
        if active_candidate.config is not None:
            done_event["provider_id"] = getattr(active_candidate.config, "id", None)
            done_event["model"] = active_candidate.model
        if resolved_conv_id:
            done_event["conversation_id"] = resolved_conv_id
        if saved_msg_id:
            done_event["message_id"] = saved_msg_id
        yield f"data: {json.dumps(done_event)}\n\n"

    async def continue_agent_interaction(
        self,
        *,
        session: Optional[AsyncSession],
        req: InteractContinueRequest,
        ai_service: AIService,
        is_disconnected: Optional[Callable[[], Awaitable[bool]]] = None,
    ) -> AsyncGenerator[str, None]:
        run_sess = agent_session_service.get_session(req.run_id)
        if not run_sess:
            yield f"data: {json.dumps({'type': 'error', 'message': 'Agent session expired or not found.'})}\n\n"
            return

        if (
            req.project_id
            and req.project_id.strip()
            and run_sess.project_id
            and run_sess.project_id != req.project_id.strip()
        ):
            agent_session_service.delete_session(run_sess.run_id)
            yield f"data: {json.dumps({'type': 'error', 'message': 'Agent session does not belong to the active project.'})}\n\n"
            return

        try:
            provider, pinned_cfg, pinned_model, _ = await resolve_pinned_compat(
                ai_service,
                provider_id=run_sess.provider_id,
                model=run_sess.model,
            )
        except ValueError as exc:
            yield f"data: {json.dumps({'type': 'error', 'message': str(exc)})}\n\n"
            return

        yield f"data: {json.dumps({'type': 'start', 'task_type': 'agent', 'run_id': run_sess.run_id, 'provider_id': getattr(pinned_cfg, 'id', None), 'model': pinned_model})}\n\n"

        # Append tool observations into conversation history
        if run_sess.use_fallback_mode:
            obs_lines = []
            for tr in req.tool_results:
                payload_str = (
                    json.dumps(tr.result)
                    if tr.ok
                    else json.dumps({"error": tr.error or "Failed"})
                )
                obs_lines.append(f"[{tr.tool_name} result]: {payload_str[:6000]}")
            run_sess.messages.append(
                {
                    "role": "user",
                    "content": "TOOL OBSERVATIONS:\n" + "\n".join(obs_lines),
                }
            )
        else:
            for tr in req.tool_results:
                content_str = (
                    json.dumps(tr.result)
                    if tr.ok
                    else json.dumps({"error": tr.error or "Tool execution failed"})
                )
                run_sess.messages.append(
                    {
                        "role": "tool",
                        "tool_call_id": tr.call_id,
                        "name": tr.tool_name,
                        "content": content_str[:8000],
                    }
                )

        run_sess.step_count += 1
        allow_more_tools = run_sess.step_count <= run_sess.max_steps
        turbo_mode = bool(run_sess.permissions.get("turboMode", False))

        if not allow_more_tools:
            run_sess.messages.append(
                {
                    "role": "user",
                    "content": (
                        "Maximum autonomous steps reached. Summarize what you observed and "
                        "completed so far without calling any more tools."
                    ),
                }
            )

        cont_tools = tool_registry.to_openai_tools(
            categories=run_sess.tool_categories,
            excluded_domains=run_sess.excluded_domains,
            tool_names=run_sess.tool_names,
        )
        run_sess.messages = PromptBudgeter.compact_tool_loop_messages(
            run_sess.messages,
            max_input_tokens=max(2048, run_sess.context_window - 1536),
            tool_schema_tokens=estimate_json_tokens(cont_tools),
            provider_key=token_calibrator.provider_key(provider),
        )

        turn_summary: Optional[Dict[str, Any]] = None
        try:
            async for item in self._run_agent_llm_turn(
                provider=provider,
                messages=run_sess.messages,
                tool_categories=run_sess.tool_categories,
                excluded_domains=run_sess.excluded_domains,
                use_fallback_mode=run_sess.use_fallback_mode,
                turbo_mode=turbo_mode,
                perms=run_sess.permissions,
                temperature=0.25,
                allow_tools=allow_more_tools,
                tool_names=run_sess.tool_names,
                attached_filenames=run_sess.attached_filenames,
                user_prompt=run_sess.original_prompt,
                context_window=run_sess.context_window,
                is_disconnected=is_disconnected,
            ):
                if item["kind"] == "sse":
                    yield f"data: {json.dumps(item['event'])}\n\n"
                elif item["kind"] == "turn_summary":
                    turn_summary = item
        except (asyncio.CancelledError, GeneratorExit):
            return
        except Exception as exc:
            agent_session_service.delete_session(run_sess.run_id)
            yield f"data: {json.dumps({'type': 'error', 'message': str(exc)})}\n\n"
            return

        if not turn_summary:
            agent_session_service.delete_session(run_sess.run_id)
            yield f"data: {json.dumps({'type': 'done'})}\n\n"
            return

        run_sess.messages.append(turn_summary["assistant_msg"])
        run_sess.use_fallback_mode = turn_summary["use_fallback_mode"]
        validated_calls = turn_summary["validated_calls"]
        has_read_calls = any(c["is_read_only"] for c in validated_calls)

        if has_read_calls and run_sess.step_count < run_sess.max_steps:
            pending_ids = [c["id"] for c in validated_calls]
            run_sess.pending_call_ids = pending_ids
            agent_session_service.save_session(run_sess)
            quota_evt = await record_usage_and_quota_event(
                session,
                provider=provider,
                provider_config=pinned_cfg,
                model=pinned_model,
                surface="interaction_bar",
                fallback_completion_tokens=estimate_token_count(turn_summary.get("text") or ""),
            )
            if quota_evt is not None:
                yield f"data: {json.dumps(quota_evt)}\n\n"
            yield f"data: {json.dumps({'type': 'awaiting_tool_results', 'run_id': run_sess.run_id, 'step': run_sess.step_count, 'max_steps': run_sess.max_steps, 'pending_call_ids': pending_ids})}\n\n"
            yield f"data: {json.dumps({'type': 'done', 'awaiting_continuation': True, 'run_id': run_sess.run_id, 'provider_id': run_sess.provider_id, 'model': run_sess.model})}\n\n"
            return

        agent_session_service.delete_session(run_sess.run_id)
        full_output = turn_summary["text"] or (
            f"Completed {len(validated_calls)} workspace/editor command(s)."
            if validated_calls
            else ""
        )
        resolved_conv_id: Optional[str] = None
        saved_msg_id: Optional[str] = None
        if run_sess.persist_to_chat:
            resolved_conv_id, saved_msg_id = await self._persist_agent_turn(
                session=session,
                project_id=run_sess.project_id,
                conversation_id=run_sess.conversation_id,
                user_prompt=run_sess.original_prompt,
                assistant_text=full_output,
                active_doc_path=run_sess.active_doc_path,
                assembled=None,
            )

        quota_evt = await record_usage_and_quota_event(
            session,
            provider=provider,
            provider_config=pinned_cfg,
            model=pinned_model,
            surface="interaction_bar",
            fallback_completion_tokens=estimate_token_count(full_output),
        )
        if quota_evt is not None:
            yield f"data: {json.dumps(quota_evt)}\n\n"

        done_event: Dict[str, Any] = {
            "type": "done",
            "provider_id": getattr(pinned_cfg, "id", None) if pinned_cfg else run_sess.provider_id,
            "model": pinned_model,
        }
        if resolved_conv_id:
            done_event["conversation_id"] = resolved_conv_id
        if saved_msg_id:
            done_event["message_id"] = saved_msg_id
        yield f"data: {json.dumps(done_event)}\n\n"

    async def _persist_agent_turn(
        self,
        *,
        session: Optional[AsyncSession],
        project_id: Optional[str],
        conversation_id: Optional[str],
        user_prompt: str,
        assistant_text: str,
        active_doc_path: Optional[str],
        assembled: Optional[AssembledContext],
    ) -> Tuple[Optional[str], Optional[str]]:
        resolved_conv_id = conversation_id
        saved_msg_id: Optional[str] = None
        if session is not None and (
            (project_id and project_id.strip())
            or (resolved_conv_id and resolved_conv_id.strip())
        ):
            try:
                conv = await conversation_service.get_or_create_conversation(
                    session=session,
                    conversation_id=resolved_conv_id,
                    project_id=project_id,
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
                    project_id=project_id,
                    role="user",
                    content=user_prompt,
                    task_type="agent",
                    active_document_path=active_doc_path,
                )
                asst_msg = await conversation_service.append_message(
                    session=session,
                    conversation_id=conv.id,
                    project_id=project_id,
                    role="assistant",
                    content=assistant_text,
                    task_type="agent",
                    active_document_path=active_doc_path,
                    context_receipt=receipt_dict,
                )
                saved_msg_id = asst_msg.id
                await session.commit()
            except Exception:
                pass
        return resolved_conv_id, saved_msg_id


orchestrator_service = OrchestratorService()
