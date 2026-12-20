"""OPS011 Centralized Logging.

Python's logging is the one place every module already writes to.  ``CentralLog`` attaches a handler that keeps records in a bounded in-memory buffer (so logging never waits on the database and
never logs about itself), a flush writes them to ``ops_logs`` in batches, and every record carries the request id of the HTTP request that caused it, so one id finds the whole story - log lines here,
audit entries and exceptions elsewhere.  Secrets are removed before a line is stored.  The log can be searched, tailed, summarised, exported as JSON lines, and its per-logger levels changed at runtime
without a restart; old lines are pruned by age and by count.
"""
from __future__ import annotations

import contextvars
import json
import logging
import re
import threading
import time
from collections import Counter, deque

from ..errors import ValidationError

request_id_var: contextvars.ContextVar[str] = contextvars.ContextVar("silas_request_id", default="")
LEVELS = {"DEBUG": 10, "INFO": 20, "WARNING": 30, "ERROR": 40, "CRITICAL": 50}
SECRET_PATTERNS = (
    (re.compile(r"(?i)\bBearer\s+[A-Za-z0-9._~+/=-]{8,}"), "Bearer [REDACTED]"),
    (re.compile(r"(?i)\b(password|passwd|secret|token|api[_-]?key|authorization)\b(\s*[=:]\s*)(\"[^\"]*\"|'[^']*'|[^\s,;&]+)"), r"\1\2[REDACTED]"),
    (re.compile(r"\bsk-[A-Za-z0-9]{12,}"), "[REDACTED_KEY]"),
    (re.compile(r"\beyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}"), "[REDACTED_JWT]"),
)


def scrub(text: str) -> str:
    for rx, repl in SECRET_PATTERNS:
        text = rx.sub(repl, text)
    return text


class _BufferHandler(logging.Handler):
    def __init__(self, central: "CentralLog"):
        super().__init__(level=logging.DEBUG)
        self.central = central

    def emit(self, record: logging.LogRecord) -> None:
        if getattr(self.central._busy, "on", False):
            return
        try:
            msg = scrub(record.getMessage())
            if record.exc_info and record.exc_info[1] is not None:
                msg += f" | {type(record.exc_info[1]).__name__}: {scrub(str(record.exc_info[1]))[:300]}"
            fields = getattr(record, "fields", None)
            self.central._push({"ts": record.created, "level": record.levelname, "logger": record.name, "message": msg[:2000], "request_id": request_id_var.get() or None,
                                "fields": json.dumps(fields, default=str)[:1000] if fields else None})
        except Exception:  # noqa: BLE001 - logging must never raise into the caller
            self.handleError(record)


class JsonFormatter(logging.Formatter):
    """One JSON object per line for stdout, ready for any log shipper."""

    def format(self, record: logging.LogRecord) -> str:
        out = {"ts": round(record.created, 3), "level": record.levelname, "logger": record.name, "message": scrub(record.getMessage())}
        rid = request_id_var.get()
        if rid:
            out["request_id"] = rid
        if getattr(record, "fields", None):
            out["fields"] = record.fields
        if record.exc_info and record.exc_info[1] is not None:
            out["error"] = f"{type(record.exc_info[1]).__name__}: {scrub(str(record.exc_info[1]))[:300]}"
        return json.dumps(out, default=str)


class CentralLog:
    """OPS011."""

    def __init__(self, app, node_id: str, *, buffer_size: int = 5000):
        self.app, self.db, self.node = app, app.db, node_id
        self._buf: deque = deque(maxlen=buffer_size)
        self._lock = threading.Lock()
        self._busy = threading.local()
        self.dropped = 0
        self.handler = _BufferHandler(self)
        self._installed = False
        self.written = 0

    # ------------------------------------------------------------------ capture
    def install(self, logger_name: str = "silas", level: str = "INFO") -> None:
        lg = logging.getLogger(logger_name)
        lg.setLevel(LEVELS.get(level.upper(), 20))
        if self.handler not in lg.handlers:
            lg.addHandler(self.handler)
        self._installed = True

    def uninstall(self, logger_name: str = "silas") -> None:
        logging.getLogger(logger_name).removeHandler(self.handler)
        self._installed = False

    def _push(self, rec: dict) -> None:
        with self._lock:
            if len(self._buf) == self._buf.maxlen:
                self.dropped += 1
            self._buf.append(rec)
            full = len(self._buf) >= 200
        if full:
            self.flush()

    def flush(self) -> int:
        with self._lock:
            batch = list(self._buf)
            self._buf.clear()
        if not batch:
            return 0
        self._busy.on = True
        try:
            for r in batch:
                self.db.insert("ops_logs", {**r, "node": self.node})
            self.written += len(batch)
        finally:
            self._busy.on = False
        return len(batch)

    def log(self, level: str, message: str, **fields) -> None:
        logging.getLogger("silas.ops").log(LEVELS.get(level.upper(), 20), message, extra={"fields": fields or None})

    # ------------------------------------------------------------------ reading
    def search(self, *, q: str | None = None, min_level: str = "INFO", logger: str | None = None, request_id: str | None = None, since: float | None = None, until: float | None = None,
               before_id: int | None = None, limit: int = 100) -> dict:
        if min_level.upper() not in LEVELS:
            raise ValidationError(f"level must be one of {list(LEVELS)}")
        self.flush()
        names = [lv for lv, n in LEVELS.items() if n >= LEVELS[min_level.upper()]]
        where, args = ["level IN (" + ",".join("?" for _ in names) + ")"], list(names)
        if q:
            where.append("message LIKE ?")
            args.append(f"%{q}%")
        if logger:
            where.append("logger LIKE ?")
            args.append(logger + "%")
        if request_id:
            where.append("request_id=?")
            args.append(request_id)
        if since:
            where.append("ts>=?")
            args.append(since)
        if until:
            where.append("ts<?")
            args.append(until)
        if before_id:
            where.append("id<?")
            args.append(before_id)
        limit = max(1, min(int(limit), 500))
        rows = self.db.query(f"SELECT id, ts, level, logger, message, request_id, node, fields FROM ops_logs WHERE {' AND '.join(where)} ORDER BY id DESC LIMIT ?", args + [limit + 1])
        more = len(rows) > limit
        rows = rows[:limit]
        for r in rows:
            r["fields"] = json.loads(r["fields"]) if r["fields"] else None
        return {"entries": rows, "returned": len(rows), "next_before_id": rows[-1]["id"] if more and rows else None}

    def tail(self, after_id: int = 0, min_level: str = "INFO", limit: int = 200) -> dict:
        self.flush()
        names = [lv for lv, n in LEVELS.items() if n >= LEVELS.get(min_level.upper(), 20)]
        rows = self.db.query(f"SELECT id, ts, level, logger, message, request_id FROM ops_logs WHERE id>? AND level IN ({','.join('?' for _ in names)}) ORDER BY id LIMIT ?", [after_id] + names + [max(1, min(limit, 500))])
        return {"entries": rows, "cursor": rows[-1]["id"] if rows else after_id}

    def request(self, request_id: str) -> dict:
        """Everything recorded for one request id: its log lines, plus the audit entries and exceptions that mention it."""
        self.flush()
        lines = self.db.query("SELECT ts, level, logger, message FROM ops_logs WHERE request_id=? ORDER BY id", [request_id])
        audit = self.db.query("SELECT created_at ts, action, outcome, target FROM audit_log WHERE detail LIKE ? ORDER BY created_at", [f"%{request_id}%"])
        return {"request_id": request_id, "log_lines": lines, "audit_entries": audit, "found": bool(lines or audit)}

    def stats(self, hours: int = 24) -> dict:
        self.flush()
        since = time.time() - max(1, int(hours)) * 3600
        by_level = {r["level"]: r["n"] for r in self.db.query("SELECT level, COUNT(*) n FROM ops_logs WHERE ts>=? GROUP BY level", [since])}
        loggers = self.db.query("SELECT logger, COUNT(*) n FROM ops_logs WHERE ts>=? AND level IN ('ERROR','CRITICAL','WARNING') GROUP BY logger ORDER BY n DESC LIMIT 8", [since])
        hourly = self.db.query("SELECT CAST(ts/3600 AS INTEGER) h, COUNT(*) n, SUM(CASE WHEN level IN ('ERROR','CRITICAL') THEN 1 ELSE 0 END) errors FROM ops_logs WHERE ts>=? GROUP BY h ORDER BY h", [since])
        msgs = Counter(re.sub(r"\d+", "<n>", r["message"])[:100] for r in self.db.query("SELECT message FROM ops_logs WHERE ts>=? AND level IN ('ERROR','CRITICAL') LIMIT 2000", [since]))
        return {"hours": hours, "by_level": by_level, "noisiest_loggers": loggers, "hourly": [{"hour_start": h["h"] * 3600, "lines": h["n"], "errors": h["errors"]} for h in hourly],
                "top_errors": [{"message": m, "count": c} for m, c in msgs.most_common(5)], "buffer": {"pending": len(self._buf), "dropped": self.dropped, "written": self.written}}

    def export_jsonl(self, since: float | None = None, limit: int = 5000) -> bytes:
        res = self.search(min_level="DEBUG", since=since, limit=min(limit, 500))
        out = []
        for r in reversed(res["entries"]):
            out.append(json.dumps({k: r[k] for k in ("ts", "level", "logger", "message", "request_id") if r.get(k) is not None}, default=str))
        return ("\n".join(out) + "\n").encode()

    # ------------------------------------------------------------------ control
    def set_level(self, logger_name: str, level: str) -> dict:
        if level.upper() not in LEVELS:
            raise ValidationError(f"level must be one of {list(LEVELS)}")
        if not re.fullmatch(r"[A-Za-z0-9_.]{1,80}", logger_name) or not (logger_name == "silas" or logger_name.startswith("silas.")):
            raise ValidationError("only loggers under 'silas' can be changed")
        lg = logging.getLogger(logger_name)
        before = logging.getLevelName(lg.level) if lg.level else "inherited"
        lg.setLevel(LEVELS[level.upper()])
        return {"logger": logger_name, "from": before, "to": level.upper()}

    def levels(self) -> dict:
        names = sorted(n for n in logging.root.manager.loggerDict if n == "silas" or n.startswith("silas."))
        return {"loggers": [{"logger": n, "level": logging.getLevelName(logging.getLogger(n).level) if logging.getLogger(n).level else "inherited"} for n in names[:200]], "capturing": self._installed}

    def prune(self, days: int = 30, max_rows: int = 500_000) -> int:
        n = self.db.execute("DELETE FROM ops_logs WHERE ts<?", [time.time() - days * 86400])
        total = self.db.scalar("SELECT COUNT(*) FROM ops_logs", default=0)
        if total > max_rows:
            cut = self.db.scalar("SELECT id FROM ops_logs ORDER BY id DESC LIMIT 1 OFFSET ?", [max_rows])
            if cut:
                n += self.db.execute("DELETE FROM ops_logs WHERE id<=?", [cut])
        return n
