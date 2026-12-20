"""ADM024 AI System Logs, ADM025 AI Backup Administration, ADM026 AI Maintenance Management, ADM029 AI Configuration Export.

* logs        - one searchable stream over everything SILAS already records (audit trail, exceptions, failed jobs, failed model calls, health checks, integration failures, security alerts).  Each entry is
                normalised to a level, source and time; messages are redacted before they leave; repeated errors are grouped by *signature* so ten thousand copies of one fault read as one line; a burst
                detector compares the last minutes with the day before.
* backups     - inventory of every backup the system holds (database and knowledge), freshness against a recovery-point objective, verification and restore drills, a grandfather-father-son retention
                plan (daily / weekly / monthly) that never removes the newest good copy, and a written restore runbook for the backup in front of the operator.
* maintenance - planned windows with overlap, notice and blackout rules, a preflight checklist, automatic start and end through the platform's maintenance switch, extension, cancellation, emergency
                windows, and a slot finder that proposes the quietest hours from real usage.
* config      - a checksummed, secret-free export of the settings that define an installation, a diff against the live system, and a guarded import that applies only what is safe to apply.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import os
import re
import time
from collections import Counter, defaultdict

from ..core.db import now
from ..core.security import PERMISSIONS, Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, Forbidden, NotFound, ValidationError
from ..sec.common import csv_rows
from .common import EAT, bounded, day_key, fill_days, hour_key, is_operator, percentile, ratio, require_operator, since

# ====================================================================== ADM024 logs
SOURCES = ("audit", "exception", "job", "model", "health", "integration", "security")
LEVELS = ("debug", "info", "warning", "error", "critical")
RANK = {name: i for i, name in enumerate(LEVELS)}
SEVERITY_LEVEL = {"info": "info", "low": "warning", "medium": "warning", "high": "error", "critical": "critical"}
SIG_PATTERNS = ((re.compile(r"\b[0-9a-f]{8,}\b"), "<hex>"), (re.compile(r"\b[a-z]{2,5}_[a-z0-9]{8,}\b"), "<id>"), (re.compile(r"https?://\S+"), "<url>"), (re.compile(r"\b\d+(?:\.\d+)?\b"), "<n>"),
                (re.compile(r"'[^']{1,80}'|\"[^\"]{1,80}\""), "<str>"), (re.compile(r"\s+"), " "))
MARK_STATUSES = ("acknowledged", "resolved", "ignored")


def signature(text: str) -> str:
    """A stable grouping key: ids, numbers, URLs and quoted values are replaced so the same fault with different details has the same signature."""
    out = (text or "").strip().lower()
    for rx, repl in SIG_PATTERNS:
        out = rx.sub(repl, out)
    return out[:140]


class SystemLogs:
    """ADM024."""

    def __init__(self, app):
        self.app = app
        self.db = app.db

    # ------------------------------------------------------------------ collection
    def _scrub(self, text: str, limit: int = 300) -> str:
        text = (text or "")[:limit * 3]
        sec = getattr(self.app, "sec", None)
        if sec:
            try:
                text = sec.scanner.redact(text, "label")[0]
            except Exception:  # noqa: BLE001 - a scanner fault must never hide the log line
                pass
        return text[:limit]

    def _audit(self, tenant: str, start: float, end: float, limit: int) -> list[dict]:
        rows = self.db.query("SELECT id, actor, action, target, outcome, created_at FROM audit_log WHERE (tenant_id=?" + (" OR tenant_id IS NULL" if is_operator(self.app, tenant) else "") + ") AND created_at>=? AND created_at<? ORDER BY created_at DESC LIMIT ?",
                             [tenant, start, end, limit])
        out = []
        for r in rows:
            level = "info" if r["outcome"] == "ok" else "warning" if r["outcome"] in ("denied", "rejected") else "error"
            out.append({"id": f"audit:{r['id']}", "source": "audit", "level": level, "time": r["created_at"], "summary": f"{r['action']} -> {r['outcome']}", "actor": r["actor"], "target": r["target"], "kind": r["action"]})
        return out

    def _exceptions(self, tenant: str, start: float, end: float, limit: int) -> list[dict]:
        if not is_operator(self.app, tenant):         # whole-installation data: not for another college's administrators
            return []
        rows = self.db.query("SELECT id, type, message, count, last_seen, status FROM exceptions WHERE last_seen>=? AND last_seen<? ORDER BY last_seen DESC LIMIT ?", [start, end, limit])
        return [{"id": f"exception:{r['id']}", "source": "exception", "level": "error", "time": r["last_seen"], "summary": self._scrub(f"{r['type']}: {r['message']}"), "actor": None, "target": str(r["id"]),
                 "kind": r["type"], "count": r["count"], "status": r["status"]} for r in rows]

    def _jobs(self, tenant: str, start: float, end: float, limit: int) -> list[dict]:
        if not is_operator(self.app, tenant):         # whole-installation data: not for another college's administrators
            return []
        rows = self.db.query("SELECT id, kind, status, attempts, error, COALESCE(finished_at, run_at) t FROM jobs WHERE status IN ('failed','dead') AND COALESCE(finished_at, run_at)>=? AND COALESCE(finished_at, run_at)<? ORDER BY t DESC LIMIT ?",
                             [start, end, limit])
        return [{"id": f"job:{r['id']}", "source": "job", "level": "error", "time": r["t"], "summary": self._scrub(f"job {r['kind']} {r['status']} after {r['attempts']} attempt(s): {r['error'] or 'no message'}"), "actor": None,
                 "target": str(r["id"]), "kind": r["kind"]} for r in rows]

    def _models(self, tenant: str, start: float, end: float, limit: int) -> list[dict]:
        rows = self.db.query("SELECT id, model_id, task, error, latency_ms, created_at FROM model_calls WHERE tenant_id=? AND ok=0 AND created_at>=? AND created_at<? ORDER BY created_at DESC LIMIT ?", [tenant, start, end, limit])
        return [{"id": f"model:{r['id']}", "source": "model", "level": "warning", "time": r["created_at"], "summary": self._scrub(f"{r['task']} call failed: {r['error'] or 'unknown error'}"), "actor": None,
                 "target": r["model_id"], "kind": r["task"], "latency_ms": r["latency_ms"]} for r in rows]

    def _health(self, tenant: str, start: float, end: float, limit: int) -> list[dict]:
        if not is_operator(self.app, tenant):         # whole-installation data: not for another college's administrators
            return []
        rows = self.db.query("SELECT id, service, status, latency_ms, detail, checked_at FROM health_checks WHERE status NOT IN ('healthy','ok') AND checked_at>=? AND checked_at<? ORDER BY checked_at DESC LIMIT ?", [start, end, limit])
        return [{"id": f"health:{r['id']}", "source": "health", "level": "error" if r["status"] in ("down", "unhealthy") else "warning", "time": r["checked_at"],
                 "summary": self._scrub(f"{r['service']} is {r['status']}: {r['detail'] or ''}"), "actor": None, "target": r["service"], "kind": r["service"]} for r in rows]

    def _integration(self, tenant: str, start: float, end: float, limit: int) -> list[dict]:
        if "intg_audit" not in self.db.tables():
            return []
        rows = self.db.query("SELECT id, system, direction, operation, status_code, summary, created_at FROM intg_audit WHERE tenant_id=? AND ok=0 AND created_at>=? AND created_at<? ORDER BY created_at DESC LIMIT ?",
                             [tenant, start, end, limit])
        return [{"id": f"integration:{r['id']}", "source": "integration", "level": "warning", "time": r["created_at"], "summary": self._scrub(f"{r['system']} {r['direction']} {r['operation']} failed ({r['status_code']}): {r['summary'] or ''}"),
                 "actor": None, "target": r["system"], "kind": r["operation"]} for r in rows]

    def _security(self, tenant: str, start: float, end: float, limit: int) -> list[dict]:
        if "sec_alerts" not in self.db.tables():
            return []
        rows = self.db.query("SELECT id, kind, severity, subject, status, last_seen FROM sec_alerts WHERE tenant_id=? AND last_seen>=? AND last_seen<? ORDER BY last_seen DESC LIMIT ?", [tenant, start, end, limit])
        return [{"id": f"security:{r['id']}", "source": "security", "level": SEVERITY_LEVEL.get(r["severity"], "warning"), "time": r["last_seen"], "summary": f"{r['kind']} ({r['severity']}, {r['status']})",
                 "actor": None, "target": r["subject"], "kind": r["kind"]} for r in rows]

    def _gather(self, tenant: str, sources: list[str], start: float, end: float, per_source: int) -> list[dict]:
        out: list[dict] = []
        for name in sources:
            out.extend(getattr(self, "_" + {"exception": "exceptions", "job": "jobs", "model": "models"}.get(name, name))(tenant, start, end, per_source))
        return out

    @staticmethod
    def _clean_sources(sources) -> list[str]:
        if not sources:
            return list(SOURCES)
        bad = [s for s in sources if s not in SOURCES]
        if bad:
            raise ValidationError(f"unknown source(s) {bad}; choose from {list(SOURCES)}")
        return list(dict.fromkeys(sources))

    # ------------------------------------------------------------------ search and tail
    def search(self, tenant: str, *, sources: list[str] | None = None, min_level: str = "info", q: str | None = None, actor: str | None = None, start: float | None = None, end: float | None = None,
               before: float | None = None, limit: int = 100) -> dict:
        if min_level not in RANK:
            raise ValidationError(f"min_level must be one of {list(LEVELS)}")
        limit = bounded(limit, 1, 500)
        names = self._clean_sources(sources)
        upper = min(end or now() + 1, before or now() + 1)
        lower = start or since(days=7)
        if lower >= upper:
            raise ValidationError("the start of the window must be before its end")
        entries = [e for e in self._gather(tenant, names, lower, upper, limit * 3) if RANK[e["level"]] >= RANK[min_level]]
        if actor:
            entries = [e for e in entries if e.get("actor") == actor]
        if q:
            needle = q.lower()
            entries = [e for e in entries if needle in e["summary"].lower() or needle in (e.get("target") or "").lower() or needle in (e.get("kind") or "").lower()]
        entries.sort(key=lambda e: -e["time"])
        page = entries[:limit]
        return {"entries": page, "returned": len(page), "next_before": page[-1]["time"] if len(entries) > limit else None, "sources": names, "window": {"start": lower, "end": upper}}

    def tail(self, tenant: str, after: float, *, min_level: str = "warning", limit: int = 100) -> dict:
        """Entries newer than ``after`` (oldest first), for a live view that polls."""
        result = self.search(tenant, min_level=min_level, start=after + 1e-6, end=now() + 1, limit=limit)
        entries = sorted(result["entries"], key=lambda e: e["time"])
        return {"entries": entries, "cursor": entries[-1]["time"] if entries else after}

    # ------------------------------------------------------------------ analysis
    def stats(self, tenant: str, hours: int = 24) -> dict:
        hours = bounded(hours, 1, 24 * 14)
        start = since(hours=hours)
        entries = self._gather(tenant, list(SOURCES), start, now() + 1, 2000)
        by_source = Counter(e["source"] for e in entries)
        by_level = Counter(e["level"] for e in entries)
        problems = [e for e in entries if RANK[e["level"]] >= RANK["warning"]]
        hourly: Counter = Counter(hour_key(e["time"]) for e in problems)
        return {"hours": hours, "entries": len(entries), "by_source": dict(by_source), "by_level": {lv: by_level.get(lv, 0) for lv in LEVELS}, "problems": len(problems),
                "problem_share": ratio(len(problems), len(entries)), "hourly_problems": [{"hour": h, "count": n} for h, n in sorted(hourly.items())],
                "noisiest_sources": [{"source": s, "problems": n} for s, n in Counter(e["source"] for e in problems).most_common(3)]}

    def signatures(self, tenant: str, hours: int = 24, min_level: str = "warning", limit: int = 20) -> dict:
        start = since(hours=hours)
        marks = {r["signature"]: r for r in self.db.query("SELECT signature, status, note, marked_by, marked_at FROM adm_log_marks WHERE tenant_id=?", [tenant])}
        groups: dict[str, dict] = {}
        for e in self._gather(tenant, [s for s in SOURCES if s != "audit"] + ["audit"], start, now() + 1, 2000):
            if RANK[e["level"]] < RANK[min_level]:
                continue
            sig = signature(e["summary"])
            g = groups.setdefault(sig, {"signature": sig, "source": e["source"], "level": e["level"], "count": 0, "first_seen": e["time"], "last_seen": e["time"], "example": e["summary"], "targets": set()})
            g["count"] += e.get("count") or 1
            g["first_seen"], g["last_seen"] = min(g["first_seen"], e["time"]), max(g["last_seen"], e["time"])
            if RANK[e["level"]] > RANK[g["level"]]:
                g["level"] = e["level"]
            if e.get("target"):
                g["targets"].add(str(e["target"]))
        rows = []
        for g in groups.values():
            mark = marks.get(g["signature"])
            g["targets"] = sorted(g["targets"])[:5]
            g["new"] = g["first_seen"] >= start and not mark
            g["mark"] = {"status": mark["status"], "note": mark["note"]} if mark else None
            rows.append(g)
        rows.sort(key=lambda g: (g["mark"] is not None and g["mark"]["status"] != "acknowledged", -RANK[g["level"]], -g["count"]))
        return {"hours": hours, "groups": len(rows), "signatures": rows[:bounded(limit, 1, 100)], "new_in_window": sum(1 for g in rows if g["new"]), "unmarked": sum(1 for g in rows if not g["mark"])}

    def mark(self, p: Principal, sig: str, status: str, note: str = "") -> dict:
        if status not in MARK_STATUSES:
            raise ValidationError(f"status must be one of {list(MARK_STATUSES)}")
        if not sig or len(sig) > 140:
            raise ValidationError("a signature is required (up to 140 characters)")
        if status == "ignored" and len((note or "").strip()) < 5:
            raise ValidationError("say why this signature is ignored (5+ characters)")
        self.db.execute("DELETE FROM adm_log_marks WHERE tenant_id=? AND signature=?", [p.tenant_id, sig])
        self.db.insert("adm_log_marks", {"tenant_id": p.tenant_id, "signature": sig, "status": status, "note": note[:300], "marked_by": p.user_id, "marked_at": now()})
        self.app.audit.record("adm.logs.mark", actor=p.user_id, tenant_id=p.tenant_id, target=sig[:80], detail={"status": status})
        return {"signature": sig, "status": status}

    def burst(self, tenant: str, *, window_min: int = 15, baseline_hours: int = 24, factor: float = 3.0, min_count: int = 5) -> dict:
        """Compares the problems of the last few minutes with the typical number in the same-length windows of the day before."""
        window_min, baseline_hours = bounded(window_min, 1, 240), bounded(baseline_hours, 1, 168)
        t = now()
        recent_start, base_start = t - window_min * 60, t - baseline_hours * 3600
        entries = [e for e in self._gather(tenant, [s for s in SOURCES if s != "audit"], base_start, t + 1, 3000) if RANK[e["level"]] >= RANK["warning"]]
        recent = [e for e in entries if e["time"] >= recent_start]
        older = [e for e in entries if e["time"] < recent_start]
        windows = max(1.0, (recent_start - base_start) / (window_min * 60))
        expected = len(older) / windows
        burst = len(recent) >= min_count and len(recent) >= factor * max(expected, 1.0)
        top = Counter(signature(e["summary"]) for e in recent).most_common(3)
        return {"burst": burst, "recent": len(recent), "expected": round(expected, 2), "factor": factor, "window_min": window_min, "top_signatures": [{"signature": s, "count": n} for s, n in top],
                "sources": dict(Counter(e["source"] for e in recent))}

    def watch(self, tenant: str) -> dict:
        """The scheduled check: on a burst, raise (or refresh) one security alert so the on-call person is told once, not once per line."""
        res = self.burst(tenant, min_count=int(self.app.config.get("adm.log_burst_min", tenant, 5)), factor=float(self.app.config.get("adm.log_burst_factor", tenant, 3.0)))
        if res["burst"] and getattr(self.app, "sec", None):
            self.app.sec.monitor.raise_alert(tenant, "log_error_burst", "medium", None, {"recent": res["recent"], "expected": res["expected"], "top": res["top_signatures"]}, fingerprint="adm-log-burst")
        return res

    def trace(self, tenant: str, reference: str, hours: int = 72) -> dict:
        """Everything recorded about one reference (a user id, a job id, a model id, a document id) across sources, in time order."""
        if not reference or len(reference) < 4:
            raise ValidationError("give a reference of at least 4 characters")
        start = since(hours=bounded(hours, 1, 24 * 30))
        entries = [e for e in self._gather(tenant, list(SOURCES), start, now() + 1, 2000) if reference in (e.get("target") or "") or reference == e.get("actor") or reference in e["summary"]]
        entries.sort(key=lambda e: e["time"])
        return {"reference": reference, "entries": entries[:300], "sources": sorted({e["source"] for e in entries}), "first": entries[0]["time"] if entries else None, "last": entries[-1]["time"] if entries else None}

    def export_csv(self, p: Principal, **filters) -> bytes:
        res = self.search(p.tenant_id, **filters)
        self.app.audit.record("adm.logs.export", actor=p.user_id, tenant_id=p.tenant_id, detail={"rows": res["returned"]})
        return csv_rows(["time", "level", "source", "kind", "actor", "target", "summary"],
                        [[time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime(e["time"])), e["level"], e["source"], e.get("kind"), e.get("actor"), e.get("target"), e["summary"]] for e in res["entries"]])


# ====================================================================== ADM025 backups
KINDS = ("database", "knowledge")


def plan_retention(entries: list[dict], at: float, *, daily: int = 7, weekly: int = 4, monthly: int = 12, min_keep: int = 3, protect: set[str] | None = None) -> dict:
    """Grandfather-father-son: keep the newest backup of each of the last ``daily`` days, ``weekly`` ISO weeks and ``monthly`` calendar months, always the newest ``min_keep`` and anything protected.
    Pure function of its inputs, so the plan can be shown, argued about and tested before anything is deleted."""
    protect = protect or set()
    ordered = sorted(entries, key=lambda e: -e["created_at"])
    reasons: dict[str, list[str]] = defaultdict(list)
    today = dt.datetime.fromtimestamp(at, EAT).date()
    day_keep: dict[str, str] = {}
    week_keep: dict[str, str] = {}
    month_keep: dict[str, str] = {}
    for e in ordered:
        d = dt.datetime.fromtimestamp(e["created_at"], EAT).date()
        age_days = (today - d).days
        if age_days < 0:
            continue
        if age_days < daily:
            day_keep.setdefault(d.isoformat(), e["id"])
        iso = d.isocalendar()
        if age_days < weekly * 7:
            week_keep.setdefault(f"{iso[0]}-W{iso[1]:02d}", e["id"])
        if (today.year - d.year) * 12 + today.month - d.month < monthly:
            month_keep.setdefault(f"{d.year}-{d.month:02d}", e["id"])
    for label, bucket in (("daily", day_keep), ("weekly", week_keep), ("monthly", month_keep)):
        for key, eid in bucket.items():
            reasons[eid].append(f"{label} {key}")
    for e in ordered[:min_keep]:
        reasons[e["id"]].append("one of the newest")
    for eid in protect:
        reasons[eid].append("protected")
    keep = [{"id": e["id"], "created_at": e["created_at"], "reasons": reasons[e["id"]]} for e in ordered if e["id"] in reasons]
    drop = [{"id": e["id"], "created_at": e["created_at"], "age_days": round((at - e["created_at"]) / 86400, 1)} for e in ordered if e["id"] not in reasons]
    return {"keep": keep, "delete": drop, "policy": {"daily": daily, "weekly": weekly, "monthly": monthly, "min_keep": min_keep}}


class BackupAdmin:
    """ADM025."""

    def __init__(self, app):
        self.app = app
        self.db = app.db

    # ------------------------------------------------------------------ inventory
    def _database_rows(self) -> list[dict]:
        if not getattr(self.app, "sec", None):
            return []
        out = []
        for r in self.db.query("SELECT id, path, size, sha256, encrypted, verified_at, status, created_by, created_at, manifest FROM sec_backups ORDER BY created_at DESC"):
            out.append({"id": r["id"], "kind": "database", "created_at": r["created_at"], "size": r["size"], "encrypted": bool(r["encrypted"]), "verified_at": r["verified_at"], "status": r["status"],
                        "exists": os.path.exists(r["path"]), "file": os.path.basename(r["path"]), "created_by": r["created_by"], "_path": r["path"]})
        return out

    def _knowledge_rows(self, tenant: str) -> list[dict]:
        out = []
        for r in self.db.query("SELECT id, path, sha256, doc_count, size_bytes, created_by, created_at FROM knowledge_backups WHERE tenant_id=? ORDER BY created_at DESC", [tenant]):
            out.append({"id": r["id"], "kind": "knowledge", "created_at": r["created_at"], "size": r["size_bytes"], "encrypted": False, "verified_at": None, "status": "recorded", "exists": os.path.exists(r["path"]),
                        "file": os.path.basename(r["path"]), "created_by": r["created_by"], "documents": r["doc_count"], "_path": r["path"]})
        return out

    def inventory(self, tenant: str, kind: str | None = None) -> dict:
        require_operator(self.app, tenant, "backup administration")
        if kind and kind not in KINDS:
            raise ValidationError(f"kind must be one of {list(KINDS)}")
        rows = ([] if kind == "knowledge" else self._database_rows()) + ([] if kind == "database" else self._knowledge_rows(tenant))
        rows.sort(key=lambda r: -r["created_at"])
        known = {r["_path"] for r in rows}
        for r in rows:
            r["age_hours"] = round((now() - r["created_at"]) / 3600, 1)
            r.pop("_path")
        orphans = []
        base = self.app.settings.backup_dir
        if os.path.isdir(base):
            for dirpath, _, files in os.walk(base):
                for name in files:
                    full = os.path.join(dirpath, name)
                    if full not in known and name.endswith((".silasbak", ".tar", ".db", ".sql", ".gz")):
                        orphans.append({"file": os.path.relpath(full, base), "size": os.path.getsize(full), "modified": os.path.getmtime(full)})
        total = sum(r["size"] or 0 for r in rows)
        return {"backups": rows, "count": len(rows), "total_bytes": total, "unregistered_files": orphans[:50], "by_kind": dict(Counter(r["kind"] for r in rows))}

    # ------------------------------------------------------------------ freshness
    def status(self, tenant: str) -> dict:
        require_operator(self.app, tenant, "backup administration")
        rpo_h = float(self.app.config.get("adm.backup_rpo_hours", tenant, 26))
        verify_days = float(self.app.config.get("adm.backup_verify_days", tenant, 14))
        inv = self.inventory(tenant)
        by_kind: dict[str, dict] = {}
        findings: list[dict] = []
        for kind in KINDS:
            rows = [r for r in inv["backups"] if r["kind"] == kind and r["exists"] and r["status"] not in ("corrupt", "missing")]
            if not rows:
                if kind == "database" and not getattr(self.app, "sec", None):
                    continue
                by_kind[kind] = {"latest": None, "age_hours": None, "within_objective": False}
                findings.append({"severity": "high", "kind": kind, "problem": f"no usable {kind} backup exists"})
                continue
            latest = rows[0]
            ok = latest["age_hours"] <= rpo_h
            verified = max((r["verified_at"] or 0 for r in rows), default=0)
            by_kind[kind] = {"latest": latest["id"], "created_at": latest["created_at"], "age_hours": latest["age_hours"], "within_objective": ok, "last_verified_at": verified or None, "usable": len(rows)}
            if not ok:
                findings.append({"severity": "high", "kind": kind, "problem": f"newest {kind} backup is {latest['age_hours']} hours old (objective {rpo_h:g} hours)"})
            if kind == "database" and (not verified or now() - verified > verify_days * 86400):
                findings.append({"severity": "medium", "kind": kind, "problem": f"no database backup has been verified in the last {verify_days:g} days"})
        for r in inv["backups"]:
            if not r["exists"]:
                findings.append({"severity": "high", "kind": r["kind"], "problem": f"backup {r['id']} is recorded but its file is missing"})
            elif r["status"] == "corrupt":
                findings.append({"severity": "high", "kind": r["kind"], "problem": f"backup {r['id']} failed verification"})
        disk = self._disk()
        if disk and disk["free_gb"] < 2:
            findings.append({"severity": "medium", "kind": "storage", "problem": f"only {disk['free_gb']} GB free where backups are written"})
        same_disk = self._same_filesystem()
        if same_disk:
            findings.append({"severity": "medium", "kind": "storage", "problem": "backups are on the same disk as the database; copy them to another machine or off-site"})
        last_run = self.db.one("SELECT status, started_at, trigger FROM adm_backup_runs WHERE tenant_id=? ORDER BY started_at DESC LIMIT 1", [tenant])
        drill = jloads((self.db.one("SELECT value FROM adm_ops_state WHERE tenant_id=? AND key='restore_drill'", [tenant]) or {}).get("value"), None)
        if not drill:
            findings.append({"severity": "low", "kind": "drill", "problem": "no restore drill has been recorded; a backup that was never restored is a hope, not a backup"})
        elif now() - drill["at"] > 90 * 86400:
            findings.append({"severity": "low", "kind": "drill", "problem": f"the last restore drill was {round((now() - drill['at']) / 86400)} days ago"})
        order = {"high": 0, "medium": 1, "low": 2}
        findings.sort(key=lambda f: order[f["severity"]])
        verdict = "at_risk" if any(f["severity"] == "high" for f in findings) else "attention" if findings else "protected"
        return {"verdict": verdict, "objective_hours": rpo_h, "kinds": by_kind, "findings": findings, "disk": disk, "last_run": last_run, "last_restore_drill": drill}

    def _disk(self) -> dict | None:
        import shutil
        base = self.app.settings.backup_dir
        try:
            os.makedirs(base, exist_ok=True)
            u = shutil.disk_usage(base)
            return {"path": base, "free_gb": round(u.free / 1e9, 2), "used_pct": round(100 * u.used / u.total, 1)}
        except OSError:
            return None

    def _same_filesystem(self) -> bool:
        url = self.app.settings.database_url
        if not url.startswith("sqlite:///") or url.endswith(":memory:"):
            return False
        try:
            return os.stat(url[len("sqlite:///"):]).st_dev == os.stat(self.app.settings.backup_dir).st_dev
        except OSError:
            return False

    # ------------------------------------------------------------------ running
    def run(self, p: Principal, kinds: list[str] | None = None, *, verify: bool = True, trigger: str = "manual") -> dict:
        require_operator(self.app, p.tenant_id, "backup administration")
        kinds = list(dict.fromkeys(kinds or list(KINDS)))
        bad = [k for k in kinds if k not in KINDS]
        if bad:
            raise ValidationError(f"unknown kind(s) {bad}")
        running = self.db.one("SELECT id FROM adm_backup_runs WHERE tenant_id=? AND status='running' AND started_at>?", [p.tenant_id, now() - 1800])
        if running:
            raise Conflict("a backup run is already in progress", detail={"run": running["id"]})
        rid = new_id("bkr")
        self.db.insert("adm_backup_runs", {"id": rid, "tenant_id": p.tenant_id, "trigger": trigger, "kinds": jdumps(kinds), "status": "running", "results": "{}", "actor": p.user_id, "started_at": now()})
        results: dict[str, dict] = {}
        for kind in kinds:
            t0 = time.perf_counter()
            try:
                if kind == "database":
                    if not getattr(self.app, "sec", None):
                        raise ValidationError("the security module is not installed, so encrypted database backups are unavailable")
                    made = self.app.sec.backups.create(p, note=f"adm run {rid}")
                    entry = {"ok": True, "id": made["id"], "size": made["size"]}
                    if verify:
                        v = self.app.sec.backups.verify(p, made["id"])
                        entry["verified"] = v["ok"]
                        entry["ok"] = v["ok"]
                        if not v["ok"]:
                            entry["problem"] = v.get("problem") or "verification failed"
                else:
                    made = self.app.knowledge.governance.backup(p, self.app.settings.backup_dir)
                    entry = {"ok": True, "id": made["backup_id"], "size": made["size_bytes"], "documents": made["documents"]}
                    if verify:
                        v = self.app.knowledge.governance.verify_backup(made["path"])
                        entry["verified"] = v["ok"]
                        entry["ok"] = v["ok"]
            except Exception as exc:  # noqa: BLE001 - one failing kind must not stop the other, and the failure must be recorded
                entry = {"ok": False, "problem": str(getattr(exc, "message", exc))[:200]}
            entry["seconds"] = round(time.perf_counter() - t0, 2)
            results[kind] = entry
        status = "ok" if all(r["ok"] for r in results.values()) else "failed" if not any(r["ok"] for r in results.values()) else "partial"
        self.db.update("adm_backup_runs", {"status": status, "results": jdumps(results), "finished_at": now()}, "id=?", [rid])
        self.app.audit.record("adm.backup.run", actor=p.user_id, tenant_id=p.tenant_id, target=rid, outcome="ok" if status == "ok" else "failed", detail={"kinds": kinds, "status": status})
        if status != "ok" and getattr(self.app, "sec", None):
            self.app.sec.monitor.raise_alert(p.tenant_id, "backup_failed", "high", None, {"run": rid, "results": {k: v.get("problem") for k, v in results.items() if not v["ok"]}}, fingerprint=f"adm-backup-{status}")
        return {"run_id": rid, "status": status, "results": results}

    def runs(self, tenant: str, limit: int = 30) -> list[dict]:
        require_operator(self.app, tenant, "backup administration")
        rows = self.db.query("SELECT id, trigger, kinds, status, results, actor, started_at, finished_at FROM adm_backup_runs WHERE tenant_id=? ORDER BY started_at DESC LIMIT ?", [tenant, bounded(limit, 1, 200)])
        for r in rows:
            r["kinds"], r["results"] = jloads(r["kinds"], []), jloads(r["results"], {})
            r["seconds"] = round(r["finished_at"] - r["started_at"], 1) if r["finished_at"] else None
        return rows

    def nightly(self, tenant: str) -> dict:
        require_operator(self.app, tenant, "backup administration")
        """Scheduled: back up when the newest copy is older than the objective allows, then raise an alert if the position is still at risk."""
        st = self.status(tenant)
        stale = [k for k, v in st["kinds"].items() if not v["within_objective"]]
        out: dict = {"stale": stale}
        if stale and self.app.config.get("adm.backup_auto", tenant, True):
            out["run"] = self.run(Principal(user_id="system:adm", tenant_id=tenant, role="admin"), stale, trigger="schedule")
        st = self.status(tenant)
        out["verdict"] = st["verdict"]
        return out

    # ------------------------------------------------------------------ verification and drills
    def _find(self, tenant: str, backup_id: str) -> dict:
        for r in self._database_rows() + self._knowledge_rows(tenant):
            if r["id"] == backup_id:
                return r
        raise NotFound("backup not found")

    def verify(self, p: Principal, backup_id: str) -> dict:
        require_operator(self.app, p.tenant_id, "backup administration")
        b = self._find(p.tenant_id, backup_id)
        if b["kind"] == "database":
            return {"kind": "database", **self.app.sec.backups.verify(p, backup_id)}
        if not b["exists"]:
            return {"kind": "knowledge", "id": backup_id, "ok": False, "problem": "file is missing"}
        try:
            res = self.app.knowledge.governance.verify_backup(b["_path"])
        except Exception as exc:  # noqa: BLE001 - a damaged archive is a result, not a crash
            return {"kind": "knowledge", "id": backup_id, "ok": False, "problem": f"archive cannot be read: {str(exc)[:100]}"}
        return {"kind": "knowledge", "id": backup_id, **res}

    def drill(self, p: Principal, backup_id: str) -> dict:
        require_operator(self.app, p.tenant_id, "backup administration")
        """A restore rehearsal: decrypts and opens the backup in a scratch area and compares what it holds with what was recorded.  The live database is never touched."""
        t0 = time.perf_counter()
        b = self._find(p.tenant_id, backup_id)
        res = self.verify(p, backup_id)
        checks = [{"check": "file readable and checksum matches", "ok": bool(res.get("ok"))}]
        if b["kind"] == "database" and res.get("ok"):
            manifest = jloads(self.db.scalar("SELECT manifest FROM sec_backups WHERE id=?", [backup_id]), {})
            expected = manifest.get("tables")
            checks.append({"check": "no table recorded in the manifest is missing", "ok": expected is None or (res.get("tables") or 0) >= expected, "expected": expected, "found": res.get("tables")})
        if b["kind"] == "knowledge" and res.get("ok"):
            recorded = b.get("documents")
            checks.append({"check": "document count matches the record", "ok": recorded is None or res.get("documents") == recorded, "expected": recorded, "found": res.get("documents")})
        ok = all(c["ok"] for c in checks)
        seconds = round(time.perf_counter() - t0, 2)
        self.db.execute("DELETE FROM adm_ops_state WHERE tenant_id=? AND key='restore_drill'", [p.tenant_id])
        self.db.insert("adm_ops_state", {"tenant_id": p.tenant_id, "key": "restore_drill", "value": jdumps({"backup": backup_id, "ok": ok, "at": now(), "seconds": seconds, "by": p.user_id}), "updated_at": now()})
        self.app.audit.record("adm.backup.drill", actor=p.user_id, tenant_id=p.tenant_id, target=backup_id, outcome="ok" if ok else "failed")
        return {"backup": backup_id, "kind": b["kind"], "ok": ok, "checks": checks, "seconds": seconds, "note": "Rehearsal only: nothing was restored into the live system."}

    # ------------------------------------------------------------------ retention
    def retention(self, p: Principal, *, kind: str = "database", daily: int | None = None, weekly: int | None = None, monthly: int | None = None, apply: bool = False) -> dict:
        require_operator(self.app, p.tenant_id, "backup administration")
        if kind not in KINDS:
            raise ValidationError(f"kind must be one of {list(KINDS)}")
        cfg = lambda key, default: int(self.app.config.get(key, p.tenant_id, default))  # noqa: E731
        daily = bounded(daily if daily is not None else cfg("adm.retention_daily", 7), 1, 60)
        weekly = bounded(weekly if weekly is not None else cfg("adm.retention_weekly", 4), 0, 52)
        monthly = bounded(monthly if monthly is not None else cfg("adm.retention_monthly", 12), 0, 120)
        rows = [r for r in (self._database_rows() if kind == "database" else self._knowledge_rows(p.tenant_id))]
        usable = [r for r in rows if r["exists"] and r["status"] not in ("corrupt", "missing")]
        protect = {r["id"] for r in usable[:1]}
        verified = [r for r in usable if r["verified_at"]]
        if verified:
            protect.add(max(verified, key=lambda r: r["verified_at"])["id"])
        plan = plan_retention(rows, now(), daily=daily, weekly=weekly, monthly=monthly, protect=protect)
        by_id = {r["id"]: r for r in rows}
        freed = sum(by_id[d["id"]]["size"] or 0 for d in plan["delete"])
        removed = []
        if apply:
            if p.role != "admin":
                raise Forbidden("only an administrator can delete backups")
            for d in plan["delete"]:
                path = by_id[d["id"]]["_path"]
                try:
                    if os.path.exists(path):
                        os.remove(path)
                except OSError as exc:
                    raise Conflict(f"could not remove {os.path.basename(path)}: {exc.strerror}") from exc
                self.db.execute("DELETE FROM sec_backups WHERE id=?" if kind == "database" else "DELETE FROM knowledge_backups WHERE id=?", [d["id"]])
                removed.append(d["id"])
            self.app.audit.record("adm.backup.prune", actor=p.user_id, tenant_id=p.tenant_id, detail={"kind": kind, "removed": len(removed), "policy": plan["policy"]})
        return {"kind": kind, "applied": apply, "policy": plan["policy"], "keep": plan["keep"], "delete": plan["delete"], "frees_bytes": freed, "removed": removed}

    # ------------------------------------------------------------------ runbook
    def runbook(self, p: Principal, backup_id: str) -> dict:
        require_operator(self.app, p.tenant_id, "backup administration")
        b = self._find(p.tenant_id, backup_id)
        sha = self.db.scalar("SELECT sha256 FROM sec_backups WHERE id=?" if b["kind"] == "database" else "SELECT sha256 FROM knowledge_backups WHERE id=?", [backup_id])
        dialect = self.db.dialect
        steps = [
            {"step": 1, "title": "Decide that a restore is needed", "detail": "Write down what went wrong, when it started and the last time the data was known to be good. Restoring replaces everything written after the backup was taken."},
            {"step": 2, "title": "Stop writes", "detail": "Switch on maintenance mode (POST /api/v1/adm/maintenance/emergency) so nobody saves work while you restore, and stop background workers."},
            {"step": 3, "title": "Keep the damaged state", "detail": "Copy the current database file or take a dump before replacing it. You may need it to recover work done after the backup."},
            {"step": 4, "title": "Check the file", "detail": f"Confirm {b['file']} exists and its SHA-256 is {sha}. Run POST /api/v1/adm/backups/{backup_id}/verify first; a backup that fails verification must not be restored."},
        ]
        if b["kind"] == "database":
            steps += [{"step": 5, "title": "Decrypt and restore", "detail": "Secure backups are encrypted with a key from the key ring. Use the secure backup tool to decrypt to a scratch file, confirm PRAGMA integrity_check returns ok, then " +
                       ("replace the SQLite database file while the application is stopped." if dialect == "sqlite" else "load it into an empty PostgreSQL database with the vendor tools (see scripts/backup_postgres.sh), then switch the connection string.")},
                      {"step": 6, "title": "Run migrations", "detail": "Start SILAS with the same release that wrote the backup, then let it apply any newer migrations. Do not start an older release against a newer database."}]
        else:
            steps += [{"step": 5, "title": "Restore knowledge", "detail": "Use the knowledge restore with mode 'merge' to add what is missing, or 'replace' to return to the snapshot. Vectors are rebuilt after restore, which can take a while."}]
        steps += [{"step": 7, "title": "Check", "detail": "Sign in as an administrator, open the administration overview, confirm services are healthy, spot-check recent records and one conversation, and compare counts with the backup's record."},
                  {"step": 8, "title": "Reopen and tell people", "detail": "End maintenance, then send a short notice: what was restored, the time of the backup and what work since then may need to be repeated."},
                  {"step": 9, "title": "Write it up", "detail": "Record the cause, the time to recover and what to change. Update the restore drill record."}]
        return {"backup": {"id": backup_id, "kind": b["kind"], "file": b["file"], "created_at": b["created_at"], "age_hours": round((now() - b["created_at"]) / 3600, 1), "sha256": sha}, "database_dialect": dialect, "steps": steps,
                "data_loss_window_hours": round((now() - b["created_at"]) / 3600, 1)}


# ====================================================================== ADM026 maintenance
MODES = ("notice", "full")
STATUSES = ("scheduled", "active", "completed", "cancelled", "missed")


class MaintenanceAdmin:
    """ADM026."""

    def __init__(self, app, backups: BackupAdmin | None = None):
        self.app = app
        self.db = app.db
        self.backups = backups

    def _cfg(self, tenant: str, key: str, default):
        return self.app.config.get(key, tenant, default)

    @staticmethod
    def _public(r: dict) -> dict:
        return {k: r[k] for k in ("id", "title", "message", "starts_at", "ends_at", "mode", "status", "kind") if k in r}

    # ------------------------------------------------------------------ validation helpers
    def _overlaps(self, tenant: str, start: float, end: float, ignore: str | None = None) -> list[dict]:
        rows = self.db.query("SELECT id, title, starts_at, ends_at, status FROM adm_maintenance WHERE tenant_id=? AND status IN ('scheduled','active') AND starts_at<? AND ends_at>?", [tenant, end, start])
        return [r for r in rows if r["id"] != ignore]

    def _blackouts(self, tenant: str, start: float, end: float) -> list[dict]:
        found = []
        for b in self._cfg(tenant, "adm.maint_blackouts", []) or []:
            try:
                if float(b["start"]) < end and float(b["end"]) > start:
                    found.append({"source": "configured blackout", "reason": b.get("reason", "blackout period")})
            except (KeyError, TypeError, ValueError):
                continue
        ins = getattr(self.app, "ins", None)
        if ins is not None and getattr(ins, "calendar", None) is not None:
            try:
                sysp = Principal(user_id="system:adm", tenant_id=tenant, role="admin")
                for ev in ins.calendar.events(sysp, start=start - 3600, end=end + 3600, category="exam"):
                    found.append({"source": "academic calendar", "reason": ev.get("title") or "examination"})
            except Exception:  # noqa: BLE001 - the calendar is a courtesy check; its absence must not block planning
                pass
        return found

    def schedule(self, p: Principal, *, title: str, message: str, starts_at: float, ends_at: float, mode: str = "full", override_reason: str = "") -> dict:
        if mode not in MODES:
            raise ValidationError(f"mode must be one of {list(MODES)}")
        if mode == "full":
            require_operator(self.app, p.tenant_id, "full maintenance (it closes the whole installation)")
        if len((title or "").strip()) < 3 or len((message or "").strip()) < 10:
            raise ValidationError("a title (3+ characters) and a message people can understand (10+ characters) are required")
        if ends_at <= starts_at:
            raise ValidationError("the window must end after it starts")
        minutes = (ends_at - starts_at) / 60
        longest = float(self._cfg(p.tenant_id, "adm.maint_max_hours", 12))
        if minutes < 5 or minutes > longest * 60:
            raise ValidationError(f"a window lasts between 5 minutes and {longest:g} hours")
        notice_h = float(self._cfg(p.tenant_id, "adm.maint_min_notice_h", 24)) if mode == "full" else 1.0
        if starts_at < now() + notice_h * 3600:
            raise ValidationError(f"{'full' if mode == 'full' else 'a notice'} window needs at least {notice_h:g} hour(s) of notice; for something urgent use the emergency window")
        clash = self._overlaps(p.tenant_id, starts_at, ends_at)
        if clash:
            raise Conflict("this overlaps a window that is already planned", detail={"windows": [{"id": c["id"], "title": c["title"]} for c in clash]})
        black = self._blackouts(p.tenant_id, starts_at, ends_at) if mode == "full" else []
        if black and len((override_reason or "").strip()) < 10:
            raise Conflict("this falls in a period when maintenance should be avoided", detail={"conflicts": black, "hint": "pass override_reason (10+ characters) to proceed anyway"})
        mid = new_id("mnt")
        self.db.insert("adm_maintenance", {"id": mid, "tenant_id": p.tenant_id, "title": title.strip()[:120], "message": message.strip()[:1000], "starts_at": starts_at, "ends_at": ends_at, "mode": mode, "status": "scheduled", "kind": "planned",
                                           "reason": (override_reason or "")[:300] or None, "created_by": p.user_id, "created_at": now()})
        self.app.audit.record("adm.maintenance.schedule", actor=p.user_id, tenant_id=p.tenant_id, target=mid, detail={"mode": mode, "override": bool(black)})
        return {**self.get(p.tenant_id, mid), "overridden": black}

    def get(self, tenant: str, mid: str) -> dict:
        r = self.db.one("SELECT * FROM adm_maintenance WHERE id=? AND tenant_id=?", [mid, tenant])
        if not r:
            raise NotFound("maintenance window not found")
        r["preflight"] = jloads(r["preflight"], None)
        r["minutes"] = round((r["ends_at"] - r["starts_at"]) / 60)
        r["starts_in_h"] = round((r["starts_at"] - now()) / 3600, 1) if r["status"] == "scheduled" else None
        return r

    # ------------------------------------------------------------------ preflight
    def preflight(self, tenant: str, mid: str | None = None) -> dict:
        checks, blockers, warnings = [], [], []

        def add(name: str, ok: bool, detail: str, *, blocking: bool = False):
            checks.append({"check": name, "ok": ok, "detail": detail})
            if not ok:
                (blockers if blocking else warnings).append(f"{name}: {detail}")

        if self.backups and is_operator(self.app, tenant):
            st = self.backups.status(tenant)
            add("recent backup", st["verdict"] != "at_risk", "newest backups are within the objective" if st["verdict"] != "at_risk" else "; ".join(f["problem"] for f in st["findings"] if f["severity"] == "high")[:200], blocking=True)
        if is_operator(self.app, tenant):
            running = self.db.scalar("SELECT COUNT(*) FROM jobs WHERE status='running'", default=0)
            add("no long jobs running", running == 0, f"{running} background job(s) are running; they will be cut off" if running else "no jobs are running")
            queued = self.db.scalar("SELECT COUNT(*) FROM jobs WHERE status='pending' AND run_at<=?", [now() + 600], default=0)
            add("queue is short", queued < 50, f"{queued} jobs are waiting to run" if queued >= 50 else f"{queued} jobs waiting")
        sessions = self.db.scalar("SELECT COUNT(*) FROM ai_sessions WHERE tenant_id=? AND state='active' AND last_active>?", [tenant, now() - 900], default=0)
        add("few people online", sessions < 20, f"{sessions} people used SILAS in the last 15 minutes" if sessions >= 20 else f"{sessions} people active recently")
        pending = self.db.scalar("SELECT COUNT(*) FROM sec_oversight_items WHERE tenant_id=? AND status='pending'", [tenant], default=0) if "sec_oversight_items" in self.db.tables() else 0
        add("no urgent approvals waiting", pending == 0, f"{pending} item(s) are waiting for human review" if pending else "nothing waiting")
        pending_migrations = len(self.app.migrations.pending())
        add("migrations known", True, f"{pending_migrations} migration(s) pending" if pending_migrations else "database is up to date")
        if is_operator(self.app, tenant):
            other = self.app.maintenance.status()
            add("platform not already in maintenance", not other.get("active"), "maintenance is already switched on" if other.get("active") else "normal operation", blocking=True)
        result = {"ready": not blockers, "blockers": blockers, "warnings": warnings, "checks": checks, "checked_at": now()}
        if mid:
            self.get(tenant, mid)
            self.db.update("adm_maintenance", {"preflight": jdumps(result)}, "id=?", [mid])
        return result

    # ------------------------------------------------------------------ life cycle
    def _notify(self, w: dict, subject: str, body: str) -> int:
        hub = getattr(self.app, "intg", None)
        if hub is None:
            return 0
        cap = int(self._cfg(w["tenant_id"], "adm.maint_notify_cap", 1000))
        people = self.db.query("SELECT id FROM users WHERE tenant_id=? AND status='active' AND last_seen>? ORDER BY last_seen DESC LIMIT ?", [w["tenant_id"], now() - 30 * 86400, cap])
        sent = 0
        for u in people:
            try:
                hub.notify.send(w["tenant_id"], u["id"], "in_app", subject=subject[:120], body=body[:600], dedupe_key=f"maint:{w['id']}:{subject[:20]}")
                sent += 1
            except Exception:  # noqa: BLE001 - one undeliverable notice must not stop the rest
                continue
        return sent

    @staticmethod
    def _when(ts: float) -> str:
        return dt.datetime.fromtimestamp(ts, EAT).strftime("%a %d %b %H:%M EAT")

    def tick(self, tenant: str | None = None) -> dict:
        """Run every minute: start windows that are due, end windows that are over, send notices ahead of time."""
        t = now()
        tenants = [tenant] if tenant else [r["tenant_id"] for r in self.db.query("SELECT DISTINCT tenant_id FROM adm_maintenance WHERE status IN ('scheduled','active')")]
        out = {"started": [], "completed": [], "missed": [], "notified": []}
        for ten in tenants:
            for w in self.db.query("SELECT * FROM adm_maintenance WHERE tenant_id=? AND status='scheduled' ORDER BY starts_at", [ten]):
                if w["ends_at"] <= t:
                    self.db.update("adm_maintenance", {"status": "missed"}, "id=?", [w["id"]])
                    out["missed"].append(w["id"])
                elif w["starts_at"] <= t:
                    self._activate(w)
                    out["started"].append(w["id"])
                elif w["notified_at"] is None and w["starts_at"] - t <= float(self._cfg(ten, "adm.maint_notice_hours", 24)) * 3600:
                    n = self._notify(w, f"Planned maintenance: {w['title']}", f"{w['message']} It runs from {self._when(w['starts_at'])} to {self._when(w['ends_at'])}.")
                    self.db.update("adm_maintenance", {"notified_at": t}, "id=?", [w["id"]])
                    out["notified"].append({"id": w["id"], "people": n})
            for w in self.db.query("SELECT * FROM adm_maintenance WHERE tenant_id=? AND status='active' AND ends_at<=?", [ten, t]):
                self._finish(w, "completed", "system:adm")
                out["completed"].append(w["id"])
        return out

    def _activate(self, w: dict, actor: str = "system:adm") -> None:
        enabled = 0
        if w["mode"] == "full":
            platform = self.app.maintenance.status()
            if platform.get("active") and platform.get("by") != "system:adm":
                self.app.audit.record("adm.maintenance.conflict", actor=actor, tenant_id=w["tenant_id"], target=w["id"], outcome="warning", detail={"note": "platform maintenance was already on; not taking it over"})
            else:
                self.app.maintenance.enable(actor="system:adm", message=w["message"], starts_at=None, ends_at=w["ends_at"])
                enabled = 1
        self.db.update("adm_maintenance", {"status": "active", "activated_at": now(), "platform_enabled": enabled}, "id=?", [w["id"]])
        self.app.audit.record("adm.maintenance.start", actor=actor, tenant_id=w["tenant_id"], target=w["id"], detail={"mode": w["mode"], "platform": bool(enabled)})

    def _finish(self, w: dict, status: str, actor: str) -> None:
        if w["platform_enabled"]:
            state = self.app.maintenance.status()
            if state.get("active") and state.get("by") == "system:adm":
                self.app.maintenance.disable(actor="system:adm")
        self.db.update("adm_maintenance", {"status": status, "completed_at": now(), "platform_enabled": 0}, "id=?", [w["id"]])
        self.app.audit.record("adm.maintenance.end", actor=actor, tenant_id=w["tenant_id"], target=w["id"], detail={"status": status})
        if status == "completed":
            self._notify(w, f"Maintenance finished: {w['title']}", "SILAS is available again. Thank you for your patience.")

    def start_now(self, p: Principal, mid: str, *, force: bool = False) -> dict:
        w = self.get(p.tenant_id, mid)
        if w["status"] != "scheduled":
            raise Conflict(f"this window is {w['status']}")
        pre = self.preflight(p.tenant_id, mid)
        if pre["blockers"] and not force:
            raise Conflict("preflight found blockers", detail={"blockers": pre["blockers"], "hint": "fix them or pass force=true with an administrator account"})
        if force and not p.can("adm.admin"):
            raise Forbidden("only an administrator can force a start past blockers")
        self.db.update("adm_maintenance", {"starts_at": min(w["starts_at"], now())}, "id=?", [mid])
        self._activate(self.get(p.tenant_id, mid), p.user_id)
        return self.get(p.tenant_id, mid)

    def complete(self, p: Principal, mid: str) -> dict:
        w = self.get(p.tenant_id, mid)
        if w["status"] != "active":
            raise Conflict(f"this window is {w['status']}, not active")
        self._finish(w, "completed", p.user_id)
        return self.get(p.tenant_id, mid)

    def cancel(self, p: Principal, mid: str, reason: str) -> dict:
        w = self.get(p.tenant_id, mid)
        if w["status"] not in ("scheduled", "active"):
            raise Conflict(f"this window is already {w['status']}")
        if len((reason or "").strip()) < 5:
            raise ValidationError("say why it is cancelled (5+ characters)")
        if w["status"] == "active":
            self._finish(w, "cancelled", p.user_id)
        else:
            self.db.update("adm_maintenance", {"status": "cancelled"}, "id=?", [mid])
        self.db.update("adm_maintenance", {"cancelled_by": p.user_id, "cancel_reason": reason[:300]}, "id=?", [mid])
        if w["notified_at"]:
            self._notify(w, f"Maintenance cancelled: {w['title']}", "The planned maintenance will not take place at that time. " + reason[:200])
        self.app.audit.record("adm.maintenance.cancel", actor=p.user_id, tenant_id=p.tenant_id, target=mid, detail={"reason": reason[:100]})
        return self.get(p.tenant_id, mid)

    def extend(self, p: Principal, mid: str, minutes: int, reason: str) -> dict:
        w = self.get(p.tenant_id, mid)
        if w["status"] not in ("scheduled", "active"):
            raise Conflict(f"this window is {w['status']}")
        minutes = int(minutes)
        if not 5 <= minutes <= 240:
            raise ValidationError("extend by 5 to 240 minutes")
        if w["extensions"] >= 3:
            raise Conflict("a window can be extended at most three times; schedule a new one")
        if len((reason or "").strip()) < 5:
            raise ValidationError("say why more time is needed (5+ characters)")
        new_end = w["ends_at"] + minutes * 60
        if (new_end - w["starts_at"]) / 3600 > float(self._cfg(p.tenant_id, "adm.maint_max_hours", 12)) * 1.5:
            raise ValidationError("the window would become too long")
        clash = self._overlaps(p.tenant_id, w["ends_at"], new_end, ignore=mid)
        if clash:
            raise Conflict("the extension overlaps another window", detail={"windows": [c["id"] for c in clash]})
        self.db.update("adm_maintenance", {"ends_at": new_end, "extensions": w["extensions"] + 1}, "id=?", [mid])
        if w["status"] == "active" and w["platform_enabled"]:
            self.app.maintenance.enable(actor="system:adm", message=w["message"], starts_at=None, ends_at=new_end)
        self._notify(self.get(p.tenant_id, mid), f"Maintenance extended: {w['title']}", f"Expected back at {self._when(new_end)}. {reason[:200]}")
        self.app.audit.record("adm.maintenance.extend", actor=p.user_id, tenant_id=p.tenant_id, target=mid, detail={"minutes": minutes})
        return self.get(p.tenant_id, mid)

    def emergency(self, p: Principal, *, message: str, expected_minutes: int, reason: str) -> dict:
        require_operator(self.app, p.tenant_id, "emergency maintenance (it closes the whole installation)")
        if len((message or "").strip()) < 10 or len((reason or "").strip()) < 10:
            raise ValidationError("a public message and an internal reason (10+ characters each) are required")
        expected_minutes = bounded(int(expected_minutes), 5, 720)
        if self.db.one("SELECT id FROM adm_maintenance WHERE tenant_id=? AND status='active'", [p.tenant_id]):
            raise Conflict("a maintenance window is already active")
        mid = new_id("mnt")
        t = now()
        self.db.insert("adm_maintenance", {"id": mid, "tenant_id": p.tenant_id, "title": "Emergency maintenance", "message": message.strip()[:1000], "starts_at": t, "ends_at": t + expected_minutes * 60, "mode": "full", "status": "scheduled",
                                           "kind": "emergency", "reason": reason[:300], "created_by": p.user_id, "created_at": t})
        self._activate(self.get(p.tenant_id, mid), p.user_id)
        self._notify(self.get(p.tenant_id, mid), "Emergency maintenance", f"{message.strip()[:400]} Expected back around {self._when(t + expected_minutes * 60)}.")
        self.app.audit.record("adm.maintenance.emergency", actor=p.user_id, tenant_id=p.tenant_id, target=mid, detail={"minutes": expected_minutes})
        return self.get(p.tenant_id, mid)

    # ------------------------------------------------------------------ reading
    def current(self, tenant: str) -> dict | None:
        r = self.db.one("SELECT * FROM adm_maintenance WHERE tenant_id=? AND status='active' ORDER BY starts_at LIMIT 1", [tenant])
        return {**self._public(r), "remaining_min": max(0, round((r["ends_at"] - now()) / 60))} if r else None

    def upcoming(self, tenant: str, hours: int = 72) -> list[dict]:
        rows = self.db.query("SELECT * FROM adm_maintenance WHERE tenant_id=? AND status='scheduled' AND starts_at<=? ORDER BY starts_at", [tenant, now() + bounded(hours, 1, 24 * 60) * 3600])
        return [self._public(r) for r in rows]

    def list(self, tenant: str, status: str | None = None, limit: int = 50) -> list[dict]:
        if status and status not in STATUSES:
            raise ValidationError(f"status must be one of {list(STATUSES)}")
        rows = self.db.query("SELECT id, title, mode, status, kind, starts_at, ends_at, created_by, activated_at, completed_at, extensions FROM adm_maintenance WHERE tenant_id=?" + (" AND status=?" if status else "") + " ORDER BY starts_at DESC LIMIT ?",
                             [tenant] + ([status] if status else []) + [bounded(limit, 1, 200)])
        return rows

    def stats(self, tenant: str, days: int = 90) -> dict:
        rows = self.db.query("SELECT kind, status, starts_at, ends_at, activated_at, completed_at, extensions FROM adm_maintenance WHERE tenant_id=? AND starts_at>=?", [tenant, since(days=days)])
        done = [r for r in rows if r["status"] == "completed" and r["activated_at"] and r["completed_at"]]
        down = sum((r["completed_at"] - r["activated_at"]) / 60 for r in done)
        overrun = [(r["completed_at"] - r["ends_at"]) / 60 for r in done]
        return {"days": days, "windows": len(rows), "planned": sum(r["kind"] == "planned" for r in rows), "emergency": sum(r["kind"] == "emergency" for r in rows), "completed": len(done), "cancelled": sum(r["status"] == "cancelled" for r in rows),
                "missed": sum(r["status"] == "missed" for r in rows), "minutes_in_maintenance": round(down), "availability": round(1 - down / (days * 1440), 5), "extended": sum(1 for r in rows if r["extensions"]),
                "average_overrun_min": round(sum(overrun) / len(overrun), 1) if overrun else None, "emergency_share": ratio(sum(r["kind"] == "emergency" for r in rows), len(rows))}

    # ------------------------------------------------------------------ quietest slots
    def usage_profile(self, tenant: str, weeks: int = 4) -> dict:
        """Average requests for each hour of the week (Monday 00:00 EAT = 0) from the usage meter."""
        weeks = bounded(weeks, 1, 12)
        rows = self.db.query("SELECT created_at FROM usage_meter WHERE tenant_id=? AND created_at>=?", [tenant, since(days=weeks * 7)])
        counts = [0.0] * 168
        for r in rows:
            d = dt.datetime.fromtimestamp(r["created_at"], EAT)
            counts[d.weekday() * 24 + d.hour] += 1
        profile = [c / weeks for c in counts]
        return {"weeks": weeks, "requests": len(rows), "hourly_average": profile, "busiest_hours": sorted(range(168), key=lambda i: -profile[i])[:5], "enough_data": len(rows) >= 200}

    def suggest_slots(self, tenant: str, *, duration_min: int = 60, within_days: int = 21, count: int = 5, mode: str = "full") -> dict:
        duration_min = bounded(int(duration_min), 5, 720)
        within_days = bounded(int(within_days), 1, 90)
        prof = self.usage_profile(tenant)
        hourly = prof["hourly_average"]
        total_week = sum(hourly) or 1.0
        notice_h = float(self._cfg(tenant, "adm.maint_min_notice_h", 24)) if mode == "full" else 1.0
        earliest = now() + notice_h * 3600 + 3600
        t0 = dt.datetime.fromtimestamp(earliest, EAT).replace(minute=0, second=0, microsecond=0)
        candidates = []
        for h in range(within_days * 24):
            start = t0 + dt.timedelta(hours=h)
            s_ts = start.timestamp()
            e_ts = s_ts + duration_min * 60
            if self._overlaps(tenant, s_ts, e_ts):
                continue
            expected = 0.0
            cursor = start
            remaining = duration_min
            while remaining > 0:
                slice_min = min(remaining, 60 - cursor.minute)
                expected += hourly[cursor.weekday() * 24 + cursor.hour] * slice_min / 60
                cursor += dt.timedelta(minutes=slice_min)
                remaining -= slice_min
            black = self._blackouts(tenant, s_ts, e_ts) if mode == "full" else []
            if black:
                continue
            candidates.append({"starts_at": s_ts, "ends_at": e_ts, "local": start.strftime("%a %d %b %H:%M EAT"), "expected_requests": round(expected, 1), "share_of_week": round(expected / total_week, 4)})
        candidates.sort(key=lambda c: (c["expected_requests"], c["starts_at"]))
        picked: list[dict] = []
        for c in candidates:
            if all(abs(c["starts_at"] - x["starts_at"]) >= 6 * 3600 for x in picked):
                picked.append(c)
            if len(picked) >= bounded(int(count), 1, 10):
                break
        return {"duration_min": duration_min, "slots": picked, "based_on": {"weeks": prof["weeks"], "requests": prof["requests"]}, "reliable": prof["enough_data"],
                "note": None if prof["enough_data"] else "There is little usage history, so these are only the hours with the least recorded use; prefer nights and weekends."}


# ====================================================================== ADM029 configuration export
SECRET_KEY_RX = re.compile(r"(secret|password|passwd|token|api[_-]?key|private|credential|ciphertext|salt|signing)", re.I)
SECRET_VALUE_RX = re.compile(r"(sk-[A-Za-z0-9]{12,}|eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----)")
SECTIONS = ("config", "features", "providers", "models", "roles", "prompts", "eval_suites", "connectors", "retention", "schedules")
APPLICABLE = ("config", "features", "prompts", "eval_suites")


def scrub(value, path: str = "", found: list[str] | None = None):
    """Replaces secret-looking values by a marker and records where, so the export can say what it left out."""
    found = found if found is not None else []
    if isinstance(value, dict):
        out = {}
        for k, v in value.items():
            if SECRET_KEY_RX.search(str(k)) and v not in (None, "", False, 0, [], {}):
                out[k] = "***removed***"
                found.append(f"{path}.{k}".lstrip("."))
            else:
                out[k] = scrub(v, f"{path}.{k}", found)
        return out
    if isinstance(value, list):
        return [scrub(v, f"{path}[{i}]", found) for i, v in enumerate(value)]
    if isinstance(value, str) and SECRET_VALUE_RX.search(value):
        found.append(path.lstrip("."))
        return "***removed***"
    return value


def checksum_of(sections: dict) -> str:
    return hashlib.sha256(json.dumps(sections, sort_keys=True, separators=(",", ":"), default=str).encode()).hexdigest()


class ConfigExport:
    """ADM029."""

    FORMAT = "silas-config-export/1"

    def __init__(self, app, modules=None, prompts=None, evaluations=None):
        self.app = app
        self.db = app.db
        self.modules = modules
        self.prompts = prompts
        self.evaluations = evaluations

    # ------------------------------------------------------------------ gathering
    def _config(self, tenant: str) -> dict:
        exported = self.app.config.export(tenant)
        return dict(sorted(exported.items())) if isinstance(exported, dict) else {}

    def _features(self, tenant: str) -> dict:
        """Every known switch with its effective state, so an import can restore a switch that was left at its default when the export was made."""
        rows = {r["feature"]: r for r in self.db.query("SELECT feature, rollout FROM feature_flags WHERE tenant_id IN (?, '*') ORDER BY CASE WHEN tenant_id='*' THEN 0 ELSE 1 END", [tenant])}
        return {f: {"enabled": bool(self.app.features.is_enabled(f, tenant)), "rollout": float(rows[f]["rollout"]) if f in rows and rows[f]["rollout"] is not None else 1.0} for f in sorted(self.app.features.known())}

    def _providers(self, tenant: str) -> dict:
        reg = self.app.model_registry
        return {p["name"]: {"kind": p["kind"], "base_url": p["base_url"], "enabled": bool(p["enabled"]), "data_policy": p["data_policy"], "priority": p["priority"], "options": p["options"]} for p in reg.list_providers(tenant)}

    def _models(self, tenant: str) -> dict:
        reg = self.app.model_registry
        names = {p["id"]: p["name"] for p in reg.list_providers(tenant)}
        out = {}
        for m in reg.list_models(tenant):
            out[f"{names.get(m['provider_id'], m['provider_id'])}/{m['model_name']}"] = {"task": m["task"], "enabled": bool(m["enabled"]), "version": m["version"], "capabilities": m["capabilities"], "context_window": m["context_window"],
                                                                                          "max_output": m["max_output"], "cost_in_per_1k": m["cost_in_per_1k"], "cost_out_per_1k": m["cost_out_per_1k"], "params": m["params"]}
        return out

    def _roles(self, tenant: str) -> dict:
        if "sec_roles" not in self.db.tables():
            return {}
        return {r["name"]: {"base_role": r["base_role"], "grants": jloads(r["grants"], []), "denies": jloads(r["denies"], []), "description": r["description"]}
                for r in self.db.query("SELECT name, base_role, grants, denies, description FROM sec_roles WHERE tenant_id=? AND status='active' ORDER BY name", [tenant])}

    def _prompts(self, tenant: str) -> dict:
        rows = self.db.query("SELECT p.key, p.description, v.body, v.version FROM adm_prompts p JOIN adm_prompt_versions v ON v.prompt_id=p.id AND v.status='active' WHERE p.tenant_id=? ORDER BY p.key", [tenant])
        return {r["key"]: {"description": r["description"], "body": r["body"], "version": r["version"]} for r in rows}

    def _eval_suites(self, tenant: str) -> dict:
        return {r["name"]: {"task": r["task"], "cases": jloads(r["cases"], [])} for r in self.db.query("SELECT name, task, cases FROM adm_eval_suites WHERE tenant_id=? ORDER BY name", [tenant])}

    def _connectors(self, tenant: str) -> dict:
        if "intg_connectors" not in self.db.tables():
            return {}
        return {r["name"]: {"kind": r["kind"], "base_url": r["base_url"], "auth_type": r["auth_type"], "auth_header": r["auth_header"], "endpoints": jloads(r["endpoints"], {}), "options": jloads(r["options"], {}), "enabled": bool(r["enabled"])}
                for r in self.db.query("SELECT name, kind, base_url, auth_type, auth_header, endpoints, options, enabled FROM intg_connectors WHERE tenant_id=? ORDER BY name", [tenant])}

    def _retention(self, tenant: str) -> dict:
        if "sec_retention_policies" not in self.db.tables():
            return {}
        return {r["name"]: {"table": r["table_name"], "days": r["days"], "action": r["action"], "enabled": bool(r["enabled"])} for r in self.db.query("SELECT name, table_name, days, action, enabled FROM sec_retention_policies WHERE tenant_id=? ORDER BY name", [tenant])}

    def _schedules(self, tenant: str) -> dict:
        if not is_operator(self.app, tenant):
            return {}
        return {r["name"]: {"kind": r["kind"], "interval_s": r["interval_s"], "enabled": bool(r["enabled"])} for r in self.db.query("SELECT name, kind, interval_s, enabled FROM scheduled_tasks ORDER BY name")}

    def gather(self, tenant: str, sections: list[str] | None = None) -> tuple[dict, list[str]]:
        names = list(dict.fromkeys(sections or SECTIONS))
        bad = [n for n in names if n not in SECTIONS]
        if bad:
            raise ValidationError(f"unknown section(s) {bad}; choose from {list(SECTIONS)}")
        found: list[str] = []
        out = {}
        for n in names:
            data = getattr(self, "_" + n)(tenant)
            if n == "config":
                out[n] = scrub(data, n, found)                     # here the setting names themselves can reveal a secret
            else:                                                   # elsewhere keys are feature, provider or prompt names: scrub what they hold, not what they are called
                out[n] = {k: scrub(v, f"{n}.{k}", found) for k, v in data.items()}
        return out, found

    # ------------------------------------------------------------------ export
    def build(self, p: Principal, sections: list[str] | None = None) -> dict:
        data, removed = self.gather(p.tenant_id, sections)
        bundle = {"format": self.FORMAT, "created_at": now(), "tenant": p.tenant_id, "created_by": p.user_id, "sections": data, "checksum": checksum_of(data),
                  "left_out": {"secret_values_removed": len(removed), "where": removed[:50], "never_included": ["API key values", "passwords and tokens", "personal data", "conversation or document content"]}}
        raw = json.dumps(bundle, indent=1, sort_keys=True, default=str)
        eid = new_id("cfx")
        self.db.insert("adm_config_exports", {"id": eid, "tenant_id": p.tenant_id, "created_by": p.user_id, "checksum": bundle["checksum"], "sections": jdumps(list(data)), "size": len(raw), "created_at": now()})
        self.app.audit.record("adm.config.export", actor=p.user_id, tenant_id=p.tenant_id, target=eid, detail={"sections": list(data), "removed": len(removed)})
        return {"export_id": eid, "bundle": bundle, "size": len(raw)}

    def history(self, tenant: str, limit: int = 30) -> list[dict]:
        rows = self.db.query("SELECT id, created_by, checksum, sections, size, created_at FROM adm_config_exports WHERE tenant_id=? ORDER BY created_at DESC LIMIT ?", [tenant, bounded(limit, 1, 200)])
        for r in rows:
            r["sections"] = jloads(r["sections"], [])
        return rows

    # ------------------------------------------------------------------ checking a bundle
    def check(self, bundle: dict) -> dict:
        problems = []
        if not isinstance(bundle, dict) or bundle.get("format") != self.FORMAT:
            raise ValidationError(f"not a SILAS configuration export (expected format '{self.FORMAT}')")
        data = bundle.get("sections")
        if not isinstance(data, dict) or not data:
            raise ValidationError("the export has no sections")
        unknown = [s for s in data if s not in SECTIONS]
        if unknown:
            problems.append(f"unknown section(s) {unknown}")
        if checksum_of(data) != bundle.get("checksum"):
            problems.append("the checksum does not match the content: the file was changed after it was exported")
        leaked = []
        scrub(data, "", leaked)
        if leaked:
            problems.append(f"{len(leaked)} value(s) look like secrets and will be ignored: {leaked[:5]}")
        return {"valid": not any("checksum" in x or "unknown" in x for x in problems), "problems": problems, "sections": sorted(data), "created_at": bundle.get("created_at"), "tenant": bundle.get("tenant")}

    def diff(self, p: Principal, bundle: dict) -> dict:
        chk = self.check(bundle)
        live, _ = self.gather(p.tenant_id, list(bundle["sections"]))
        report: dict = {}
        for name, theirs in bundle["sections"].items():
            mine = live.get(name, {})
            keys = set(theirs) | set(mine)
            added = sorted(k for k in keys if k in theirs and k not in mine)
            removed = sorted(k for k in keys if k in mine and k not in theirs)
            changed = sorted(k for k in keys if k in theirs and k in mine and json.dumps(theirs[k], sort_keys=True, default=str) != json.dumps(mine[k], sort_keys=True, default=str))
            report[name] = {"only_in_export": added, "only_in_live": removed, "different": changed, "same": len(keys) - len(added) - len(removed) - len(changed), "applicable": name in APPLICABLE}
        return {"check": chk, "sections": report, "identical": all(not (v["only_in_export"] or v["only_in_live"] or v["different"]) for v in report.values())}

    # ------------------------------------------------------------------ import
    def plan_import(self, p: Principal, bundle: dict, sections: list[str] | None = None) -> dict:
        chk = self.check(bundle)
        if not chk["valid"]:
            raise ValidationError("the export is not valid: " + "; ".join(chk["problems"]))
        wanted = [s for s in (sections or [s for s in bundle["sections"] if s in APPLICABLE]) if s in bundle["sections"]]
        manual = [s for s in bundle["sections"] if s not in APPLICABLE]
        actions: list[dict] = []
        warnings: list[str] = []
        live, _ = self.gather(p.tenant_id, wanted)
        known_features = set(self.app.features.known())
        protected = getattr(self.modules, "PROTECTED_NAMES", None) or {"platform.core", "sec.audit", "sec.authn", "sec.rbac"}
        for name in wanted:
            theirs, mine = bundle["sections"][name], live.get(name, {})
            for key, value in theirs.items():
                if json.dumps(value, sort_keys=True, default=str) == json.dumps(mine.get(key), sort_keys=True, default=str):
                    continue
                if value == "***removed***":
                    warnings.append(f"{name}.{key} was a secret and is left unchanged")
                    continue
                if name == "features":
                    if key not in known_features:
                        warnings.append(f"feature '{key}' is not known here and is skipped")
                        continue
                    if key in protected and not value.get("enabled", True):
                        warnings.append(f"protected feature '{key}' cannot be switched off by an import")
                        continue
                if name == "config" and key.startswith(("platform.maintenance", "sec.", "intg.sso")):
                    warnings.append(f"setting '{key}' is security-sensitive and must be changed by hand")
                    continue
                actions.append({"section": name, "key": key, "change": "update" if key in mine else "add", "from": mine.get(key), "to": value})
        return {"check": chk, "actions": actions, "counts": dict(Counter(a["section"] for a in actions)), "warnings": warnings, "not_applied_automatically": manual,
                "note": "Providers, models, roles, connectors, retention rules and schedules change who can do what or where data goes, so they are reported by the diff but always changed by hand."}

    def apply_import(self, p: Principal, bundle: dict, *, sections: list[str] | None, expected_checksum: str, reason: str) -> dict:
        if len((reason or "").strip()) < 10:
            raise ValidationError("a reason of at least 10 characters is required")
        if expected_checksum != bundle.get("checksum"):
            raise Conflict("expected_checksum does not match the bundle; review the plan again before applying")
        plan = self.plan_import(p, bundle, sections)
        applied, failed = [], []
        for a in plan["actions"]:
            try:
                if a["section"] == "config":
                    self.app.config.set(a["key"], a["to"], tenant_id=p.tenant_id, actor=p.user_id, reason=f"import: {reason[:120]}")
                elif a["section"] == "features":
                    self.app.features.set(a["key"], bool(a["to"].get("enabled")), tenant_id=p.tenant_id, rollout=float(a["to"].get("rollout", 1.0)), actor=p.user_id)
                    self.db.insert("adm_feature_log", {"tenant_id": p.tenant_id, "feature": a["key"], "action": "import", "rollout": a["to"].get("rollout"), "reason": reason[:300], "actor": p.user_id, "created_at": now()})
                elif a["section"] == "prompts":
                    if self.prompts is None:
                        raise ValidationError("prompt management is not available")
                    try:
                        self.prompts.add_version(p, a["key"], a["to"]["body"], f"import: {reason[:100]}")
                    except NotFound:
                        self.prompts.create(p, a["key"], a["to"]["body"], a["to"].get("description", ""))
                elif a["section"] == "eval_suites":
                    self.evaluations.save_suite(p, a["key"], a["to"]["cases"], a["to"].get("task", "chat"))
                applied.append({"section": a["section"], "key": a["key"]})
            except Exception as exc:  # noqa: BLE001 - report each failure; the rest still apply
                failed.append({"section": a["section"], "key": a["key"], "problem": str(getattr(exc, "message", exc))[:150]})
        self.app.audit.record("adm.config.import", actor=p.user_id, tenant_id=p.tenant_id, detail={"applied": len(applied), "failed": len(failed), "checksum": bundle["checksum"][:16], "reason": reason[:100]})
        return {"applied": applied, "failed": failed, "warnings": plan["warnings"], "not_applied_automatically": plan["not_applied_automatically"],
                "note": "Prompt versions are created as drafts and need approval by a second person before they take effect."}
