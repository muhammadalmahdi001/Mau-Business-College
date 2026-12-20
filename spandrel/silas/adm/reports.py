"""ADM030 AI System Administration Reports.

A report is a dated snapshot of how SILAS is being used and kept: people, AI use, spend, speed, faults, feedback, moderation, security posture, backups, maintenance, dependencies and the state of
the feature register.  Every figure is computed by the same code that feeds the dashboards, so a report never disagrees with the screen it summarises.

* findings   - plain rules turn the figures into a ranked list of things to do (severity, evidence, suggested action).  There is no model in the loop: the same data always gives the same findings.
* comparison - each report is compared with the previous report of the same kind, and the direction of change is judged per metric (more spend is worse, more satisfaction is better).
* delivery   - Markdown, Word, HTML and CSV renderings; stored reports can be compared, trended, and are produced on a schedule (weekly and monthly) by the nightly job.
"""
from __future__ import annotations

import datetime as dt
import html
import time
from types import SimpleNamespace

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import NotFound, ValidationError
from ..ins import docx_min
from ..sec.common import csv_rows
from .common import EAT, bounded, is_operator, ratio

KINDS = {"weekly": 7, "monthly": 30, "quarterly": 90, "security": 30, "cost": 30}
SEV_RANK = {"high": 0, "medium": 1, "low": 2, "info": 3}
# direction: +1 means "higher is better", -1 "lower is better", 0 "neutral"
POLARITY = {"requests": 0, "active_people": 1, "conversations": 0, "ai_calls": 0, "ai_success_rate": 1, "cost": -1, "p95_latency_ms": -1, "model_error_rate": -1, "open_exceptions": -1, "satisfaction": 1, "feedback_total": 0,
            "moderation_reports": -1, "audit_events": 0, "denied_share": -1, "privileged_actions": 0, "maintenance_minutes": -1, "dormant_accounts": -1, "waiting_for_approval": -1, "failed_jobs": -1, "unmarked_error_signatures": -1}
LABELS = {"requests": "Requests", "active_people": "Active people", "conversations": "Conversations started", "ai_calls": "Model calls", "ai_success_rate": "Model success rate", "cost": "AI spend",
          "p95_latency_ms": "Slowest 5% of answers (ms)", "model_error_rate": "Model error rate", "open_exceptions": "Open exceptions", "satisfaction": "Answers rated helpful", "feedback_total": "Ratings given",
          "moderation_reports": "Moderation reports", "audit_events": "Audit events", "denied_share": "Share of actions denied", "privileged_actions": "Privileged actions", "maintenance_minutes": "Minutes in maintenance",
          "dormant_accounts": "Dormant accounts", "waiting_for_approval": "Items waiting for approval", "failed_jobs": "Failed background jobs", "unmarked_error_signatures": "Error types nobody has looked at"}


class AdminReports:
    """ADM030."""

    def __init__(self, app, hub: SimpleNamespace):
        self.app = app
        self.db = app.db
        self.h = hub

    # ------------------------------------------------------------------ gathering
    def gather(self, p: Principal, kind: str) -> dict:
        t, h = p.tenant_id, self.h
        days = KINDS[kind]
        hours = days * 24
        data: dict = {}
        data["usage"] = h.dashboards.usage(t, min(days, 90))
        data["cost"] = h.dashboards.cost(t, min(days, 365))
        data["performance"] = h.dashboards.performance(t, min(hours, 24 * 14))
        data["errors"] = h.dashboards.errors(t, min(hours, 24 * 30))
        data["audit"] = h.dashboards.audit(t, min(days, 90))
        data["health"] = h.dashboards.service_health(t)
        data["people"] = h.users.stats(t)
        data["feedback"] = h.feedback.summary(t, days)
        data["moderation"] = h.moderation.stats(t, days)
        data["knowledge"] = h.knowledge.dashboard(t)
        data["models"] = h.model_config.dashboard(t, min(days, 90))
        data["keys"] = h.keys.list(t)
        data["permissions"] = h.permissions.high_risk_holders(t)
        op = is_operator(self.app, t)                           # installation-wide facts are reported to the operator's administrators only
        data["backups"] = h.backups.status(t) if op else {"verdict": "n/a", "findings": [], "kinds": {}}
        data["maintenance"] = h.maintenance.stats(t, max(days, 30))
        data["logs"] = h.logs.signatures(t, min(hours, 24 * 14))
        data["dependencies"] = h.deps.overview(t) if op else {"verdict": "n/a", "unhealthy_systems": []}
        data["security"] = self.app.sec.monitor.dashboard(t) if getattr(self.app, "sec", None) else {}
        try:
            data["register"] = h.status.summary(t) if op else None
        except NotFound:
            data["register"] = None
        return data

    @staticmethod
    def metrics(d: dict) -> dict:
        m = {"requests": d["usage"]["requests"], "active_people": d["usage"]["active_people"], "conversations": d["usage"]["conversations_started"], "ai_calls": d["errors"]["model_calls"],
             "ai_success_rate": None if d["errors"]["model_error_rate"] is None else round(1 - d["errors"]["model_error_rate"], 4), "cost": d["cost"]["total_cost"], "p95_latency_ms": d["performance"]["overall"]["p95_ms"],
             "model_error_rate": d["errors"]["model_error_rate"], "open_exceptions": d["errors"]["open_exceptions"], "satisfaction": d["feedback"]["satisfaction"], "feedback_total": d["feedback"]["total"],
             "moderation_reports": d["moderation"]["reports"], "audit_events": d["audit"]["events"], "denied_share": d["audit"]["denied_share"], "privileged_actions": d["audit"]["privileged_actions"],
             "maintenance_minutes": d["maintenance"]["minutes_in_maintenance"], "dormant_accounts": d["people"]["dormant_90d"], "waiting_for_approval": d["knowledge"]["waiting_for_approval"],
             "failed_jobs": sum(j["n"] for j in d["errors"]["failed_jobs"]), "unmarked_error_signatures": d["logs"]["unmarked"]}
        return m

    # ------------------------------------------------------------------ findings
    @staticmethod
    def findings(d: dict, delta: dict | None, kind: str) -> list[dict]:
        out: list[dict] = []

        def add(sev: str, area: str, finding: str, evidence: str, action: str):
            out.append({"severity": sev, "area": area, "finding": finding, "evidence": evidence, "action": action})

        # cost
        b = d["cost"]["budget"]
        if b.get("budget"):
            used = b.get("percent_used") or 0
            if used >= 100:
                add("high", "cost", "The monthly AI budget has been used up", f"{used}% of the budget spent in 30 days", "Decide whether to raise the budget or route routine work to a cheaper or local model.")
            elif used >= 80 or (b["projected_month"] and b["projected_month"] > b["budget"]):
                add("medium", "cost", "AI spend is on course to pass the budget", f"{used}% used; projected {b['projected_month']} against {b['budget']}", "Review the most expensive tasks in the cost dashboard.")
        elif d["cost"]["total_cost"] > 0:
            add("low", "cost", "AI spend is being recorded but no monthly budget is set", f"{d['cost']['total_cost']} spent in the period", "Set models.monthly_budget so overspend is flagged.")
        share = d["cost"]["top_spenders_share"]
        if share and share > 0.5 and d["usage"]["active_people"] >= 10:
            add("low", "cost", "A small group accounts for most of the spend", f"the heaviest tenth of users account for {round(share * 100)}% of cost", "Check for automated or repeated heavy use.")
        # speed and reliability
        perf = d["performance"]["overall"]
        if perf["p95_ms"] is not None and not perf["slo_met"]:
            add("medium", "performance", "Answers are slower than the target", f"95th percentile {perf['p95_ms']} ms against {perf['slo_p95_ms']} ms", "Look for a slow model or provider in the performance dashboard; consider a faster fallback.")
        err = d["errors"]["model_error_rate"]
        if err is not None and d["errors"]["model_calls"] >= 20:
            if err > 0.15:
                add("high", "reliability", "Many model calls are failing", f"{round(err * 100, 1)}% of {d['errors']['model_calls']} calls failed", "Check provider keys, quotas and circuit breakers in the provider overview.")
            elif err > 0.05:
                add("medium", "reliability", "Model failures are above normal", f"{round(err * 100, 1)}% of calls failed", "Read the top errors in the error dashboard.")
        if d["errors"]["open_exceptions"] > 10:
            add("medium", "reliability", "Unreviewed exceptions are piling up", f"{d['errors']['open_exceptions']} open", "Acknowledge or resolve them so new faults stand out.")
        if d["health"]["overall"] in ("down", "degraded"):
            add("high" if d["health"]["overall"] == "down" else "medium", "reliability", f"Service health is {d['health']['overall']}", ", ".join(s["service"] for s in d["health"]["services"] if s["status"] not in ("healthy", "ok"))[:200] or "scheduled tasks are late",
                "Open the health dashboard and restart or repair the named service.")
        if d["logs"]["new_in_window"] >= 5:
            add("low", "reliability", "Several new kinds of error appeared", f"{d['logs']['new_in_window']} new signatures", "Review them in the log signatures view and mark each acknowledged, resolved or ignored.")
        # models
        for task in d["models"]["tasks"]:
            if task["single_point_of_failure"] and task["task"] in ("chat", "embedding"):
                add("medium", "models", f"Only one {task['task']} model is enabled", task["models"][0]["name"], "Enable a second model so a provider outage does not stop the feature.")
        for missing in d["models"]["missing_required_tasks"]:
            add("high", "models", f"No enabled {missing} model", "AI features that need it will refuse to answer", "Register and enable a model for this task.")
        # keys
        for k in d["keys"]["keys"]:
            if k["expired"] and k["active"]:
                add("high", "keys", "An API key has expired", f"provider {k['provider'] or k['provider_id']}", "Store a new key; the old one no longer works.")
            elif k["active"] and k["expires_in_days"] is not None and k["expires_in_days"] < 14:
                add("medium", "keys", "An API key expires soon", f"provider {k['provider'] or k['provider_id']}, {k['expires_in_days']} days left", "Rotate it before it lapses.")
            elif k["needs_rotation"]:
                add("low", "keys", "An API key is more than six months old", f"provider {k['provider'] or k['provider_id']}, {k['age_days']} days", "Rotate it as routine hygiene.")
        # people and access
        ppl = d["people"]
        active_total = sum(r["n"] for r in ppl["by_role_status"] if r["status"] == "active")
        if ppl["administrators"] == 1:
            add("low", "access", "There is only one administrator", "if that person is away nobody can change settings", "Appoint a second administrator.")
        if ppl["administrators"] > 5:
            add("medium", "access", "Many people hold the administrator role", f"{ppl['administrators']} administrators", "Review whether each needs full access; use custom roles for narrower duties.")
        if active_total and ppl["dormant_90d"] / active_total > 0.2:
            add("low", "access", "Many accounts have not been used for 90 days", f"{ppl['dormant_90d']} of {active_total} active accounts", "Deactivate accounts that are no longer needed.")
        for perm, who in d["permissions"].items():
            if who["count"] > 8 and perm not in ("adm.admin",):
                add("low", "access", f"{who['count']} people hold the high-risk permission '{perm}'", ", ".join(who["people"][:5]), "Check each holder still needs it.")
        # security
        sec = d.get("security") or {}
        if sec.get("posture") == "attention":
            add("high", "security", "Security alerts need attention", f"{sec.get('open_total', 0)} open alert(s)", "Work through the open alerts in the security dashboard.")
        if not d["audit"]["chain"].get("ok", True):
            add("high", "security", "The audit trail failed its integrity check", str(d["audit"]["chain"])[:150], "Treat as an incident: preserve the database and investigate before anything else.")
        if d["audit"]["denied_share"] and d["audit"]["denied_share"] > 0.1 and d["audit"]["events"] >= 50:
            add("medium", "security", "An unusual share of actions were denied", f"{round(d['audit']['denied_share'] * 100, 1)}% of {d['audit']['events']} events", "Find out whether people lack a permission they need or something is probing the system.")
        # feedback and moderation
        if d["feedback"]["total"] >= 20 and d["feedback"]["satisfaction"] is not None and d["feedback"]["satisfaction"] < 0.7:
            top = next(iter(d["feedback"]["negative_tags"]), "unspecified")
            add("medium", "quality", "Fewer than 70% of rated answers were helpful", f"{round(d['feedback']['satisfaction'] * 100)}% of {d['feedback']['total']}; most common complaint: {top}", "Read the negative-feedback queue and fix the sources or prompts behind it.")
        if d["moderation"]["open"] > 0 and (d["moderation"]["median_hours_to_decision"] or 0) > 72:
            add("medium", "moderation", "Reports are taking too long to decide", f"median {round(d['moderation']['median_hours_to_decision'])} hours; {d['moderation']['open']} still open", "Assign a moderator rota.")
        elif d["moderation"]["open"] > 5:
            add("low", "moderation", "Reports are waiting for a decision", f"{d['moderation']['open']} open", "Clear the moderation queue.")
        # knowledge
        k = d["knowledge"]
        if k["waiting_for_approval"] > 10:
            add("low", "knowledge", "Documents are waiting for approval", f"{k['waiting_for_approval']} waiting", "Approve or reject them so the assistant uses current material.")
        if k.get("stale_over_1y"):
            add("low", "knowledge", "Some approved documents are over a year old", f"{k['stale_over_1y']} documents", "Review them for accuracy or archive them.")
        if k["unanswered_topics_30d"]:
            top = k["unanswered_topics_30d"][0]
            add("low", "knowledge", "Questions are going unanswered", f"most in '{top['domain']}' ({top['n']})", "Add or approve material that covers these topics.")
        # operations
        bk = d["backups"]
        for f in bk["findings"]:
            if f["severity"] in ("high", "medium"):
                add(f["severity"], "backups", f["problem"], "backup status", "Run a backup and verify it; fix the cause if the schedule failed.")
        mt = d["maintenance"]
        if mt["emergency"] >= 2:
            add("medium", "operations", "Emergency maintenance has been needed more than once", f"{mt['emergency']} emergency windows", "Find the common cause and fix it in a planned window.")
        dep = d["dependencies"]
        if dep["verdict"] == "blocked":
            add("high", "dependencies", "A required package or system is missing", ", ".join(dep["unhealthy_systems"]) or "core packages", "Install the missing requirement.")
        elif dep["verdict"] == "degraded" and dep["unhealthy_systems"]:
            add("medium", "dependencies", "A connected system is unhealthy", ", ".join(dep["unhealthy_systems"])[:200], "Open the dependency register and check each system.")
        # change since last time
        if delta:
            u = delta.get("active_people")
            if u and u["previous"] and u["change_pct"] is not None and u["change_pct"] <= -30:
                add("medium", "usage", "Active use dropped sharply", f"{u['previous']} -> {u['current']} people ({u['change_pct']}%)", "Check for an outage, a broken sign-in or a communication gap.")
            c = delta.get("cost")
            if c and c["previous"] and c["change_pct"] is not None and c["change_pct"] >= 50 and c["current"] > 1:
                add("medium", "cost", "Spend jumped compared with the last report", f"{c['previous']} -> {c['current']} ({c['change_pct']}%)", "Find out which task or user drove the increase.")
        out.sort(key=lambda f: (SEV_RANK[f["severity"]], f["area"]))
        return out

    # ------------------------------------------------------------------ comparison
    @staticmethod
    def compare_metrics(current: dict, previous: dict | None) -> dict | None:
        if not previous:
            return None
        out = {}
        for k, cur in current.items():
            prev = previous.get(k)
            if cur is None or prev is None:
                continue
            diff = cur - prev
            pct = round(100 * diff / prev, 1) if prev else None
            pol = POLARITY.get(k, 0)
            verdict = "same" if diff == 0 else "neutral" if pol == 0 else "better" if (diff > 0) == (pol > 0) else "worse"
            out[k] = {"label": LABELS.get(k, k), "current": cur, "previous": prev, "change": round(diff, 4), "change_pct": pct, "verdict": verdict}
        return out

    # ------------------------------------------------------------------ build
    def build(self, p: Principal, kind: str = "weekly", *, trigger: str = "manual") -> dict:
        if kind not in KINDS:
            raise ValidationError(f"kind must be one of {list(KINDS)}")
        t0 = time.perf_counter()
        data = self.gather(p, kind)
        metrics = self.metrics(data)
        prev_row = self.db.one("SELECT content FROM adm_reports WHERE tenant_id=? AND kind=? ORDER BY created_at DESC LIMIT 1", [p.tenant_id, kind])
        prev_metrics = (jloads(prev_row["content"], {}) or {}).get("metrics") if prev_row else None
        delta = self.compare_metrics(metrics, prev_metrics)
        finds = self.findings(data, delta, kind)
        headline = self._headline(finds, metrics)
        end = now()
        start = end - KINDS[kind] * 86400
        content = {"kind": kind, "period": {"start": start, "end": end, "days": KINDS[kind]}, "headline": headline, "metrics": metrics, "changes": delta, "findings": finds, "sections": self._sections(data, kind), "trigger": trigger,
                   "generated_seconds": round(time.perf_counter() - t0, 2)}
        rid = new_id("rpt")
        self.db.insert("adm_reports", {"id": rid, "tenant_id": p.tenant_id, "kind": kind, "period_start": start, "period_end": end, "content": jdumps(content), "created_by": p.user_id, "created_at": now()})
        self.app.audit.record("adm.report.build", actor=p.user_id, tenant_id=p.tenant_id, target=rid, detail={"kind": kind, "findings": len(finds), "trigger": trigger})
        return {"id": rid, **content}

    @staticmethod
    def _headline(finds: list[dict], metrics: dict) -> dict:
        counts = {s: sum(1 for f in finds if f["severity"] == s) for s in ("high", "medium", "low")}
        state = "needs attention" if counts["high"] else "watch" if counts["medium"] else "steady"
        text = {"needs attention": f"{counts['high']} serious issue(s) need action", "watch": f"No serious issues; {counts['medium']} item(s) to watch", "steady": "No serious issues found"}[state]
        return {"state": state, "text": text, "counts": counts, "first_actions": [f["action"] for f in finds[:3]]}

    @staticmethod
    def _sections(d: dict, kind: str) -> dict:
        sec = {"usage": {"requests": d["usage"]["requests"], "active_people": d["usage"]["active_people"], "by_module": dict(list(d["usage"]["by_module"].items())[:8]), "by_role": d["usage"]["by_role"], "busiest_hours": d["usage"]["busiest_hours"]},
               "cost": {"total": d["cost"]["total_cost"], "by_model": dict(list(d["cost"]["by_model"].items())[:8]), "by_task": d["cost"]["by_task"], "budget": d["cost"]["budget"]},
               "performance": {"overall": d["performance"]["overall"], "models": d["performance"]["models"][:6]},
               "reliability": {"model_error_rate": d["errors"]["model_error_rate"], "top_errors": d["errors"]["top_model_errors"], "health": d["health"]["overall"], "failed_jobs": d["errors"]["failed_jobs"]},
               "quality": {"satisfaction": d["feedback"]["satisfaction"], "by_model": d["feedback"]["by_model"], "negative_tags": d["feedback"]["negative_tags"]},
               "backups": {"verdict": d["backups"]["verdict"], "kinds": d["backups"]["kinds"]}, "dependencies": {"verdict": d["dependencies"]["verdict"]},
               "people": {"by_role_status": d["people"]["by_role_status"], "dormant_90d": d["people"]["dormant_90d"], "administrators": d["people"]["administrators"]}}
        if kind in ("security", "quarterly", "monthly"):
            sec["security"] = {"posture": (d.get("security") or {}).get("posture"), "open_alerts": (d.get("security") or {}).get("open_total"), "audit_chain": d["audit"]["chain"], "privileged_actions": d["audit"]["privileged_actions"],
                               "sensitive_access": d["audit"]["sensitive_access"], "high_risk_permissions": {k: v["count"] for k, v in d["permissions"].items()}}
        if d.get("register"):
            sec["register"] = {"delivered_share": d["register"]["delivered_share"], "by_status": d["register"]["by_status"]}
        return sec

    # ------------------------------------------------------------------ reading
    def get(self, tenant: str, rid: str) -> dict:
        r = self.db.one("SELECT * FROM adm_reports WHERE id=? AND tenant_id=?", [rid, tenant])
        if not r:
            raise NotFound("report not found")
        return {"id": r["id"], "created_by": r["created_by"], "created_at": r["created_at"], **jloads(r["content"], {})}

    def list(self, tenant: str, kind: str | None = None, limit: int = 30) -> list[dict]:
        rows = self.db.query("SELECT id, kind, period_start, period_end, created_by, created_at, content FROM adm_reports WHERE tenant_id=?" + (" AND kind=?" if kind else "") + " ORDER BY created_at DESC LIMIT ?",
                             [tenant] + ([kind] if kind else []) + [bounded(limit, 1, 200)])
        out = []
        for r in rows:
            c = jloads(r.pop("content"), {})
            out.append({**r, "headline": c.get("headline"), "findings": len(c.get("findings", []))})
        return out

    def compare(self, tenant: str, a: str, b: str) -> dict:
        ra, rb = self.get(tenant, a), self.get(tenant, b)
        if ra["kind"] != rb["kind"]:
            raise ValidationError("compare two reports of the same kind")
        older, newer = sorted((ra, rb), key=lambda r: r["created_at"])
        titles_old = {(f["area"], f["finding"]) for f in older["findings"]}
        titles_new = {(f["area"], f["finding"]) for f in newer["findings"]}
        return {"older": older["id"], "newer": newer["id"], "metrics": self.compare_metrics(newer["metrics"], older["metrics"]), "resolved_findings": [{"area": a_, "finding": f} for a_, f in sorted(titles_old - titles_new)],
                "new_findings": [{"area": a_, "finding": f} for a_, f in sorted(titles_new - titles_old)], "persisting_findings": len(titles_old & titles_new)}

    def trend(self, tenant: str, kind: str, metric: str, limit: int = 12) -> dict:
        if metric not in POLARITY:
            raise ValidationError(f"metric must be one of {sorted(POLARITY)}")
        rows = self.db.query("SELECT created_at, content FROM adm_reports WHERE tenant_id=? AND kind=? ORDER BY created_at DESC LIMIT ?", [tenant, kind, bounded(limit, 2, 60)])
        series = [{"at": r["created_at"], "value": (jloads(r["content"], {}).get("metrics") or {}).get(metric)} for r in reversed(rows)]
        values = [s["value"] for s in series if s["value"] is not None]
        direction = None
        if len(values) >= 3:
            half = len(values) // 2
            first, last = sum(values[:half]) / half, sum(values[half:]) / (len(values) - half)
            direction = "rising" if last > first * 1.05 else "falling" if last < first * 0.95 else "flat"
        return {"metric": metric, "label": LABELS.get(metric, metric), "series": series, "direction": direction, "points": len(values)}

    # ------------------------------------------------------------------ schedule
    def due(self, tenant: str) -> list[str]:
        out = []
        if not self.app.config.get("adm.reports_auto", tenant, True):
            return out
        for kind, max_age in (("weekly", 7), ("monthly", 30)):
            last = self.db.scalar("SELECT MAX(created_at) FROM adm_reports WHERE tenant_id=? AND kind=?", [tenant, kind])
            if last is None or now() - last >= max_age * 86400 - 3600:
                out.append(kind)
        return out

    def nightly(self, tenant: str) -> dict:
        sysp = Principal(user_id="system:adm", tenant_id=tenant, role="admin")
        built = []
        for kind in self.due(tenant):
            try:
                built.append(self.build(sysp, kind, trigger="schedule")["id"])
            except Exception as exc:  # noqa: BLE001 - one report failing must not stop the next
                self.app.audit.record("adm.report.build", actor="system:adm", tenant_id=tenant, outcome="failed", detail={"kind": kind, "error": str(exc)[:100]})
        keep = int(self.app.config.get("adm.reports_keep", tenant, 24))
        pruned = 0
        for kind in KINDS:
            old = self.db.query("SELECT id FROM adm_reports WHERE tenant_id=? AND kind=? ORDER BY created_at DESC LIMIT -1 OFFSET ?", [tenant, kind, keep]) if self.db.dialect == "sqlite" else []
            for r in old:
                pruned += self.db.execute("DELETE FROM adm_reports WHERE id=?", [r["id"]])
        return {"built": built, "pruned": pruned}

    # ------------------------------------------------------------------ rendering
    @staticmethod
    def _when(ts: float) -> str:
        return dt.datetime.fromtimestamp(ts, EAT).strftime("%d %b %Y")

    def blocks(self, rep: dict) -> tuple[str, list[dict]]:
        title = f"SILAS administration report - {rep['kind']} ({self._when(rep['period']['start'])} to {self._when(rep['period']['end'])})"
        b: list[dict] = [{"type": "p", "text": f"**Overall: {rep['headline']['state']}.** {rep['headline']['text']}."}]
        if rep["headline"]["first_actions"]:
            b.append({"type": "h2", "text": "First actions"})
            b += [{"type": "bullet", "text": a} for a in rep["headline"]["first_actions"]]
        b.append({"type": "h2", "text": "Key figures"})
        rows = [["Measure", "This period", "Last report", "Change"]]
        changes = rep.get("changes") or {}
        for k, v in rep["metrics"].items():
            if v is None:
                continue
            c = changes.get(k)
            rows.append([LABELS.get(k, k), str(v), str(c["previous"]) if c else "-", (f"{c['change_pct']:+}% ({c['verdict']})" if c and c["change_pct"] is not None else (c["verdict"] if c else "-"))])
        b.append({"type": "table", "rows": rows})
        b.append({"type": "h2", "text": "Findings"})
        if not rep["findings"]:
            b.append({"type": "p", "text": "Nothing needs action this period."})
        for sev in ("high", "medium", "low"):
            items = [f for f in rep["findings"] if f["severity"] == sev]
            if items:
                b.append({"type": "h3", "text": {"high": "Needs action now", "medium": "To watch", "low": "Housekeeping"}[sev]})
                for f in items:
                    b.append({"type": "bullet", "text": f"{f['finding']} ({f['area']}). Evidence: {f['evidence']}. Suggested action: {f['action']}"})
        b.append({"type": "h2", "text": "Notes on method"})
        b.append({"type": "p", "text": "Figures are computed from the platform's own records at the time the report was built. Findings come from fixed rules, not from a model. Message text and personal details are not included."})
        return title, b

    def render(self, p: Principal, rid: str, fmt: str = "md") -> tuple[bytes, str, str]:
        rep = self.get(p.tenant_id, rid)
        title, blocks = self.blocks(rep)
        name = f"silas-{rep['kind']}-report-{time.strftime('%Y%m%d', time.gmtime(rep['created_at']))}"
        self.app.audit.record("adm.report.render", actor=p.user_id, tenant_id=p.tenant_id, target=rid, detail={"format": fmt})
        if fmt == "md":
            return docx_min.to_markdown(blocks, title).encode(), "text/markdown; charset=utf-8", f"{name}.md"
        if fmt == "docx":
            return docx_min.from_blocks(blocks, title=title, footer="SILAS administration report"), "application/vnd.openxmlformats-officedocument.wordprocessingml.document", f"{name}.docx"
        if fmt == "csv":
            rows = [["metric", k, v] for k, v in rep["metrics"].items()] + [["finding", f["severity"], f"{f['area']}: {f['finding']} | {f['evidence']} | {f['action']}"] for f in rep["findings"]]
            return csv_rows(["kind", "name", "value"], rows), "text/csv; charset=utf-8", f"{name}.csv"
        if fmt == "html":
            out = [f"<!doctype html><html lang='en'><meta charset='utf-8'><title>{html.escape(title)}</title><body style='font-family:sans-serif;max-width:900px;margin:2rem auto'><h1>{html.escape(title)}</h1>"]
            for blk in blocks:
                kind = blk["type"]
                if kind in ("h1", "h2", "h3"):
                    out.append(f"<{kind}>{html.escape(blk['text'])}</{kind}>")
                elif kind == "p":
                    out.append(f"<p>{html.escape(blk['text']).replace('**', '')}</p>")
                elif kind == "bullet":
                    out.append(f"<ul><li>{html.escape(blk['text'])}</li></ul>")
                elif kind == "table":
                    out.append("<table border='1' cellpadding='4' style='border-collapse:collapse'>" + "".join("<tr>" + "".join(f"<td>{html.escape(str(c))}</td>" for c in r) + "</tr>" for r in blk["rows"]) + "</table>")
            out.append("</body></html>")
            return "".join(out).encode(), "text/html; charset=utf-8", f"{name}.html"
        raise ValidationError("format must be md, docx, html or csv")
