"""AGT008 Multi-Step Workflow Execution, AGT022 Workflow Templates, AGT023 Workflow Versioning.

A workflow is a *deterministic* graph of steps (no model decides the order):

    tool       call a registered tool                         agent      run an agent on a goal (the model-driven part)
    transform  compute values with safe expressions           condition  evaluate a yes/no expression for later ``when`` guards
    approval   pause until a person approves or rejects       foreach    repeat one action for each item of a list (max 50)

Steps declare ``needs`` (default: the previous step); steps whose needs are met run together (bounded parallelism).  Values flow with ``{{ inputs.x }}``, ``{{ steps.id.output.y }}``,
``{{ vars.z }}`` templates.  Each step may have ``when`` (skip unless true), ``retry`` (max, backoff_s) and ``on_error`` (``fail`` | ``continue`` | ``{"fallback": {...}}``).  Progress is
checkpointed after every wave, so a failed or approval-paused run resumes without repeating finished steps.  Versions are immutable once published; runs record the version they ran.
"""
from __future__ import annotations

import copy
import hashlib
import json
import re
import time
from concurrent.futures import ThreadPoolExecutor

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, Forbidden, NotFound, SilasError, ValidationError
from .common import ApprovalPending, LimitExceeded, RunCancelled, TERMINAL, ExprError, check_schema_is_sane, clamp_limits, referenced_names, render, safe_eval, validate_schema, truncate
from .agents import slugify
from .runs import RunState
from .tools import ToolContext, redact_secrets

STEP_TYPES = ("tool", "agent", "transform", "condition", "approval", "foreach")
MAX_STEPS, MAX_FOREACH, MAX_PARALLEL = 40, 50, 4
ID_RX = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,39}$")


class WorkflowFailure(SilasError):
    code = "workflow_failed"

    def __init__(self, code: str, message: str, step: str | None = None, retryable: bool = False):
        super().__init__(message)
        self.fail_code, self.step, self.retryable = code, step, retryable


# ----------------------------------------------------------------------------- built-in templates (AGT022)
TEMPLATES = {
    "research-and-summarize": {
        "name": "Research a topic and summarise it", "category": "research", "description": "Searches the web for a topic, reads the best result and returns a short briefing with its source.",
        "params": {"max_results": "3"},
        "definition": {"inputs": {"type": "object", "required": ["topic"], "properties": {"topic": {"type": "string", "minLength": 3, "maxLength": 300}}},
                       "steps": [{"id": "search", "type": "tool", "tool": "web.search", "input": {"query": "{{ inputs.topic }}", "limit": "[[max_results]]"}, "on_error": "fail"},
                                 {"id": "read", "type": "tool", "tool": "web.read", "input": {"url": "{{ steps.search.output.results[0].url }}", "max_chars": 4000}, "when": "len(steps.search.output.results) > 0", "on_error": "continue"},
                                 {"id": "brief", "type": "transform", "set": {"topic": "{{ inputs.topic }}", "source": "{{ steps.read.output.url }}", "title": "{{ steps.read.output.title }}", "excerpt": "{{ steps.read.output.text[:600] }}",
                                                                                "found": "{{ len(steps.search.output.results) }}"}}],
                       "outputs": {"briefing": "{{ steps.brief.output }}"}}},
    "document-review-with-approval": {
        "name": "Analyse a document and assign a reviewer after approval", "category": "documents", "description": "Computes statistics and figures for a text, asks a staff member to approve, then assigns a review task.",
        "params": {"role": "staff"},
        "definition": {"inputs": {"type": "object", "required": ["text", "reviewer_id"], "properties": {"text": {"type": "string", "minLength": 20, "maxLength": 50000}, "reviewer_id": {"type": "string"}}},
                       "steps": [{"id": "stats", "type": "tool", "tool": "text.stats", "input": {"text": "{{ inputs.text }}"}},
                                 {"id": "figures", "type": "tool", "tool": "text.extract_figures", "input": {"text": "{{ inputs.text }}"}, "needs": []},
                                 {"id": "approve", "type": "approval", "needs": ["stats", "figures"], "summary": "Assign a review task for a document of {{ steps.stats.output.words }} words with {{ len(steps.figures.output.figures) }} figures", "required_role": "[[role]]"},
                                 {"id": "assign", "type": "tool", "tool": "task.assign", "input": {"user_id": "{{ inputs.reviewer_id }}", "title": "Review document ({{ steps.stats.output.words }} words)",
                                                                                                      "details": "Figures found: {{ len(steps.figures.output.figures) }}"}, "needs": ["approve"], "when": "steps.approve.output.approved", "approved_by": "approve"}],
                       "outputs": {"words": "{{ steps.stats.output.words }}", "figures": "{{ len(steps.figures.output.figures) }}", "assigned": "{{ steps.assign.output }}"}}},
    "knowledge-answer-with-check": {
        "name": "Answer from institutional documents with a figure check", "category": "knowledge", "description": "Searches the approved knowledge base and extracts the figures that appear in the best passages.",
        "params": {"top_k": "4"},
        "definition": {"inputs": {"type": "object", "required": ["question"], "properties": {"question": {"type": "string", "minLength": 3, "maxLength": 400}}},
                       "steps": [{"id": "kb", "type": "tool", "tool": "kb.search", "input": {"query": "{{ inputs.question }}", "top_k": "[[top_k]]"}},
                                 {"id": "figures", "type": "tool", "tool": "text.extract_figures", "input": {"text": "{{ json(steps.kb.output.results) }}"}, "when": "len(steps.kb.output.results) > 0"},
                                 {"id": "answer", "type": "transform", "set": {"passages": "{{ len(steps.kb.output.results) }}", "top": "{{ steps.kb.output.results[0].text[:500] }}", "document": "{{ steps.kb.output.results[0].document }}",
                                                                              "figures": "{{ steps.figures.output.figures }}"}, "when": "len(steps.kb.output.results) > 0",
                                  "on_error": {"fallback": {"type": "transform", "set": {"passages": 0}}}}],
                       "outputs": {"answer": "{{ steps.answer.output }}"}}},
    "agent-pipeline": {
        "name": "Run an agent on a goal", "category": "agents", "description": "Wraps one agent in a workflow so it can be scheduled, versioned and approval-gated like any other workflow.",
        "params": {"agent": "assistant"},
        "definition": {"inputs": {"type": "object", "required": ["goal"], "properties": {"goal": {"type": "string", "minLength": 3, "maxLength": 2000}}},
                       "steps": [{"id": "work", "type": "agent", "agent": "[[agent]]", "goal": "{{ inputs.goal }}"}], "outputs": {"answer": "{{ steps.work.output }}"}}},
}


def _walk_steps(steps):
    for s in steps:
        yield s
        if s.get("type") == "foreach" and isinstance(s.get("do"), dict):
            yield s["do"]
        fb = (s.get("on_error") or {}).get("fallback") if isinstance(s.get("on_error"), dict) else None
        if isinstance(fb, dict):
            yield fb


def checksum(defn: dict) -> str:
    return hashlib.sha256(json.dumps(defn, sort_keys=True, default=str).encode()).hexdigest()[:16]


class WorkflowService:
    def __init__(self, app, system):
        self.app, self.db, self.system = app, app.db, system

    # ================================================================== validation
    def normalise(self, p: Principal, defn: dict, *, check_refs: bool = True) -> dict:
        if not isinstance(defn, dict):
            raise ValidationError("a workflow definition must be an object")
        extra = set(defn) - {"inputs", "steps", "outputs", "description"}
        if extra:
            raise ValidationError(f"unknown definition field(s): {', '.join(sorted(extra))}")
        d = copy.deepcopy(defn)
        d.setdefault("inputs", {"type": "object", "properties": {}})
        d.setdefault("outputs", {})
        steps = d.get("steps")
        if not isinstance(steps, list) or not 1 <= len(steps) <= MAX_STEPS:
            raise ValidationError(f"a workflow needs 1-{MAX_STEPS} steps")
        issues = check_schema_is_sane(d["inputs"])
        if issues or d["inputs"].get("type", "object") != "object":
            raise ValidationError("inputs must be an object schema", detail={"problems": issues})
        ids, prev = [], None
        for i, s in enumerate(steps):
            if not isinstance(s, dict) or not ID_RX.match(str(s.get("id", ""))):
                raise ValidationError(f"step {i + 1}: 'id' must be a name of letters, digits and _ (max 40)")
            if s["id"] in ids or s["id"] in ("inputs", "steps", "vars", "item", "index"):
                raise ValidationError(f"step id '{s['id']}' is duplicated or reserved")
            if s.get("type") not in STEP_TYPES:
                raise ValidationError(f"step '{s['id']}': type must be one of {STEP_TYPES}")
            ids.append(s["id"])
            if "needs" not in s:
                s["needs"] = [prev] if prev else []
            prev = s["id"]
        graph = {s["id"]: list(s["needs"]) for s in steps}
        for sid, needs in graph.items():
            if not isinstance(needs, list):
                raise ValidationError(f"step '{sid}': needs must be a list")
            for n in needs:
                if n not in graph:
                    raise ValidationError(f"step '{sid}' needs unknown step '{n}'")
                if n == sid:
                    raise ValidationError(f"step '{sid}' needs itself")
        self._topo(graph)
        anc = {sid: self._ancestors(graph, sid) for sid in graph}
        for s in steps:
            self._check_step(p, s, anc[s["id"]], check_refs)
        for k, v in d["outputs"].items():
            if not isinstance(k, str):
                raise ValidationError("output names must be text")
            for r in referenced_names(v):
                if r.startswith("steps.") and r[6:] not in graph:
                    raise ValidationError(f"output '{k}' refers to unknown step '{r[6:]}'")
        return d

    @staticmethod
    def _ancestors(graph: dict, sid: str) -> set:
        seen, stack = set(), list(graph[sid])
        while stack:
            n = stack.pop()
            if n not in seen:
                seen.add(n)
                stack.extend(graph[n])
        return seen

    @staticmethod
    def _topo(graph: dict) -> list[list[str]]:
        """Waves of step ids that can run together; raises on cycles."""
        indeg = {k: len(v) for k, v in graph.items()}
        waves, done = [], set()
        while len(done) < len(graph):
            wave = sorted(k for k, v in graph.items() if k not in done and all(n in done for n in v))
            if not wave:
                cyc = sorted(k for k in graph if k not in done)
                raise ValidationError("the steps contain a dependency cycle", detail={"steps": cyc})
            waves.append(wave)
            done.update(wave)
        return waves

    def _check_step(self, p: Principal, s: dict, ancestors: set, check_refs: bool) -> None:
        sid, t = s["id"], s["type"]
        allowed_names = {"inputs", "vars", "item", "index"} | {"steps." + a for a in ancestors}

        def refs_ok(value, label):
            for r in referenced_names(value):
                if r == "steps":
                    continue
                if r.startswith("steps.") and r not in allowed_names:
                    raise ValidationError(f"step '{sid}' ({label}) uses '{r}', which is not an earlier step it depends on")
        for key in ("when",):
            if s.get(key):
                self._parse_expr(sid, s[key])
                refs_ok("{{ " + s[key] + " }}", key)
        if "retry" in s:
            r = s["retry"]
            if not isinstance(r, dict) or not 0 <= int(r.get("max", 0)) <= 5 or not 0 <= float(r.get("backoff_s", 0)) <= 60:
                raise ValidationError(f"step '{sid}': retry needs max 0-5 and backoff_s 0-60")
        oe = s.get("on_error", "fail")
        if not (oe in ("fail", "continue") or (isinstance(oe, dict) and isinstance(oe.get("fallback"), dict))):
            raise ValidationError(f"step '{sid}': on_error must be 'fail', 'continue' or {{'fallback': {{...}}}}")
        if t == "tool":
            if s.get("approved_by") and f"{s['approved_by']}" not in ancestors:
                raise ValidationError(f"step '{sid}': approved_by must name an approval step it depends on")
            if not isinstance(s.get("input", {}), dict) or "tool" not in s:
                raise ValidationError(f"step '{sid}': a tool step needs 'tool' and an 'input' object")
            if check_refs:
                tool = self.system.tools.get(p.tenant_id, s["tool"])
                if not p.can(tool.permission):
                    raise Forbidden(f"you cannot use '{s['tool']}' in a workflow: it needs the permission '{tool.permission}'")
            refs_ok(s.get("input", {}), "input")
        elif t == "agent":
            if not s.get("agent") or not isinstance(s.get("goal"), str):
                raise ValidationError(f"step '{sid}': an agent step needs 'agent' and 'goal'")
            if check_refs and not self.db.one("SELECT id FROM agt_agents WHERE tenant_id=? AND slug=? AND deleted_at IS NULL", [p.tenant_id, s["agent"]]) and "[[" not in s["agent"]:
                raise ValidationError(f"step '{sid}': unknown agent '{s['agent']}'")
            refs_ok([s["goal"], s.get("inputs", {})], "goal")
        elif t == "transform":
            if not isinstance(s.get("set"), dict) or not s["set"]:
                raise ValidationError(f"step '{sid}': a transform step needs a non-empty 'set' object")
            refs_ok(s["set"], "set")
        elif t == "condition":
            if not isinstance(s.get("if"), str):
                raise ValidationError(f"step '{sid}': a condition step needs an 'if' expression")
            self._parse_expr(sid, s["if"])
            refs_ok("{{ " + s["if"] + " }}", "if")
        elif t == "approval":
            if not isinstance(s.get("summary"), str):
                raise ValidationError(f"step '{sid}': an approval step needs a 'summary'")
            if s.get("required_role", "staff") not in ("trainer", "staff", "registrar", "admin") and "[[" not in str(s.get("required_role")):
                raise ValidationError(f"step '{sid}': required_role must be trainer, staff, registrar or admin")
            refs_ok(s["summary"], "summary")
        elif t == "foreach":
            do = s.get("do")
            if not isinstance(do, dict) or do.get("type") not in ("tool", "agent", "transform") or not isinstance(s.get("items"), str):
                raise ValidationError(f"step '{sid}': foreach needs 'items' (an expression) and 'do' (a tool, agent or transform action)")
            self._parse_expr(sid, s["items"])
            refs_ok("{{ " + s["items"] + " }}", "items")
            self._check_step(p, {**do, "id": sid + "_item", "needs": []}, ancestors, check_refs)
        fb = oe.get("fallback") if isinstance(oe, dict) else None
        if fb:
            if fb.get("type") != "transform" or not isinstance(fb.get("set"), dict):
                raise ValidationError(f"step '{sid}': a fallback must be a transform action")

    @staticmethod
    def _parse_expr(sid: str, expr: str) -> None:
        import ast
        try:
            ast.parse(expr.strip(), mode="eval")
        except SyntaxError as exc:
            raise ValidationError(f"step '{sid}': invalid expression '{expr[:80]}': {exc.msg}") from exc

    # ================================================================== CRUD + versions (AGT023)
    def _row(self, p: Principal, ident: str) -> dict:
        r = self.db.one("SELECT * FROM agt_workflows WHERE tenant_id=? AND (id=? OR slug=?) AND deleted_at IS NULL", [p.tenant_id, ident, ident])
        if not r:
            raise NotFound("workflow not found")
        return r

    def can_manage(self, p: Principal, r: dict) -> bool:
        return p.can("agt.admin") or (p.can("agt.build") and r["owner_id"] == p.user_id)

    def _version(self, wf_id: str, version: int) -> dict | None:
        return self.db.one("SELECT * FROM agt_workflow_versions WHERE workflow_id=? AND version=?", [wf_id, version])

    def _public(self, p: Principal, r: dict, *, with_def: bool = False) -> dict:
        d = {"id": r["id"], "name": r["name"], "slug": r["slug"], "description": r["description"], "category": r["category"], "is_template": bool(r["is_template"]), "status": r["status"],
             "current_version": r["current_version"], "published_version": r["published_version"], "owner_id": r["owner_id"], "created_at": r["created_at"], "updated_at": r["updated_at"],
             "can_manage": self.can_manage(p, r)}
        if with_def:
            v = self._version(r["id"], r["published_version"] if (r["published_version"] and not self.can_manage(p, r)) else r["current_version"])
            if v:
                defn = jloads(v["definition"], {})
                d["definition"] = defn if self.can_manage(p, r) or r["is_template"] else {"inputs": defn.get("inputs")}
                d["version_state"] = v["state"]
        return d

    def create(self, p: Principal, name: str, definition: dict, *, description: str = "", category: str | None = None, slug: str | None = None, is_template: bool = False) -> dict:
        p.require("agt.build")
        if not 3 <= len((name or "").strip()) <= 80:
            raise ValidationError("name must be 3-80 characters")
        slug = slugify(slug or name)
        if self.db.one("SELECT id FROM agt_workflows WHERE tenant_id=? AND slug=?", [p.tenant_id, slug]):
            raise Conflict(f"a workflow '{slug}' already exists")
        d = self.normalise(p, definition)
        wid, t = new_id("wfl"), now()
        self.db.insert("agt_workflows", {"id": wid, "tenant_id": p.tenant_id, "owner_id": p.user_id, "name": name.strip(), "slug": slug, "description": description[:600], "category": category,
                                         "is_template": int(is_template), "status": "draft", "current_version": 1, "published_version": None, "created_at": t, "updated_at": t})
        self._add_version(wid, p, 1, d, "initial version")
        self.app.audit.record("agt.workflow_create", actor=p.user_id, tenant_id=p.tenant_id, target=wid, detail={"slug": slug, "steps": len(d["steps"])})
        return self.get(p, wid)

    def _add_version(self, wid: str, p: Principal, version: int, d: dict, note: str, state: str = "draft") -> None:
        self.db.insert("agt_workflow_versions", {"id": new_id("wfv"), "workflow_id": wid, "tenant_id": p.tenant_id, "version": version, "definition": jdumps(d), "checksum": checksum(d), "state": state,
                                                  "note": note[:300], "created_by": p.user_id, "created_at": now()})

    def get(self, p: Principal, ident: str) -> dict:
        r = self._row(p, ident)
        if not self.can_manage(p, r) and not r["published_version"]:
            raise NotFound("workflow not found")
        return self._public(p, r, with_def=True)

    def list(self, p: Principal, *, templates: bool | None = None, category: str | None = None, q: str | None = None, limit: int = 50, offset: int = 0) -> dict:
        rows = self.db.query("SELECT * FROM agt_workflows WHERE tenant_id=? AND deleted_at IS NULL ORDER BY name", [p.tenant_id])
        out = [r for r in rows if (self.can_manage(p, r) or r["published_version"]) and (templates is None or bool(r["is_template"]) == templates) and (not category or r["category"] == category)
               and (not q or q.lower() in (r["name"] + " " + (r["description"] or "")).lower())]
        return {"total": len(out), "items": [self._public(p, r) for r in out[offset: offset + limit]]}

    def update(self, p: Principal, ident: str, definition: dict | None = None, *, name: str | None = None, description: str | None = None, note: str = "") -> dict:
        r = self._row(p, ident)
        if not self.can_manage(p, r):
            raise Forbidden("only the workflow's owner or an administrator can change it")
        upd: dict = {"updated_at": now()}
        if name:
            upd["name"] = name.strip()
        if description is not None:
            upd["description"] = description[:600]
        if definition is not None:
            d = self.normalise(p, definition)
            cur = self._version(r["id"], r["current_version"])
            if checksum(d) != cur["checksum"]:
                if cur["state"] == "draft":
                    self.db.update("agt_workflow_versions", {"definition": jdumps(d), "checksum": checksum(d), "note": (note or "draft edited")[:300], "created_at": now()}, "id=?", [cur["id"]])
                else:                                               # published/retired versions are immutable: edits start a new draft
                    v = self.db.scalar("SELECT MAX(version) FROM agt_workflow_versions WHERE workflow_id=?", [r["id"]], default=0) + 1
                    self._add_version(r["id"], p, v, d, note or "new draft")
                    upd["current_version"] = v
        self.db.update("agt_workflows", upd, "id=?", [r["id"]])
        return self.get(p, r["id"])

    def publish(self, p: Principal, ident: str, version: int | None = None) -> dict:
        r = self._row(p, ident)
        if not self.can_manage(p, r):
            raise Forbidden("only the workflow's owner or an administrator can publish it")
        version = version or r["current_version"]
        v = self._version(r["id"], version)
        if not v:
            raise NotFound("version not found")
        self.normalise(p, jloads(v["definition"], {}))                  # re-validate: tools and agents may have changed since it was written
        if r["published_version"] and r["published_version"] != version:
            self.db.execute("UPDATE agt_workflow_versions SET state='retired' WHERE workflow_id=? AND version=?", [r["id"], r["published_version"]])
        self.db.execute("UPDATE agt_workflow_versions SET state='published' WHERE workflow_id=? AND version=?", [r["id"], version])
        self.db.update("agt_workflows", {"published_version": version, "status": "published", "updated_at": now()}, "id=?", [r["id"]])
        self.app.audit.record("agt.workflow_publish", actor=p.user_id, tenant_id=p.tenant_id, target=r["id"], detail={"version": version, "checksum": v["checksum"]})
        return self.get(p, r["id"])

    def unpublish(self, p: Principal, ident: str) -> dict:
        r = self._row(p, ident)
        if not self.can_manage(p, r):
            raise Forbidden("only the workflow's owner or an administrator can unpublish it")
        if r["published_version"]:
            self.db.execute("UPDATE agt_workflow_versions SET state='retired' WHERE workflow_id=? AND version=?", [r["id"], r["published_version"]])
        self.db.update("agt_workflows", {"published_version": None, "status": "draft", "updated_at": now()}, "id=?", [r["id"]])
        self.db.execute("UPDATE agt_schedules SET enabled=0 WHERE target_kind='workflow' AND target_id=?", [r["id"]])
        return self.get(p, r["id"])

    def archive(self, p: Principal, ident: str) -> dict:
        r = self._row(p, ident)
        if not self.can_manage(p, r):
            raise Forbidden("only the workflow's owner or an administrator can archive it")
        self.db.update("agt_workflows", {"deleted_at": now(), "status": "archived", "updated_at": now()}, "id=?", [r["id"]])
        self.db.execute("UPDATE agt_schedules SET enabled=0 WHERE target_kind='workflow' AND target_id=?", [r["id"]])
        return {"archived": r["id"]}

    def versions(self, p: Principal, ident: str) -> list[dict]:
        r = self._row(p, ident)
        if not self.can_manage(p, r):
            raise Forbidden("only the workflow's owner or an administrator can see its versions")
        return self.db.query("SELECT version,state,checksum,note,created_by,created_at FROM agt_workflow_versions WHERE workflow_id=? ORDER BY version DESC", [r["id"]])

    def version_definition(self, p: Principal, ident: str, version: int) -> dict:
        r = self._row(p, ident)
        if not self.can_manage(p, r):
            raise Forbidden("only the workflow's owner or an administrator can see its versions")
        v = self._version(r["id"], version)
        if not v:
            raise NotFound("version not found")
        return jloads(v["definition"], {})

    def rollback(self, p: Principal, ident: str, version: int, *, publish: bool = False) -> dict:
        r = self._row(p, ident)
        if not self.can_manage(p, r):
            raise Forbidden("only the workflow's owner or an administrator can roll back")
        d = self.normalise(p, self.version_definition(p, ident, version))
        v = self.db.scalar("SELECT MAX(version) FROM agt_workflow_versions WHERE workflow_id=?", [r["id"]], default=0) + 1
        self._add_version(r["id"], p, v, d, f"rollback to version {version}")
        self.db.update("agt_workflows", {"current_version": v, "updated_at": now()}, "id=?", [r["id"]])
        self.app.audit.record("agt.workflow_rollback", actor=p.user_id, tenant_id=p.tenant_id, target=r["id"], detail={"to": version, "new_version": v})
        return self.publish(p, ident, v) if publish else self.get(p, ident)

    def diff(self, p: Principal, ident: str, v1: int, v2: int) -> dict:
        a, b = self.version_definition(p, ident, v1), self.version_definition(p, ident, v2)
        sa, sb = {s["id"]: s for s in a["steps"]}, {s["id"]: s for s in b["steps"]}
        changed = []
        for sid in sorted(set(sa) & set(sb)):
            if sa[sid] != sb[sid]:
                fields = sorted(k for k in set(sa[sid]) | set(sb[sid]) if sa[sid].get(k) != sb[sid].get(k))
                changed.append({"step": sid, "fields": fields})
        return {"from": v1, "to": v2, "added_steps": sorted(set(sb) - set(sa)), "removed_steps": sorted(set(sa) - set(sb)), "changed_steps": changed,
                "inputs_changed": a.get("inputs") != b.get("inputs"), "outputs_changed": a.get("outputs") != b.get("outputs"), "identical": checksum(a) == checksum(b)}

    # ================================================================== templates (AGT022)
    def template_catalogue(self, p: Principal) -> list[dict]:
        out = [{"slug": k, "name": t["name"], "category": t["category"], "description": t["description"], "params": t["params"], "source": "built-in", "steps": len(t["definition"]["steps"])} for k, t in TEMPLATES.items()]
        for r in self.db.query("SELECT * FROM agt_workflows WHERE tenant_id=? AND is_template=1 AND deleted_at IS NULL", [p.tenant_id]):
            if r["published_version"] or self.can_manage(p, r):
                v = self._version(r["id"], r["published_version"] or r["current_version"])
                out.append({"slug": r["slug"], "name": r["name"], "category": r["category"], "description": r["description"], "params": {}, "source": "college", "steps": len(jloads(v["definition"], {}).get("steps", []))})
        return out

    @staticmethod
    def _fill_params(obj, params: dict):
        if isinstance(obj, str):
            m = re.fullmatch(r"\[\[(\w+)\]\]", obj)
            if m and m.group(1) in params:
                v = params[m.group(1)]
                return int(v) if isinstance(v, str) and v.isdigit() else v
            return re.sub(r"\[\[(\w+)\]\]", lambda mm: str(params.get(mm.group(1), mm.group(0))), obj)
        if isinstance(obj, list):
            return [WorkflowService._fill_params(x, params) for x in obj]
        if isinstance(obj, dict):
            return {k: WorkflowService._fill_params(v, params) for k, v in obj.items()}
        return obj

    def instantiate(self, p: Principal, template_slug: str, name: str, params: dict | None = None, *, slug: str | None = None) -> dict:
        p.require("agt.build")
        if template_slug in TEMPLATES:
            t = TEMPLATES[template_slug]
            base, merged, desc, cat = t["definition"], {**t["params"], **(params or {})}, t["description"], t["category"]
            unknown = set(params or {}) - set(t["params"])
            if unknown:
                raise ValidationError(f"unknown template parameter(s): {', '.join(sorted(unknown))}", detail={"parameters": t["params"]})
        else:
            r = self._row(p, template_slug)
            if not r["is_template"]:
                raise NotFound("template not found")
            v = self._version(r["id"], r["published_version"] or r["current_version"])
            base, merged, desc, cat = jloads(v["definition"], {}), {}, r["description"], r["category"]
        defn = self._fill_params(copy.deepcopy(base), merged)
        wf = self.create(p, name, defn, description=desc, category=cat, slug=slug)
        self.app.audit.record("agt.workflow_from_template", actor=p.user_id, tenant_id=p.tenant_id, target=wf["id"], detail={"template": template_slug})
        return wf

    def mark_template(self, p: Principal, ident: str, is_template: bool) -> dict:
        r = self._row(p, ident)
        if not self.can_manage(p, r):
            raise Forbidden("only the workflow's owner or an administrator can change this")
        self.db.update("agt_workflows", {"is_template": int(is_template), "updated_at": now()}, "id=?", [r["id"]])
        return self.get(p, r["id"])

    # ================================================================== execution (AGT008)
    def run(self, p: Principal, ident: str, inputs: dict | None = None, *, version: int | None = None, limits: dict | None = None, trigger: str = "api", schedule_id: str | None = None,
            recovery_of: str | None = None, wait: bool = True, parent: RunState | None = None) -> dict:
        p.require("agt.use")
        r = self._row(p, ident)
        if version and not self.can_manage(p, r):
            raise Forbidden("only the workflow's owner can run a specific (unpublished) version")
        ver = version or r["published_version"]
        if not ver and not self.can_manage(p, r):
            raise NotFound("workflow not found")
        if not ver:
            raise Conflict("this workflow has no published version; publish it before running it")
        v = self._version(r["id"], ver)
        if not v:
            raise NotFound("version not found")
        defn = jloads(v["definition"], {})
        inputs = inputs or {}
        problems = validate_schema(inputs, defn["inputs"])
        if problems:
            raise ValidationError("workflow inputs are invalid: " + "; ".join(problems[:5]), detail={"problems": problems})
        eff = clamp_limits({"max_steps": 60, "max_seconds": 300, **(limits or {})}, self.system.agents._ceilings(p.tenant_id)) if limits is None or p.can("agt.build") else None
        if eff is None:
            raise Forbidden("only builders may override limits for a run")
        if parent is None:
            self.system.engine._admit(p)
        rid = self.system.runs.create(p, workflow_id=r["id"], workflow_version=ver, goal=f"workflow: {r['name']}", inputs=inputs, limits=eff, trigger=trigger, schedule_id=schedule_id, recovery_of=recovery_of,
                                      parent_run_id=parent.id if parent else None, root_run_id=parent.root.id if parent else None, depth=parent.depth + 1 if parent else 0)
        self.app.audit.record("agt.run_start", actor=p.user_id, tenant_id=p.tenant_id, target=rid, detail={"workflow": r["slug"], "version": ver, "trigger": trigger})
        if not wait and parent is None:
            self.app.jobs.submit("agt.run", {"run_id": rid}, tenant_id=p.tenant_id)
            return self.system.runs.get(p, rid)
        self._execute(p, rid, r, defn, eff, parent=parent)
        return self.system.runs.get(p, rid)

    def run_by_id(self, p: Principal, workflow_id: str, inputs: dict, recovery_of: str | None = None) -> dict:
        return self.run(p, workflow_id, inputs, recovery_of=recovery_of)

    def run_as_child(self, ctx: ToolContext, slug: str, inputs: dict) -> dict:
        parent: RunState = ctx.run
        if parent.depth + 1 > parent.root.limits["max_depth"]:
            raise Forbidden("delegation depth limit reached", detail={"limit": "max_depth"})
        res = self.run(ctx.principal, slug, inputs, parent=parent, trigger="workflow")
        if res["status"] != "succeeded":
            raise ValidationError(f"the workflow did not finish ({res['status']})", detail={"child_run": res["id"]})
        return {"workflow": slug, "run_id": res["id"], "outputs": res["output"]}

    def execute_queued(self, run_id: str) -> None:
        r = self.system.runs.row(run_id)
        if not r or r["status"] != "queued":
            return
        p = self.app.users.principal(r["user_id"])
        wf = self.db.one("SELECT * FROM agt_workflows WHERE id=?", [r["workflow_id"]])
        defn = jloads(self._version(wf["id"], r["workflow_version"])["definition"], {})
        self._execute(p, run_id, wf, defn, jloads(r["limits"], {}))

    def resume(self, p: Principal, run_id: str, *, extend: dict | None = None) -> dict:
        r = self.system.runs.row(run_id)
        wf = self.db.one("SELECT * FROM agt_workflows WHERE id=?", [r["workflow_id"]])
        limits = jloads(r["limits"], {})
        if extend:
            if not (p.can("agt.build") or p.can("agt.admin")):
                raise Forbidden("only builders may extend limits when resuming")
            limits = clamp_limits({**limits, **extend}, self.system.agents._ceilings(p.tenant_id))
        defn = jloads(self._version(wf["id"], r["workflow_version"])["definition"], {})
        st = jloads(r["state"], {})
        st["recoveries"] = st.get("recoveries", 0) + 1
        self.db.update("agt_runs", {"state": jdumps(st), "limits": jdumps(limits), "error": None, "finished_at": None}, "id=?", [run_id])
        self._execute(p, run_id, wf, defn, limits, resuming=True)
        return self.system.runs.get(p, run_id)

    def resume_after_decision(self, run_id: str, approval: dict) -> dict:
        r = self.system.runs.row(run_id)
        if not r or r["status"] != "awaiting_approval":
            raise Conflict("the run is no longer waiting for approval")
        p = self.app.users.principal(r["user_id"])
        wf = self.db.one("SELECT * FROM agt_workflows WHERE id=?", [r["workflow_id"]])
        defn = jloads(self._version(wf["id"], r["workflow_version"])["definition"], {})
        self._execute(p, run_id, wf, defn, jloads(r["limits"], {}), resuming=True, decision=approval)
        return self.system.runs.get(p, run_id)

    # ------------------------------------------------------------------ the executor
    def _execute(self, p: Principal, run_id: str, wf: dict, defn: dict, limits: dict, *, parent: RunState | None = None, resuming: bool = False, decision: dict | None = None) -> None:
        store = self.system.runs
        rs = RunState(run_id, p.tenant_id, p.user_id, limits, store=store, agent=None, depth=parent.depth + 1 if parent else 0, root=parent.root if parent else None, parent_id=parent.id if parent else None)
        row = store.row(run_id)
        state = jloads(row["state"], {}) if resuming else {}
        if resuming:
            rs.load_usage(jloads(row["usage"], {}))
        state.setdefault("outputs", {})
        state.setdefault("status", {})
        if parent is not None:
            rs.approval_mode = "deny"
        store.set_status(run_id, "running")
        status, output, error = "succeeded", None, None
        try:
            output = self._run_graph(p, rs, defn, jloads(row["input"], {}), state, decision)
        except ApprovalPending:
            return
        except RunCancelled:
            status, error = "cancelled", {"code": "cancelled", "message": "the run was cancelled"}
        except LimitExceeded as exc:
            status, error = ("timed_out" if exc.which == "max_seconds" else "limit_exceeded"), {"code": f"limit:{exc.which}", "message": exc.message, "detail": exc.detail}
            output = {"partial": True, "completed_steps": sorted(k for k, v in state["outputs"].items() if v["status"] == "ok")}
        except WorkflowFailure as exc:
            status, error = "failed", {"code": exc.fail_code, "message": exc.message, "step": exc.step, "retryable": exc.retryable}
            output = {"partial": True, "completed_steps": sorted(k for k, v in state["outputs"].items() if v["status"] == "ok")}
        except ExprError as exc:
            status, error = "failed", {"code": "bad_expression", "message": exc.message, "retryable": False}
        except Exception as exc:  # noqa: BLE001
            status, error = "failed", {"code": "internal_error", "message": "the workflow failed unexpectedly", "type": exc.__class__.__name__, "retryable": True}
        store.set_status(run_id, status, output=output, error=jdumps(error) if error else None, usage=rs.usage(), state=state if status != "succeeded" else {})
        self.system.memory.purge_run(run_id)
        self.app.audit.record("agt.run_end", actor=p.user_id, tenant_id=p.tenant_id, target=run_id, outcome="ok" if status == "succeeded" else status, detail={"steps": rs.steps, "error": (error or {}).get("code")})
        self.app.metering.record("agt.runs", 1, tenant_id=p.tenant_id, user_id=p.user_id, dimension=status)

    def _ctx(self, state: dict, inputs: dict, extra: dict | None = None) -> dict:
        steps = {sid: {"output": o.get("output"), "status": o.get("status"), "error": o.get("error")} for sid, o in state["outputs"].items()}
        return {"inputs": inputs, "steps": steps, "vars": state.get("vars", {}), **(extra or {})}

    def _run_graph(self, p: Principal, rs: RunState, defn: dict, inputs: dict, state: dict, decision: dict | None) -> dict:
        steps = {s["id"]: s for s in defn["steps"]}
        for sid, o in list(state["outputs"].items()):                     # a resumed run repeats steps that failed (or were skipped because of a failure), never the finished ones
            if sid in steps and ((o["status"] == "failed" and steps[sid].get("on_error", "fail") == "fail") or str(o.get("error") or "").startswith("skipped: step")):
                state["outputs"].pop(sid, None)
                state["status"].pop(sid, None)
        waves = self._topo({sid: s["needs"] for sid, s in steps.items()})
        if decision is not None:
            self._apply_decision(p, rs, steps, state, inputs, decision)
        for wave in waves:
            todo = [sid for sid in wave if sid not in state["outputs"]]
            if not todo:
                continue
            rs.check_deadline()
            self.system.runs.raise_if_cancelled(rs.id)
            runnable = []
            for sid in todo:
                s = steps[sid]
                blocked = [n for n in s["needs"] if state["status"].get(n) == "failed" and (steps[n].get("on_error", "fail") != "continue")]
                if blocked:
                    state["outputs"][sid] = {"output": None, "status": "skipped", "error": f"skipped: step '{blocked[0]}' failed"}
                    state["status"][sid] = "skipped"
                    continue
                if s.get("when") and not self._truthy(s["when"], self._ctx(state, inputs)):
                    state["outputs"][sid] = {"output": None, "status": "skipped", "error": None}
                    state["status"][sid] = "skipped"
                    self.system.runs.log_step(rs, "workflow_step", sid, {"when": s["when"]}, None, status="skipped")
                    continue
                runnable.append(sid)
            results = self._run_wave(p, rs, steps, runnable, inputs, state)
            for sid, res in results.items():
                state["outputs"][sid] = res
                state["status"][sid] = res["status"]
            self.system.runs.save_checkpoint(rs, state)
            failed = [sid for sid, r in results.items() if r["status"] == "failed" and steps[sid].get("on_error", "fail") == "fail"]
            if failed:
                r = results[failed[0]]
                raise WorkflowFailure(r.get("code") or "step_failed", f"step '{failed[0]}' failed: {r['error']}", step=failed[0], retryable=bool(r.get("retryable")))
        ctx = self._ctx(state, inputs)
        outputs = {k: render(v, ctx) for k, v in defn.get("outputs", {}).items()}
        return outputs

    @staticmethod
    def _truthy(expr: str, ctx: dict) -> bool:
        return bool(safe_eval(expr, ctx))

    def _run_wave(self, p, rs, steps, ids, inputs, state) -> dict:
        if not ids:
            return {}
        if len(ids) == 1:
            return {ids[0]: self._run_step(p, rs, steps[ids[0]], inputs, state)}
        out = {}
        with ThreadPoolExecutor(max_workers=min(MAX_PARALLEL, len(ids))) as ex:
            futs = {sid: ex.submit(self._run_step, p, rs, steps[sid], inputs, state) for sid in ids}
            pending = None
            for sid, f in futs.items():
                try:
                    out[sid] = f.result()
                except ApprovalPending as exc:
                    pending = exc
            if pending:
                raise pending
        return out

    def _run_step(self, p: Principal, rs: RunState, s: dict, inputs: dict, state: dict) -> dict:
        sid, t0 = s["id"], time.perf_counter()
        rs.check_deadline()
        with rs.lock:
            rs.steps += 1
            if rs.steps > rs.limits["max_steps"]:
                raise LimitExceeded("max_steps", rs.steps, rs.limits["max_steps"])
        retry = s.get("retry") or {}
        attempts = 1 + int(retry.get("max", 0))
        last_err, last_code = "", None
        for attempt in range(1, attempts + 1):
            try:
                out = self._do(p, rs, s, self._ctx(state, inputs), state)
                self.system.runs.log_step(rs, "workflow_step", sid, {"type": s["type"]}, out, attempt=attempt, latency_ms=(time.perf_counter() - t0) * 1000)
                return {"output": out, "status": "ok", "error": None, "attempts": attempt}
            except (ApprovalPending, RunCancelled, LimitExceeded):
                raise
            except SilasError as exc:
                last_err, last_code = exc.message, getattr(exc, "code", None)
                self.system.runs.log_step(rs, "workflow_step", sid, {"type": s["type"]}, None, status="error", error=exc.message, attempt=attempt, latency_ms=(time.perf_counter() - t0) * 1000)
                if attempt < attempts:
                    bs = float(retry.get("backoff_s", 0))
                    if bs:
                        time.sleep(min(bs * attempt, 30))
        oe = s.get("on_error", "fail")
        if isinstance(oe, dict):
            fb = oe["fallback"]
            try:
                out = self._do(p, rs, {**fb, "id": sid + "_fallback"}, self._ctx(state, inputs), state)
                self.system.runs.log_step(rs, "workflow_step", sid + "_fallback", {"type": "transform"}, out, flags=["fallback"])
                return {"output": out, "status": "ok", "error": None, "fallback": True}
            except SilasError as exc:
                last_err = exc.message
        return {"output": None, "status": "failed", "error": last_err, "code": last_code, "retryable": True}

    def _do(self, p: Principal, rs: RunState, s: dict, ctx: dict, state: dict):
        t = s["type"]
        if t == "transform":
            return render(s["set"], ctx)
        if t == "condition":
            return {"result": bool(safe_eval(s["if"], ctx))}
        if t == "tool":
            args = render(s.get("input", {}), ctx)
            gate = s.get("approved_by")
            pre = bool(gate and (state["outputs"].get(gate, {}).get("output") or {}).get("approved") is True)
            return self._call_tool(p, rs, s["id"], s["tool"], args, state, pre_approved=pre)
        if t == "agent":
            goal = render(s["goal"], ctx)
            if not isinstance(goal, str) or len(goal.strip()) < 3:
                raise ValidationError(f"step '{s['id']}': the goal rendered empty")
            res = self.system.engine.run(p, s["agent"], goal, inputs=render(s.get("inputs", {}), ctx), limits=None, trigger="workflow", parent=rs)
            if res["status"] != "succeeded":
                raise ValidationError(f"agent '{s['agent']}' did not finish: {(res.get('error') or {}).get('message', res['status'])}", detail={"child_run": res["id"]})
            return res["output"]
        if t == "approval":
            return self._approval(p, rs, s, ctx, state)
        if t == "foreach":
            items = safe_eval(s["items"], ctx)
            if not isinstance(items, list):
                raise ValidationError(f"step '{s['id']}': 'items' must evaluate to a list")
            if len(items) > MAX_FOREACH:
                raise ValidationError(f"step '{s['id']}': at most {MAX_FOREACH} items may be processed")
            outs = []
            for i, it in enumerate(items):
                rs.check_deadline()
                inner = {**s["do"], "id": f"{s['id']}_{i}"}
                outs.append(self._do(p, rs, inner, {**ctx, "item": it, "index": i}, state))
            return outs
        raise ValidationError(f"unknown step type {t}")

    def _call_tool(self, p: Principal, rs: RunState, sid: str, tool: str, args: dict, state: dict, pre_approved: bool = False):
        ctx = ToolContext(self.app, p, self.system, rs, None)
        res = self.system.invoker.invoke(ctx, tool, args, approved=pre_approved or state.get("approved_steps", {}).get(sid) is True)
        if res.needs_approval:
            if rs.approval_mode == "deny":
                raise ValidationError(f"'{tool}' needs human approval, which is not available inside a nested run")
            self._pause(p, rs, sid, tool, args, state)
            raise ApprovalPending("waiting for approval")
        if not res.ok:
            raise ValidationError(res.error or "tool failed", detail={"tool": tool, "code": res.error_code})
        return res.output

    def _pause(self, p, rs, sid, tool, args, state, summary=None, role=None):
        role = role or str(self.app.config.get(f"agt.approval_role.{tool}", p.tenant_id, self.app.config.get("agt.approval_role", p.tenant_id, "staff")))
        apr = self.system.approvals.request(p, rs.id, step_key=sid, tool=tool, summary=summary or f"Workflow step '{sid}' wants to run '{tool}'", payload={"step": sid, "tool": tool, "input": args}, required_role=role)
        state["pending"] = {"approval_id": apr["id"], "step": sid, "tool": tool}
        self.system.runs.log_step(rs, "approval", sid, args, {"approval_id": apr["id"], "required_role": role}, status="pending")
        self.system.runs.save_checkpoint(rs, state)
        self.system.runs.set_status(rs.id, "awaiting_approval", state=state, usage=rs.usage())

    def _approval(self, p, rs, s, ctx, state):
        if rs.approval_mode == "deny":
            raise ValidationError("approval steps are not available inside a nested run")
        summary = render(s["summary"], ctx)
        self._pause(p, rs, s["id"], "approval", {"summary": summary}, state, summary=str(summary), role=str(render(s.get("required_role", "staff"), ctx)))
        raise ApprovalPending("waiting for approval")

    def _apply_decision(self, p, rs, steps, state, inputs, apr: dict) -> None:
        pend = state.pop("pending", None)
        if not pend:
            return
        sid, s = pend["step"], steps[pend["step"]]
        if s["type"] == "approval":
            res = {"output": {"approved": apr["status"] == "approved", "decided_by": apr["decided_by"], "reason": apr.get("reason"), "status": apr["status"]}, "status": "ok", "error": None}
            self.system.runs.log_step(rs, "approval", sid, {"summary": apr["summary"]}, res["output"], status="ok" if apr["status"] == "approved" else "rejected")
            state["outputs"][sid], state["status"][sid] = res, "ok"
            if apr["status"] != "approved" and s.get("on_reject", "continue") == "fail":
                raise WorkflowFailure("approval_rejected", f"approval '{sid}' was {apr['status']}: {apr.get('reason') or ''}", step=sid)
        else:
            if apr["status"] == "approved":
                state.setdefault("approved_steps", {})[sid] = True
            else:
                state["outputs"][sid] = {"output": None, "status": "failed", "error": f"a person declined this action: {apr.get('reason') or 'no reason given'}", "code": "approval_rejected"}
                state["status"][sid] = "failed"
                self.system.runs.log_step(rs, "approval", sid, pend, {"decision": apr["status"]}, status="rejected")
