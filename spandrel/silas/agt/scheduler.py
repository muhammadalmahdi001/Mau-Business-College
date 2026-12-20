"""AGT021 Agent Scheduling - run an agent or a published workflow on a timetable.

Specs:  {"every_s": 3600}  |  {"daily_at": "07:30", "utc_offset_hours": 3, "weekdays": [1,2,3,4,5]}  |  {"once_at": <epoch seconds>}.
Rules: a schedule acts as its *owner* with the owner's *current* permissions (a demoted or disabled owner stops it); a run never starts while the previous one is still running (overlap skip);
missed runs are coalesced into one; consecutive failures disable the schedule after ``max_failures``; every run is recorded with its schedule id.
"""
from __future__ import annotations

import datetime as dt
import re

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Forbidden, NotFound, SilasError, ValidationError

MIN_INTERVAL = 60


def validate_spec(spec: dict) -> dict:
    if not isinstance(spec, dict) or len(spec) < 1:
        raise ValidationError("a schedule spec is required")
    kinds = [k for k in ("every_s", "daily_at", "once_at") if k in spec]
    if len(kinds) != 1:
        raise ValidationError("give exactly one of every_s, daily_at, once_at")
    out: dict = {}
    k = kinds[0]
    if k == "every_s":
        v = spec["every_s"]
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not MIN_INTERVAL <= v <= 30 * 86400:
            raise ValidationError(f"every_s must be between {MIN_INTERVAL} seconds and 30 days")
        out["every_s"] = int(v)
    elif k == "daily_at":
        if not isinstance(spec["daily_at"], str) or not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", spec["daily_at"]):
            raise ValidationError("daily_at must look like '07:30'")
        off = spec.get("utc_offset_hours", 3)
        if isinstance(off, bool) or not isinstance(off, (int, float)) or not -12 <= off <= 14:
            raise ValidationError("utc_offset_hours must be between -12 and 14")
        wd = spec.get("weekdays")
        if wd is not None and (not isinstance(wd, list) or not wd or any((not isinstance(d, int) or not 1 <= d <= 7) for d in wd)):
            raise ValidationError("weekdays must be numbers 1 (Monday) to 7 (Sunday)")
        out.update({"daily_at": spec["daily_at"], "utc_offset_hours": off, **({"weekdays": sorted(set(wd))} if wd else {})})
    else:
        v = spec["once_at"]
        if isinstance(v, bool) or not isinstance(v, (int, float)) or v < now() - 60:
            raise ValidationError("once_at must be a time in the future (epoch seconds)")
        out["once_at"] = float(v)
    return out


def next_run(spec: dict, after: float) -> float | None:
    if "every_s" in spec:
        return after + spec["every_s"]
    if "once_at" in spec:
        return spec["once_at"] if spec["once_at"] > after else None
    off = dt.timezone(dt.timedelta(hours=spec.get("utc_offset_hours", 3)))
    hh, mm = (int(x) for x in spec["daily_at"].split(":"))
    base = dt.datetime.fromtimestamp(after, off)
    for add in range(0, 9):
        cand = (base + dt.timedelta(days=add)).replace(hour=hh, minute=mm, second=0, microsecond=0)
        if cand.timestamp() > after and (not spec.get("weekdays") or cand.isoweekday() in spec["weekdays"]):
            return cand.timestamp()
    return None


class ScheduleService:
    def __init__(self, app, system):
        self.app, self.db, self.system = app, app.db, system

    def _target(self, p: Principal, kind: str, ident: str) -> dict:
        if kind == "agent":
            r = self.system.agents._row(p, ident)
            if r["status"] != "active":
                raise ValidationError("only active agents can be scheduled")
            return r
        if kind == "workflow":
            r = self.system.workflows._row(p, ident)
            if not r["published_version"]:
                raise ValidationError("only published workflows can be scheduled")
            return r
        raise ValidationError("target_kind must be 'agent' or 'workflow'")

    def create(self, p: Principal, target_kind: str, target: str, spec: dict, *, name: str = "", input: dict | None = None, max_failures: int = 5) -> dict:
        p.require("agt.build")
        t = self._target(p, target_kind, target)
        spec = validate_spec(spec)
        input = input or {}
        if target_kind == "agent" and not (isinstance(input.get("goal"), str) and len(input["goal"].strip()) >= 3):
            raise ValidationError("scheduled agents need input.goal")
        if target_kind == "agent":
            self.system.agents.resolve_for_run(p, t["id"])
        if not 1 <= int(max_failures) <= 20:
            raise ValidationError("max_failures must be 1-20")
        n = self.db.scalar("SELECT COUNT(*) FROM agt_schedules WHERE tenant_id=? AND owner_id=? AND deleted_at IS NULL", [p.tenant_id, p.user_id], default=0)
        if n >= int(self.app.config.get("agt.max_schedules_per_user", p.tenant_id, 20)):
            raise ValidationError("you have reached the maximum number of schedules")
        sid = new_id("sch")
        self.db.insert("agt_schedules", {"id": sid, "tenant_id": p.tenant_id, "owner_id": p.user_id, "target_kind": target_kind, "target_id": t["id"], "name": (name or t["name"])[:120], "spec": jdumps(spec),
                                         "input": jdumps(input), "enabled": 1, "next_run_at": next_run(spec, now()), "max_failures": int(max_failures), "created_at": now()})
        self.app.audit.record("agt.schedule_create", actor=p.user_id, tenant_id=p.tenant_id, target=sid, detail={"kind": target_kind, "target": t["slug"], "spec": spec})
        return self.get(p, sid)

    def _out(self, r: dict) -> dict:
        return {"id": r["id"], "name": r["name"], "target_kind": r["target_kind"], "target_id": r["target_id"], "spec": jloads(r["spec"], {}), "input": jloads(r["input"], {}), "enabled": bool(r["enabled"]),
                "next_run_at": r["next_run_at"], "last_run_at": r["last_run_at"], "last_run_id": r["last_run_id"], "last_status": r["last_status"], "consecutive_failures": r["consecutive_failures"],
                "max_failures": r["max_failures"], "owner_id": r["owner_id"], "created_at": r["created_at"]}

    def _row(self, p: Principal, sid: str) -> dict:
        r = self.db.one("SELECT * FROM agt_schedules WHERE id=? AND tenant_id=? AND deleted_at IS NULL", [sid, p.tenant_id])
        if not r or not (r["owner_id"] == p.user_id or p.can("agt.admin")):
            raise NotFound("schedule not found")
        return r

    def get(self, p: Principal, sid: str) -> dict:
        return self._out(self._row(p, sid))

    def list(self, p: Principal, *, all_users: bool = False) -> list[dict]:
        sql, prm = "SELECT * FROM agt_schedules WHERE tenant_id=? AND deleted_at IS NULL", [p.tenant_id]
        if not (all_users and p.can("agt.admin")):
            sql += " AND owner_id=?"
            prm.append(p.user_id)
        return [self._out(r) for r in self.db.query(sql + " ORDER BY next_run_at IS NULL, next_run_at", prm)]

    def set_enabled(self, p: Principal, sid: str, enabled: bool) -> dict:
        r = self._row(p, sid)
        upd = {"enabled": int(enabled)}
        if enabled:
            self._target(p, r["target_kind"], r["target_id"])
            upd.update({"consecutive_failures": 0, "next_run_at": next_run(jloads(r["spec"], {}), now())})
        self.db.update("agt_schedules", upd, "id=?", [sid])
        return self.get(p, sid)

    def delete(self, p: Principal, sid: str) -> dict:
        self._row(p, sid)
        self.db.update("agt_schedules", {"deleted_at": now(), "enabled": 0}, "id=?", [sid])
        return {"deleted": sid}

    def history(self, p: Principal, sid: str, limit: int = 20) -> list[dict]:
        self._row(p, sid)
        rows = self.db.query("SELECT * FROM agt_runs WHERE schedule_id=? ORDER BY created_at DESC LIMIT ?", [sid, limit])
        return [self.system.runs._out(r) for r in rows]

    def run_now(self, p: Principal, sid: str) -> dict:
        r = self._row(p, sid)
        return self._fire(r, manual=True)

    # ------------------------------------------------------------------ the tick
    def tick(self, limit: int | None = None) -> dict:
        cap = limit or int(self.app.config.get("agt.schedule_max_per_tick", "*", 10))
        due = self.db.query("SELECT * FROM agt_schedules WHERE enabled=1 AND deleted_at IS NULL AND next_run_at IS NOT NULL AND next_run_at<=? ORDER BY next_run_at LIMIT ?", [now(), cap])
        out = {"due": len(due), "started": 0, "skipped_overlap": 0, "failed": 0, "disabled": 0}
        for r in due:
            spec = jloads(r["spec"], {})
            nxt = next_run(spec, now())                                     # missed runs are coalesced: the next one is computed from *now*
            running = self.db.one("SELECT id FROM agt_runs WHERE schedule_id=? AND status IN ('queued','running','awaiting_approval') LIMIT 1", [r["id"]])
            if running:
                self.db.update("agt_schedules", {"next_run_at": nxt, "last_status": "skipped_overlap"}, "id=?", [r["id"]])
                out["skipped_overlap"] += 1
                continue
            self.db.update("agt_schedules", {"next_run_at": nxt, **({} if nxt else {"enabled": 0})}, "id=?", [r["id"]])
            res = self._fire(r)
            if res.get("started"):
                out["started"] += 1
            if res.get("failed"):
                out["failed"] += 1
            if res.get("disabled"):
                out["disabled"] += 1
        return out

    def _fire(self, r: dict, manual: bool = False) -> dict:
        sid = r["id"]
        try:
            p = self.app.users.principal(r["owner_id"])
        except SilasError:
            self.db.update("agt_schedules", {"enabled": 0, "last_status": "owner_disabled", "last_run_at": now()}, "id=?", [sid])
            self.app.audit.record("agt.schedule_disabled", tenant_id=r["tenant_id"], target=sid, outcome="denied", detail={"reason": "owner is no longer active"})
            return {"disabled": True}
        inp = jloads(r["input"], {})
        status, run_id = "failed", None
        try:
            if r["target_kind"] == "agent":
                res = self.system.engine.run(p, r["target_id"], inp["goal"], inputs={k: v for k, v in inp.items() if k != "goal"}, trigger="schedule", schedule_id=sid)
            else:
                res = self.system.workflows.run(p, r["target_id"], inp, trigger="schedule", schedule_id=sid)
            status, run_id = res["status"], res["id"]
        except SilasError as exc:
            status = "error:" + exc.code
            self.app.audit.record("agt.schedule_error", actor=p.user_id, tenant_id=p.tenant_id, target=sid, outcome="error", detail={"error": exc.message[:200]})
        ok = status in ("succeeded", "awaiting_approval")
        fails = 0 if ok else r["consecutive_failures"] + 1
        upd = {"last_run_at": now(), "last_run_id": run_id, "last_status": status, "consecutive_failures": fails}
        disabled = False
        if fails >= r["max_failures"]:
            upd["enabled"], disabled = 0, True
            self.app.audit.record("agt.schedule_disabled", actor=p.user_id, tenant_id=p.tenant_id, target=sid, outcome="denied", detail={"reason": f"{fails} consecutive failures"})
        self.db.update("agt_schedules", upd, "id=?", [sid])
        return {"started": True, "status": status, "run_id": run_id, "failed": not ok, "disabled": disabled}
