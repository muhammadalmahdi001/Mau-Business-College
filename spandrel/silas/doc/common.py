"""Shared pieces for the DOC feature modules: constants, the model wrapper, result cache and small helpers."""
from __future__ import annotations
import hashlib
from typing import Any

from ..ai.llm import DOC_BASE, TaskLLM
from ..core.db import now
from ..core.util import jdumps, jloads, new_id
from ..errors import NotFound

CLASS_ORDER = ["public", "internal", "confidential", "restricted"]
PERM_RANK = {"view": 1, "comment": 2, "edit": 3, "admin": 4}
RANK_PERM = {v: k for k, v in PERM_RANK.items()}


def DocLLM(app) -> TaskLLM:
    return TaskLLM(app, "doc", DOC_BASE)


def need(row, what: str):
    if row is None:
        raise NotFound(f"{what} not found")
    return row


def params_hash(params: dict) -> str:
    return hashlib.sha256(jdumps(params).encode()).hexdigest()[:20]


def higher_class(a: str, b: str) -> str:
    return a if CLASS_ORDER.index(a) >= CLASS_ORDER.index(b) else b


class ResultCache:
    """doc_results: derived artefacts (summaries, translations, analyses) keyed by file, kind and parameters.  Invalidated by the file's text hash."""

    def __init__(self, db):
        self.db = db

    def get(self, file_id: str, kind: str, params: dict, text_sha: str | None = None) -> dict | None:
        r = self.db.one("SELECT result, created_at FROM doc_results WHERE file_id=? AND kind=? AND params_hash=?", [file_id, kind, params_hash(params)])
        if not r:
            return None
        data = jloads(r["result"], {})
        if text_sha is not None and data.get("_text_sha") not in (None, text_sha):
            return None
        data.pop("_text_sha", None)
        return {**data, "cached": True, "cached_at": r["created_at"]}

    def put(self, tenant_id: str, file_id: str, kind: str, params: dict, result: dict, *, text_sha: str | None = None, model: str | None = None, user: str | None = None) -> None:
        h = params_hash(params)
        body = jdumps({**result, "_text_sha": text_sha})
        self.db.execute("DELETE FROM doc_results WHERE file_id=? AND kind=? AND params_hash=?", [file_id, kind, h])
        self.db.insert("doc_results", {"id": new_id("dr"), "tenant_id": tenant_id, "file_id": file_id, "kind": kind, "params_hash": h, "result": body, "model": model, "created_by": user, "created_at": now()})
