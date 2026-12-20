"""OPS008 Database Recovery and OPS026 Disaster Recovery Procedures.

Recovery here means *proven* recovery, not a promise:

* restore to staging - a verified backup is decrypted and written to a new, separate database file; it is opened, integrity-checked, compared with the manifest, and its newest records inspected, so the
                       operator knows what point in time they would be returning to.  The live database is never overwritten by this code: promotion is a manual step the runbook spells out with exact paths.
* scenarios          - a written procedure for each disaster the installation can meet (database lost or corrupted, host lost, encryption key lost, AI provider outage, ransomware or tampering, accidental
                       deletion, a bad release, a full disk), each with detection, first actions, steps with who does them, verification, communication and the recovery-time and recovery-point targets.
* drills             - a timed rehearsal is recorded step by step; the measured time is set against the target and the result decides whether the procedure can be trusted.
* readiness          - a score from the facts: newest backup against the recovery-point target, last verified restore, last drill per scenario, key escrow, off-machine copies and contact lists.
"""
from __future__ import annotations

import os
import shutil
import tempfile
import time

from ..core.db import Database, now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, Forbidden, NotFound, ValidationError

SCENARIOS = {
    "database_loss": {"title": "Database lost or corrupted", "rto_h": 4, "rpo_h": 24, "detect": ["health checks report the database down", "errors mentioning 'database disk image is malformed' or connection refused"],
                      "steps": [("lead", "Declare the incident and switch on maintenance mode so no one writes to a damaged database"), ("lead", "Preserve the damaged files (copy, do not repair in place)"),
                                ("engineer", "Choose the newest backup that passes verification"), ("engineer", "Restore it to a staging file and run the integrity check"),
                                ("engineer", "Stop SILAS, replace the database file or repoint the connection string, start SILAS"), ("engineer", "Apply any newer migrations by starting the same release"),
                                ("lead", "Check counts and recent records against the backup's record, then end maintenance"), ("comms", "Tell people the time of the backup and what work since then must be repeated")]},
    "host_loss": {"title": "Server lost", "rto_h": 8, "rpo_h": 24, "detect": ["the host does not answer", "all health probes fail from outside"],
                  "steps": [("lead", "Declare the incident; confirm the host is truly gone"), ("engineer", "Provision a replacement from the deployment documentation"), ("engineer", "Install the same release and the secret keys from the secret store"),
                            ("engineer", "Copy the newest verified backup from off-machine storage and restore it"), ("engineer", "Restore the document and model directories from their backups"), ("engineer", "Point DNS or the load balancer at the new host"),
                            ("lead", "Verify sign-in, a conversation and a document download"), ("comms", "Announce recovery and the data window lost")]},
    "key_loss": {"title": "Encryption or signing key lost", "rto_h": 24, "rpo_h": 24, "detect": ["tokens stop validating after a restart", "stored API keys fail to decrypt", "backups cannot be opened"],
                 "steps": [("lead", "Stop changes; do not generate new keys over the old ones"), ("security", "Retrieve the escrowed key from the sealed store"), ("engineer", "Install it as SILAS_SECRET_KEY / SILAS_FERNET_KEY and restart"),
                           ("engineer", "If no escrow exists: re-issue all sessions, re-enter every provider API key, and restore from a backup made with a key you still hold"), ("security", "Record the incident and rotate every credential that was exposed")]},
    "provider_outage": {"title": "AI provider outage", "rto_h": 1, "rpo_h": 0, "detect": ["circuit breaker open", "model error rate alert"],
                        "steps": [("engineer", "Confirm the provider status page and the circuit state in the provider overview"), ("engineer", "Enable a second provider or a local model for the chat task"),
                                  ("lead", "If none is available, switch the affected feature off with a user-facing message"), ("comms", "Post a short notice and the expected time of the next update")]},
    "ransomware": {"title": "Ransomware or data tampering", "rto_h": 24, "rpo_h": 24, "detect": ["audit chain verification fails", "files change without a corresponding action", "unexpected encryption of data files"],
                   "steps": [("lead", "Isolate the host from the network; do not shut down if memory evidence is needed"), ("security", "Open an incident and notify the data protection officer"), ("security", "Identify the time of first compromise from the audit trail and the host logs"),
                             ("engineer", "Rebuild on clean infrastructure; restore the newest backup taken BEFORE the first compromise"), ("security", "Rotate all keys, tokens and provider credentials"), ("lead", "Notify the regulator within the statutory period if personal data was affected")]},
    "accidental_deletion": {"title": "Records deleted by mistake", "rto_h": 8, "rpo_h": 24, "detect": ["a user or administrator reports missing records", "audit shows a bulk delete"],
                            "steps": [("lead", "Establish exactly what was deleted and when from the audit trail"), ("engineer", "Restore the newest backup to a staging file (never over the live database)"),
                                      ("engineer", "Copy only the affected records back with a reviewed script"), ("lead", "Have the owner confirm the restored records")]},
    "bad_release": {"title": "A release breaks the system", "rto_h": 2, "rpo_h": 0, "detect": ["error budget burn alert right after a deployment", "the new version fails its health checks"],
                    "steps": [("lead", "Stop the rollout; keep the previous release available"), ("engineer", "Check whether the release added migrations (GET /ops/migrations)"), ("engineer", "If no migration ran: redeploy the previous release"),
                              ("engineer", "If one ran: restore the pre-migration backup recorded in the migration history, or roll the migration back after reading its plan"), ("lead", "Verify and record the cause")]},
    "disk_full": {"title": "Disk full", "rto_h": 2, "rpo_h": 0, "detect": ["resource alert: free disk below 1 GB", "write errors in the log"],
                  "steps": [("engineer", "Find the largest consumers (logs, backups, uploads, model cache)"), ("engineer", "Prune old backups with the retention plan and old logs with the log prune"), ("engineer", "Extend the volume if usage is genuine growth"),
                            ("lead", "Add a disk forecast alert threshold and note the cause")]},
}


class Recovery:
    def __init__(self, app, backups=None):
        self.app, self.db = app, app.db
        self.backups = backups          # adm BackupAdmin (inventory, verify, status)

    def _cfg(self, key, default):
        return self.app.config.get(f"ops.dr.{key}", self.app.settings.default_tenant, default)

    # ------------------------------------------------------------------ OPS008 restore to staging
    def restore_to_staging(self, p: Principal, backup_id: str, *, staging_dir: str | None = None) -> dict:
        if p.role != "admin":
            raise Forbidden("only an administrator can restore a backup")
        row = self.db.one("SELECT id, path, created_at, manifest, sha256, encrypted FROM sec_backups WHERE id=?", [backup_id]) if "sec_backups" in self.db.tables() else None
        if not row:
            raise NotFound("database backup not found")
        sec = getattr(self.app, "sec", None)
        if sec is None:
            raise Conflict("the security module that decrypts backups is not installed")
        verify = sec.backups.verify(p, backup_id)
        if not verify.get("ok"):
            raise Conflict("the backup failed verification and will not be restored", detail={"problem": verify.get("problem")})
        folder = staging_dir or os.path.join(self.app.settings.backup_dir, "staging")
        os.makedirs(folder, exist_ok=True)
        if shutil.disk_usage(folder).free < 3 * (os.path.getsize(row["path"]) or 1):
            raise Conflict("not enough free disk space to restore safely in the staging folder")
        target = os.path.join(folder, f"restored-{backup_id}-{int(time.time())}.db")
        t0 = time.perf_counter()
        plain_sha = sec.backups._decrypt_to(row, target)
        seconds = time.perf_counter() - t0
        import hashlib
        h = hashlib.sha256()
        with open(target, "rb") as fh:
            for chunk in iter(lambda: fh.read(1 << 20), b""):
                h.update(chunk)
        if h.hexdigest() != plain_sha:
            os.remove(target)
            raise Conflict("the restored file does not match the checksum recorded in the backup; it was deleted")
        info = self.inspect(target)
        info.update({"backup": backup_id, "backup_created_at": row["created_at"], "data_loss_window_hours": round((now() - row["created_at"]) / 3600, 1), "restore_seconds": round(seconds, 2), "staging_file": target,
                     "promote": self.promotion_steps(target)})
        self.app.audit.record("ops.recovery.stage", actor=p.user_id, tenant_id=p.tenant_id, target=backup_id, outcome="ok" if info["ok"] else "failed", detail={"file": os.path.basename(target)})
        return info

    def inspect(self, path: str) -> dict:
        """Opens a database file read-only in spirit and reports what it holds."""
        if not os.path.exists(path):
            raise NotFound("file not found")
        scratch = Database("sqlite:///" + path)
        try:
            integrity = scratch.scalar("PRAGMA integrity_check")
            fk = len(scratch.query("PRAGMA foreign_key_check"))
            tables = scratch.tables()
            versions = [r["version"] for r in scratch.query("SELECT version FROM schema_migrations ORDER BY version")] if "schema_migrations" in tables else []
            counts = {t: scratch.scalar(f"SELECT COUNT(*) FROM {t}", default=0) for t in ("users", "conversations", "messages", "documents", "audit_log") if t in tables}
            newest = {}
            for t, col in (("audit_log", "created_at"), ("messages", "created_at"), ("users", "created_at")):
                if t in tables:
                    newest[t] = scratch.scalar(f"SELECT MAX({col}) FROM {t}")
            live_versions = [r["version"] for r in self.db.query("SELECT version FROM schema_migrations")]
        finally:
            scratch.close()
        behind = [v for v in live_versions if v not in versions]
        return {"ok": integrity == "ok" and fk == 0, "integrity": integrity, "foreign_key_violations": fk, "tables": len(tables), "schema_versions": versions, "migrations_to_apply_after_restore": behind,
                "row_counts": counts, "newest_records": newest, "size_mb": round(os.path.getsize(path) / 1e6, 2)}

    def promotion_steps(self, staged: str) -> list[dict]:
        url = self.app.settings.database_url
        live = url[len("sqlite:///"):] if url.startswith("sqlite:///") else None
        if live is None:
            return [{"step": 1, "action": "This installation uses PostgreSQL. Load the restored data into a scratch database, verify counts, then repoint SILAS_DATABASE_URL (see scripts/backup_postgres.sh for the dump format)."}]
        return [{"step": 1, "action": "Switch on maintenance mode and wait for background jobs to finish"}, {"step": 2, "action": f"Stop the SILAS service"},
                {"step": 3, "action": f"Keep the damaged database: mv {live} {live}.damaged-{time.strftime('%Y%m%d%H%M')}"}, {"step": 4, "action": f"Put the restored file in place: cp {staged} {live}"},
                {"step": 5, "action": "Start SILAS (it applies any newer migrations) and open the administration overview"}, {"step": 6, "action": "Compare the row counts above with the live counts; end maintenance"}]

    def staging_files(self) -> dict:
        folder = os.path.join(self.app.settings.backup_dir, "staging")
        files = []
        if os.path.isdir(folder):
            for f in sorted(os.listdir(folder)):
                full = os.path.join(folder, f)
                files.append({"file": f, "size_mb": round(os.path.getsize(full) / 1e6, 2), "age_hours": round((time.time() - os.path.getmtime(full)) / 3600, 1)})
        return {"folder": folder, "files": files}

    def clear_staging(self, p: Principal, older_than_hours: float = 24) -> dict:
        if p.role != "admin":
            raise Forbidden("only an administrator can delete staging files")
        folder = os.path.join(self.app.settings.backup_dir, "staging")
        removed = []
        if os.path.isdir(folder):
            for f in os.listdir(folder):
                full = os.path.join(folder, f)
                if f.startswith("restored-") and time.time() - os.path.getmtime(full) > older_than_hours * 3600:
                    os.remove(full)
                    removed.append(f)
        return {"removed": removed}

    # ------------------------------------------------------------------ OPS026 procedures
    def scenarios(self) -> list[dict]:
        out = []
        for key, s in SCENARIOS.items():
            last = self.db.one("SELECT finished_at, rto_s, outcome FROM ops_dr_drills WHERE scenario=? AND finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 1", [key])
            out.append({"key": key, "title": s["title"], "rto_hours": self._cfg(f"{key}.rto_h", s["rto_h"]), "rpo_hours": self._cfg(f"{key}.rpo_h", s["rpo_h"]), "steps": len(s["steps"]),
                        "last_drill": {"at": last["finished_at"], "outcome": last["outcome"], "minutes": round(last["rto_s"] / 60, 1) if last["rto_s"] else None} if last else None})
        return out

    def procedure(self, key: str) -> dict:
        s = SCENARIOS.get(key)
        if not s:
            raise NotFound(f"unknown scenario '{key}'", detail={"scenarios": sorted(SCENARIOS)})
        contacts = self._cfg("contacts", {}) or {}
        roles = sorted({r for r, _ in s["steps"]})
        return {"key": key, "title": s["title"], "rto_hours": self._cfg(f"{key}.rto_h", s["rto_h"]), "rpo_hours": self._cfg(f"{key}.rpo_h", s["rpo_h"]), "detect": s["detect"],
                "steps": [{"n": i + 1, "role": r, "action": a, "person": contacts.get(r)} for i, (r, a) in enumerate(s["steps"])], "roles_without_a_named_contact": [r for r in roles if not contacts.get(r)],
                "verify": ["administration overview shows healthy services", "a student can sign in and ask a question", "newest records match the backup's record"], "after": ["write the incident record", "update this procedure with what you learned"]}

    def document(self) -> str:
        """The full disaster recovery plan as Markdown, built from the live configuration."""
        lines = ["# Disaster recovery plan", "", f"Generated {time.strftime('%d %B %Y %H:%M', time.gmtime())} UTC for {self.app.settings.default_tenant}.", ""]
        ready = self.readiness()
        lines += ["## Position today", "", f"Readiness: **{ready['verdict']}** ({ready['score']}/100).", ""]
        lines += [f"- {c['check']}: {'yes' if c['ok'] else 'NO'} - {c['detail']}" for c in ready["checks"]] + [""]
        for key in SCENARIOS:
            p = self.procedure(key)
            lines += [f"## {p['title']}", "", f"Recovery time target {p['rto_hours']} h; recovery point target {p['rpo_hours']} h.", "", "How you will know:"] + [f"- {d}" for d in p["detect"]] + ["", "Steps:"]
            lines += [f"{s['n']}. ({s['role']}{': ' + s['person'] if s['person'] else ''}) {s['action']}" for s in p["steps"]] + [""]
        return "\n".join(lines)

    # ------------------------------------------------------------------ drills
    def start_drill(self, p: Principal, scenario: str) -> dict:
        s = SCENARIOS.get(scenario)
        if not s:
            raise NotFound("unknown scenario")
        if self.db.one("SELECT id FROM ops_dr_drills WHERE outcome='running'"):
            raise Conflict("a drill is already running; finish or abandon it first")
        did = new_id("drl")
        steps = [{"n": i + 1, "role": r, "action": a, "done_at": None, "note": None} for i, (r, a) in enumerate(s["steps"])]
        self.db.insert("ops_dr_drills", {"id": did, "scenario": scenario, "started_at": now(), "steps": jdumps(steps), "created_by": p.user_id})
        return {"id": did, "scenario": scenario, "steps": steps}

    def complete_step(self, p: Principal, drill_id: str, n: int, note: str = "") -> dict:
        d = self._drill(drill_id)
        if d["outcome"] != "running":
            raise Conflict("this drill has finished")
        steps = d["steps"]
        step = next((s for s in steps if s["n"] == int(n)), None)
        if not step:
            raise NotFound("no such step")
        if step["done_at"]:
            raise Conflict("this step is already done")
        earlier = [s for s in steps if s["n"] < step["n"] and not s["done_at"]]
        if earlier:
            raise Conflict(f"step {earlier[0]['n']} must be done first")
        step["done_at"], step["note"] = now(), note[:300]
        self.db.update("ops_dr_drills", {"steps": jdumps(steps)}, "id=?", [drill_id])
        return {"drill": drill_id, "remaining": sum(1 for s in steps if not s["done_at"])}

    def finish_drill(self, p: Principal, drill_id: str, *, outcome: str, data_loss_hours: float | None = None, notes: str = "") -> dict:
        d = self._drill(drill_id)
        if d["outcome"] != "running":
            raise Conflict("this drill has finished")
        if outcome not in ("passed", "failed", "abandoned"):
            raise ValidationError("outcome must be passed, failed or abandoned")
        undone = [s["n"] for s in d["steps"] if not s["done_at"]]
        if outcome == "passed" and undone:
            raise Conflict(f"steps {undone} were not completed, so this cannot be recorded as passed")
        rto = now() - d["started_at"]
        target_h = self._cfg(f"{d['scenario']}.rto_h", SCENARIOS[d["scenario"]]["rto_h"])
        within = rto <= target_h * 3600
        rpo_target = self._cfg(f"{d['scenario']}.rpo_h", SCENARIOS[d["scenario"]]["rpo_h"])
        rpo_ok = data_loss_hours is None or data_loss_hours <= rpo_target
        self.db.update("ops_dr_drills", {"finished_at": now(), "rto_s": rto, "rpo_s": (data_loss_hours or 0) * 3600, "outcome": outcome, "notes": notes[:500]}, "id=?", [drill_id])
        self.app.audit.record("ops.dr.drill", actor=p.user_id, tenant_id=p.tenant_id, target=drill_id, outcome="ok" if outcome == "passed" else outcome, detail={"scenario": d["scenario"], "minutes": round(rto / 60, 1)})
        return {"drill": drill_id, "scenario": d["scenario"], "outcome": outcome, "minutes": round(rto / 60, 1), "rto_target_hours": target_h, "within_rto": within, "rpo_target_hours": rpo_target, "within_rpo": rpo_ok,
                "verdict": "trusted" if outcome == "passed" and within and rpo_ok else "needs_work"}

    def _drill(self, drill_id: str) -> dict:
        r = self.db.one("SELECT * FROM ops_dr_drills WHERE id=?", [drill_id])
        if not r:
            raise NotFound("drill not found")
        r["steps"] = jloads(r["steps"], [])
        return r

    def drills(self, scenario: str | None = None, limit: int = 30) -> list[dict]:
        rows = self.db.query("SELECT id, scenario, started_at, finished_at, rto_s, rpo_s, outcome, created_by FROM ops_dr_drills" + (" WHERE scenario=?" if scenario else "") + " ORDER BY started_at DESC LIMIT ?",
                             ([scenario] if scenario else []) + [max(1, min(limit, 200))])
        for r in rows:
            r["minutes"] = round(r["rto_s"] / 60, 1) if r["rto_s"] else None
        return rows

    # ------------------------------------------------------------------ readiness
    def readiness(self) -> dict:
        checks: list[dict] = []
        weights = {}

        def add(name, ok, detail, weight=1):
            checks.append({"check": name, "ok": bool(ok), "detail": detail})
            weights[name] = weight
        st = self.backups.status(self.app.settings.default_tenant) if self.backups else None
        if st:
            db = st["kinds"].get("database")
            add("a database backup is within the recovery-point target", db and db["within_objective"], f"newest is {db['age_hours']} hours old" if db and db["age_hours"] is not None else "no usable database backup", 3)
            drill = st["last_restore_drill"]
            add("a backup has been restored in the last 90 days", drill and drill["ok"] and now() - drill["at"] < 90 * 86400, "last restore drill " + (f"{round((now() - drill['at']) / 86400)} days ago" if drill else "never"), 3)
            add("backups are not only on the database's own disk", not any("same disk" in f["problem"] for f in st["findings"]), "copy backups to another machine or off-site", 2)
        add("an encryption key escrow is recorded", bool(self._cfg("key_escrow_recorded", False)), "set ops.dr.key_escrow_recorded once the key is sealed with a second custodian", 2)
        contacts = self._cfg("contacts", {}) or {}
        add("recovery roles have named people", all(contacts.get(r) for r in ("lead", "engineer", "security", "comms")), f"{len([r for r in ('lead', 'engineer', 'security', 'comms') if contacts.get(r)])} of 4 roles named (ops.dr.contacts)", 2)
        drilled = {r["scenario"] for r in self.db.query("SELECT DISTINCT scenario FROM ops_dr_drills WHERE outcome='passed' AND finished_at>?", [now() - 365 * 86400])}
        key_scen = {"database_loss", "host_loss"}
        add("the database-loss and host-loss procedures were drilled this year", key_scen <= drilled, f"drilled: {sorted(drilled) or 'none'}", 3)
        add("an off-site or second-region copy is declared", bool(self._cfg("offsite_copy", False)), "set ops.dr.offsite_copy after configuring replication of the backup directory", 2)
        total = sum(weights.values())
        score = round(100 * sum(weights[c["check"]] for c in checks if c["ok"]) / total) if total else 0
        return {"score": score, "verdict": "ready" if score >= 85 else "partial" if score >= 50 else "not_ready", "checks": checks, "gaps": [c["check"] for c in checks if not c["ok"]]}
