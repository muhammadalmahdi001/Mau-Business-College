"""Shared vocabulary for the SEC module: classification levels, severities and small helpers.

Classification levels are ordered; a value can only be handled by a destination cleared for that level or higher.  Nothing here touches the network or a model.
"""
from __future__ import annotations

import hashlib
import hmac
import time

from ..errors import ValidationError

LEVELS = ("public", "internal", "confidential", "restricted")
SEVERITIES = ("info", "low", "medium", "high", "critical")
SEV_RANK = {s: i for i, s in enumerate(SEVERITIES)}


def rank(level: str) -> int:
    try:
        return LEVELS.index(level)
    except ValueError:
        raise ValidationError(f"classification must be one of {list(LEVELS)}") from None


def max_level(*levels: str | None) -> str:
    vals = [l for l in levels if l]
    return max(vals, key=rank) if vals else "public"


def at_most(level: str, ceiling: str) -> bool:
    """True when ``level`` may be shown to a destination cleared for ``ceiling``."""
    return rank(level) <= rank(ceiling)


def stable_hash(value: str, salt: str, n: int = 8) -> str:
    return hmac.new(salt.encode(), value.encode(), hashlib.sha256).hexdigest()[:n]


def sha256(data: bytes | str) -> str:
    return hashlib.sha256(data.encode() if isinstance(data, str) else data).hexdigest()


def require_choice(value: str, choices, name: str) -> str:
    if value not in choices:
        raise ValidationError(f"{name} must be one of {sorted(choices)}")
    return value


def csv_safe(value) -> str:
    """Spreadsheet-formula protection: a cell that starts with = + - @ tab or CR is prefixed with an apostrophe so Excel/Sheets never evaluates it."""
    s = "" if value is None else str(value)
    if s and s[0] in "=+-@\t\r":
        s = "'" + s
    return '"' + s.replace('"', '""') + '"' if any(c in s for c in ',"\n\r') else s


def csv_rows(header: list[str], rows: list[list]) -> bytes:
    lines = [",".join(csv_safe(h) for h in header)] + [",".join(csv_safe(c) for c in r) for r in rows]
    return ("\ufeff" + "\r\n".join(lines) + "\r\n").encode("utf-8")


def clock() -> float:
    return time.time()
