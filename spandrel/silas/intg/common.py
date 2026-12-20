"""Shared helpers for the INTG module: canonical JSON, checksums, correlation ids, back-off and text normalisation."""
from __future__ import annotations

import hashlib
import json
import random
import re
import secrets
import time
import unicodedata

from ..errors import ValidationError


def canonical(obj) -> str:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), default=str, ensure_ascii=False)


def checksum(obj) -> str:
    return hashlib.sha256(canonical(obj).encode()).hexdigest()[:24]


def correlation_id() -> str:
    return "cx_" + secrets.token_hex(8)


def backoff_s(attempt: int, base: float = 2.0, cap: float = 3600.0, jitter: bool = True) -> float:
    """Exponential back-off: 2, 4, 8 ... seconds up to ``cap``, with up to 20% jitter so retries from many tenants do not align."""
    d = min(cap, base * (2 ** max(0, attempt - 1)))
    return d * (1 + random.random() * 0.2) if jitter else d


def slug(text: str, max_len: int = 60) -> str:
    t = unicodedata.normalize("NFKD", str(text)).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", t).strip("-")[:max_len] or "item"


def norm_code(code) -> str:
    return re.sub(r"[\s\-_/]+", "", str(code or "")).upper()


def pick(d: dict, *names, default=None):
    """First present, non-empty value among alternative field names - portals name the same field differently."""
    for n in names:
        v = d.get(n)
        if v not in (None, ""):
            return v
    return default


def to_ts(value) -> float | None:
    """Accepts epoch seconds, ISO dates ('2026-09-01', '2026-09-01T08:00:00+03:00') or None."""
    import datetime as dt
    if value in (None, ""):
        return None
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return float(value)
    s = str(value).strip().replace("Z", "+00:00")
    for fmt in (None, "%d/%m/%Y", "%d-%m-%Y"):
        try:
            d = dt.datetime.fromisoformat(s) if fmt is None else dt.datetime.strptime(s, fmt)
        except ValueError:
            continue
        if d.tzinfo is None:
            d = d.replace(tzinfo=dt.timezone(dt.timedelta(hours=3)))   # East Africa Time is the portal's default clock
        return d.timestamp()
    raise ValidationError(f"'{value}' is not a date")


def hhmm_to_min(v) -> int:
    m = re.fullmatch(r"(\d{1,2}):(\d{2})(?::\d{2})?", str(v or "").strip())
    if not m or int(m.group(1)) > 23 or int(m.group(2)) > 59:
        raise ValidationError(f"'{v}' is not a time (HH:MM)")
    return int(m.group(1)) * 60 + int(m.group(2))


def min_to_hhmm(m: int) -> str:
    return f"{m // 60:02d}:{m % 60:02d}"


def summarise_payload(payload, limit: int = 160) -> str:
    """Short, redacted description of a payload for the audit trail - field names and sizes, never values."""
    if isinstance(payload, dict):
        return f"object({','.join(sorted(map(str, payload))[:12])})"[:limit]
    if isinstance(payload, list):
        return f"list({len(payload)})"
    return f"{type(payload).__name__}({len(str(payload))} chars)"


class Clock:
    """Indirection so tests can run retry and circuit-breaker logic without sleeping."""
    sleep = staticmethod(time.sleep)
    now = staticmethod(time.time)


def insert_once(db, table: str, row: dict) -> bool:
    """Inserts unless a row with the same unique key exists; True only when this call created the row.  (``Database.insert(ignore=True)`` cannot tell the two cases apart.)"""
    cols = list(row)
    return bool(db.execute(f"INSERT OR IGNORE INTO {table} ({','.join(cols)}) VALUES ({','.join('?' * len(cols))})", [row[c] for c in cols]))
