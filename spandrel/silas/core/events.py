"""SIL014 AI Event Processing Engine - durable pub/sub with wildcard topics, isolation of failing handlers and replay."""
from __future__ import annotations
import fnmatch, logging, threading
from typing import Callable
from .db import Database, now
from .util import jdumps, jloads

log = logging.getLogger("silas.events")


class EventBus:
    def __init__(self, db: Database):
        self.db = db
        self._subs: list[tuple[str, str, Callable]] = []
        self._lock = threading.RLock()
        self.handler_errors: list[dict] = []

    def subscribe(self, pattern: str, handler: Callable[[dict], None], name: str = "") -> None:
        with self._lock:
            self._subs.append((pattern, name or getattr(handler, "__name__", "handler"), handler))

    def unsubscribe(self, name: str) -> int:
        with self._lock:
            before = len(self._subs)
            self._subs = [s for s in self._subs if s[1] != name]
            return before - len(self._subs)

    def publish(self, topic: str, payload: dict | None = None, *, tenant_id: str | None = None, dispatch: bool = True) -> int:
        eid = self.db.insert("events", {"tenant_id": tenant_id, "topic": topic, "payload": jdumps(payload or {}), "status": "pending", "created_at": now()})
        if dispatch:
            self._dispatch(eid, topic, payload or {}, tenant_id)
        return eid

    def _dispatch(self, eid: int, topic: str, payload: dict, tenant_id) -> int:
        with self._lock:
            subs = [s for s in self._subs if fnmatch.fnmatch(topic, s[0])]
        failed = 0
        for pattern, name, fn in subs:
            try:
                fn({"id": eid, "topic": topic, "payload": payload, "tenant_id": tenant_id})
            except Exception as exc:  # one bad subscriber must not block others
                failed += 1
                self.handler_errors.append({"event": eid, "handler": name, "error": repr(exc)})
                log.exception("event handler %s failed on %s", name, topic)
        self.db.execute("UPDATE events SET status=?,processed_at=? WHERE id=?", ["failed" if failed else "processed", now(), eid])
        return len(subs) - failed

    def replay(self, *, status: str = "failed", limit: int = 100) -> int:
        n = 0
        for e in self.db.query("SELECT * FROM events WHERE status=? ORDER BY id LIMIT ?", [status, limit]):
            n += self._dispatch(e["id"], e["topic"], jloads(e["payload"], {}), e["tenant_id"])
        return n

    def recent(self, topic: str | None = None, limit: int = 50) -> list[dict]:
        rows = self.db.query("SELECT * FROM events " + ("WHERE topic LIKE ? " if topic else "") + "ORDER BY id DESC LIMIT ?",
                             ([topic.replace("*", "%")] if topic else []) + [limit])
        for r in rows:
            r["payload"] = jloads(r["payload"], {})
        return rows
