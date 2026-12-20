"""AGT001 AI Agent Framework (definition + lifecycle), AGT002 Agent Registration, AGT003 Agent Configuration, AGT004 Agent Permissions.

An agent is a *named, versioned configuration*: instructions, the tools it may use, who may run it, execution limits, memory policy and an optional output schema.  Every change creates a
new immutable version (rollback and diff are supported); runs record the version they used.  Permissions are layered so that nobody gains power through an agent:

    * builders may only grant tools whose permission *they themselves* hold,
    * at run time the calling user must hold each tool's permission (the tool gate, see tools.py),
    * the agent's ``run_roles`` decide who may start it, and ``can_delegate_to`` who it may hand work to,
    * draft and disabled agents are invisible to everyone but their owner and administrators.
"""
from __future__ import annotations

import hashlib
import json
import re

from ..core.db import now
from ..core.security import PERMISSIONS, Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, Forbidden, NotFound, ValidationError
from .common import DEFAULT_LIMITS, check_schema_is_sane, clamp_limits

ROLES = ("student", "trainer", "staff", "registrar", "admin")
CLASSIFICATIONS = ("public", "internal", "confidential")
STATUSES = ("draft", "active", "disabled", "archived")
DEFAULT_CONFIG = {
    "system_prompt": "", "allowed_tools": [], "model": {"prefer": None, "temperature": 0.2, "max_tokens_per_call": 1200}, "limits": {},
    "permissions": {"run_roles": list(ROLES), "max_classification": "internal", "can_delegate_to": [], "requires_approval_for": [], "allow_agent_memory_write": False},
    "memory": {"enabled": False, "default_scope": "user", "ttl_days": None, "allow_agent_scope": False, "recall_on_start": 3},
    "output": {"format": "text", "schema": None}, "language": None, "mode": "react",
}


def slugify(name: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return s[:60] or "agent"


def _merge(base: dict, over: dict) -> dict:
    out = dict(base)
    for k, v in (over or {}).items():
        out[k] = _merge(base[k], v) if isinstance(v, dict) and isinstance(base.get(k), dict) and k not in ("schema",) else v
    return out


def checksum(cfg: dict) -> str:
    return hashlib.sha256(json.dumps(cfg, sort_keys=True, default=str).encode()).hexdigest()[:16]


class AgentService:
    def __init__(self, app, tools):
        self.app, self.db, self.tools = app, app.db, tools

    # ------------------------------------------------------------------ validation (AGT003)
    def validate_config(self, p: Principal, raw: dict, *, slug: str | None = None, check_tools: bool = True) -> dict:
        unknown = set(raw or {}) - set(DEFAULT_CONFIG)
        if unknown:
            raise ValidationError(f"unknown configuration field(s): {', '.join(sorted(unknown))}", detail={"allowed": sorted(DEFAULT_CONFIG)})
        cfg = _merge(DEFAULT_CONFIG, raw or {})
        prompt = cfg["system_prompt"]
        if not isinstance(prompt, str) or not 20 <= len(prompt.strip()) <= 8000:
            raise ValidationError("system_prompt is required (20-8000 characters)")
        cfg["system_prompt"] = prompt.strip()
        if cfg["mode"] != "react":
            raise ValidationError("mode must be 'react'")
        tools = cfg["allowed_tools"]
        if not isinstance(tools, list) or len(tools) > 30 or not all(isinstance(t, str) for t in tools):
            raise ValidationError("allowed_tools must be a list of at most 30 tool names")
        cfg["allowed_tools"] = sorted(set(tools))
        perm = cfg["permissions"]
        for key in ("run_roles", "can_delegate_to", "requires_approval_for"):
            if not isinstance(perm.get(key), list):
                raise ValidationError(f"permissions.{key} must be a list")
        bad_roles = [r for r in perm["run_roles"] if r not in ROLES]
        if bad_roles or not perm["run_roles"]:
            raise ValidationError(f"permissions.run_roles must be a non-empty subset of {ROLES}")
        if perm["max_classification"] not in CLASSIFICATIONS:
            raise ValidationError(f"permissions.max_classification must be one of {CLASSIFICATIONS}")
        if set(perm["requires_approval_for"]) - set(cfg["allowed_tools"]):
            raise ValidationError("permissions.requires_approval_for may only list tools the agent is allowed to use")
        deleg = perm["can_delegate_to"]
        if deleg and "agent.delegate" not in cfg["allowed_tools"]:
            raise ValidationError("can_delegate_to needs 'agent.delegate' in allowed_tools")
        if "agent.delegate" in cfg["allowed_tools"] and not deleg:
            raise ValidationError("'agent.delegate' is allowed but can_delegate_to is empty: name the agents it may use")
        if slug and slug in deleg:
            raise ValidationError("an agent cannot delegate to itself")
        for d in deleg:
            if not self.db.one("SELECT id FROM agt_agents WHERE tenant_id=? AND slug=? AND deleted_at IS NULL", [p.tenant_id, d]):
                raise ValidationError(f"can_delegate_to names an unknown agent '{d}'")
        if check_tools:
            for t in cfg["allowed_tools"]:
                tool = self.tools.get(p.tenant_id, t)
                if not p.can(tool.permission):                                    # builders cannot hand out power they do not have
                    raise Forbidden(f"you cannot grant '{t}': it needs the permission '{tool.permission}', which you do not hold", detail={"tool": t, "permission": tool.permission})
        mem = cfg["memory"]
        if mem["default_scope"] not in ("user", "run"):
            raise ValidationError("memory.default_scope must be 'user' or 'run'")
        if mem["enabled"] and not {"memory.remember", "memory.recall"} & set(cfg["allowed_tools"]) and mem.get("recall_on_start", 0) == 0:
            raise ValidationError("memory is enabled but the agent has neither memory tools nor recall_on_start")
        if mem.get("ttl_days") is not None and not (isinstance(mem["ttl_days"], (int, float)) and 0 < mem["ttl_days"] <= 3650):
            raise ValidationError("memory.ttl_days must be between 0 and 3650")
        if not (isinstance(mem.get("recall_on_start"), int) and 0 <= mem["recall_on_start"] <= 10):
            raise ValidationError("memory.recall_on_start must be 0-10")
        if mem.get("allow_agent_scope") and not p.can("agt.admin"):
            raise Forbidden("only administrators may let an agent write shared memory")
        m = cfg["model"]
        if not (isinstance(m.get("temperature"), (int, float)) and 0 <= m["temperature"] <= 1) or not (isinstance(m.get("max_tokens_per_call"), int) and 100 <= m["max_tokens_per_call"] <= 4000):
            raise ValidationError("model.temperature must be 0-1 and model.max_tokens_per_call 100-4000")
        out = cfg["output"]
        if out["format"] not in ("text", "json"):
            raise ValidationError("output.format must be 'text' or 'json'")
        if out["format"] == "json":
            issues = check_schema_is_sane(out.get("schema") or {})
            if not out.get("schema") or issues:
                raise ValidationError("output.schema is required for JSON output and must be valid", detail={"problems": issues})
        cfg["limits"] = {k: v for k, v in clamp_limits(cfg["limits"], self._ceilings(p.tenant_id)).items() if k in (cfg["limits"] or {})}
        return cfg

    def _ceilings(self, tenant_id: str) -> dict:
        v = self.app.config.get("agt.limit_ceilings", tenant_id, {})
        return v if isinstance(v, dict) else {}

    def effective_limits(self, cfg: dict, tenant_id: str, override: dict | None = None) -> dict:
        merged = {**(cfg.get("limits") or {}), **(override or {})}
        return clamp_limits(merged, self._ceilings(tenant_id))

    # ------------------------------------------------------------------ registration (AGT002)
    def register(self, p: Principal, name: str, description: str, config: dict, *, slug: str | None = None, activate: bool = False) -> dict:
        p.require("agt.build")
        name = (name or "").strip()
        if not 3 <= len(name) <= 80:
            raise ValidationError("name must be 3-80 characters")
        slug = slugify(slug or name)
        if self.db.one("SELECT id FROM agt_agents WHERE tenant_id=? AND slug=?", [p.tenant_id, slug]):
            raise Conflict(f"an agent with the identifier '{slug}' already exists")
        cfg = self.validate_config(p, config, slug=slug)
        aid, t = new_id("agt"), now()
        self.db.insert("agt_agents", {"id": aid, "tenant_id": p.tenant_id, "owner_id": p.user_id, "name": name, "slug": slug, "description": (description or "")[:600], "status": "draft",
                                      "current_version": 1, "kind": "model", "created_at": t, "updated_at": t})
        self._add_version(aid, p, 1, cfg, "initial version")
        self.app.audit.record("agt.agent_register", actor=p.user_id, tenant_id=p.tenant_id, target=aid, detail={"slug": slug, "tools": cfg["allowed_tools"]})
        if activate:
            return self.set_status(p, aid, "active")
        return self.get(p, aid)

    def _add_version(self, agent_id: str, p: Principal, version: int, cfg: dict, note: str) -> None:
        self.db.insert("agt_agent_versions", {"id": new_id("agv"), "agent_id": agent_id, "tenant_id": p.tenant_id, "version": version, "config": jdumps(cfg), "checksum": checksum(cfg), "note": note[:300],
                                              "created_by": p.user_id, "created_at": now()})

    # ------------------------------------------------------------------ access
    def _row(self, p: Principal, ident: str, *, any_status: bool = True) -> dict:
        r = self.db.one("SELECT * FROM agt_agents WHERE tenant_id=? AND (id=? OR slug=?) AND deleted_at IS NULL", [p.tenant_id, ident, ident])
        if not r:
            raise NotFound("agent not found")
        return r

    def can_manage(self, p: Principal, row: dict) -> bool:
        return p.can("agt.admin") or (p.can("agt.build") and row["owner_id"] == p.user_id)

    def _config_of(self, agent_id: str, version: int) -> dict:
        v = self.db.one("SELECT config FROM agt_agent_versions WHERE agent_id=? AND version=?", [agent_id, version])
        return jloads(v["config"], {}) if v else {}

    def can_run(self, p: Principal, row: dict, cfg: dict) -> tuple[bool, str]:
        if not p.can("agt.use"):
            return False, "your role may not run agents"
        if row["status"] != "active":
            return False, f"the agent is {row['status']}"
        if p.role not in cfg["permissions"]["run_roles"] and not p.can("agt.admin"):
            return False, f"the agent is not available to the '{p.role}' role"
        return True, ""

    def _public(self, p: Principal, row: dict, *, with_config: bool) -> dict:
        cfg = self._config_of(row["id"], row["current_version"])
        d = {"id": row["id"], "name": row["name"], "slug": row["slug"], "description": row["description"], "status": row["status"], "version": row["current_version"], "owner_id": row["owner_id"],
             "created_at": row["created_at"], "updated_at": row["updated_at"], "tools": cfg.get("allowed_tools", []), "can_manage": self.can_manage(p, row)}
        ok, why = self.can_run(p, row, cfg) if cfg else (False, "no configuration")
        d["can_run"], d["cannot_run_reason"] = ok, why
        if with_config and (self.can_manage(p, row)):
            d["config"] = cfg
        elif with_config:
            d["config"] = {"allowed_tools": cfg.get("allowed_tools", []), "output": cfg.get("output"), "memory": {"enabled": cfg.get("memory", {}).get("enabled")}, "limits": cfg.get("limits")}
        return d

    def get(self, p: Principal, ident: str) -> dict:
        r = self._row(p, ident)
        if r["status"] != "active" and not self.can_manage(p, r):
            raise NotFound("agent not found")
        return self._public(p, r, with_config=True)

    def by_slug(self, tenant_id: str, slug: str) -> dict:
        r = self.db.one("SELECT * FROM agt_agents WHERE tenant_id=? AND slug=? AND deleted_at IS NULL", [tenant_id, slug])
        if not r:
            raise NotFound(f"agent '{slug}' not found")
        return r

    def list(self, p: Principal, *, status: str | None = None, q: str | None = None, mine: bool = False, limit: int = 50, offset: int = 0) -> dict:
        rows = self.db.query("SELECT * FROM agt_agents WHERE tenant_id=? AND deleted_at IS NULL ORDER BY name", [p.tenant_id])
        out = []
        for r in rows:
            if r["status"] != "active" and not self.can_manage(p, r):
                continue
            if status and r["status"] != status:
                continue
            if mine and r["owner_id"] != p.user_id:
                continue
            if q and q.lower() not in (r["name"] + " " + (r["description"] or "")).lower():
                continue
            out.append(r)
        return {"total": len(out), "items": [self._public(p, r, with_config=False) for r in out[offset: offset + limit]]}

    # ------------------------------------------------------------------ update / lifecycle / versions (AGT003)
    def update(self, p: Principal, ident: str, *, name: str | None = None, description: str | None = None, config: dict | None = None, note: str = "") -> dict:
        r = self._row(p, ident)
        if not self.can_manage(p, r):
            raise Forbidden("only the agent's owner or an administrator can change it")
        upd: dict = {"updated_at": now()}
        if name:
            if not 3 <= len(name.strip()) <= 80:
                raise ValidationError("name must be 3-80 characters")
            upd["name"] = name.strip()
        if description is not None:
            upd["description"] = description[:600]
        if config is not None:
            cur = self._config_of(r["id"], r["current_version"])
            cfg = self.validate_config(p, self._apply_patch(cur, config), slug=r["slug"])
            if checksum(cfg) != checksum(cur):
                v = self.db.scalar("SELECT MAX(version) FROM agt_agent_versions WHERE agent_id=?", [r["id"]], default=0) + 1
                self._add_version(r["id"], p, v, cfg, note or "configuration updated")
                upd["current_version"] = v
        self.db.update("agt_agents", upd, "id=?", [r["id"]])
        self.app.audit.record("agt.agent_update", actor=p.user_id, tenant_id=p.tenant_id, target=r["id"], detail={"fields": sorted(k for k in upd if k != "updated_at"), "version": upd.get("current_version")})
        return self.get(p, r["id"])

    @staticmethod
    def _apply_patch(cur: dict, patch: dict) -> dict:
        """Top-level fields in ``patch`` replace those in the current configuration; nested objects are replaced as a whole except ``permissions``/``memory``/``model``/``output`` which merge."""
        out = dict(cur)
        for k, v in patch.items():
            out[k] = _merge(cur.get(k, {}), v) if k in ("permissions", "memory", "model", "output") and isinstance(v, dict) else v
        return out

    def set_status(self, p: Principal, ident: str, status: str) -> dict:
        r = self._row(p, ident)
        if not self.can_manage(p, r):
            raise Forbidden("only the agent's owner or an administrator can change its status")
        if status not in STATUSES:
            raise ValidationError(f"status must be one of {STATUSES}")
        if status == "active":
            cfg = self._config_of(r["id"], r["current_version"])
            self.validate_config(p, cfg, slug=r["slug"])                         # a configuration that was valid yesterday may reference tools since disabled
            if bool(self.app.config.get("agt.require_eval_for_activation", p.tenant_id, False)):
                last = self.db.one("SELECT score,agent_version FROM agt_eval_runs WHERE agent_id=? AND agent_version=? ORDER BY created_at DESC LIMIT 1", [r["id"], r["current_version"]])
                min_score = float(self.app.config.get("agt.min_eval_score", p.tenant_id, 0.8))
                if not last or last["score"] < min_score:
                    raise Conflict(f"this version must pass its evaluation suite (score >= {min_score}) before it can be activated", detail={"last_score": last["score"] if last else None})
        if status == "archived":
            self.db.update("agt_agents", {"status": "archived", "deleted_at": now(), "updated_at": now()}, "id=?", [r["id"]])
            self.db.execute("UPDATE agt_schedules SET enabled=0 WHERE target_kind='agent' AND target_id=?", [r["id"]])
        else:
            self.db.update("agt_agents", {"status": status, "updated_at": now()}, "id=?", [r["id"]])
        if status in ("disabled",):
            self.db.execute("UPDATE agt_schedules SET enabled=0 WHERE target_kind='agent' AND target_id=?", [r["id"]])
        self.app.audit.record("agt.agent_status", actor=p.user_id, tenant_id=p.tenant_id, target=r["id"], detail={"status": status})
        return self._public(p, self.db.one("SELECT * FROM agt_agents WHERE id=?", [r["id"]]), with_config=True)

    def versions(self, p: Principal, ident: str) -> list[dict]:
        r = self._row(p, ident)
        if not self.can_manage(p, r):
            raise Forbidden("only the agent's owner or an administrator can see its versions")
        rows = self.db.query("SELECT version,checksum,note,created_by,created_at FROM agt_agent_versions WHERE agent_id=? ORDER BY version DESC", [r["id"]])
        for v in rows:
            v["current"] = v["version"] == r["current_version"]
        return rows

    def version_config(self, p: Principal, ident: str, version: int) -> dict:
        r = self._row(p, ident)
        if not self.can_manage(p, r):
            raise Forbidden("only the agent's owner or an administrator can see its versions")
        cfg = self._config_of(r["id"], version)
        if not cfg:
            raise NotFound("version not found")
        return cfg

    def rollback(self, p: Principal, ident: str, version: int) -> dict:
        r = self._row(p, ident)
        if not self.can_manage(p, r):
            raise Forbidden("only the agent's owner or an administrator can roll back")
        old = self._config_of(r["id"], version)
        if not old:
            raise NotFound("version not found")
        cfg = self.validate_config(p, old, slug=r["slug"])
        v = self.db.scalar("SELECT MAX(version) FROM agt_agent_versions WHERE agent_id=?", [r["id"]], default=0) + 1
        self._add_version(r["id"], p, v, cfg, f"rollback to version {version}")
        self.db.update("agt_agents", {"current_version": v, "updated_at": now()}, "id=?", [r["id"]])
        self.app.audit.record("agt.agent_rollback", actor=p.user_id, tenant_id=p.tenant_id, target=r["id"], detail={"to": version, "new_version": v})
        return self.get(p, r["id"])

    def diff(self, p: Principal, ident: str, v1: int, v2: int) -> dict:
        a, b = self.version_config(p, ident, v1), self.version_config(p, ident, v2)
        changes = []

        def walk(x, y, path):
            if isinstance(x, dict) and isinstance(y, dict):
                for k in sorted(set(x) | set(y)):
                    walk(x.get(k), y.get(k), f"{path}.{k}" if path else k)
            elif x != y:
                if isinstance(x, list) and isinstance(y, list):
                    changes.append({"path": path, "added": [i for i in y if i not in x], "removed": [i for i in x if i not in y]})
                else:
                    changes.append({"path": path, "from": x, "to": y})
        walk(a, b, "")
        return {"from": v1, "to": v2, "changes": changes, "identical": not changes}

    # ------------------------------------------------------------------ permissions (AGT004)
    def explain_permissions(self, p: Principal, ident: str) -> dict:
        r = self._row(p, ident)
        cfg = self._config_of(r["id"], r["current_version"])
        ok, why = self.can_run(p, r, cfg)
        usable, blocked = [], []
        for t in cfg.get("allowed_tools", []):
            try:
                tool = self.tools.get(p.tenant_id, t)
            except Exception as exc:  # noqa: BLE001
                blocked.append({"tool": t, "reason": getattr(exc, "message", str(exc))})
                continue
            if p.can(tool.permission):
                usable.append({"tool": t, "permission": tool.permission, "side_effect": tool.side_effect, "needs_approval": tool.requires_approval or t in cfg["permissions"]["requires_approval_for"]})
            else:
                blocked.append({"tool": t, "reason": f"you lack the permission '{tool.permission}'"})
        return {"agent": r["slug"], "user_role": p.role, "can_run": ok, "reason": why, "usable_tools": usable, "blocked_tools": blocked, "run_roles": cfg["permissions"]["run_roles"],
                "delegates_to": cfg["permissions"]["can_delegate_to"], "max_classification": cfg["permissions"]["max_classification"]}

    def resolve_for_run(self, p: Principal, ident: str) -> tuple[dict, dict]:
        """Returns (agent row, config) after checking that ``p`` may run it."""
        r = self._row(p, ident)
        cfg = self._config_of(r["id"], r["current_version"])
        ok, why = self.can_run(p, r, cfg)
        if not ok:
            if r["status"] != "active" and not self.can_manage(p, r):
                raise NotFound("agent not found")
            raise Forbidden(why)
        return r, cfg
