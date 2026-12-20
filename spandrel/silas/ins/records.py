"""Versioned, approval-gated institutional records (the structured data behind INS004-INS025).

Every fact an assistant states with a number, a date or a deadline comes from a *record* that someone with authority approved: academic calendar events, programmes, units,
admission requirements, fee items and policies, examination rules, assessment schemes, grading scales, services and offices, library resources, ICT articles, QA standards,
document templates and workflow definitions.

Lifecycle of one record (identified by ``kind`` + ``key``):

    draft --submit--> pending --approve--> approved (live)  --retire--> retired
                         \\--reject--> rejected (editable again)

Editing an approved record never changes what the assistants say: it creates a new draft version, and the previous approved version stays live until the new one is approved
(then it becomes ``superseded``).  The approver cannot be the author unless an administrator and ``ins.allow_self_approval`` is enabled.
"""
from __future__ import annotations

import re
import threading
import time
from dataclasses import dataclass, field
from typing import Any, Callable

from ..core.db import Database, now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, Forbidden, NotFound, ValidationError
from .common import clip, overlap_score, toks

STATUSES = ("draft", "pending", "approved", "rejected", "retired", "superseded")
EDITABLE = ("draft", "rejected")


@dataclass
class KindSpec:
    name: str
    label: str
    validate: Callable[[dict], dict]
    search_fields: tuple = ()
    write_permission: str = "ins.manage"
    description: str = ""
    key_pattern: str = r"[A-Za-z0-9][A-Za-z0-9_.\-/ ]{0,79}"
    example: dict = field(default_factory=dict)


@dataclass
class Rec:
    id: str
    tenant_id: str
    kind: str
    key: str
    title: str
    version: int
    status: str
    data: dict
    effective_from: float | None = None
    effective_to: float | None = None
    tags: list = field(default_factory=list)
    approved_version: int | None = None
    latest_version: int = 1
    created_by: str | None = None
    created_at: float = 0.0
    updated_at: float = 0.0
    decided_by: str | None = None
    decided_at: float | None = None
    note: str | None = None
    decision_note: str | None = None
    search_text: str = ""

    def to_dict(self, *, with_data: bool = True) -> dict:
        d = {k: v for k, v in self.__dict__.items() if k != "search_text"}
        if not with_data:
            d.pop("data")
        return d

    def active_at(self, at: float) -> bool:
        return (self.effective_from is None or at >= self.effective_from) and (self.effective_to is None or at <= self.effective_to + 86399)


def flatten(v: Any, out: list[str] | None = None, depth: int = 0) -> list[str]:
    out = [] if out is None else out
    if depth > 6:
        return out
    if isinstance(v, dict):
        for x in v.values():
            flatten(x, out, depth + 1)
    elif isinstance(v, (list, tuple)):
        for x in v:
            flatten(x, out, depth + 1)
    elif isinstance(v, (str, int, float)) and not isinstance(v, bool):
        out.append(str(v))
    return out


def diff_data(a: Any, b: Any, path: str = "") -> list[dict]:
    """Field-level difference between two JSON values (lists are compared as a whole when their items are not objects with an 'id'/'code'/'key')."""
    out: list[dict] = []
    if isinstance(a, dict) and isinstance(b, dict):
        for k in sorted(set(a) | set(b)):
            p = f"{path}.{k}" if path else k
            if k not in a:
                out.append({"path": p, "change": "added", "after": b[k]})
            elif k not in b:
                out.append({"path": p, "change": "removed", "before": a[k]})
            else:
                out += diff_data(a[k], b[k], p)
    elif isinstance(a, list) and isinstance(b, list) and a and b and all(isinstance(x, dict) for x in a + b):
        idk = next((k for k in ("id", "code", "key", "name", "title") if all(k in x for x in a + b)), None)
        if idk:
            ma, mb = {x[idk]: x for x in a}, {x[idk]: x for x in b}
            for k in list(ma) + [x for x in mb if x not in ma]:
                p = f"{path}[{k}]"
                if k not in mb:
                    out.append({"path": p, "change": "removed", "before": ma[k]})
                elif k not in ma:
                    out.append({"path": p, "change": "added", "after": mb[k]})
                else:
                    out += diff_data(ma[k], mb[k], p)
        elif a != b:
            out.append({"path": path, "change": "changed", "before": a, "after": b})
    elif a != b:
        out.append({"path": path, "change": "changed", "before": a, "after": b})
    return out


class RecordStore:
    def __init__(self, app):
        self.app, self.db = app, app.db
        self.kinds: dict[str, KindSpec] = {}
        self._cache: dict[tuple, tuple[float, list[Rec]]] = {}
        self._lock = threading.RLock()

    # ------------------------------------------------------------------ kinds
    def register_kind(self, spec: KindSpec) -> None:
        if not re.fullmatch(r"[a-z][a-z0-9_]{1,40}", spec.name):
            raise ValidationError("record kind names are lower-case words with underscores")
        self.kinds[spec.name] = spec

    def spec(self, kind: str) -> KindSpec:
        if kind not in self.kinds:
            raise ValidationError(f"unknown record kind '{kind}'", detail={"kinds": sorted(self.kinds)})
        return self.kinds[kind]

    def describe_kinds(self) -> list[dict]:
        return [{"kind": s.name, "label": s.label, "description": s.description, "write_permission": s.write_permission, "example": s.example} for s in sorted(self.kinds.values(), key=lambda s: s.name)]

    def _ttl(self) -> float:
        return float(self.app.config.get("ins.records_cache_ttl_s", self.app.settings.default_tenant, 5.0))

    def _invalidate(self, tenant_id: str, kind: str | None = None) -> None:
        with self._lock:
            for k in [k for k in self._cache if k[0] == tenant_id and (kind is None or k[1] == kind)]:
                self._cache.pop(k, None)

    # ------------------------------------------------------------------ row mapping
    def _rec(self, head: dict, ver: dict) -> Rec:
        return Rec(id=head["id"], tenant_id=head["tenant_id"], kind=head["kind"], key=head["rkey"], title=ver["title"], version=ver["version"], status=ver["status"], data=jloads(ver["data"], {}),
                   effective_from=ver["effective_from"], effective_to=ver["effective_to"], tags=jloads(head["tags"], []), approved_version=head["approved_version"], latest_version=head["latest_version"],
                   created_by=head["created_by"], created_at=head["created_at"], updated_at=head["updated_at"], decided_by=ver["decided_by"], decided_at=ver["decided_at"], note=ver["note"],
                   decision_note=ver["decision_note"], search_text=ver["search_text"])

    def _head(self, tenant_id: str, kind: str, key: str) -> dict:
        h = self.db.one("SELECT * FROM ins_records WHERE tenant_id=? AND kind=? AND rkey=? AND deleted_at IS NULL", [tenant_id, kind, key])
        if not h:
            raise NotFound(f"no {kind} record '{key}'", detail={"kind": kind, "key": key})
        return h

    def _version(self, head: dict, version: int) -> dict:
        v = self.db.one("SELECT * FROM ins_record_versions WHERE record_id=? AND version=?", [head["id"], version])
        if not v:
            raise NotFound(f"record '{head['rkey']}' has no version {version}")
        return v

    # ------------------------------------------------------------------ live (approved, in force) lookups used by the assistants
    def live(self, tenant_id: str, kind: str, at: float | None = None, *, any_date: bool = False) -> list[Rec]:
        at = now() if at is None else at
        ck = (tenant_id, kind)
        with self._lock:
            hit = self._cache.get(ck)
            if hit and time.monotonic() - hit[0] < self._ttl():
                return list(hit[1]) if any_date else [r for r in hit[1] if r.active_at(at)]
        rows = self.db.query("SELECT r.*, v.title AS v_title, v.data AS v_data, v.status AS v_status, v.version AS v_version, v.effective_from AS v_from, v.effective_to AS v_to, v.search_text AS v_search, "
                             "v.note AS v_note, v.decided_by AS v_decided_by, v.decided_at AS v_decided_at, v.decision_note AS v_decision_note FROM ins_records r JOIN ins_record_versions v "
                             "ON v.record_id=r.id AND v.version=r.approved_version WHERE r.tenant_id=? AND r.kind=? AND r.deleted_at IS NULL AND r.approved_version IS NOT NULL AND v.status='approved' ORDER BY r.rkey",
                             [tenant_id, kind])
        recs = []
        for r in rows:
            ver = {"title": r["v_title"], "data": r["v_data"], "status": r["v_status"], "version": r["v_version"], "effective_from": r["v_from"], "effective_to": r["v_to"], "search_text": r["v_search"],
                   "note": r["v_note"], "decided_by": r["v_decided_by"], "decided_at": r["v_decided_at"], "decision_note": r["v_decision_note"]}
            recs.append(self._rec(r, ver))
        with self._lock:
            self._cache[ck] = (time.monotonic(), recs)
        return list(recs) if any_date else [r for r in recs if r.active_at(at)]

    def live_one(self, tenant_id: str, kind: str, key: str, at: float | None = None) -> Rec | None:
        key_l = str(key).strip().lower()
        return next((r for r in self.live(tenant_id, kind, at) if r.key.lower() == key_l), None)

    def find(self, tenant_id: str, kind: str, query: str, *, at: float | None = None, limit: int = 5, min_score: float = 0.34) -> list[tuple[Rec, float]]:
        """Best live records of a kind for a free-text query: exact key or title first, then token overlap weighted towards the title and tags."""
        q_l, qt = query.strip().lower(), set(toks(query))
        scored: list[tuple[Rec, float]] = []
        for r in self.live(tenant_id, kind, at):
            if r.key.lower() == q_l or r.title.lower() == q_l:
                scored.append((r, 1.5))
                continue
            if r.key.lower() in q_l.split() or (len(r.key) >= 4 and re.search(rf"\b{re.escape(r.key.lower())}\b", q_l)):
                scored.append((r, 1.3))
                continue
            if not qt:
                continue
            title_hit = len(qt & set(toks(r.title))) / len(qt)
            body_hit = len(qt & set(toks(r.search_text))) / len(qt)
            s = 0.65 * title_hit + 0.35 * body_hit
            if s >= min_score:
                scored.append((r, s))
        scored.sort(key=lambda x: (-x[1], x[0].key))
        return scored[:limit]

    # ------------------------------------------------------------------ writing
    def _search_text(self, spec: KindSpec, key: str, title: str, data: dict, tags: list) -> str:
        parts = [key, title, " ".join(tags)]
        for f in spec.search_fields:
            parts += flatten(data.get(f))
        return clip(" ".join(parts), 6000)

    def put(self, p: Principal, kind: str, key: str, data: dict, *, title: str | None = None, effective_from: float | None = None, effective_to: float | None = None,
            tags: list | None = None, note: str = "", submit: bool = False) -> dict:
        spec = self.spec(kind)
        p.require(spec.write_permission)
        key = (key or "").strip()
        if not re.fullmatch(spec.key_pattern, key):
            raise ValidationError(f"invalid key '{key[:60]}' for {kind}", detail={"pattern": spec.key_pattern})
        if not isinstance(data, dict):
            raise ValidationError("data must be an object")
        if len(jdumps(data)) > 200_000:
            raise ValidationError("record data is larger than 200 KB")
        clean = spec.validate(data)
        title = (title or clean.get("title") or clean.get("name") or key)[:200]
        if effective_from is not None and effective_to is not None and effective_to < effective_from:
            raise ValidationError("effective_to is before effective_from")
        tags = [str(t)[:40] for t in (tags or [])][:20]
        ts = now()
        head = self.db.one("SELECT * FROM ins_records WHERE tenant_id=? AND kind=? AND rkey=?", [p.tenant_id, kind, key])
        with self.db.transaction():
            if head is None:
                rid, ver_no = new_id("insr"), 1
                self.db.insert("ins_records", {"id": rid, "tenant_id": p.tenant_id, "kind": kind, "rkey": key, "title": title, "latest_version": 1, "approved_version": None, "tags": jdumps(tags),
                                               "created_by": p.user_id, "created_at": ts, "updated_at": ts})
                self._insert_version(spec, rid, p, 1, key, title, clean, effective_from, effective_to, tags, note)
            else:
                if head["deleted_at"]:
                    self.db.execute("UPDATE ins_records SET deleted_at=NULL, approved_version=NULL WHERE id=?", [head["id"]])
                rid = head["id"]
                latest = self._version(head, head["latest_version"])
                if latest["status"] == "pending":
                    raise Conflict("this record is waiting for approval; ask the approver to approve or reject it first", detail={"version": latest["version"]})
                if latest["status"] in EDITABLE:
                    ver_no = latest["version"]
                    self.db.update("ins_record_versions", {"title": title, "data": jdumps(clean), "status": "draft", "effective_from": effective_from, "effective_to": effective_to,
                                                         "search_text": self._search_text(spec, key, title, clean, tags), "note": note or latest["note"], "decision_note": None},
                                   "record_id=? AND version=?", [rid, ver_no])
                else:
                    ver_no = head["latest_version"] + 1
                    self._insert_version(spec, rid, p, ver_no, key, title, clean, effective_from, effective_to, tags, note)
                self.db.update("ins_records", {"title": title, "latest_version": ver_no, "tags": jdumps(tags), "updated_at": ts}, "id=?", [rid])
        self.app.audit.record("ins.record_put", actor=p.user_id, tenant_id=p.tenant_id, target=f"{kind}:{key}", detail={"version": ver_no})
        if submit:
            return self.submit(p, kind, key)
        return self.get(p, kind, key, live=False)

    def _insert_version(self, spec, rid, p, ver_no, key, title, clean, ef, et, tags, note):
        self.db.insert("ins_record_versions", {"id": new_id("insv"), "record_id": rid, "tenant_id": p.tenant_id, "version": ver_no, "title": title, "data": jdumps(clean), "status": "draft",
                                               "effective_from": ef, "effective_to": et, "search_text": self._search_text(spec, key, title, clean, tags), "note": note, "created_by": p.user_id, "created_at": now()})

    def submit(self, p: Principal, kind: str, key: str) -> dict:
        spec = self.spec(kind)
        p.require(spec.write_permission)
        head = self._head(p.tenant_id, kind, key)
        v = self._version(head, head["latest_version"])
        if v["status"] not in EDITABLE:
            raise Conflict(f"only drafts can be submitted (this version is {v['status']})")
        self.db.update("ins_record_versions", {"status": "pending", "submitted_at": now()}, "record_id=? AND version=?", [head["id"], v["version"]])
        self.app.audit.record("ins.record_submit", actor=p.user_id, tenant_id=p.tenant_id, target=f"{kind}:{key}", detail={"version": v["version"]})
        self.app.events.publish("ins.record.pending", {"kind": kind, "key": key, "version": v["version"]}, tenant_id=p.tenant_id)
        return self.get(p, kind, key, live=False)

    def approve(self, p: Principal, kind: str, key: str, note: str = "", version: int | None = None) -> dict:
        p.require("ins.approve")
        head = self._head(p.tenant_id, kind, key)
        v = self._version(head, version or head["latest_version"])
        if v["status"] != "pending":
            raise Conflict(f"only pending versions can be approved (this one is {v['status']})")
        same_person = v["created_by"] == p.user_id
        if same_person and not (p.role == "admin" and self.app.config.get("ins.allow_self_approval", p.tenant_id, False)):
            raise Forbidden("the author of a record cannot approve it", detail={"separation_of_duties": True})
        if getattr(self.app, "sec", None) is not None:
            self.app.sec.oversight.gate(p, "ins", "record.approve", "record", f"{kind}:{key}:v{v['version']}", {"kind": kind, "key": key, "version": v["version"]}, risk="high", what=f"approving this change to the {kind} record")
        with self.db.transaction():
            if head["approved_version"] and head["approved_version"] != v["version"]:
                self.db.update("ins_record_versions", {"status": "superseded"}, "record_id=? AND version=?", [head["id"], head["approved_version"]])
            self.db.update("ins_record_versions", {"status": "approved", "decided_by": p.user_id, "decided_at": now(), "decision_note": note}, "record_id=? AND version=?", [head["id"], v["version"]])
            self.db.update("ins_records", {"approved_version": v["version"], "updated_at": now()}, "id=?", [head["id"]])
        self._invalidate(p.tenant_id, kind)
        self.app.audit.record("ins.record_approve", actor=p.user_id, tenant_id=p.tenant_id, target=f"{kind}:{key}", detail={"version": v["version"], "note": clip(note, 200)})
        self.app.events.publish("ins.record.approved", {"kind": kind, "key": key, "version": v["version"]}, tenant_id=p.tenant_id)
        return self.get(p, kind, key, live=True)

    def reject(self, p: Principal, kind: str, key: str, note: str) -> dict:
        p.require("ins.approve")
        if not note or len(note.strip()) < 5:
            raise ValidationError("say why the record is rejected (at least a few words)")
        head = self._head(p.tenant_id, kind, key)
        v = self._version(head, head["latest_version"])
        if v["status"] != "pending":
            raise Conflict("only pending versions can be rejected")
        self.db.update("ins_record_versions", {"status": "rejected", "decided_by": p.user_id, "decided_at": now(), "decision_note": note[:600]}, "record_id=? AND version=?", [head["id"], v["version"]])
        self.app.audit.record("ins.record_reject", actor=p.user_id, tenant_id=p.tenant_id, target=f"{kind}:{key}", detail={"version": v["version"]})
        return self.get(p, kind, key, live=False)

    def retire(self, p: Principal, kind: str, key: str, reason: str = "") -> dict:
        p.require("ins.approve")
        head = self._head(p.tenant_id, kind, key)
        if not head["approved_version"]:
            raise Conflict("this record is not live")
        with self.db.transaction():
            self.db.update("ins_record_versions", {"status": "retired", "decision_note": reason[:600]}, "record_id=? AND version=?", [head["id"], head["approved_version"]])
            self.db.update("ins_records", {"approved_version": None, "updated_at": now()}, "id=?", [head["id"]])
        self._invalidate(p.tenant_id, kind)
        self.app.audit.record("ins.record_retire", actor=p.user_id, tenant_id=p.tenant_id, target=f"{kind}:{key}", detail={"reason": clip(reason, 200)})
        return {"kind": kind, "key": key, "retired": True}

    def rollback(self, p: Principal, kind: str, key: str, to_version: int, note: str = "") -> dict:
        spec = self.spec(kind)
        p.require(spec.write_permission)
        head = self._head(p.tenant_id, kind, key)
        old = self._version(head, to_version)
        return self.put(p, kind, key, jloads(old["data"], {}), title=old["title"], effective_from=old["effective_from"], effective_to=old["effective_to"], tags=jloads(head["tags"], []),
                        note=note or f"rollback to version {to_version}")

    def delete(self, p: Principal, kind: str, key: str) -> dict:
        p.require("ins.approve")
        head = self._head(p.tenant_id, kind, key)
        if head["approved_version"]:
            raise Conflict("retire the live record before deleting it")
        self.db.execute("UPDATE ins_records SET deleted_at=? WHERE id=?", [now(), head["id"]])
        self._invalidate(p.tenant_id, kind)
        self.app.audit.record("ins.record_delete", actor=p.user_id, tenant_id=p.tenant_id, target=f"{kind}:{key}")
        return {"deleted": True}

    # ------------------------------------------------------------------ reading
    def get(self, p: Principal, kind: str, key: str, *, version: int | None = None, live: bool = True) -> dict:
        self.spec(kind)
        head = self._head(p.tenant_id, kind, key)
        manager = p.can("ins.manage")
        if version is not None:
            if not manager:
                raise Forbidden("only staff can read other versions")
            return self._rec(head, self._version(head, version)).to_dict()
        if live or not manager:
            if not head["approved_version"]:
                if manager and not live:
                    return self._rec(head, self._version(head, head["latest_version"])).to_dict()
                raise NotFound(f"no live {kind} record '{key}'")
            rec = self._rec(head, self._version(head, head["approved_version"]))
            if not rec.active_at(now()) and not manager:
                raise NotFound(f"no {kind} record '{key}' is in force today")
            return rec.to_dict()
        return self._rec(head, self._version(head, head["latest_version"])).to_dict()

    def list(self, p: Principal, kind: str | None = None, *, status: str | None = None, q: str | None = None, limit: int = 50, offset: int = 0) -> dict:
        manager = p.can("ins.manage")
        clauses, params = ["r.tenant_id=?", "r.deleted_at IS NULL"], [p.tenant_id]
        if kind:
            self.spec(kind)
            clauses.append("r.kind=?"); params.append(kind)
        if manager:
            vcol = "r.latest_version"
            if status:
                if status not in STATUSES:
                    raise ValidationError(f"status must be one of {STATUSES}")
                clauses.append("v.status=?"); params.append(status)
        else:
            vcol = "r.approved_version"
            clauses.append("r.approved_version IS NOT NULL")
        sql = (f"SELECT r.*, v.title AS v_title, v.data AS v_data, v.status AS v_status, v.version AS v_version, v.effective_from AS v_from, v.effective_to AS v_to, v.search_text AS v_search, "
               f"v.note AS v_note, v.decided_by AS v_decided_by, v.decided_at AS v_decided_at, v.decision_note AS v_decision_note FROM ins_records r JOIN ins_record_versions v "
               f"ON v.record_id=r.id AND v.version={vcol} WHERE " + " AND ".join(clauses) + " ORDER BY r.kind, r.rkey")
        rows, out = self.db.query(sql, params), []
        qt = set(toks(q)) if q else set()
        for r in rows:
            ver = {"title": r["v_title"], "data": r["v_data"], "status": r["v_status"], "version": r["v_version"], "effective_from": r["v_from"], "effective_to": r["v_to"], "search_text": r["v_search"],
                   "note": r["v_note"], "decided_by": r["v_decided_by"], "decided_at": r["v_decided_at"], "decision_note": r["v_decision_note"]}
            rec = self._rec(r, ver)
            if not manager and not rec.active_at(now()):
                continue
            if qt and not (qt & set(toks(rec.search_text))):
                continue
            out.append(rec)
        total = len(out)
        return {"total": total, "records": [r.to_dict(with_data=False) | {"summary": clip("; ".join(flatten(r.data)[:12]), 160)} for r in out[offset: offset + limit]]}

    def versions(self, p: Principal, kind: str, key: str) -> list[dict]:
        p.require("ins.manage")
        head = self._head(p.tenant_id, kind, key)
        rows = self.db.query("SELECT version,title,status,effective_from,effective_to,note,created_by,created_at,decided_by,decided_at,decision_note FROM ins_record_versions WHERE record_id=? ORDER BY version DESC", [head["id"]])
        return [{**r, "live": r["version"] == head["approved_version"]} for r in rows]

    def diff(self, p: Principal, kind: str, key: str, v1: int, v2: int) -> dict:
        p.require("ins.manage")
        head = self._head(p.tenant_id, kind, key)
        a, b = self._version(head, v1), self._version(head, v2)
        changes = diff_data(jloads(a["data"], {}), jloads(b["data"], {}))
        if a["title"] != b["title"]:
            changes.insert(0, {"path": "title", "change": "changed", "before": a["title"], "after": b["title"]})
        for f in ("effective_from", "effective_to"):
            if a[f] != b[f]:
                changes.append({"path": f, "change": "changed", "before": a[f], "after": b[f]})
        return {"kind": kind, "key": key, "from": v1, "to": v2, "changes": changes, "changed_fields": len(changes)}

    def search(self, p: Principal, q: str, *, kinds: list[str] | None = None, limit: int = 20) -> list[dict]:
        qt = set(toks(q))
        if not qt:
            raise ValidationError("search text is required")
        out = []
        for kind in kinds or list(self.kinds):
            self.spec(kind)
            for r in self.live(p.tenant_id, kind):
                s = 0.6 * len(qt & set(toks(r.title))) / len(qt) + 0.4 * len(qt & set(toks(r.search_text))) / len(qt)
                if s > 0.2:
                    out.append((s, r))
        out.sort(key=lambda x: -x[0])
        return [{"score": round(s, 3), **r.to_dict(with_data=False), "summary": clip("; ".join(flatten(r.data)[:12]), 200)} for s, r in out[:limit]]

    # ------------------------------------------------------------------ bulk, export, health
    def bulk_put(self, p: Principal, kind: str, items: list[dict], *, submit: bool = False, approve: bool = False) -> dict:
        if not isinstance(items, list) or not items:
            raise ValidationError("items must be a non-empty list")
        if len(items) > 500:
            raise ValidationError("at most 500 records per import")
        if approve:
            p.require("ins.approve")
        results = []
        for i, it in enumerate(items):
            try:
                key = it.get("key")
                rec = self.put(p, kind, key, it.get("data") or {}, title=it.get("title"), effective_from=it.get("effective_from"), effective_to=it.get("effective_to"), tags=it.get("tags"),
                               note=it.get("note", "bulk import"), submit=submit or approve)
                if approve:
                    try:
                        rec = self.approve(p, kind, key, note="bulk import approval")
                    except Forbidden as exc:
                        results.append({"index": i, "key": key, "ok": True, "status": "pending", "warning": exc.message})
                        continue
                results.append({"index": i, "key": key, "ok": True, "status": rec["status"], "version": rec["version"]})
            except (ValidationError, Conflict, Forbidden) as exc:
                results.append({"index": i, "key": (it or {}).get("key") if isinstance(it, dict) else None, "ok": False, "error": exc.message, "detail": exc.detail})
        return {"imported": sum(r["ok"] for r in results), "failed": sum(not r["ok"] for r in results), "results": results}

    def export(self, p: Principal, kinds: list[str] | None = None) -> dict:
        p.require("ins.manage")
        out = {}
        for kind in kinds or list(self.kinds):
            self.spec(kind)
            out[kind] = [{"key": r.key, "title": r.title, "data": r.data, "effective_from": r.effective_from, "effective_to": r.effective_to, "tags": r.tags, "version": r.version}
                         for r in self.live(p.tenant_id, kind, any_date=True)]
        return {"exported_at": now(), "tenant_id": p.tenant_id, "records": out, "count": sum(len(v) for v in out.values())}

    def pending(self, p: Principal) -> list[dict]:
        p.require("ins.approve")
        rows = self.db.query("SELECT r.kind, r.rkey, v.version, v.title, v.created_by, v.submitted_at FROM ins_records r JOIN ins_record_versions v ON v.record_id=r.id AND v.version=r.latest_version "
                             "WHERE r.tenant_id=? AND r.deleted_at IS NULL AND v.status='pending' ORDER BY v.submitted_at", [p.tenant_id])
        return [{**r, "own": r["created_by"] == p.user_id} for r in rows]

    def stats(self, p: Principal) -> dict:
        p.require("ins.manage")
        rows = self.db.query("SELECT r.kind, v.status, COUNT(*) AS n FROM ins_records r JOIN ins_record_versions v ON v.record_id=r.id AND v.version=r.latest_version "
                             "WHERE r.tenant_id=? AND r.deleted_at IS NULL GROUP BY r.kind, v.status", [p.tenant_id])
        by: dict[str, dict] = {}
        for r in rows:
            by.setdefault(r["kind"], {})[r["status"]] = r["n"]
        live = {k: len(self.live(p.tenant_id, k)) for k in self.kinds}
        return {"by_kind": by, "live": live, "kinds_without_live_records": sorted(k for k, n in live.items() if not n)}

    def review_due(self, p: Principal, *, stale_days: int = 365, expiring_days: int = 30) -> dict:
        """Records that are past their end date, about to end, or have not been reviewed for a long time (registrar housekeeping)."""
        p.require("ins.manage")
        t = now()
        expired, expiring, stale = [], [], []
        rows = self.db.query("SELECT r.kind, r.rkey, v.title, v.effective_to, v.decided_at, v.created_at FROM ins_records r JOIN ins_record_versions v ON v.record_id=r.id AND v.version=r.approved_version "
                             "WHERE r.tenant_id=? AND r.deleted_at IS NULL AND v.status='approved'", [p.tenant_id])
        for r in rows:
            item = {"kind": r["kind"], "key": r["rkey"], "title": r["title"]}
            if r["effective_to"] is not None and r["effective_to"] + 86399 < t:
                expired.append({**item, "ended": r["effective_to"]})
            elif r["effective_to"] is not None and r["effective_to"] - t < expiring_days * 86400:
                expiring.append({**item, "ends": r["effective_to"], "days_left": int((r["effective_to"] - t) // 86400)})
            last = r["decided_at"] or r["created_at"]
            if t - last > stale_days * 86400:
                stale.append({**item, "last_reviewed": last, "days": int((t - last) // 86400)})
        return {"expired": expired, "expiring": expiring, "not_reviewed_for_a_long_time": stale}
