"""Conversation engine.

INT001 Universal AI Chat Interface, INT002 Multi-turn Conversation Engine, INT003 Context-Aware Conversations,
INT016 AI Response Streaming, INT017 AI Response Regeneration, INT019 AI Clarification Engine, INT020 AI Follow-up Question Generation,
INT027 Multilingual Response Generation, INT028 Structured Response Generation, INT029 Conversational Personalization,
INT030 Conversation Safety Filtering (integration).

Never fabricates an answer: if no model can serve the request the call fails with `no_model_available`.
"""
from __future__ import annotations
import re
import time
from dataclasses import dataclass, field
from typing import Iterator

from ..core.security import Principal
from ..core.util import estimate_tokens, jdumps
from ..errors import FeatureDisabled, NoModelAvailable, NotFound, ValidationError
from ..models.base import ChatMessage
from ..models.normalize import extract_json, normalize_text, validate_response
from ..models.streaming import StreamHandle, StreamResult
from .context import ContextManager
from .intent import (EntityRecognizer, LANG_NAMES, classify_query, detect_ambiguity, detect_language, recognize_intent)
from .memory import ConversationSummarizer, MemoryService
from .personas import PERSONAS, build_system_prompt
from .safety import SafetyFilter
from .store import ConversationStore

TRIVIAL_INTENTS = {"greeting", "farewell", "thanks", "smalltalk"}


@dataclass
class TurnOptions:
    persona: str = "general"
    use_knowledge: bool | None = None          # None = automatic
    document_ids: list[str] = field(default_factory=list)
    temperature: float = 0.3
    max_tokens: int = 900
    prefer_model: str | None = None
    follow_ups: bool = False
    verify_citations: bool = True
    images: list[str] = field(default_factory=list)
    top_k: int = 5
    session_id: str | None = None
    language: str | None = None                # override detected language
    idempotency_key: str | None = None


@dataclass
class TurnPlan:
    conv: dict
    user_msg: dict
    messages: list[ChatMessage]
    analysis: dict
    rag: object | None
    system_prompt: str
    policy_block: str | None = None
    classification: str = "internal"


class ChatEngine:
    def __init__(self, app, store: ConversationStore, memory: MemoryService, safety: SafetyFilter, entities: EntityRecognizer, summarizer: ConversationSummarizer | None = None):
        self.app, self.store, self.memory, self.safety, self.entities, self.summarizer = app, store, memory, safety, entities, summarizer
        self.ctx = ContextManager()

    # ---------- analysis (INT021-INT026)
    def analyse(self, p: Principal, text: str, *, has_history: bool, has_document: bool = False) -> dict:
        lang = detect_language(text)
        intent = recognize_intent(text)
        ents = self.entities.extract(text)
        qc = classify_query(text, intent, has_document)
        amb = detect_ambiguity(text, has_history=has_history, entities=ents, intent=intent, has_document=has_document,
                               programmes_known=len(self.entities.gazetteer.get("programme", [])))
        return {"language": {"code": lang.code, "name": lang.name, "confidence": lang.confidence}, "intent": {"name": intent.intent, "confidence": intent.confidence,
                "alternatives": intent.alternatives}, "entities": [{"type": e.type, "text": e.text, "value": e.value} for e in ents],
                "query": {"form": qc.form, "source": qc.source, "complexity": qc.complexity, "needs_grounding": qc.needs_grounding, "time_sensitive": qc.time_sensitive},
                "ambiguity": {"ambiguous": amb.ambiguous, "severity": amb.severity, "reasons": amb.reasons, "clarifying_questions": amb.clarifying_questions}, "_intent": intent, "_qc": qc, "_amb": amb}

    def _tenant(self, p: Principal) -> str:
        return p.tenant_id

    def _prefs(self, p: Principal) -> dict:
        try:
            return self.app.users.get(p.user_id)["preferences"]
        except NotFound:
            return {}

    # ---------- shared preparation
    def prepare(self, p: Principal, message: str, conversation_id: str | None, opts: TurnOptions, *, regenerate_from: str | None = None) -> TurnPlan:
        self.app.features.require("chat.basic", p.tenant_id, p.user_id)
        if not message or not message.strip():
            raise ValidationError("message must not be empty")
        if len(message) > 20000:
            raise ValidationError("message too long (max 20,000 characters)")
        if opts.persona not in PERSONAS:
            raise ValidationError(f"unknown persona '{opts.persona}'", detail={"personas": sorted(PERSONAS)})
        conv = self.store.get(p, conversation_id, "write") if conversation_id else self.store.create(p, persona=opts.persona, session_id=opts.session_id)
        history = self.store.messages(p, conv["id"])
        if regenerate_from:
            history = [m for m in history if m["seq"] < int(regenerate_from)]
        analysis = self.analyse(p, message, has_history=bool(history), has_document=bool(opts.document_ids))
        verdict = self.safety.check_input(message)
        stored_text = self.safety.redact_pii(message)[0] if self.app.config.get("chat.redact_pii_in_history", p.tenant_id, False) else message
        user_msg = None if regenerate_from else self.store.append(p, conv["id"], "user", stored_text, meta={"intent": analysis["intent"]["name"], "language": analysis["language"]["code"],
                                                                                                         "safety": verdict.categories})
        if verdict.action == "block":
            return TurnPlan(conv, user_msg or {}, [], analysis, None, "", policy_block=verdict.policy_message)
        if not regenerate_from:
            try:
                self.memory.capture_from_message(p, message, conv["id"])
            except Exception:
                pass
        lang_code = opts.language or analysis["language"]["code"]
        lang_name = LANG_NAMES.get(lang_code, lang_code)
        if (conv.get("language") or "") != lang_code and analysis["language"]["confidence"] >= 0.3:
            self.app.db.execute("UPDATE conversations SET language=? WHERE id=?", [lang_code, conv["id"]])
        # retrieval (KNO020) - knowledge first for institutional questions, opportunistic for the rest
        rag, source_block, top_class = None, None, "internal"
        qc = analysis["_qc"]
        want_rag = opts.use_knowledge if opts.use_knowledge is not None else (analysis["intent"]["name"] not in TRIVIAL_INTENTS)
        if want_rag and self.app.features.is_enabled("chat.rag", p.tenant_id, p.user_id) and getattr(self.app, "knowledge", None):
            try:
                filters = None
                if opts.document_ids:
                    filters = {**self.app.knowledge.repo.retrieval_filters(p), "document_ids": opts.document_ids}
                rag = self.app.knowledge.rag.build_context(p, message, top_k=opts.top_k, filters=filters,
                                                           min_score=0.0 if opts.document_ids else None)
                if rag.passages:
                    source_block = rag.context_text
                    top_class = max((x.hit.classification for x in rag.passages), key=["public", "internal", "confidential", "restricted"].index)
                elif qc.needs_grounding:
                    source_block = "Institutional sources: (none found for this question)"
            except Exception as exc:
                self.app.exceptions.capture(exc, {"where": "chat.retrieval"})
                rag = None
        guidance = list(verdict.guidance)
        amb = analysis["_amb"]
        if amb.ambiguous and amb.clarifying_questions and not (rag and rag.grounded):
            guidance.append("The request is ambiguous. Ask exactly ONE short clarifying question instead of answering. Suggested question: " + amb.clarifying_questions[0])
        mem = self.memory.render_for_prompt(p, message)
        system = build_system_prompt(p, persona=opts.persona if not conversation_id else conv["persona"] if conv["persona"] != "general" else opts.persona, prefs=self._prefs(p),
                                     language_name=lang_name, memory_blocks=mem, summary=conv.get("summary"), guidance=guidance)
        budget = int(self.app.config.get("chat.context_budget", p.tenant_id, 3500))
        built = self.ctx.build(system_prompt=system, history=history, query=message, budget_tokens=budget, source_block=source_block, images=opts.images)
        analysis["context"] = {"history_included": built.included_history, "history_dropped": built.dropped_history, "tokens": built.tokens}
        return TurnPlan(conv, user_msg or {}, built.messages, analysis, rag, system, classification=top_class)

    def _public_analysis(self, a: dict) -> dict:
        return {k: v for k, v in a.items() if not k.startswith("_")}

    def _policy_reply(self, p: Principal, plan: TurnPlan) -> dict:
        m = self.store.append(p, plan.conv["id"], "assistant", plan.policy_block, meta={"policy_notice": True})
        return {"conversation_id": plan.conv["id"], "message": m, "answer": plan.policy_block, "blocked": True, "analysis": self._public_analysis(plan.analysis)}

    # ---------- INT002 one full turn
    def turn(self, p: Principal, message: str, conversation_id: str | None = None, opts: TurnOptions | None = None, *, _regen_from: str | None = None,
             _exclude_models: set | None = None) -> dict:
        opts = opts or TurnOptions()
        plan = self.prepare(p, message, conversation_id, opts, regenerate_from=_regen_from)
        if plan.policy_block:
            return self._policy_reply(p, plan)
        extra = {}
        res = self.app.models.chat(p, plan.messages, task="chat", classification=plan.classification, prefer_model=opts.prefer_model, temperature=opts.temperature,
                                   max_tokens=opts.max_tokens, capabilities=["vision"] if opts.images else None)
        text = res.text
        out_check = self.safety.check_output(text)
        if out_check.action == "block":
            text = out_check.policy_message
        verification = None
        if plan.rag is not None and plan.rag.passages and opts.verify_citations and out_check.action != "block":
            report = self.app.knowledge.citations.verify(text, plan.rag.passages)
            if report["invalid_markers"]:
                text = self.app.knowledge.citations.strip_invalid_markers(text, {x.marker for x in plan.rag.passages})
            verification = {"ok": report["ok"], "support_rate": report["support_rate"], "invalid_markers": report["invalid_markers"],
                            "uncited_factual_claims": report["uncited_factual_claims"], "unsupported": [vars(c) for c in report["citations"] if not c.verified]}
        else:
            report = None
        cited = set()
        if plan.rag is not None:
            cited = set(self.app.knowledge.citations.markers_in(text))
        sources = [s for s in (plan.rag.source_list() if plan.rag else []) if s["marker"] in cited]
        meta = {"citations": sources, "intent": plan.analysis["intent"]["name"], "routing": {k: v for k, v in res.routing.items() if k in ("strategy", "complexity", "fallbacks")},
                "retrieval": {"grounded": plan.rag.grounded, "confidence": plan.rag.confidence, "passages": len(plan.rag.passages)} if plan.rag else None,
                "verification": verification, "validation": res.validation, "context": plan.analysis.get("context"), "cost": res.cost}
        msg = self.store.append(p, plan.conv["id"], "assistant", text, model=res.model, provider=res.provider, tokens_in=res.tokens_in, tokens_out=res.tokens_out, meta=meta)
        if report is not None:
            self.app.knowledge.citations.persist(p.tenant_id, msg["id"], report)
        follow = self.follow_up_questions(p, message, text, plan.analysis["language"]["name"]) if opts.follow_ups else []
        self._after_turn(p, plan.conv["id"])
        self.app.events.publish("chat.turn.completed", {"conversation_id": plan.conv["id"], "message_id": msg["id"], "model": res.model, "tokens": res.tokens_in + res.tokens_out}, tenant_id=p.tenant_id)
        return {"conversation_id": plan.conv["id"], "message": msg, "answer": text, "sources": sources, "follow_ups": follow, "model": res.model, "usage": {"in": res.tokens_in, "out": res.tokens_out},
                "analysis": self._public_analysis(plan.analysis), "verification": verification, "grounded": plan.rag.grounded if plan.rag else None, "blocked": False}

    # ---------- INT016 streaming
    def stream_turn(self, p: Principal, message: str, conversation_id: str | None = None, opts: TurnOptions | None = None,
                    handle: StreamHandle | None = None) -> Iterator[dict]:
        opts = opts or TurnOptions()
        self.app.features.require("chat.streaming", p.tenant_id, p.user_id)
        plan = self.prepare(p, message, conversation_id, opts)
        base = {"conversation_id": plan.conv["id"], "user_message_id": plan.user_msg.get("id")}
        if plan.policy_block:
            r = self._policy_reply(p, plan)
            yield {"type": "meta", **base, "analysis": r["analysis"]}
            yield {"type": "delta", "text": plan.policy_block}
            yield {"type": "done", "message_id": r["message"]["id"], "blocked": True}
            return
        result = StreamResult()
        events, meta = self.app.models.stream(p, plan.messages, handle=handle, classification=plan.classification, prefer_model=opts.prefer_model,
                                              temperature=opts.temperature, max_tokens=opts.max_tokens, result=result)
        yield {"type": "meta", **base, "model": meta["model"], "analysis": self._public_analysis(plan.analysis), "grounded": plan.rag.grounded if plan.rag else None}
        if plan.rag and plan.rag.passages:
            yield {"type": "sources", "sources": plan.rag.source_list()}
        buf = []
        error = None
        for ev in events:
            if ev["type"] == "delta":
                buf.append(ev["text"])
                yield ev
            elif ev["type"] == "error":
                error = ev["message"]
                yield ev
        text = normalize_text("".join(buf))[0]
        out_check = self.safety.check_output(text)
        if out_check.action == "block":
            text = out_check.policy_message
            yield {"type": "replace", "text": text}
        verification, report = None, None
        if plan.rag and plan.rag.passages and text and opts.verify_citations and not error:
            report = self.app.knowledge.citations.verify(text, plan.rag.passages)
            if report["invalid_markers"]:
                text = self.app.knowledge.citations.strip_invalid_markers(text, {x.marker for x in plan.rag.passages})
                yield {"type": "replace", "text": text}
            verification = {"ok": report["ok"], "support_rate": report["support_rate"], "invalid_markers": report["invalid_markers"], "uncited_factual_claims": report["uncited_factual_claims"]}
            yield {"type": "verification", **verification}
        if not text.strip():
            yield {"type": "done", "message_id": None, "error": error or "empty response", "finish_reason": result.finish_reason}
            return
        cited = set(self.app.knowledge.citations.markers_in(text)) if plan.rag else set()
        sources = [s for s in (plan.rag.source_list() if plan.rag else []) if s["marker"] in cited]
        msg = self.store.append(p, plan.conv["id"], "assistant", text, model=meta["model"], provider=meta["provider"], tokens_in=result.usage.tokens_in, tokens_out=result.usage.tokens_out,
                                meta={"citations": sources, "partial": bool(error or result.cancelled), "verification": verification, "intent": plan.analysis["intent"]["name"],
                                      "finish_reason": result.finish_reason, "ttft_ms": result.ttft_ms})
        if report is not None:
            self.app.knowledge.citations.persist(p.tenant_id, msg["id"], report)
        self._after_turn(p, plan.conv["id"])
        yield {"type": "done", "message_id": msg["id"], "finish_reason": result.finish_reason, "tokens_in": result.usage.tokens_in, "tokens_out": result.usage.tokens_out,
               "ttft_ms": result.ttft_ms, "cancelled": result.cancelled, "partial": bool(error or result.cancelled), "citations": sources}

    # ---------- INT017 regeneration
    def regenerate(self, p: Principal, conversation_id: str, *, opts: TurnOptions | None = None, different_model: bool = False) -> dict:
        opts = opts or TurnOptions()
        last = self.store.last_message(p, conversation_id, "assistant")
        if not last:
            raise ValidationError("nothing to regenerate")
        msgs = self.store.messages(p, conversation_id)
        prior_user = next((m for m in reversed(msgs) if m["role"] == "user" and m["seq"] < last["seq"]), None)
        if not prior_user:
            raise ValidationError("no user message precedes the last answer")
        self.store.supersede(p, last["id"])
        if different_model and last.get("model"):
            alt = [m for m in self.app.model_registry.list_models(p.tenant_id, task="chat", enabled_only=True) if m["model_name"] != last["model"]]
            if alt:
                opts.prefer_model = alt[0]["id"]
        opts.temperature = max(opts.temperature, 0.5)
        # re-run the turn against history that ends just before the old answer; the user message is already stored
        plan = self.prepare(p, prior_user["content"], conversation_id, opts, regenerate_from=str(prior_user["seq"]))
        if plan.policy_block:
            return self._policy_reply(p, plan)
        res = self.app.models.chat(p, plan.messages, task="chat", classification=plan.classification, prefer_model=opts.prefer_model, temperature=opts.temperature, max_tokens=opts.max_tokens)
        text = res.text
        cited = set(self.app.knowledge.citations.markers_in(text)) if plan.rag else set()
        sources = [s for s in (plan.rag.source_list() if plan.rag else []) if s["marker"] in cited]
        msg = self.store.append(p, conversation_id, "assistant", text, model=res.model, provider=res.provider, tokens_in=res.tokens_in, tokens_out=res.tokens_out,
                                meta={"regenerated_from": last["id"], "citations": sources})
        return {"conversation_id": conversation_id, "message": msg, "answer": text, "model": res.model, "replaced": last["id"], "sources": sources}

    # ---------- INT020 follow-ups
    def follow_up_questions(self, p: Principal, question: str, answer: str, language: str = "English", n: int = 3) -> list[str]:
        try:
            r = self.app.models.chat(p, [ChatMessage("system", f"Suggest {n} short follow-up questions the user might ask next. Write them in {language}. "
                                                              'Return JSON: {"questions": ["...", "..."]}. Each under 90 characters.'),
                                         ChatMessage("user", f"User question: {question[:600]}\n\nAssistant answer: {answer[:1200]}")],
                                     json_mode=True, max_tokens=200, temperature=0.5, enforce_limits=False, max_attempts=1)
            qs = extract_json(r.text).get("questions", [])
            return [q.strip() for q in qs if isinstance(q, str) and 5 < len(q.strip()) <= 140][:n]
        except Exception:
            return []

    # ---------- INT028 structured output
    def structured(self, p: Principal, instruction: str, schema: dict, *, context: str = "", classification: str = "internal", repair: bool = True) -> dict:
        """Model output constrained to a JSON schema; validated, with one repair attempt. Raises ValidationError if still invalid."""
        sys = ("Return ONLY a JSON value that satisfies this JSON Schema, with no commentary:\n" + jdumps(schema))
        msgs = [ChatMessage("system", sys), ChatMessage("user", (context + "\n\n" if context else "") + instruction)]
        res = self.app.models.chat(p, msgs, classification=classification, json_schema=schema, temperature=0.0, max_tokens=1200, require_valid=False)
        rep = validate_response(res.text, json_schema=schema, expect_json=True)
        if not rep.ok and repair:
            msgs += [ChatMessage("assistant", res.text), ChatMessage("user", "That did not satisfy the schema: " + "; ".join(rep.issues[:5]) + ". Return corrected JSON only.")]
            res = self.app.models.chat(p, msgs, classification=classification, json_schema=schema, temperature=0.0, max_tokens=1200, require_valid=False)
            rep = validate_response(res.text, json_schema=schema, expect_json=True)
        if not rep.ok:
            raise ValidationError("model could not produce schema-valid output", detail={"issues": rep.issues})
        return {"data": rep.parsed, "model": res.model, "usage": {"in": res.tokens_in, "out": res.tokens_out}}

    # ---------- INT027 multilingual helpers
    def ensure_language(self, p: Principal, text: str, target_code: str) -> dict:
        """If `text` is not in the target language, have the model translate it (keeps citations markers and numbers intact)."""
        if target_code not in LANG_NAMES:
            raise ValidationError("unsupported target language")
        cur = detect_language(text)
        if cur.code == target_code and cur.confidence >= 0.3:
            return {"text": text, "translated": False, "detected": cur.code}
        r = self.app.models.chat(p, [ChatMessage("system", f"Translate the user's text into {LANG_NAMES[target_code]}. Keep numbers, names and bracketed markers like [1] unchanged. Output only the translation."),
                                      ChatMessage("user", text)], temperature=0.0, max_tokens=min(2000, estimate_tokens(text) * 3 + 50))
        return {"text": r.text, "translated": True, "detected": cur.code, "model": r.model}

    # ---------- post-turn housekeeping (INT008)
    def _after_turn(self, p: Principal, conversation_id: str) -> None:
        if not self.summarizer or not self.app.features.is_enabled("chat.summaries", p.tenant_id, p.user_id):
            return
        try:
            c = self.store.get(p, conversation_id)
            msgs = self.store.messages(p, conversation_id)
            if self.summarizer.needs_summary(c, msgs):
                self.app.jobs.submit("chat.summarize", {"user_id": p.user_id, "conversation_id": conversation_id}, queue="default", tenant_id=p.tenant_id)
        except Exception as exc:
            self.app.exceptions.capture(exc, {"where": "chat.after_turn"})
