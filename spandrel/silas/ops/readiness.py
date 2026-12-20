"""OPS030 Production Readiness Assessment.

One question - *is this installation fit to run the college on?* - answered from measured facts instead of opinion.  About forty checks across twelve areas each look at the live system (settings,
secrets, database, migrations, backups and restore drills, alerts, logs, dependencies, load-test evidence, scaling blockers, models, the feature register) and return pass, warn, fail or unknown with
the evidence and what to do.  Some checks are *blockers*: if one fails the verdict is no-go whatever the score.  A check that cannot be evaluated is reported as unknown, never as a pass, and an
exception inside a check is reported, not swallowed.  Assessments are stored so progress can be shown and two assessments compared.
"""
from __future__ import annotations

import time

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import NotFound, ValidationError

POINTS = {"pass": 1.0, "warn": 0.5, "fail": 0.0}
AREAS = ("configuration", "security", "data_protection", "data_safety", "database", "monitoring", "dependencies", "performance", "availability", "models", "operations", "delivery")
AREA_TITLES = {"configuration": "Configuration", "security": "Security", "data_protection": "Personal data", "data_safety": "Backups and recovery", "database": "Database", "monitoring": "Monitoring and alerting",
               "dependencies": "Dependencies", "performance": "Performance evidence", "availability": "Availability and scaling", "models": "AI models", "operations": "Operations", "delivery": "Feature completeness"}


class Check(dict):
    pass


def chk(area: str, cid: str, name: str, status: str, evidence: str, fix: str = "", *, weight: int = 1, blocker: bool = False) -> Check:
    return Check(area=area, id=cid, name=name, status=status, evidence=evidence, remediation=fix if status != "pass" else "", weight=weight, blocker=blocker)


class Readiness:
    def __init__(self, app, ops):
        self.app, self.db, self.ops = app, app.db, ops

    @property
    def adm(self):
        return self.app.adm

    @property
    def tenant(self) -> str:
        return self.app.settings.default_tenant

    # ------------------------------------------------------------------ areas
    def configuration(self) -> list[Check]:
        s = self.app.settings
        env = self.ops.deploy.live_environment()
        out = [chk("configuration", "cfg.environment", "Running in production mode", "pass" if s.environment == "production" else "fail", f"SILAS_ENVIRONMENT={s.environment}", "set SILAS_ENVIRONMENT=production so start-up validation is enforced", weight=3, blocker=True),
               chk("configuration", "cfg.startup", "Production start-up rules are met", "pass" if not env["would_block_production_start"] else "fail", "; ".join(env["would_block_production_start"]) or "no start-up problems", "fix the listed settings", weight=3, blocker=True)]
        prob = self.adm.configuration.problems(self.tenant)
        high = [f for f in prob["findings"] if f["severity"] == "high"]
        out.append(chk("configuration", "cfg.consistency", "Runtime settings are valid and consistent", "fail" if high else "warn" if prob["serious"] else "pass", f"{len(high)} serious and {prob['serious'] - len(high)} moderate problem(s)" if prob["serious"] else "no problems found",
                       "open GET /adm/config/settings/problems", weight=2))
        lint = self.ops.deploy.lint_environment(profile="production")
        out.append(chk("configuration", "cfg.environment_lint", "Environment variables pass the production lint", "pass" if lint["verdict"] == "pass" else "fail" if lint["verdict"] == "fail" else "warn", f"{lint['counts']['high']} high, {lint['counts']['medium']} medium finding(s)", "POST /ops/deployment/environment", weight=1))
        return out

    def security(self) -> list[Check]:
        s = self.app.settings
        out = [chk("security", "sec.secret", "Session signing key is strong", "pass" if len(s.secret_key) >= 32 and len(set(s.secret_key)) >= 10 else "fail", f"{len(s.secret_key)} characters", "generate with `python -m silas.cli genkeys`", weight=3, blocker=True),
               chk("security", "sec.fernet", "Encryption key for stored credentials and backups is set", "pass" if s.fernet_key else "fail", "set" if s.fernet_key else "missing", "set SILAS_FERNET_KEY and escrow it", weight=3, blocker=True)]
        sec = getattr(self.app, "sec", None)
        if sec is None:
            return out + [chk("security", "sec.module", "Security module installed", "fail", "not installed", "install the security module", weight=3, blocker=True)]
        chain = self.adm.dashboards.audit(self.tenant, 7)["chain"]
        out.append(chk("security", "sec.audit_chain", "Audit trail integrity verifies", "pass" if chain.get("ok", True) else "fail", str(chain)[:120], "treat as an incident and preserve the database", weight=3, blocker=True))
        dash = sec.monitor.dashboard(self.tenant)
        out.append(chk("security", "sec.alerts", "No unresolved high-severity security alerts", "pass" if dash.get("posture") != "attention" else "fail", f"{dash.get('open_total', 0)} open alert(s)", "work the security alert queue", weight=2))
        mode = self.app.config.get("sec.output_mode", self.tenant)
        out.append(chk("security", "sec.output", "Answers with protected data are redacted or blocked", "pass" if mode in ("redact", "block") else "fail", f"sec.output_mode={mode}", "set sec.output_mode to redact or block", weight=2))
        out.append(chk("security", "sec.unredacted", "Restricted data cannot reach models unredacted", "pass" if not self.app.config.get("sec.allow_unredacted_restricted", self.tenant) else "fail", "setting is off" if not self.app.config.get("sec.allow_unredacted_restricted", self.tenant) else "setting is ON", "turn the setting off", weight=2))
        admins = self.db.scalar("SELECT COUNT(*) FROM users WHERE tenant_id=? AND role='admin' AND status='active'", [self.tenant], default=0)
        out.append(chk("security", "sec.admins", "Two or more administrators exist, and not too many", "pass" if 2 <= admins <= 5 else "warn", f"{admins} active administrator(s)", "appoint a second administrator; use custom roles for narrower duties", weight=1))
        return out

    def data_protection(self) -> list[Check]:
        if getattr(self.app, "sec", None) is None:
            return [chk("data_protection", "dp.module", "Data-protection controls available", "unknown", "security module not installed", "install it")]
        pol = self.db.scalar("SELECT COUNT(*) FROM sec_retention_policies WHERE tenant_id=? AND enabled=1", [self.tenant], default=0) if "sec_retention_policies" in self.db.tables() else 0
        overdue = self.db.scalar("SELECT COUNT(*) FROM sec_deletions WHERE tenant_id=? AND status NOT IN ('completed','rejected','kept') AND due_at<?", [self.tenant, now()], default=0) if "sec_deletions" in self.db.tables() else 0
        providers = self.db.query("SELECT name, approved FROM sec_providers WHERE tenant_id=?", [self.tenant]) if "sec_providers" in self.db.tables() else []
        unapproved = [p["name"] for p in providers if not p["approved"]]
        return [chk("data_protection", "dp.retention", "Retention rules are enabled", "pass" if pol else "warn", f"{pol} enabled retention rule(s)", "define retention periods in the security module", weight=2),
                chk("data_protection", "dp.erasure", "No erasure requests are overdue", "pass" if not overdue else "fail", f"{overdue} overdue", "complete or reject overdue requests", weight=2, blocker=bool(overdue)),
                chk("data_protection", "dp.providers", "Every AI provider in use has a recorded data-handling decision", "pass" if not unapproved else "warn", "all approved" if not unapproved else f"not approved: {', '.join(unapproved)}", "review each provider's data policy", weight=2),
                chk("data_protection", "dp.privacy_export", "Subject-access export is available for every module", "pass" if len(self._privacy_areas()) >= 8 else "warn", f"{len(self._privacy_areas())} areas registered", "register providers for modules that hold personal data", weight=1)]

    def _privacy_areas(self) -> list[str]:
        try:
            provs = self.app.privacy.providers
            return list(provs.keys()) if isinstance(provs, dict) else [getattr(p, "key", str(p)) for p in provs]
        except Exception:  # noqa: BLE001
            return []

    def data_safety(self) -> list[Check]:
        st = self.adm.backups.status(self.tenant)
        db = st["kinds"].get("database")
        dr = self.ops.recovery.readiness()
        out = [chk("data_safety", "bk.fresh", "A database backup is within the recovery-point objective", "pass" if db and db["within_objective"] else "fail", f"newest {db['age_hours']} h old" if db and db["age_hours"] is not None else "no usable backup", "run POST /adm/backups/run", weight=3, blocker=True),
               chk("data_safety", "bk.verified", "A backup has been verified recently", "pass" if db and db.get("last_verified_at") and now() - db["last_verified_at"] < 14 * 86400 else "fail", "verified within 14 days" if db and db.get("last_verified_at") else "never verified", "verify a backup", weight=2)]
        drill = st["last_restore_drill"]
        out.append(chk("data_safety", "bk.drill", "A restore drill passed in the last 90 days", "pass" if drill and drill["ok"] and now() - drill["at"] < 90 * 86400 else "warn", f"last drill {round((now() - drill['at']) / 86400)} days ago" if drill else "never", "POST /adm/backups/<id>/drill", weight=2))
        out.append(chk("data_safety", "bk.offmachine", "Backups are not on the database's own disk", "pass" if not any("same disk" in f["problem"] for f in st["findings"]) else "warn", "separate location" if not any("same disk" in f["problem"] for f in st["findings"]) else "same disk", "copy backups elsewhere", weight=2))
        out.append(chk("data_safety", "dr.ready", "Disaster recovery readiness score is at least 70", "pass" if dr["score"] >= 70 else "warn" if dr["score"] >= 40 else "fail", f"{dr['score']}/100; gaps: {', '.join(dr['gaps'][:3]) or 'none'}", "GET /ops/dr/readiness", weight=2))
        return out

    def database(self) -> list[Check]:
        s = self.app.settings
        mig = self.ops.migrate.status()
        out = [chk("database", "db.engine", "PostgreSQL is used", "pass" if not s.database_url.startswith("sqlite") else "fail", self.db.dialect, "move to PostgreSQL before production", weight=3, blocker=True),
               chk("database", "db.migrations", "Schema is current and unmodified", "pass" if mig["state"] == "current" else "fail", f"state: {mig['state']}", mig["advice"], weight=3, blocker=True),
               chk("database", "db.tables", "Every table the migrations create exists", "pass" if not mig["missing_tables"] else "fail", f"missing: {mig['missing_tables'][:3]}" if mig["missing_tables"] else f"{mig['tables']} tables", "restore the schema from a backup", weight=2)]
        probe = self.ops.metrics.db_probe(3)
        out.append(chk("database", "db.latency", "Database answers quickly", "pass" if probe["probe_ms_median"] < 20 else "warn", f"median {probe['probe_ms_median']} ms", "check network and load on the database server", weight=1))
        return out

    def monitoring(self) -> list[Check]:
        m = self.ops.metrics
        recorded = self.db.scalar("SELECT COALESCE(SUM(count),0) FROM ops_metric_minutes WHERE ts>=?", [int((time.time() - 3600) // 60)], default=0) + sum(c["count"] for c in m._cells.values())
        health = self.app.health.run_all()
        bad = [k for k, v in health["checks"].items() if v.get("status") not in ("healthy", "ok")]
        crit = [a for a in self.ops.alerts.list("open") if a["severity"] == "critical"]
        out = [chk("monitoring", "mon.metrics", "Request metrics are being recorded", "pass" if recorded else "warn", f"{recorded} requests in the last hour", "check that the gateway hook is installed and traffic is flowing", weight=2),
               chk("monitoring", "mon.logs", "Application logs are being captured", "pass" if self.ops.logs._installed else "fail", "capturing" if self.ops.logs._installed else "handler not installed", "install the central log handler", weight=1),
               chk("monitoring", "mon.health", "All service health checks pass", "pass" if not bad else "fail", ", ".join(bad) or f"{len(health['checks'])} checks healthy", "open GET /adm/health", weight=2, blocker=bool(bad)),
               chk("monitoring", "mon.alerts", "No unresolved critical alerts", "pass" if not crit else "fail", f"{len(crit)} critical open", "resolve critical alerts first", weight=3, blocker=bool(crit)),
               chk("monitoring", "mon.scheduler", "Scheduled tasks are running on time", "pass" if not self.adm.dashboards.service_health(self.tenant)["late_tasks"] else "fail", "none late" if not self.adm.dashboards.service_health(self.tenant)["late_tasks"] else "late tasks present", "check the worker and scheduler", weight=2)]
        a = self.ops.alerts.summary()
        out.append(chk("monitoring", "mon.notify", "Someone is named to receive alerts", "pass" if self.app.config.get("ops.on_call", self.tenant, "") else "warn", "ops.on_call is set" if self.app.config.get("ops.on_call", self.tenant, "") else "no on-call contact configured", "set ops.on_call to the person or list that receives high alerts", weight=1))
        return out

    def dependencies(self) -> list[Check]:
        h = self.ops.deps.health(import_check=False)
        man = self.ops.deps.analyse_manifests()
        out = [chk("dependencies", "dep.health", "Installed packages satisfy the manifests", "pass" if h["verdict"] == "healthy" else "fail" if h["verdict"] == "unhealthy" else "warn", f"score {h['score']}; {len(h['findings'])} finding(s)", "GET /ops/dependencies/health", weight=2, blocker=h["verdict"] == "unhealthy"),
               chk("dependencies", "dep.manifest", "Manifests are consistent and bounded", "pass" if not [f for f in man["findings"] if f["severity"] in ("high", "medium")] else "warn", f"{len(man['findings'])} finding(s)", "GET /ops/dependencies/manifests", weight=1)]
        try:
            lock = self.ops.deps.verify_lock()
            out.append(chk("dependencies", "dep.lock", "Installed packages match the lock file", "pass" if lock["in_sync"] else "warn", f"{len(lock['drift'])} difference(s)", "regenerate or restore the lock", weight=1))
        except NotFound:
            out.append(chk("dependencies", "dep.lock", "A lock file records the tested package set", "warn", "no lock file", "POST /ops/dependencies/lock", weight=1))
        return out

    def performance(self) -> list[Check]:
        t = self.ops.loadtest.latest_passing(30)
        hist = self.ops.loadtest.history(limit=1)
        if not t:
            return [chk("performance", "perf.loadtest", "A load test passed in the last 30 days", "fail" if not hist else "warn", "no passing load test" if not hist else "the latest runs did not pass", "POST /ops/loadtests", weight=2)]
        cmp = t["results"].get("vs_previous") or {}
        return [chk("performance", "perf.loadtest", "A load test passed in the last 30 days", "pass", f"{t['scenario']}: {t['results']['sustained_rps']} req/s, p95 {t['results']['latency_ms']['p95']} ms", "", weight=2),
                chk("performance", "perf.regression", "No performance regression against the previous run", "pass" if not cmp.get("regression") else "warn", cmp.get("note", "first run"), "investigate before release", weight=1),
                chk("performance", "perf.degrade", "Latency stays flat under load", "pass" if not t["results"].get("degrading_under_load") else "warn", "stable" if not t["results"].get("degrading_under_load") else "latency grew during the test", "look for lock contention or unbounded queries", weight=1)]

    def availability(self) -> list[Check]:
        nodes = self.ops.scaling.nodes()
        shared = self.ops.scaling.shared_state()
        alive = nodes["alive"]
        return [chk("availability", "ha.nodes", "More than one node can serve traffic", "pass" if alive >= 2 else "warn", f"{alive} node(s) alive", "run a second node behind the gateway for redundancy", weight=1),
                chk("availability", "ha.shared", "Nothing blocks running more than one node", "pass" if shared["safe_to_scale_out"] else "warn", ", ".join(shared["blockers"]) or "no blockers", "GET /ops/scaling/state", weight=1),
                chk("availability", "ha.mixed", "All nodes run the same release", "pass" if not nodes["mixed_versions"] else "warn", ", ".join(nodes["versions_running"]) or "one version", "finish the rollout", weight=1),
                chk("availability", "ha.redis", "A shared queue is configured when several nodes run", "pass" if alive < 2 or self.app.settings.redis_url else "warn", "ok" if alive < 2 or self.app.settings.redis_url else "SILAS_REDIS_URL is empty", "set SILAS_REDIS_URL", weight=1)]

    def models(self) -> list[Check]:
        dash = self.adm.model_config.dashboard(self.tenant)
        tasks = {t["task"]: t for t in dash["tasks"]}
        out = []
        for task in ("chat", "embedding"):
            t = tasks.get(task)
            n = self._enabled(t)
            out.append(chk("models", f"ai.{task}", f"An enabled {task} model exists", "pass" if n else "fail", f"{n} enabled" if t else "none registered", f"register and enable a {task} model", weight=3, blocker=task == "chat"))
        out.append(chk("models", "ai.fallback", "A second chat model exists as a fallback", "pass" if self._enabled(tasks.get("chat")) >= 2 else "warn", "fallback available" if self._enabled(tasks.get("chat")) >= 2 else "single model", "enable a second model or provider", weight=1))
        keys = self.adm.keys.list(self.tenant)
        out.append(chk("models", "ai.keys", "No provider key is expired or about to expire", "pass" if not keys["expired"] and not self.adm.keys.expiring(self.tenant, 14) else "fail", f"{len(keys['expired'])} expired", "rotate keys", weight=2))
        ev = self.db.scalar("SELECT COUNT(*) FROM adm_eval_runs WHERE tenant_id=? AND ran_at>?", [self.tenant, now() - 90 * 86400], default=0)
        out.append(chk("models", "ai.eval", "Models were evaluated against a test suite in the last 90 days", "pass" if ev else "warn", f"{ev} run(s)", "run the evaluation suites before go-live", weight=1))
        return out

    @staticmethod
    def _enabled(task: dict | None) -> int:
        if not task:
            return 0
        e = task["enabled"]
        return e if isinstance(e, int) else len(e)

    def operations(self) -> list[Check]:
        contacts = self.app.config.get("ops.dr.contacts", self.tenant, {}) or {}
        named = [r for r in ("lead", "engineer", "security", "comms") if contacts.get(r)]
        maint = self.adm.maintenance.stats(self.tenant, 90)
        return [chk("operations", "ops.contacts", "Recovery roles have named people", "pass" if len(named) == 4 else "warn", f"{len(named)} of 4", "set ops.dr.contacts", weight=1),
                chk("operations", "ops.guide", "Deployment guide can be generated", "pass" if len(self.ops.deploy.guide()) > 2000 else "fail", "generated", "", weight=1),
                chk("operations", "ops.compose", "The container topology runs every service this release defines", *self._compose(), weight=1),
                chk("operations", "ops.emergency", "Emergency maintenance has not been needed repeatedly", "pass" if maint["emergency"] < 2 else "warn", f"{maint['emergency']} in 90 days", "find the common cause", weight=1)]

    def _compose(self) -> tuple[str, str, str]:
        try:
            res = self.ops.deploy.lint_compose()
        except Exception as exc:  # noqa: BLE001
            return "unknown", f"could not read the compose file: {str(getattr(exc, 'message', exc))[:80]}", "check deploy/docker-compose.yml"
        miss = res["microservices_missing"]
        return ("pass" if not miss and res["verdict"] != "fail" else "warn", "all services deployed" if not miss else f"not deployed: {', '.join(miss)}", "add the missing services to the compose file")

    def delivery(self) -> list[Check]:
        reg = self.adm.status
        try:
            blk = reg.blockers(self.tenant)
            summ = reg.summary(self.tenant)
        except NotFound:
            return [chk("delivery", "reg.present", "The feature register is installed", "unknown", "register file not found", "ship register/feature_register.json", weight=1)]
        required = self.app.config.get("ops.required_modules", self.tenant, []) or []
        out = [chk("delivery", "reg.black", "No feature is blocked on a missing dependency", "pass" if not blk["black_dependencies"] else "warn", f"{len(blk['black_dependencies'])} blocked dependency item(s)", "GET /adm/register/blockers", weight=1)]
        if required:
            gate = reg.release_gate(self.tenant, require_modules=required)
            out.append(chk("delivery", "reg.gate", "Required modules are complete", "pass" if gate["ready"] else "fail", f"{gate['total_reasons']} open item(s) in {', '.join(required)}", "GET /adm/register/gate", weight=3, blocker=True))
        else:
            out.append(chk("delivery", "reg.gate", "Required modules are declared and complete", "warn", f"{summ['delivered']} of {summ['total']} features delivered; no required modules declared", "set ops.required_modules to the modules that must be complete", weight=1))
        drift = reg.drift(self.tenant)
        out.append(chk("delivery", "reg.drift", "The register matches the code", "pass" if not [p for p in drift["problems"] if p["kind"] in ("file_missing", "unknown_code")] else "warn", f"{drift['total']} drift item(s)", "GET /adm/register/drift", weight=1))
        return out

    # ------------------------------------------------------------------ assessment
    def assess(self, p: Principal, *, areas: list[str] | None = None, store: bool = True) -> dict:
        wanted = list(dict.fromkeys(areas or AREAS))
        bad = [a for a in wanted if a not in AREAS]
        if bad:
            raise ValidationError(f"unknown area(s) {bad}; choose from {list(AREAS)}")
        t0 = time.perf_counter()
        checks: list[Check] = []
        for a in wanted:
            try:
                checks.extend(getattr(self, a)())
            except Exception as exc:  # noqa: BLE001 - a check that cannot run is reported, never counted as a pass
                checks.append(chk(a, f"{a}.error", f"{AREA_TITLES[a]} checks could run", "unknown", f"{type(exc).__name__}: {str(getattr(exc, 'message', exc))[:150]}", "fix the error and assess again", weight=2))
        scored = [c for c in checks if c["status"] in POINTS]
        total = sum(c["weight"] for c in scored)
        score = round(100 * sum(POINTS[c["status"]] * c["weight"] for c in scored) / total) if total else 0
        blockers = [c for c in checks if c["blocker"] and c["status"] == "fail"]
        unknown_blockers = [c for c in checks if c["blocker"] and c["status"] == "unknown"]
        verdict = "no_go" if blockers else "go" if score >= 85 and not unknown_blockers else "go_with_conditions" if score >= 65 else "no_go"
        by_area = {}
        for a in wanted:
            cs = [c for c in checks if c["area"] == a]
            sc = [c for c in cs if c["status"] in POINTS]
            w = sum(c["weight"] for c in sc)
            by_area[a] = {"title": AREA_TITLES[a], "score": round(100 * sum(POINTS[c["status"]] * c["weight"] for c in sc) / w) if w else None, "pass": sum(c["status"] == "pass" for c in cs), "warn": sum(c["status"] == "warn" for c in cs),
                          "fail": sum(c["status"] == "fail" for c in cs), "unknown": sum(c["status"] == "unknown" for c in cs)}
        actions = [{"check": c["name"], "status": c["status"], "do": c["remediation"], "blocker": c["blocker"]} for c in sorted(checks, key=lambda c: (not c["blocker"], c["status"] != "fail", -c["weight"])) if c["status"] in ("fail", "warn", "unknown") and c["remediation"]]
        result = {"score": score, "verdict": verdict, "blockers": [{"check": c["name"], "evidence": c["evidence"]} for c in blockers], "unknown_blockers": [c["name"] for c in unknown_blockers], "areas": by_area, "checks": checks,
                  "next_actions": actions[:12], "counts": {s: sum(1 for c in checks if c["status"] == s) for s in ("pass", "warn", "fail", "unknown")}, "seconds": round(time.perf_counter() - t0, 2),
                  "partial": len(wanted) < len(AREAS)}
        if store and not result["partial"]:
            aid = new_id("rdy")
            self.db.insert("ops_assessments", {"id": aid, "score": score, "verdict": verdict, "results": jdumps({k: v for k, v in result.items() if k != "checks"} | {"checks": [{k: c[k] for k in ("area", "id", "status", "evidence")} for c in checks]}), "created_by": p.user_id, "created_at": now()})
            result["id"] = aid
            self.app.audit.record("ops.readiness.assess", actor=p.user_id, tenant_id=p.tenant_id, target=aid, outcome="ok" if verdict != "no_go" else "failed", detail={"score": score, "verdict": verdict})
        return result

    def history(self, limit: int = 20) -> list[dict]:
        return [{"id": r["id"], "score": r["score"], "verdict": r["verdict"], "created_at": r["created_at"], "created_by": r["created_by"]} for r in self.db.query("SELECT id, score, verdict, created_at, created_by FROM ops_assessments ORDER BY created_at DESC LIMIT ?", [max(1, min(limit, 100))])]

    def get(self, aid: str) -> dict:
        r = self.db.one("SELECT * FROM ops_assessments WHERE id=?", [aid])
        if not r:
            raise NotFound("assessment not found")
        return {"id": r["id"], "created_at": r["created_at"], "created_by": r["created_by"], **jloads(r["results"], {})}

    def compare(self, a: str, b: str) -> dict:
        ra, rb = self.get(a), self.get(b)
        older, newer = sorted((ra, rb), key=lambda r: r["created_at"])
        old = {c["id"]: c["status"] for c in older["checks"]}
        new = {c["id"]: c["status"] for c in newer["checks"]}
        rank = {"fail": 0, "unknown": 1, "warn": 2, "pass": 3}
        improved = [i for i in new if i in old and rank[new[i]] > rank[old[i]]]
        worse = [i for i in new if i in old and rank[new[i]] < rank[old[i]]]
        return {"older": older["id"], "newer": newer["id"], "score_change": newer["score"] - older["score"], "verdict": [older["verdict"], newer["verdict"]], "improved": improved, "worse": worse, "new_checks": sorted(set(new) - set(old))}

    def markdown(self, result: dict) -> str:
        lines = ["# Production readiness assessment", "", f"Verdict: **{result['verdict'].replace('_', ' ')}** - score {result['score']}/100.", ""]
        if result["blockers"]:
            lines += ["## Blockers", ""] + [f"- {b['check']}: {b['evidence']}" for b in result["blockers"]] + [""]
        lines += ["## Areas", "", "| Area | Score | Pass | Warn | Fail | Unknown |", "|---|---|---|---|---|---|"]
        lines += [f"| {v['title']} | {v['score'] if v['score'] is not None else '-'} | {v['pass']} | {v['warn']} | {v['fail']} | {v['unknown']} |" for v in result["areas"].values()]
        lines += ["", "## Next actions", ""] + [f"{i + 1}. {a['check']}: {a['do']}" + (" (blocker)" if a["blocker"] else "") for i, a in enumerate(result["next_actions"])]
        lines += ["", "## All checks", ""] + [f"- [{c['status'].upper()}] {c['name']} - {c['evidence']}" for c in result["checks"]]
        return "\n".join(lines) + "\n"
