"""Wires the chat subsystem into a SilasApp."""
from __future__ import annotations
from types import SimpleNamespace
from ..models.base import ChatMessage
from .engine import ChatEngine
from .intent import EntityRecognizer
from .memory import ConversationSummarizer, MemoryService, SessionMemory
from .safety import SafetyFilter
from .store import ConversationStore


def install_chat(app) -> None:
    store = ConversationStore(app.db, app.events, app.audit)
    memory = MemoryService(app.db, app.audit)
    session_memory = SessionMemory(app.sessions)
    safety = SafetyFilter(crisis_contact=str(app.config.get("chat.crisis_contact", app.settings.default_tenant, "") or ""))
    entities = EntityRecognizer(reg_number_pattern=app.config.get("chat.reg_number_pattern", app.settings.default_tenant))
    state = {"principal": None}

    def summarize_fn(prompt: str, principal=None) -> str:
        p = principal or state["principal"]
        return app.models.chat(p, [ChatMessage("user", prompt)], max_tokens=350, temperature=0.1, enforce_limits=False).text

    summarizer = ConversationSummarizer(app.db, store, lambda prompt: summarize_fn(prompt))
    engine = ChatEngine(app, store, memory, safety, entities, summarizer)

    def job_summarize(job):
        p = app.users.principal(job["payload"]["user_id"])
        state["principal"] = p
        r = summarizer.summarize(p, job["payload"]["conversation_id"])
        return {"summarized": bool(r and not r.get("unchanged"))}

    def job_refresh_gazetteer(job):
        names = {"programme": [], "department": []}
        for r in app.db.query("SELECT title FROM documents WHERE doc_type IN ('syllabus','handbook') AND approval_state='approved'"):
            t = r["title"].strip()
            if 4 < len(t) < 80:
                names["programme"].append(t)
        for k, v in names.items():
            entities.set_gazetteer(k, v)
        return {k: len(v) for k, v in names.items()}

    app.jobs.register("chat.summarize", job_summarize)
    app.jobs.register("chat.refresh_gazetteer", job_refresh_gazetteer)
    app.scheduler.schedule("chat.refresh_gazetteer", "chat.refresh_gazetteer", 6 * 3600, start_in=120)
    for f in ("chat.summaries",):
        app.features.defaults.setdefault(f, True)
    app.chat = SimpleNamespace(store=store, memory=memory, session_memory=session_memory, safety=safety, entities=entities, engine=engine, summarizer=summarizer)
    app.health.register("chat", lambda: {"status": "healthy", "active_conversations": app.db.scalar("SELECT COUNT(*) FROM conversations WHERE status='active'", default=0)})
