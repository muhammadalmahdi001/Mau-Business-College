"""Shared pieces for the RES feature modules: model wrapper, project access, activity log, analysis store, text helpers."""
from __future__ import annotations
import re
from typing import Any

from ..ai.llm import RES_BASE, TaskLLM
from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Forbidden, NotFound, ValidationError

ROLE_RANK = {"viewer": 1, "commenter": 2, "editor": 3, "owner": 4}


def ResLLM(app) -> TaskLLM:
    return TaskLLM(app, "res", RES_BASE)


class Projects:
    """Membership-checked access to projects (RES024/RES026 rules): viewer < commenter < editor < owner.  Platform admins can see project *metadata* only."""

    def __init__(self, app):
        self.app, self.db = app, app.db

    def role(self, p: Principal, pid: str) -> str | None:
        pr = self.db.one("SELECT owner_id, tenant_id FROM res_projects WHERE id=?", [pid])
        if not pr or pr["tenant_id"] != p.tenant_id:
            return None
        if pr["owner_id"] == p.user_id:
            return "owner"
        m = self.db.one("SELECT role FROM res_members WHERE project_id=? AND user_id=?", [pid, p.user_id])
        return m["role"] if m else None

    def project(self, p: Principal, pid: str, need: str = "viewer") -> dict:
        pr = self.db.one("SELECT * FROM res_projects WHERE id=?", [pid])
        if not pr or pr["tenant_id"] != p.tenant_id:
            raise NotFound("project not found")
        role = self.role(p, pid)
        if role is None:
            self.app.audit.record("res.access_denied", actor=p.user_id, tenant_id=p.tenant_id, target=pid, outcome="denied", detail={"need": need})
            raise NotFound("project not found")
        if ROLE_RANK[role] < ROLE_RANK[need]:
            raise Forbidden(f"'{need}' access required on this project (you are {role})")
        pr = dict(pr)
        pr["settings"] = jloads(pr["settings"], {})
        pr["role"] = role
        if pr["status"] == "archived" and need in ("editor", "owner") and need != "viewer":
            pr["read_only"] = True
        return pr

    def writable(self, p: Principal, pid: str, need: str = "editor") -> dict:
        pr = self.project(p, pid, need)
        if pr["status"] in ("archived",):
            raise ValidationError("this project is archived and read-only")
        return pr

    def members(self, pid: str) -> list[str]:
        pr = self.db.one("SELECT owner_id FROM res_projects WHERE id=?", [pid])
        return [pr["owner_id"]] + [m["user_id"] for m in self.db.query("SELECT user_id FROM res_members WHERE project_id=?", [pid])]

    def log(self, p: Principal, pid: str, action: str, target: str | None = None, detail: dict | None = None) -> None:
        self.db.insert("res_activity", {"id": new_id("ra"), "project_id": pid, "tenant_id": p.tenant_id, "actor": p.user_id, "action": action, "target": target, "detail": jdumps(detail or {}), "created_at": now()})


class Analyses:
    """res_analyses: stored results (literature analyses, appraisals, fact checks, argument maps, integrity reports ...) keyed by project, kind and subject."""

    def __init__(self, app):
        self.db = app.db

    def put(self, p: Principal, pid: str | None, kind: str, subject: str | None, result: dict, *, model: str | None = None, replace: bool = True) -> str:
        if replace:
            self.db.execute("DELETE FROM res_analyses WHERE project_id IS ? AND kind=? AND subject_id IS ?", [pid, kind, subject])
        aid = new_id("an")
        self.db.insert("res_analyses", {"id": aid, "project_id": pid, "tenant_id": p.tenant_id, "kind": kind, "subject_id": subject, "result": jdumps(result), "model": model, "created_by": p.user_id, "created_at": now()})
        return aid

    def get(self, pid: str | None, kind: str, subject: str | None = None) -> dict | None:
        r = self.db.one("SELECT * FROM res_analyses WHERE project_id IS ? AND kind=? AND subject_id IS ? ORDER BY created_at DESC LIMIT 1", [pid, kind, subject])
        return {**jloads(r["result"], {}), "_id": r["id"], "_created_at": r["created_at"], "_model": r["model"]} if r else None

    def all(self, pid: str, kind: str) -> list[dict]:
        return [{**jloads(r["result"], {}), "_subject": r["subject_id"], "_id": r["id"]} for r in self.db.query("SELECT * FROM res_analyses WHERE project_id=? AND kind=? ORDER BY created_at", [pid, kind])]


def usage(*rs) -> dict:
    return {"model": next((r.model for r in rs if r and r.model), None), "tokens_in": sum(r.tokens_in for r in rs if r), "tokens_out": sum(r.tokens_out for r in rs if r)}


def sentence_spans(text: str) -> list[tuple[int, int]]:
    """Character spans of sentences (keeps abbreviations like 'et al.' and 'Dr.' together)."""
    out, start = [], 0
    for m in re.finditer(r"(?<!\bet al)(?<!\bDr)(?<!\bMr)(?<!\bMrs)(?<!\bProf)(?<!\bNo)(?<![A-Z])(?<!\bFig)(?<!\bvs)[.!?](?=\s+[A-Z\"“(\[]|\s*$)", text):
        end = m.end()
        if text[start:end].strip():
            out.append((start + (len(text[start:end]) - len(text[start:end].lstrip())), end))
        start = end
    if text[start:].strip():
        out.append((start + (len(text[start:]) - len(text[start:].lstrip())), len(text.rstrip())))
    return out


def cite_keys_in(text: str) -> list[str]:
    return re.findall(r"\[([a-z][a-z0-9\-]*\d{4}[a-z]?)\]", text)
