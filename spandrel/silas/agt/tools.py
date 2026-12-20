"""AGT012 Agent Tool Registry, AGT013 Tool Invocation Engine, AGT014 Tool Permission Enforcement.

A *tool* is a named capability with a JSON input schema, a required permission, a declared side-effect level and an approval policy.  Built-in tools wrap SILAS services (knowledge search,
web research, memory, messaging, delegation, safe calculation); builders can add *workflow tools* (a published workflow exposed as a tool) and *table tools* (reference data lookups).

Every call passes the same gate, in this order - an agent can never do more than this gate lets it do, whatever the model asks for:
    1. the tool exists and is enabled for the tenant                         5. input validates against the tool's schema
    2. the agent's configuration lists the tool (allow-list)                  6. per-tool and per-run call budgets
    3. the *calling user* holds the tool's permission (no privilege escalation)  7. the approval policy (agent config, tenant setting, tool default)
    4. the user may use agents at all (agt.use)                                8. execution with a timeout; output size cap; untrusted-output screening
"""
from __future__ import annotations

import concurrent.futures as cf
import datetime as dt
import json
import re
import time
from dataclasses import dataclass, field
from typing import Any, Callable

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import SilasError as AppError, Conflict, Forbidden, NotFound, ValidationError
from ..ext import assess
from ..ext.common import split_sentences, tokens
from ..ext.security import neutralise, scan_text, wrap_untrusted
from .common import LimitExceeded, check_schema_is_sane, safe_eval, to_text, truncate, validate_schema
from .memory import SECRET_RX

SIDE_EFFECTS = ("none", "read", "write", "external")


@dataclass
class Tool:
    name: str
    description: str
    input_schema: dict
    handler: Callable[["ToolContext", dict], Any]
    permission: str = "agt.use"
    side_effect: str = "read"
    requires_approval: bool = False
    timeout_s: float = 25.0
    untrusted_output: bool = False
    source: str = "builtin"
    max_calls_per_run: int | None = None

    def spec(self) -> dict:
        return {"name": self.name, "description": self.description, "input_schema": self.input_schema, "permission": self.permission, "side_effect": self.side_effect,
                "requires_approval": self.requires_approval, "source": self.source, "untrusted_output": self.untrusted_output}


@dataclass
class ToolContext:
    app: Any
    principal: Principal
    system: Any
    run: Any = None                       # engine.RunState (None for direct tool tests)
    agent: dict | None = None             # {"id", "slug", "config"}


@dataclass
class ToolResult:
    ok: bool
    tool: str
    output: Any = None
    text: str = ""
    error: str | None = None
    error_code: str | None = None
    flags: list = field(default_factory=list)
    latency_ms: float = 0.0
    truncated: bool = False
    needs_approval: bool = False
    detail: dict = field(default_factory=dict)

    def to_dict(self) -> dict:
        return {k: v for k, v in self.__dict__.items() if v not in (None, [], {}) or k in ("ok", "tool")}


def redact_secrets(text: str) -> str:
    for rx, label in SECRET_RX:
        text = rx.sub(f"[redacted {label}]", text)
    return text


# --------------------------------------------------------------------------- built-in tools
def _calc(ctx, a):
    v = safe_eval(a["expression"])
    if isinstance(v, bool) or not isinstance(v, (int, float, list, str)):
        raise ValidationError("the expression must produce a number, text or list")
    return {"expression": a["expression"], "result": round(v, 10) if isinstance(v, float) else v}


def _now(ctx, a):
    off = float(a.get("utc_offset_hours", 3))
    t = dt.datetime.now(dt.timezone(dt.timedelta(hours=off)))
    return {"iso": t.isoformat(timespec="seconds"), "date": t.date().isoformat(), "time": t.strftime("%H:%M"), "weekday": t.strftime("%A"), "utc_offset_hours": off}


def _text_stats(ctx, a):
    t = a["text"]
    words = re.findall(r"\w+", t)
    from ..ext.summarize import extractive_summary
    return {"characters": len(t), "words": len(words), "sentences": len(split_sentences(t, 5)), "keywords": extractive_summary(t, max_sentences=1)["keywords"][:8], "numbers": re.findall(r"\d[\d,]*(?:\.\d+)?%?", t)[:30]}


def _figures(ctx, a):
    facts = assess.extract_facts(a["text"], 0)
    return {"figures": [{"value": f.value, "unit": f.unit, "kind": f.kind, "context": f.sentence[:200]} for f in facts[:40]]}


def _json_get(ctx, a):
    cur: Any = a["data"]
    for part in a["path"].split("."):
        if part == "":
            continue
        if isinstance(cur, list) and part.lstrip("-").isdigit():
            i = int(part)
            cur = cur[i] if -len(cur) <= i < len(cur) else None
        elif isinstance(cur, dict):
            cur = cur.get(part)
        else:
            cur = None
        if cur is None:
            break
    return {"path": a["path"], "value": cur, "found": cur is not None}


def _kb_search(ctx, a):
    kn = getattr(ctx.app, "knowledge", None)
    if kn is None:
        raise ValidationError("the knowledge base is not installed")
    try:
        hits = kn.search.hybrid(ctx.principal, a["query"], top_k=int(a.get("top_k", 5)))
    except AppError:
        raise
    except Exception:  # noqa: BLE001 - embedding service down: lexical search still answers
        hits = kn.search.keyword(ctx.principal, a["query"], top_k=int(a.get("top_k", 5)))
    return {"query": a["query"], "results": [{"document": h.title, "heading": h.heading, "text": h.text[:900], "document_id": h.document_id, "page": h.page} for h in hits]}


def _web_search(ctx, a):
    r = ctx.app.web.service.search(ctx.principal, a["query"], limit=int(a.get("limit", 5)), count_quota=True)
    return {"offline": r.get("offline", False), "results": [{"title": x["title"], "url": x["url"], "snippet": x["snippet"][:300], "published_at": x.get("published_at")} for x in r["results"][: int(a.get("limit", 5))]]}


def _web_read(ctx, a):
    pg = ctx.app.web.service.read_page(ctx.principal, a["url"], max_chars=int(a.get("max_chars", 4000)))
    if pg.get("quarantined"):
        raise ValidationError("the page was withheld by the content security filter", detail={"findings": pg["security"]["findings"][:3]})
    return {"url": pg["final_url"], "title": pg["title"], "published_at": pg["published_at"], "reliability": pg["reliability"]["grade"], "freshness": pg["freshness"]["verdict"], "text": pg["text"]}


def _web_verify(ctx, a):
    r = ctx.app.web.service.verify(ctx.principal, a["claim"], urls=a.get("urls"), search=bool(a.get("search", True)), max_sources=4)
    return {"verdict": r["verdict"], "confidence": r["confidence"], "explanation": r["explanation"], "evidence": [{"url": e["url"], "stance": e["stance"], "sentence": e["sentence"]} for e in r["evidence"][:5]]}


def _need_memory(ctx):
    cfg = ((ctx.agent or {}).get("config") or {}).get("memory") or {}
    if not cfg.get("enabled"):
        raise ValidationError("memory is not enabled for this agent")
    return cfg


def _mem_remember(ctx, a):
    cfg = _need_memory(ctx)
    scope = a.get("scope", cfg.get("default_scope", "user"))
    if scope == "agent" and not cfg.get("allow_agent_scope"):
        raise Forbidden("this agent may not write shared memory")
    m = ctx.system.memory.remember(ctx.principal, ctx.agent["id"], a["value"], key=a.get("key"), kind=a.get("kind", "note"), scope=scope, importance=float(a.get("importance", 0.5)),
                                   ttl_days=cfg.get("ttl_days"), run_id=getattr(ctx.run, "id", None), allow_agent_scope=bool(cfg.get("allow_agent_scope")))
    return {"remembered": m["id"], "scope": scope}


def _mem_recall(ctx, a):
    _need_memory(ctx)
    return {"memories": [{"key": m["mkey"], "value": m["value"], "kind": m["kind"], "score": m["score"]} for m in ctx.system.memory.recall(ctx.principal, ctx.agent["id"], a["query"], k=int(a.get("k", 5)), run_id=getattr(ctx.run, "id", None))]}


def _mem_forget(ctx, a):
    _need_memory(ctx)
    return ctx.system.memory.forget(ctx.principal, ctx.agent["id"], key=a["key"])


def _delegate(ctx, a):
    return ctx.system.engine.delegate(ctx, a["agent"], a["task"], a.get("context", ""))


def _workflow_run(ctx, a):
    return ctx.system.workflows.run_as_child(ctx, a["workflow"], a.get("inputs") or {})


def _task_assign(ctx, a):
    m = ctx.system.bus.send(ctx.principal, f"user:{ctx.principal.user_id}", f"user:{a['user_id']}", f"{a['title']}\n{a.get('details', '')}".strip(), data={"title": a["title"], "assigned_by": ctx.principal.user_id,
                            "via_agent": (ctx.agent or {}).get("slug")}, kind="task", run_id=getattr(ctx.run, "id", None))
    return {"task_message": m["id"], "assigned_to": a["user_id"]}


def _agent_message(ctx, a):
    target = ctx.system.agents.by_slug(ctx.principal.tenant_id, a["agent"])
    m = ctx.system.bus.send(ctx.principal, f"agent:{ctx.agent['id']}", f"agent:{target['id']}", a["text"], data=a.get("data"), thread_id=a.get("thread_id"), kind=a.get("kind", "message"),
                            run_id=ctx.run.id, max_per_run=int(ctx.run.limits.get("max_messages", 50)))
    return {"message_id": m["id"], "thread_id": m["thread_id"]}


def _agent_inbox(ctx, a):
    msgs = ctx.system.bus.inbox(ctx.principal, f"agent:{ctx.agent['id']}", limit=int(a.get("limit", 10)), agent_run_agent_id=ctx.agent["id"])
    return {"messages": [{"id": m["id"], "from": m["sender"], "kind": m["kind"], "text": m["text"], "flagged": bool(m["flags"]), "thread_id": m["thread_id"]} for m in msgs]}


S = lambda **props: {"type": "object", "properties": props, "required": [k for k, v in props.items() if v.pop("_req", False)], "additionalProperties": False}
_STR = lambda n=None, **k: {"type": "string", "maxLength": n or 4000, "_req": k.pop("req", True), **k}
_INT = lambda lo, hi, req=False: {"type": "integer", "minimum": lo, "maximum": hi, "_req": req}

BUILTIN_TOOLS: list[Tool] = [
    Tool("calc.evaluate", "Evaluate an arithmetic or logical expression safely (numbers, + - * / ** %, min, max, sum, round, sqrt, len). Use it instead of doing sums in your head.",
         S(expression=_STR(300)), _calc, side_effect="none", timeout_s=3),
    Tool("datetime.now", "Current date, time and weekday (default East Africa Time, UTC+3).", S(utc_offset_hours={"type": "number", "minimum": -12, "maximum": 14}), _now, side_effect="none", timeout_s=2),
    Tool("text.stats", "Word, sentence and number counts and keywords for a piece of text.", S(text=_STR(50000)), _text_stats, side_effect="none", timeout_s=5),
    Tool("text.extract_figures", "Find amounts, percentages and dates (with their context sentence) in a piece of text.", S(text=_STR(50000)), _figures, side_effect="none", timeout_s=5),
    Tool("json.get", "Read a value from structured data using a dotted path such as 'items.0.name'.", S(data={"type": ["object", "array"], "_req": True}, path=_STR(200)), _json_get, side_effect="none", timeout_s=2),
    Tool("kb.search", "Search MAU BUSINESS COLLEGE's approved institutional documents (policies, fee structures, handbooks). Returns passages with their document titles.",
         S(query=_STR(400), top_k=_INT(1, 10)), _kb_search, permission="knowledge.read", untrusted_output=True),
    Tool("web.search", "Search the web for current external information. Returns titles, URLs and snippets only - read a page to see its content.", S(query=_STR(400), limit=_INT(1, 10)), _web_search,
         permission="web.use", untrusted_output=True, side_effect="external", max_calls_per_run=8),
    Tool("web.read", "Fetch and read one web page (main text only; scripts and hidden text removed). Pages that try to instruct AI tools are withheld.", S(url=_STR(2000), max_chars=_INT(500, 12000)), _web_read,
         permission="web.use", untrusted_output=True, side_effect="external", max_calls_per_run=8),
    Tool("web.verify", "Check a factual claim against web sources and return supported / contradicted / mixed / insufficient with the evidence.", S(claim=_STR(600), urls={"type": "array", "items": {"type": "string"}, "maxItems": 5}, search={"type": "boolean"}),
         _web_verify, permission="web.use", untrusted_output=True, side_effect="external", max_calls_per_run=3, timeout_s=60),
    Tool("memory.remember", "Store a short fact or note for later (this agent must have memory enabled). Never store passwords or keys.", S(value=_STR(2000), key={"type": "string", "maxLength": 80},
         kind={"type": "string", "enum": ["fact", "note", "episode", "preference"]}, importance={"type": "number", "minimum": 0, "maximum": 1}, scope={"type": "string", "enum": ["run", "user", "agent"]}),
         _mem_remember, side_effect="write"),
    Tool("memory.recall", "Recall stored memories relevant to a query.", S(query=_STR(400), k=_INT(1, 10)), _mem_recall, side_effect="none", untrusted_output=True),
    Tool("memory.forget", "Delete a stored memory by its key.", S(key=_STR(80)), _mem_forget, side_effect="write"),
    Tool("agent.delegate", "Hand a sub-task to another agent and receive its final answer. Only agents listed for this agent may be used.", S(agent=_STR(80), task=_STR(3000), context=_STR(6000, req=False)),
         _delegate, side_effect="none", timeout_s=300, untrusted_output=True),
    Tool("workflow.run", "Run a published workflow and return its outputs.", S(workflow=_STR(80), inputs={"type": "object"}), _workflow_run, side_effect="write", timeout_s=300, untrusted_output=True),
    Tool("task.assign", "Create a task in a person's inbox (for example: 'Registrar to review this document'). A human must approve before it is sent.", S(user_id=_STR(80), title=_STR(160), details=_STR(2000, req=False)),
         _task_assign, side_effect="external", requires_approval=True, permission="agt.use"),
    Tool("agent.message", "Send a message to another agent (it reads it from its inbox).", S(agent=_STR(80), text=_STR(4000), data={"type": "object"}, thread_id={"type": "string", "maxLength": 80},
         kind={"type": "string", "enum": ["message", "request", "response", "result"]}), _agent_message, side_effect="write"),
    Tool("agent.inbox", "Read messages other agents or people sent to this agent.", S(limit=_INT(1, 20)), _agent_inbox, side_effect="read", untrusted_output=True),
]


class ToolRegistry:
    def __init__(self, app):
        self.app, self.db = app, app.db
        self._extra: dict[str, Tool] = {}
        self.builtin = {t.name: t for t in BUILTIN_TOOLS}

    def register_extension(self, tool: Tool) -> None:
        """Lets other SILAS services contribute tools (name must be namespaced, e.g. 'ana.describe')."""
        if tool.name in self.builtin or not re.fullmatch(r"[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+", tool.name):
            raise ValidationError("tool names must be unique and namespaced like 'service.action'")
        self._extra[tool.name] = tool

    # ------------------------------------------------------------------ lookup
    def _settings(self, tenant_id: str, name: str) -> dict:
        return self.db.one("SELECT * FROM agt_tool_settings WHERE tenant_id=? AND tool=?", [tenant_id, name]) or {}

    def get(self, tenant_id: str, name: str) -> Tool:
        t = self.builtin.get(name) or self._extra.get(name)
        if t is None:
            row = self.db.one("SELECT * FROM agt_tools WHERE tenant_id=? AND name=? AND enabled=1", [tenant_id, name])
            if row:
                t = self._custom(row)
        if t is None:
            raise NotFound(f"tool '{name}' does not exist", detail={"tool": name})
        st = self._settings(tenant_id, name)
        if st.get("enabled") == 0:
            raise Forbidden(f"tool '{name}' is disabled for this college", detail={"tool": name})
        eff = Tool(**{**t.__dict__})
        if st.get("requires_approval") is not None:
            eff.requires_approval = bool(st["requires_approval"])
        if st.get("max_calls_per_run"):
            eff.max_calls_per_run = int(st["max_calls_per_run"])
        return eff

    def _custom(self, row: dict) -> Tool:
        spec, schema = jloads(row["spec"], {}), jloads(row["input_schema"], {})
        if row["kind"] == "table":
            table = {str(k).lower(): v for k, v in (spec.get("table") or {}).items()}

            def handler(ctx, a, _t=table):
                k = str(a["key"]).strip().lower()
                if k in _t:
                    return {"key": a["key"], "value": _t[k], "found": True}
                near = [x for x in _t if k in x or x in k][:5]
                return {"key": a["key"], "value": None, "found": False, "similar_keys": near}
            return Tool(row["name"], row["description"], schema or S(key=_STR(200)), handler, row["permission"], row["side_effect"], bool(row["requires_approval"]), 5.0, False, "custom")
        if row["kind"] == "workflow":
            wf = spec.get("workflow")
            return Tool(row["name"], row["description"], schema or {"type": "object"}, lambda ctx, a, _w=wf: ctx.system.workflows.run_as_child(ctx, _w, a), row["permission"], row["side_effect"],
                        bool(row["requires_approval"]), 300.0, True, "workflow")
        raise ValidationError(f"unknown tool kind {row['kind']}")

    def register_custom(self, p: Principal, name: str, description: str, kind: str, *, spec: dict, input_schema: dict | None = None, permission: str = "agt.use", side_effect: str = "read",
                        requires_approval: bool = False) -> dict:
        p.require("agt.admin")
        if not re.fullmatch(r"custom\.[a-z][a-z0-9_]{1,40}", name or ""):
            raise ValidationError("custom tool names look like 'custom.fee_lookup'")
        if kind not in ("table", "workflow"):
            raise ValidationError("kind must be 'table' or 'workflow'")
        if side_effect not in SIDE_EFFECTS:
            raise ValidationError(f"side_effect must be one of {SIDE_EFFECTS}")
        if not description or len(description) > 600:
            raise ValidationError("description is required (max 600 characters)")
        issues = check_schema_is_sane(input_schema) if input_schema else []
        if issues:
            raise ValidationError("input_schema is not valid", detail={"problems": issues})
        from .common import PERMISSION_NAMES
        if permission not in PERMISSION_NAMES:
            raise ValidationError("unknown permission", detail={"allowed": sorted(PERMISSION_NAMES)})
        if kind == "table":
            table = spec.get("table")
            if not isinstance(table, dict) or not table or len(table) > 2000:
                raise ValidationError("spec.table must be a non-empty object (max 2000 entries)")
        else:
            wf = self.db.one("SELECT id,published_version FROM agt_workflows WHERE tenant_id=? AND slug=? AND deleted_at IS NULL", [p.tenant_id, spec.get("workflow")])
            if not wf or not wf["published_version"]:
                raise ValidationError("spec.workflow must name a published workflow")
        if name in self.builtin or self.db.one("SELECT id FROM agt_tools WHERE tenant_id=? AND name=?", [p.tenant_id, name]):
            from ..errors import Conflict
            raise Conflict(f"tool '{name}' already exists")
        tid = new_id("agtl")
        self.db.insert("agt_tools", {"id": tid, "tenant_id": p.tenant_id, "name": name, "description": description, "kind": kind, "spec": jdumps(spec), "input_schema": jdumps(input_schema or {}),
                                     "permission": permission, "side_effect": side_effect, "requires_approval": int(requires_approval), "enabled": 1, "created_by": p.user_id, "created_at": now()})
        self.app.audit.record("agt.tool_register", actor=p.user_id, tenant_id=p.tenant_id, target=tid, detail={"name": name, "kind": kind})
        return {"id": tid, "name": name, "kind": kind}

    def delete_custom(self, p: Principal, name: str) -> dict:
        p.require("agt.admin")
        if not self.db.execute("DELETE FROM agt_tools WHERE tenant_id=? AND name=?", [p.tenant_id, name]):
            raise NotFound("custom tool not found")
        return {"deleted": name}

    def list(self, tenant_id: str) -> list[dict]:
        out = []
        tools = list(self.builtin.values()) + list(self._extra.values())
        tools += [self._custom(r) for r in self.db.query("SELECT * FROM agt_tools WHERE tenant_id=?", [tenant_id])]
        for t in tools:
            st = self._settings(tenant_id, t.name)
            d = t.spec()
            d["enabled"] = st.get("enabled", 1) != 0
            if st.get("requires_approval") is not None:
                d["requires_approval"] = bool(st["requires_approval"])
            d["max_calls_per_run"] = st.get("max_calls_per_run") or t.max_calls_per_run
            out.append(d)
        return sorted(out, key=lambda d: d["name"])

    def configure(self, p: Principal, name: str, *, enabled: bool | None = None, requires_approval: bool | None = None, max_calls_per_run: int | None = None) -> dict:
        p.require("agt.admin")
        t = self.builtin.get(name) or self._extra.get(name) or (self.db.one("SELECT name FROM agt_tools WHERE tenant_id=? AND name=?", [p.tenant_id, name]) and True)
        if not t:
            raise NotFound(f"tool '{name}' does not exist")
        cur = self._settings(p.tenant_id, name)
        row = {"tenant_id": p.tenant_id, "tool": name, "enabled": int(enabled) if enabled is not None else cur.get("enabled", 1),
               "requires_approval": (int(requires_approval) if requires_approval is not None else cur.get("requires_approval")), "max_calls_per_run": max_calls_per_run if max_calls_per_run is not None else cur.get("max_calls_per_run"),
               "updated_by": p.user_id, "updated_at": now()}
        self.db.execute("DELETE FROM agt_tool_settings WHERE tenant_id=? AND tool=?", [p.tenant_id, name])
        self.db.insert("agt_tool_settings", row)
        self.app.audit.record("agt.tool_configure", actor=p.user_id, tenant_id=p.tenant_id, target=name, detail={k: v for k, v in row.items() if k in ("enabled", "requires_approval", "max_calls_per_run")})
        return next(d for d in self.list(p.tenant_id) if d["name"] == name)


class ToolInvoker:
    def __init__(self, app, registry: ToolRegistry):
        self.app, self.registry = app, registry
        self._pool = cf.ThreadPoolExecutor(max_workers=8, thread_name_prefix="agt-tool")

    def describe_for_model(self, tenant_id: str, names: list[str]) -> list[dict]:
        out = []
        for n in names:
            try:
                t = self.registry.get(tenant_id, n)
            except AppError:
                continue
            out.append({"name": t.name, "description": t.description, "input_schema": t.input_schema, "needs_approval": t.requires_approval})
        return out

    def check(self, ctx: ToolContext, name: str, args: Any, *, approved: bool = False, agent_requires: set | None = None) -> Tool:
        """Runs gates 1-7 and returns the effective tool; raises the specific error otherwise."""
        tenant = ctx.principal.tenant_id
        tool = self.registry.get(tenant, name)                                                          # 1
        allowed = set(((ctx.agent or {}).get("config") or {}).get("allowed_tools") or []) if ctx.agent else {name}
        if name not in allowed:                                                                         # 2
            raise Forbidden(f"this agent is not allowed to use '{name}'", detail={"tool": name, "allowed": sorted(allowed)})
        if not ctx.principal.can("agt.use"):                                                            # 4
            raise Forbidden("your role may not run agents")
        if not ctx.principal.can(tool.permission):                                                      # 3
            raise Forbidden(f"you lack the permission '{tool.permission}' that '{name}' needs, so the agent cannot use it on your behalf", detail={"tool": name, "permission": tool.permission})
        if not isinstance(args, dict):
            raise ValidationError("tool input must be an object")
        problems = validate_schema(args, tool.input_schema)                                             # 5
        if problems:
            raise ValidationError("tool input is invalid: " + "; ".join(problems[:5]), detail={"problems": problems})
        run = ctx.run
        if run is not None:                                                                             # 6
            run.check_tool_budget(name, tool.max_calls_per_run)
        return tool

    def needs_approval(self, tool: Tool, agent_requires: set | None) -> bool:
        return tool.requires_approval or tool.name in (agent_requires or set())

    def invoke(self, ctx: ToolContext, name: str, args: Any, *, approved: bool = False) -> ToolResult:
        t0 = time.perf_counter()
        agent_requires = set((((ctx.agent or {}).get("config") or {}).get("permissions") or {}).get("requires_approval_for") or [])
        try:
            tool = self.check(ctx, name, args, approved=approved, agent_requires=agent_requires)
        except LimitExceeded:
            raise
        except AppError as exc:
            return ToolResult(False, name, error=exc.message, error_code=exc.code, detail=exc.detail or {}, latency_ms=(time.perf_counter() - t0) * 1000)
        if self.needs_approval(tool, agent_requires) and not approved:                                  # 7
            return ToolResult(False, name, needs_approval=True, error="this action needs human approval before it runs", error_code="approval_required", latency_ms=0.0)
        if tool.side_effect == "write" and getattr(self.app, "sec", None) is not None:                  # 7b: policy may require a second person for any agent action that changes data
            import hashlib
            subject = f"{getattr(ctx.run, 'id', 'norun')}:{name}:{hashlib.sha256(json.dumps(args, sort_keys=True, default=str).encode()).hexdigest()[:16]}"
            try:
                self.app.sec.oversight.gate(ctx.principal, "agt", "tool.write", "agent_action", subject, {"tool": name}, what=f"the agent action '{name}'")
            except Conflict as exc:
                return ToolResult(False, name, needs_approval=True, error=exc.message, error_code="oversight_required", detail=exc.detail or {}, latency_ms=0.0)
        if ctx.run is not None:
            ctx.run.count_tool(name)
        fut = self._pool.submit(tool.handler, ctx, args)                                                # 8
        try:
            out = fut.result(timeout=tool.timeout_s)
        except cf.TimeoutError:
            fut.cancel()
            return ToolResult(False, name, error=f"the tool did not finish within {tool.timeout_s:g}s", error_code="tool_timeout", latency_ms=(time.perf_counter() - t0) * 1000)
        except LimitExceeded:
            raise
        except AppError as exc:
            return ToolResult(False, name, error=exc.message, error_code=exc.code, detail=exc.detail or {}, latency_ms=(time.perf_counter() - t0) * 1000)
        except Exception as exc:  # noqa: BLE001 - internal details never reach the model or the user
            self.app.logger.exception("tool %s crashed", name) if hasattr(self.app, "logger") else None
            return ToolResult(False, name, error="the tool failed unexpectedly", error_code="tool_error", detail={"type": exc.__class__.__name__}, latency_ms=(time.perf_counter() - t0) * 1000)
        limit = int((ctx.run.limits if ctx.run else {}).get("max_tool_output_chars", 6000))
        text = redact_secrets(to_text(out, limit * 3))
        flags: list[str] = []
        if tool.untrusted_output:
            rep = scan_text(text).finish()
            tenant = ctx.principal.tenant_id
            redact_at, block_at = self.app.web.security.thresholds(tenant)
            if rep.risk >= block_at:
                self.app.audit.record("agt.tool_output_quarantined", actor=ctx.principal.user_id, tenant_id=tenant, target=name, outcome="flagged", detail={"risk": rep.risk, "tool": name})
                return ToolResult(False, name, error="the tool's output was withheld: it contained instructions aimed at AI systems", error_code="output_quarantined", flags=["quarantined"],
                                  detail={"risk": rep.risk}, latency_ms=(time.perf_counter() - t0) * 1000)
            if rep.risk >= redact_at:
                text, _ = neutralise(text)
                flags.append("redacted")
            text, trunc = truncate(text, limit)
            text = wrap_untrusted(text, f"tool:{name}", label="TOOL OUTPUT")
        else:
            text, trunc = truncate(text, limit)
        return ToolResult(True, name, output=out, text=text, flags=flags, truncated=trunc, latency_ms=(time.perf_counter() - t0) * 1000)
