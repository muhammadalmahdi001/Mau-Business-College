"""Shared helpers."""
from __future__ import annotations
import json, re, uuid, hashlib, time


def new_id(prefix: str = "") -> str:
    return (prefix + "_" if prefix else "") + uuid.uuid4().hex[:20]


def jloads(v, default=None):
    if v is None or v == "":
        return default
    if isinstance(v, (dict, list)):
        return v
    try:
        return json.loads(v)
    except (TypeError, ValueError):
        return default


def jdumps(v) -> str:
    return json.dumps(v, separators=(",", ":"), default=str, sort_keys=True)


def sha256_hex(data: bytes | str) -> str:
    if isinstance(data, str):
        data = data.encode("utf-8")
    return hashlib.sha256(data).hexdigest()


_WORD = re.compile(r"[A-Za-z0-9_']+", re.UNICODE)


def tokenize(text: str) -> list[str]:
    return [w.lower() for w in _WORD.findall(text or "")]


def estimate_tokens(text: str) -> int:
    """Model-agnostic token estimate (~4 chars/token, floor on word count).  Exact counts come from provider usage."""
    if not text:
        return 0
    return max(len(text) // 4, int(len(text.split()) * 1.3)) or 1


def clamp(v, lo, hi):
    return max(lo, min(hi, v))


def row_json(row: dict | None, *fields: str) -> dict | None:
    if row is None:
        return None
    r = dict(row)
    for f in fields:
        if f in r:
            r[f] = jloads(r[f], {} if f not in ("tags", "capabilities", "allowed_roles", "depends_on", "sample_queries") else [])
    return r
