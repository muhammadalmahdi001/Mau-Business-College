"""INS024 Institutional Workflow Assistance.

Institutional processes - leave requests, deferment, supplementary-examination applications, change of programme, equipment requests - are defined once as approved ``process`` records:
the information the person must give, the steps, who performs each step, how many days each may take, and where a decision sends the case next (with conditions, for example "amounts
over 50,000 also need the Principal").  A *case* is one person's run through a process.

The engine enforces what paper forms only hope for: the right role acts on each step, nobody approves their own case, required information is present before a step can be completed,
a rejection needs a reason, an overdue step is detected and reported, and every move is recorded with who, when and why.  ``next_action`` tells the person exactly what is waiting and on whom.
"""
from __future__ import annotations

import datetime as dt
import re
from typing import Any

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, Forbidden, NotFound, ValidationError
from .common import DAY_S, EAT, Finding, add_working_days, as_list, choice_field, clip, fmt_date, need, norm, parse_date, ref_no, text_field, toks
from .records import KindSpec, Rec, RecordStore

STEP_ROLES = ("requester", "trainer", "staff", "registrar", "admin")
ACTIONS = ("form", "approve", "task", "upload", "notify")
FIELD_TYPES = ("text", "number", "date", "choice", "bool")
OPS = {"==": lambda a, b: a == b, "!=": lambda a, b: a != b, ">": lambda a, b: a is not None and a > b, ">=": lambda a, b: a is not None and a >= b, "<": lambda a, b: a is not None and a < b,
       "<=": lambda a, b: a is not None and a <= b, "in": lambda a, b: a in b, "not_in": lambda a, b: a not in b, "contains": lambda a, b: a is not None and b in a}
ROLE_SATISFIES = {"requester": {"student", "trainer", "staff", "registrar", "admin"}, "trainer": {"trainer", "staff", "registrar", "admin"}, "staff": {"staff", "registrar", "admin"}, "registrar": {"registrar", "admin"}, "admin": {"admin"}}


def eval_condition(cond: Any, data: dict) -> bool:
    if cond is None or cond == {}:
        return True
    if "all" in cond:
        return all(eval_condition(c, data) for c in cond["all"])
    if "any" in cond:
        return any(eval_condition(c, data) for c in cond["any"])
    if "not" in cond:
        return not eval_condition(cond["not"], data)
    op = OPS[cond["op"]]
    left = data.get(cond["field"])
    right = cond["value"]
    try:
        return bool(op(left, right))
    except TypeError:
        return False


def _check_condition(cond: Any, fields: set[str], where: str) -> None:
    if cond is None:
        return
    need(isinstance(cond, dict), f"{where}: a condition must be an object")
    for k in ("all", "any"):
        if k in cond:
            need(isinstance(cond[k], list) and cond[k], f"{where}: '{k}' needs a list")
            for c in cond[k]:
                _check_condition(c, fields, where)
            return
    if "not" in cond:
        _check_condition(cond["not"], fields, where)
        return
    need(cond.get("op") in OPS, f"{where}: unknown operator '{cond.get('op')}'", allowed=sorted(OPS))
    need(cond.get("field") in fields, f"{where}: condition refers to unknown field '{cond.get('field')}'")
    need("value" in cond, f"{where}: a condition needs a 'value'")


def validate_process(d: dict) -> dict:
    out = {"name": text_field(d, "name", max_len=160), "description": text_field(d, "description", max_len=800, required=False), "roles_can_start": [r for r in as_list(d.get("roles_can_start"), "roles_can_start") if r in STEP_ROLES] or ["student"]}
    fields, names = [], set()
    for f in d.get("start_fields") or []:
        need(isinstance(f, dict) and f.get("name"), "every start field needs a 'name'")
        t = f.get("type", "text")
        need(t in FIELD_TYPES, f"field '{f['name']}': type must be one of {FIELD_TYPES}")
        need(re.fullmatch(r"[a-z][a-z0-9_]{0,40}", f["name"]), f"field name '{f['name']}' must be lower-case letters, digits and underscores")
        need(f["name"] not in names, f"field '{f['name']}' is listed twice")
        names.add(f["name"])
        if t == "choice":
            need(isinstance(f.get("choices"), list) and f["choices"], f"field '{f['name']}': choices are required")
        fields.append({"name": f["name"], "label": clip(f.get("label", f["name"]), 120), "type": t, "required": bool(f.get("required", True)), "choices": f.get("choices"), "max": f.get("max")})
    out["start_fields"] = fields
    steps, keys = [], set()
    for s in d.get("steps") or []:
        need(isinstance(s, dict) and s.get("key") and s.get("title"), "every step needs a 'key' and a 'title'")
        need(re.fullmatch(r"[a-z][a-z0-9_]{0,40}", s["key"]), f"step key '{s['key']}' must be lower-case letters, digits and underscores")
        need(s["key"] not in keys, f"step '{s['key']}' is listed twice")
        keys.add(s["key"])
        role, action = s.get("role", "staff"), s.get("action", "approve")
        need(role in STEP_ROLES, f"step '{s['key']}': role must be one of {STEP_ROLES}")
        need(action in ACTIONS, f"step '{s['key']}': action must be one of {ACTIONS}")
        steps.append({"key": s["key"], "title": clip(s["title"], 160), "role": role, "action": action, "sla_days": int(s.get("sla_days", 3)), "requires": [r for r in as_list(s.get("requires"), "requires")],
                      "next": s.get("next"), "reject_goto": s.get("reject_goto"), "can_reject": bool(s.get("can_reject", action == "approve")), "instructions": clip(s.get("instructions", ""), 500)})
    need(steps, "a process needs steps")
    out["steps"] = steps
    out["start"] = d.get("start") or steps[0]["key"]
    need(out["start"] in keys, "'start' must name a step")
    allowed_fields = names | {"decision", "note"}
    for s in steps:
        need(0 <= s["sla_days"] <= 120, f"step '{s['key']}': sla_days must be 0 to 120")
        for r in s["requires"]:
            need(r in names or r in allowed_fields or re.fullmatch(r"[a-z][a-z0-9_]{0,40}", r), f"step '{s['key']}': required field '{r}' is not valid")
        nxt = s["next"]
        if nxt is None:
            idx = [x["key"] for x in steps].index(s["key"])
            s["next"] = [{"goto": steps[idx + 1]["key"] if idx + 1 < len(steps) else "end"}]
        else:
            need(isinstance(nxt, list) and nxt, f"step '{s['key']}': 'next' must be a list of transitions")
            for t in nxt:
                need(isinstance(t, dict) and (t.get("goto") in keys or t.get("goto") == "end"), f"step '{s['key']}': a transition goes to an unknown step '{t.get('goto') if isinstance(t, dict) else t}'")
                _check_condition(t.get("if"), allowed_fields | {r for st in steps for r in st["requires"]}, f"step '{s['key']}'")
        rg = s["reject_goto"]
        need(rg is None or rg in keys or rg == "end", f"step '{s['key']}': reject_goto goes to an unknown step")
    state: dict[str, int] = {}
    by = {s["key"]: s for s in steps}

    def dfs(k: str):
        need(state.get(k) != 1, f"the 'next' transitions loop back at step '{k}' (use reject_goto for a send-back)")
        if state.get(k) == 2:
            return
        state[k] = 1
        for t in by[k]["next"]:
            if t["goto"] != "end":
                dfs(t["goto"])
        state[k] = 2
    dfs(out["start"])
    unreachable = sorted(keys - set(state))
    need(not unreachable, f"steps {unreachable} can never be reached from the start")
    return out


class ProcessService:
    def __init__(self, app, store: RecordStore, calendar):
        self.app, self.store, self.calendar, self.db = app, store, calendar, app.db
        store.register_kind(KindSpec("process", "Institutional process", validate_process, search_fields=("name", "description", "steps"),
                                     description="A workflow: the information needed, the steps, who does each, the time allowed and where each decision leads.",
                                     example={"name": "Deferment of studies", "roles_can_start": ["student"], "start_fields": [{"name": "reason", "type": "text"}, {"name": "terms", "type": "number"}],
                                              "steps": [{"key": "hod", "title": "Head of department reviews", "role": "staff", "sla_days": 3}, {"key": "registrar", "title": "Registrar approves", "role": "registrar", "sla_days": 2, "next": [{"goto": "end"}]}]}))

    # ------------------------------------------------------------------ helpers
    def _process(self, tenant_id: str, key: str) -> Rec:
        rec = self.store.live_one(tenant_id, "process", key)
        if rec is None:
            hits = self.store.find(tenant_id, "process", key, limit=1, min_score=0.5)
            if not hits:
                raise NotFound(f"no live process '{key[:60]}'")
            rec = hits[0][0]
        return rec

    def processes(self, p: Principal) -> list[dict]:
        return [{"key": r.key, "name": r.title, "description": r.data["description"] or None, "start_fields": r.data["start_fields"], "can_start": any(p.role in ROLE_SATISFIES.get(x, ()) or x == p.role for x in r.data["roles_can_start"]),
                 "steps": [{"title": s["title"], "role": s["role"], "sla_days": s["sla_days"]} for s in r.data["steps"]], "version": r.version} for r in self.store.live(p.tenant_id, "process")]

    @staticmethod
    def _validate_fields(spec: list[dict], data: dict) -> dict:
        clean: dict = {}
        extra = set(data) - {f["name"] for f in spec}
        need(not extra, f"unknown field(s) {sorted(extra)}", allowed=[f["name"] for f in spec])
        for f in spec:
            v = data.get(f["name"])
            if v in (None, ""):
                need(not f["required"], f"'{f['label']}' is required", field=f["name"])
                continue
            t = f["type"]
            if t == "number":
                need(isinstance(v, (int, float)) and not isinstance(v, bool), f"'{f['label']}' must be a number", field=f["name"])
                need(f.get("max") is None or v <= f["max"], f"'{f['label']}' is above the maximum of {f['max']}", field=f["name"])
            elif t == "date":
                ts = parse_date(v)
                need(ts is not None, f"'{f['label']}' must be a date (YYYY-MM-DD)", field=f["name"])
                v = dt.datetime.fromtimestamp(ts, EAT).strftime("%Y-%m-%d")
            elif t == "bool":
                need(isinstance(v, bool), f"'{f['label']}' must be true or false", field=f["name"])
            elif t == "choice":
                need(v in f["choices"], f"'{f['label']}' must be one of {f['choices']}", field=f["name"])
            else:
                need(isinstance(v, str) and len(v) <= int(f.get("max") or 2000), f"'{f['label']}' must be text of at most {int(f.get('max') or 2000)} characters", field=f["name"])
            clean[f["name"]] = v
        return clean

    def _due(self, tenant_id: str, sla_days: int, start: float | None = None) -> float | None:
        if not sla_days:
            return None
        return add_working_days(start if start is not None else now(), sla_days, self.calendar.holidays(tenant_id))

    def _activate(self, case: dict, proc: Rec, step_key: str, seq: int) -> dict:
        s = next(x for x in proc.data["steps"] if x["key"] == step_key)
        sid = new_id("insst")
        self.db.insert("ins_case_steps", {"id": sid, "case_id": case["id"], "tenant_id": case["tenant_id"], "step_key": step_key, "role": s["role"], "action": s["action"], "status": "active", "due_at": self._due(case["tenant_id"], s["sla_days"]),
                                          "activated_at": now(), "seq": seq})
        self.app.events.publish("ins.case.step_active", {"case": case["ref"], "step": step_key, "role": s["role"]}, tenant_id=case["tenant_id"])
        return {"id": sid, "step_key": step_key}

    # ------------------------------------------------------------------ starting and advancing
    def start_case(self, p: Principal, process_key: str, data: dict, *, subject_user_id: str | None = None) -> dict:
        proc = self._process(p.tenant_id, process_key)
        d = proc.data
        if not any(p.role == r or (r == "student" and p.role == "student") or (r in ROLE_SATISFIES and p.role in ROLE_SATISFIES[r] and r != "requester") for r in d["roles_can_start"]) and not p.can("ins.desk"):
            raise Forbidden(f"this process is started by {', '.join(d['roles_can_start'])}")
        subject = subject_user_id or p.user_id
        if subject != p.user_id and not p.can("ins.desk"):
            raise Forbidden("only desk staff can open a case for someone else")
        clean = self._validate_fields(d["start_fields"], data or {})
        dup = self.db.scalar("SELECT COUNT(*) FROM ins_cases WHERE tenant_id=? AND subject_user_id=? AND process_key=? AND status='open'", [p.tenant_id, subject, proc.key], default=0)
        if dup >= int(self.app.config.get("ins.max_open_cases_per_process", p.tenant_id, 1)):
            raise Conflict("you already have an open case for this process", detail={"process": proc.key})
        cid, ts = new_id("insc"), now()
        case = {"id": cid, "tenant_id": p.tenant_id, "ref": ref_no(self.db, p.tenant_id, "CASE", "case"), "process_key": proc.key, "process_version": proc.version, "subject_user_id": subject, "opened_by": p.user_id,
                "status": "open", "current_steps": "[]", "data": jdumps(clean), "outcome": None, "due_at": None, "created_at": ts, "updated_at": ts, "closed_at": None}
        self.db.insert("ins_cases", case)
        st = self._activate(case, proc, d["start"], 0)
        self.db.update("ins_cases", {"current_steps": jdumps([d["start"]])}, "id=?", [cid])
        self.app.audit.record("ins.case_start", actor=p.user_id, tenant_id=p.tenant_id, target=case["ref"], detail={"process": proc.key})
        return self.get(p, cid)

    def _case(self, p: Principal, cid: str) -> dict:
        row = self.db.one("SELECT * FROM ins_cases WHERE tenant_id=? AND (id=? OR ref=?)", [p.tenant_id, cid, cid])
        if not row or not (row["subject_user_id"] == p.user_id or row["opened_by"] == p.user_id or p.can("ins.desk") or self._has_step(p, row["id"])):
            raise NotFound("case not found")
        return row

    def _has_step(self, p: Principal, case_id: str) -> bool:
        return bool(self.db.scalar("SELECT COUNT(*) FROM ins_case_steps WHERE case_id=? AND (completed_by=? OR assignee_id=?)", [case_id, p.user_id, p.user_id], default=0))

    @staticmethod
    def _role_ok(p: Principal, step_role: str, case: dict) -> bool:
        if step_role == "requester":
            return p.user_id == case["subject_user_id"]
        return p.role in ROLE_SATISFIES.get(step_role, {step_role})

    def advance(self, p: Principal, cid: str, step_key: str, action: str = "complete", *, note: str = "", data: dict | None = None) -> dict:
        case = self._case(p, cid)
        if case["status"] != "open":
            raise Conflict(f"this case is {case['status']}")
        proc = self._process(p.tenant_id, case["process_key"])
        step = self.db.one("SELECT * FROM ins_case_steps WHERE case_id=? AND step_key=? AND status IN ('active','waiting_info') ORDER BY seq DESC", [case["id"], step_key])
        if not step:
            raise Conflict(f"step '{step_key}' is not waiting for action")
        sdef = next(s for s in proc.data["steps"] if s["key"] == step_key)
        if action not in ("complete", "approve", "reject", "request_info"):
            raise ValidationError("action must be complete, approve, reject or request_info")
        if step["status"] == "waiting_info":
            raise Conflict("this step is waiting for the requester to provide more information")
        if not self._role_ok(p, sdef["role"], case):
            raise Forbidden(f"this step is for {sdef['role']}", detail={"step": step_key})
        if sdef["role"] != "requester" and p.user_id == case["subject_user_id"] and sdef["action"] in ("approve", "task"):
            raise Forbidden("you cannot act on your own case", detail={"separation_of_duties": True})
        note = clip(note or "", 1500)
        cur = jloads(case["data"], {})
        if action in ("complete", "approve"):
            merged = {**cur, **(data or {})}
            missing = [r for r in sdef["requires"] if merged.get(r) in (None, "")]
            if missing:
                raise ValidationError("this step needs more information before it can be completed", detail={"missing": missing})
            cur = merged
        if action in ("reject", "request_info") and len(note.strip()) < 5:
            raise ValidationError("give a reason (at least a few words)")
        if action == "reject" and not sdef["can_reject"]:
            raise Forbidden("this step cannot reject; use request_info")
        ts = now()
        if action == "request_info":
            self.db.update("ins_case_steps", {"status": "waiting_info", "note": note}, "id=?", [step["id"]])
            self.db.update("ins_cases", {"updated_at": ts}, "id=?", [case["id"]])
            self.app.events.publish("ins.case.info_requested", {"case": case["ref"], "step": step_key}, tenant_id=p.tenant_id)
            return self.get(p, cid)
        decision = {"complete": "completed", "approve": "approved", "reject": "rejected"}[action]
        self.db.update("ins_case_steps", {"status": "rejected" if action == "reject" else "done", "completed_at": ts, "completed_by": p.user_id, "decision": decision, "note": note, "data": jdumps(data or {})}, "id=?", [step["id"]])
        goto = sdef["reject_goto"] if action == "reject" else next((t["goto"] for t in sdef["next"] if eval_condition(t.get("if"), cur)), "end")
        if action == "reject" and goto is None:
            goto = "end"
        seq = (self.db.scalar("SELECT MAX(seq) FROM ins_case_steps WHERE case_id=?", [case["id"]], default=0) or 0) + 1
        upd = {"data": jdumps(cur), "updated_at": ts}
        if goto == "end":
            upd.update({"status": "closed", "closed_at": ts, "outcome": "rejected" if action == "reject" else "completed", "current_steps": "[]"})
        else:
            self._activate(case, proc, goto, seq)
            upd["current_steps"] = jdumps([goto])
        self.db.update("ins_cases", upd, "id=?", [case["id"]])
        self.app.audit.record("ins.case_step", actor=p.user_id, tenant_id=p.tenant_id, target=case["ref"], detail={"step": step_key, "decision": decision, "goto": goto})
        if goto == "end":
            self.app.events.publish("ins.case.closed", {"case": case["ref"], "outcome": upd["outcome"], "subject": case["subject_user_id"]}, tenant_id=p.tenant_id)
        return self.get(p, cid)

    def respond(self, p: Principal, cid: str, data: dict, note: str = "") -> dict:
        case = self._case(p, cid)
        if p.user_id != case["subject_user_id"]:
            raise Forbidden("only the person the case is about can respond to a request for information")
        step = self.db.one("SELECT * FROM ins_case_steps WHERE case_id=? AND status='waiting_info'", [case["id"]])
        if not step:
            raise Conflict("nothing is waiting for your information")
        proc = self._process(p.tenant_id, case["process_key"])
        merged = {**jloads(case["data"], {}), **{k: v for k, v in (data or {}).items() if re.fullmatch(r"[a-z][a-z0-9_]{0,40}", k)}}
        sdef = next(s for s in proc.data["steps"] if s["key"] == step["step_key"])
        self.db.update("ins_case_steps", {"status": "active", "due_at": self._due(p.tenant_id, sdef["sla_days"]), "activated_at": now(), "note": None}, "id=?", [step["id"]])
        self.db.update("ins_cases", {"data": jdumps(merged), "updated_at": now()}, "id=?", [case["id"]])
        self.app.events.publish("ins.case.info_provided", {"case": case["ref"], "step": step["step_key"]}, tenant_id=p.tenant_id)
        return self.get(p, cid)

    def cancel(self, p: Principal, cid: str, reason: str = "") -> dict:
        case = self._case(p, cid)
        if case["status"] != "open":
            raise Conflict(f"this case is already {case['status']}")
        if p.user_id != case["subject_user_id"] and p.role != "admin":
            raise Forbidden("only the person the case is about, or an administrator, can cancel it")
        ts = now()
        self.db.execute("UPDATE ins_case_steps SET status='skipped' WHERE case_id=? AND status IN ('active','waiting_info','waiting')", [case["id"]])
        self.db.update("ins_cases", {"status": "closed", "outcome": "cancelled", "closed_at": ts, "updated_at": ts, "current_steps": "[]"}, "id=?", [case["id"]])
        self.app.audit.record("ins.case_cancel", actor=p.user_id, tenant_id=p.tenant_id, target=case["ref"], detail={"reason": clip(reason, 200)})
        return self.get(p, cid)

    def reassign(self, p: Principal, cid: str, step_key: str, assignee_id: str | None) -> dict:
        p.require("ins.desk")
        case = self._case(p, cid)
        self.db.execute("UPDATE ins_case_steps SET assignee_id=? WHERE case_id=? AND step_key=? AND status IN ('active','waiting_info')", [assignee_id, case["id"], step_key])
        return self.get(p, cid)

    # ------------------------------------------------------------------ views
    def next_action(self, p: Principal, case: dict, steps: list[dict], proc: Rec) -> dict | None:
        active = [s for s in steps if s["status"] in ("active", "waiting_info")]
        if not active:
            return None
        s = active[-1]
        sdef = next(x for x in proc.data["steps"] if x["key"] == s["step_key"])
        who = "you" if self._role_ok(p, s["role"], case) and (s["role"] != "requester" or p.user_id == case["subject_user_id"]) else ("the " + {"requester": "applicant", "staff": "department staff", "registrar": "Registrar", "admin": "administrator", "trainer": "trainer"}[s["role"]])
        if s["status"] == "waiting_info":
            return {"step": s["step_key"], "title": sdef["title"], "waiting_on": "the applicant" if who != "you" else "you", "text": f"More information was requested: {s['note']}", "overdue": False}
        due = s["due_at"]
        return {"step": s["step_key"], "title": sdef["title"], "waiting_on": who, "role": s["role"], "due": fmt_date(due, weekday=False) if due else None, "overdue": bool(due and due < now()),
                "text": f"Waiting for {who} to {sdef['title'].lower()}" + (f" by {fmt_date(due, weekday=False)}" if due else "") + (f". {sdef['instructions']}" if sdef["instructions"] else "."), "requires": sdef["requires"]}

    def get(self, p: Principal, cid: str) -> dict:
        case = self._case(p, cid)
        proc = self._process(p.tenant_id, case["process_key"])
        steps = self.db.query("SELECT * FROM ins_case_steps WHERE case_id=? ORDER BY seq, activated_at", [case["id"]])
        done = sum(1 for s in steps if s["status"] == "done")
        total_main = len(proc.data["steps"])
        timeline = [{"step": s["step_key"], "title": next((x["title"] for x in proc.data["steps"] if x["key"] == s["step_key"]), s["step_key"]), "role": s["role"], "status": s["status"], "decision": s["decision"], "by": s["completed_by"],
                     "activated": s["activated_at"], "completed": s["completed_at"], "due": s["due_at"], "note": s["note"], "overdue": s["status"] == "active" and bool(s["due_at"] and s["due_at"] < now())} for s in steps]
        return {"id": case["id"], "ref": case["ref"], "process": proc.key, "process_name": proc.title, "status": case["status"], "outcome": case["outcome"], "subject_user_id": case["subject_user_id"], "data": jloads(case["data"], {}),
                "progress": round(min(1.0, done / max(1, total_main)), 2) if case["status"] == "open" else 1.0, "timeline": timeline, "next_action": self.next_action(p, case, steps, proc) if case["status"] == "open" else None,
                "created_at": case["created_at"], "closed_at": case["closed_at"]}

    def mine(self, p: Principal, *, status: str | None = None) -> list[dict]:
        sql, prm = "SELECT id FROM ins_cases WHERE tenant_id=? AND subject_user_id=?", [p.tenant_id, p.user_id]
        if status:
            sql += " AND status=?"
            prm.append(status)
        return [self.get(p, r["id"]) for r in self.db.query(sql + " ORDER BY created_at DESC LIMIT 50", prm)]

    def my_tasks(self, p: Principal) -> list[dict]:
        out = []
        for s in self.db.query("SELECT s.*, c.ref, c.subject_user_id, c.process_key, c.data AS case_data FROM ins_case_steps s JOIN ins_cases c ON c.id=s.case_id WHERE s.tenant_id=? AND s.status IN ('active','waiting_info') AND c.status='open' "
                               "ORDER BY s.due_at", [p.tenant_id]):
            case = {"subject_user_id": s["subject_user_id"]}
            if s["assignee_id"] and s["assignee_id"] != p.user_id:
                continue
            if s["status"] == "waiting_info":
                if p.user_id != s["subject_user_id"]:
                    continue
            elif not self._role_ok(p, s["role"], case) or (s["role"] != "requester" and s["subject_user_id"] == p.user_id and s["action"] in ("approve", "task")):
                continue
            proc = self._process(p.tenant_id, s["process_key"])
            sdef = next(x for x in proc.data["steps"] if x["key"] == s["step_key"])
            out.append({"case": s["ref"], "case_id": s["case_id"], "process": proc.title, "step": s["step_key"], "title": sdef["title"], "status": s["status"], "due": s["due_at"], "overdue": bool(s["due_at"] and s["due_at"] < now()), "requires": sdef["requires"], "action": sdef["action"], "can_reject": sdef["can_reject"]})
        return out

    def overdue_scan(self, tenant_id: str | None = None, remind_every_hours: int = 48) -> dict:
        t = now()
        rows = self.db.query("SELECT s.*, c.ref FROM ins_case_steps s JOIN ins_cases c ON c.id=s.case_id WHERE s.status='active' AND s.due_at<? AND c.status='open'" + (" AND s.tenant_id=?" if tenant_id else ""), [t] + ([tenant_id] if tenant_id else []))
        reminded = 0
        for s in rows:
            if s["reminded_at"] and t - s["reminded_at"] < remind_every_hours * 3600:
                continue
            self.db.update("ins_case_steps", {"reminded_at": t}, "id=?", [s["id"]])
            self.app.events.publish("ins.case.step_overdue", {"case": s["ref"], "step": s["step_key"], "role": s["role"], "late_days": round((t - s["due_at"]) / DAY_S, 1)}, tenant_id=s["tenant_id"])
            reminded += 1
        return {"overdue_steps": len(rows), "reminders_sent": reminded}

    def stats(self, p: Principal, process_key: str | None = None, days: int = 90) -> dict:
        p.require("ins.analytics")
        since = now() - days * DAY_S
        cases = self.db.query("SELECT * FROM ins_cases WHERE tenant_id=? AND created_at>=?" + (" AND process_key=?" if process_key else ""), [p.tenant_id, since] + ([process_key] if process_key else []))
        closed = [c for c in cases if c["closed_at"]]
        durations = [(c["closed_at"] - c["created_at"]) / DAY_S for c in closed if c["outcome"] != "cancelled"]
        by_step: dict[str, list[float]] = {}
        for s in self.db.query("SELECT step_key, activated_at, completed_at FROM ins_case_steps WHERE tenant_id=? AND completed_at IS NOT NULL AND activated_at>=?", [p.tenant_id, since]):
            by_step.setdefault(s["step_key"], []).append((s["completed_at"] - s["activated_at"]) / DAY_S)
        slow = sorted(({"step": k, "average_days": round(sum(v) / len(v), 2), "samples": len(v)} for k, v in by_step.items()), key=lambda x: -x["average_days"])
        outcomes: dict[str, int] = {}
        for c in closed:
            outcomes[c["outcome"] or "unknown"] = outcomes.get(c["outcome"] or "unknown", 0) + 1
        return {"window_days": days, "cases": len(cases), "open": sum(c["status"] == "open" for c in cases), "closed": len(closed), "outcomes": outcomes, "average_days_to_close": round(sum(durations) / len(durations), 2) if durations else None,
                "slowest_steps": slow[:5], "overdue_now": self.db.scalar("SELECT COUNT(*) FROM ins_case_steps WHERE tenant_id=? AND status='active' AND due_at<?", [p.tenant_id, now()], default=0)}

    # ------------------------------------------------------------------ question answering
    def findings(self, p: Principal, question: str, ents) -> list[Finding]:
        n, out = norm(question), []
        if re.search(r"\b(my case|my application|status of my|where is my|track my|what happens next|pending)\b", n):
            for c in self.mine(p, status="open")[:3]:
                na = c["next_action"]
                out.append(Finding("workflow", "case_status", f"{c['process_name']} ({c['ref']}): {na['text'] if na else 'in progress'}", {"case": c["ref"], "progress": c["progress"]},
                                   {"type": "record", "kind": "process", "key": c["process"], "version": None, "title": c["process_name"]}, confidence=0.9))
            if not out:
                out.append(Finding("workflow", "case_status", "You have no open cases.", {}, None, confidence=0.7))
            return out
        qt = set(toks(question)) - {"process", "how", "does", "work", "apply", "request", "application"}
        for r in self.store.live(p.tenant_id, "process"):
            s = len(qt & set(toks(r.title + " " + r.search_text))) / max(1, len(qt))
            if s >= 0.4:
                d = r.data
                chain = " → ".join(f"{x['title']} ({x['role']}, {x['sla_days']} days)" if x["sla_days"] else f"{x['title']} ({x['role']})" for x in d["steps"])
                needs = ", ".join(f["label"] for f in d["start_fields"] if f["required"])
                out.append(Finding("workflow", "process", f"{r.title}: {chain}." + (f" You provide: {needs}." if needs else ""), {"process": r.key}, {"type": "record", "kind": "process", "key": r.key, "version": r.version, "title": r.title}, confidence=min(0.92, 0.45 + s / 1.5)))
        return out[:2]
