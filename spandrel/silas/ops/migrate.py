"""OPS006 Database Migration System - the operator's side.

The runner in ``core.db`` applies ordered, checksummed, atomic migrations.  This module adds what a careful operator needs around it:

* status        - applied and pending versions, migrations edited after they were applied (checksum drift), versions the database has that this release does not know (the code is older than the data),
                  and a check that the tables the migrations create really exist;
* plan          - each statement that would run, classified (create, index, alter, drop, data change), with destructive ones marked and, for a rollback, the row counts that would be lost;
* rehearsal     - the upgrade or the rollback run on a *copy* of the live database, with timing, an integrity check and a foreign-key check, before anything touches the real one;
* apply         - the real run under a lease (two operators or two nodes cannot migrate at once), after a verified backup, recorded with who, when, how long and the outcome;
* portability   - statements using SQLite-only constructs that would need attention on PostgreSQL.
"""
from __future__ import annotations

import os
import re
import tempfile
import threading
import time

from ..core.db import Database, MigrationRunner, now
from ..core.security import Principal
from ..core.util import new_id
from ..errors import Conflict, Forbidden, NotFound, ValidationError

CREATE_RX = re.compile(r"(?is)^\s*CREATE\s+(UNIQUE\s+)?(TABLE|INDEX|VIEW)\s+(IF\s+NOT\s+EXISTS\s+)?([A-Za-z_][\w]*)")
DROP_RX = re.compile(r"(?is)^\s*DROP\s+(TABLE|INDEX|VIEW)\s+(IF\s+EXISTS\s+)?([A-Za-z_][\w]*)")
ALTER_RX = re.compile(r"(?is)^\s*ALTER\s+TABLE\s+([A-Za-z_][\w]*)\s+(ADD|DROP|RENAME|ALTER)\s+(COLUMN\s+)?([A-Za-z_][\w]*)?")
SQLITE_ONLY = ((re.compile(r"(?i)\bAUTOINCREMENT\b"), "AUTOINCREMENT (use SERIAL / GENERATED ... AS IDENTITY)"), (re.compile(r"(?i)\bPRAGMA\b"), "PRAGMA"), (re.compile(r"(?i)\bINSERT\s+OR\s+(IGNORE|REPLACE)\b"), "INSERT OR IGNORE/REPLACE (use ON CONFLICT)"),
               (re.compile(r"(?i)\browid\b"), "rowid"), (re.compile(r"(?i)\bGLOB\b"), "GLOB"), (re.compile(r"(?i)\bWITHOUT\s+ROWID\b"), "WITHOUT ROWID"), (re.compile(r"(?i)\bstrftime\s*\("), "strftime()"),
               (re.compile(r"(?i)\bREAL\b"), "REAL (PostgreSQL REAL is 4-byte; use DOUBLE PRECISION for timestamps)"))
LEASE = "migrations"
_PROCESS_LOCK = threading.Lock()
CONFIRM_ROLLBACK = "DROP DATA"


def classify(stmt: str) -> dict:
    m = CREATE_RX.match(stmt)
    if m:
        return {"kind": f"create {m.group(2).lower()}", "object": m.group(4), "destructive": False}
    m = DROP_RX.match(stmt)
    if m:
        return {"kind": f"drop {m.group(1).lower()}", "object": m.group(3), "destructive": m.group(1).upper() == "TABLE"}
    m = ALTER_RX.match(stmt)
    if m:
        verb = m.group(2).upper()
        return {"kind": f"alter table ({verb.lower()})", "object": m.group(1), "destructive": verb in ("DROP", "RENAME")}
    head = stmt.strip().split(None, 1)[0].upper() if stmt.strip() else ""
    if head in ("INSERT", "UPDATE", "DELETE"):
        return {"kind": f"data ({head.lower()})", "object": None, "destructive": head == "DELETE"}
    return {"kind": "other", "object": None, "destructive": False}


class MigrationAdmin:
    """OPS006."""

    def __init__(self, app, scaling=None, backups=None):
        self.app, self.db = app, app.db
        self.runner: MigrationRunner = app.migrations
        self.scaling = scaling
        self.backups = backups
        self.ensure_schema()          # an object with create(p) -> {"id", "size"} and verify(p, id) -> {"ok"}

    def ensure_schema(self) -> None:
        """The run history lives outside the migrations it records, so a rollback cannot erase the record of itself."""
        self.db.execute("CREATE TABLE IF NOT EXISTS ops_migration_runs(id TEXT PRIMARY KEY, action TEXT NOT NULL, from_version INTEGER, to_version INTEGER, status TEXT NOT NULL, seconds REAL, backup_id TEXT, error TEXT, actor TEXT, started_at REAL NOT NULL)")

    # ------------------------------------------------------------------ status
    def _tables_from(self, migrations) -> set[str]:
        out = set()
        for m in migrations:
            for st in m.up:
                c = CREATE_RX.match(st)
                if c and c.group(2).upper() == "TABLE":
                    out.add(c.group(4))
                d = DROP_RX.match(st)                       # a later migration may drop a table an earlier one created
                if d and d.group(1).upper() == "TABLE":
                    out.discard(d.group(3))
        return out

    def status(self) -> dict:
        applied = self.runner.applied()
        code = {m.version: m for m in self.runner.migrations}
        rows, drift, unknown = [], [], []
        for v, m in sorted(code.items()):
            a = applied.get(v)
            if a is None:
                rows.append({"version": v, "name": m.name, "state": "pending", "statements": len(m.up), "reversible": bool(m.down)})
                continue
            same = a["checksum"] == self.runner.checksum(m)
            if not same:
                drift.append({"version": v, "name": m.name, "applied_checksum": a["checksum"], "code_checksum": self.runner.checksum(m)})
            rows.append({"version": v, "name": m.name, "state": "applied" if same else "modified_after_applied", "applied_at": a["applied_at"], "checksum": a["checksum"], "statements": len(m.up), "reversible": bool(m.down)})
        for v, a in sorted(applied.items()):
            if v not in code:
                unknown.append({"version": v, "name": a["name"], "applied_at": a["applied_at"]})
        expected = self._tables_from(m for v, m in sorted(code.items()) if v in applied)
        actual = set(self.db.tables())
        missing = sorted(expected - actual)
        current = max(applied) if applied else 0
        latest = max(code) if code else 0
        state = "ahead_of_code" if unknown else "drifted" if drift else "needs_upgrade" if current < latest else "current"
        return {"state": state, "current_version": current, "latest_version": latest, "migrations": rows, "pending": [r["version"] for r in rows if r["state"] == "pending"], "checksum_drift": drift,
                "unknown_to_this_release": unknown, "missing_tables": missing, "tables": len(actual),
                "advice": {"current": "nothing to do", "needs_upgrade": "run a rehearsal, then apply", "drifted": "a migration file was edited after it was applied; restore the original or write a new migration",
                           "ahead_of_code": "the database was migrated by a newer release; do not run this older code against it"}[state]}

    # ------------------------------------------------------------------ plan
    def plan(self, direction: str = "up", target: int | None = None) -> dict:
        if direction not in ("up", "down"):
            raise ValidationError("direction must be 'up' or 'down'")
        applied = self.runner.applied()
        steps, losses = [], []
        if direction == "up":
            chosen = [m for m in self.runner.migrations if m.version not in applied and (target is None or m.version <= target)]
            for m in chosen:
                steps.append({"version": m.version, "name": m.name, "statements": [{"sql": s[:160], **classify(s)} for s in m.up]})
        else:
            if target is None:
                raise ValidationError("give the version to roll back to")
            if target < 0:
                raise ValidationError("target cannot be negative")
            chosen = [m for m in reversed(self.runner.migrations) if m.version > target and m.version in applied]
            for m in chosen:
                if not m.down:
                    raise Conflict(f"migration {m.version} {m.name} has no rollback statements")
                st = []
                for s in m.down:
                    c = classify(s)
                    if c["kind"] == "drop table" and c["object"] in self.db.tables():
                        n = self.db.scalar(f"SELECT COUNT(*) FROM {c['object']}", default=0)
                        c["rows_lost"] = n
                        if n:
                            losses.append({"table": c["object"], "rows": n, "version": m.version})
                    st.append({"sql": s[:160], **c})
                steps.append({"version": m.version, "name": m.name, "statements": st})
        destructive = sum(1 for s in steps for x in s["statements"] if x["destructive"])
        return {"direction": direction, "target": target, "steps": steps, "migrations": len(steps), "statements": sum(len(s["statements"]) for s in steps), "destructive_statements": destructive,
                "data_lost": losses, "rows_lost": sum(l["rows"] for l in losses), "needs_backup": bool(steps)}

    # ------------------------------------------------------------------ rehearsal
    def rehearse(self, direction: str = "up", target: int | None = None) -> dict:
        """Runs the migration on a copy of the live database and reports what happened; the live database is not touched."""
        plan = self.plan(direction, target)
        if not plan["steps"]:
            return {"ok": True, "message": "nothing to run", "plan": plan}
        if self.db.dialect != "sqlite":
            raise Conflict("rehearsal copies the database file and is available for SQLite only; for PostgreSQL restore the latest backup into a scratch database and run the migration there")
        tmpdir = tempfile.mkdtemp(prefix="silas-rehearsal-")
        path = os.path.join(tmpdir, "copy.db")
        t_copy = time.perf_counter()
        self.db.backup_to(path)
        copy_s = time.perf_counter() - t_copy
        scratch = Database("sqlite:///" + path)
        try:
            runner = MigrationRunner(scratch, self.runner.migrations)
            t0 = time.perf_counter()
            error, ran = None, []
            try:
                ran = runner.upgrade(target) if direction == "up" else runner.downgrade(int(target))
            except Exception as exc:  # noqa: BLE001 - the failure is the result of a rehearsal
                error = f"{type(exc).__name__}: {str(exc)[:200]}"
            seconds = time.perf_counter() - t0
            integrity = scratch.scalar("PRAGMA integrity_check")
            fk = scratch.query("PRAGMA foreign_key_check")
            return {"ok": error is None and integrity == "ok" and not fk, "ran": ran, "error": error, "seconds": round(seconds, 3), "copy_seconds": round(copy_s, 3), "integrity": integrity, "foreign_key_violations": len(fk),
                    "database_mb": round(os.path.getsize(path) / 1e6, 2), "estimate": "the live run will take about this long plus the time to take a backup", "plan": {k: plan[k] for k in ("migrations", "statements", "destructive_statements", "rows_lost")}}
        finally:
            scratch.close()
            for f in os.listdir(tmpdir):
                try:
                    os.remove(os.path.join(tmpdir, f))
                except OSError:
                    pass
            try:
                os.rmdir(tmpdir)
            except OSError:
                pass

    # ------------------------------------------------------------------ apply
    def _run(self, p: Principal, action: str, target: int | None, *, backup: bool, fn) -> dict:
        self.ensure_schema()
        if self.scaling is not None:
            if self.scaling.acquire(LEASE, ttl_s=900) is None:
                holder = self.scaling.current(LEASE)
                raise Conflict("another migration is running", detail={"holder": holder["holder"] if holder else None})
        elif not _PROCESS_LOCK.acquire(blocking=False):
            raise Conflict("another migration is running in this process")
        rid = new_id("mig")
        before = max(self.runner.applied(), default=0)
        t0 = time.perf_counter()
        backup_id, error = None, None
        self.db.insert("ops_migration_runs", {"id": rid, "action": action, "from_version": before, "to_version": target, "status": "running", "actor": p.user_id, "started_at": now()})
        try:
            if backup:
                if self.backups is None:
                    raise Conflict("no backup service is available; pass skip_backup only if you have taken a backup yourself")
                made = self.backups.create(p)
                backup_id = made["id"]
                chk = self.backups.verify(p, backup_id)
                if not chk.get("ok"):
                    raise Conflict("the pre-migration backup failed verification; nothing was changed", detail={"backup": backup_id})
                self.db.update("ops_migration_runs", {"backup_id": backup_id}, "id=?", [rid])
            ran = fn()
        except Exception as exc:  # noqa: BLE001
            error = f"{type(exc).__name__}: {str(getattr(exc, 'message', exc))[:300]}"
            ran = []
        finally:
            if self.scaling is not None:
                self.scaling.release(LEASE)
            else:
                _PROCESS_LOCK.release()
        seconds = round(time.perf_counter() - t0, 2)
        after = max(self.runner.applied(), default=0)
        status = "failed" if error else "ok"
        self.db.update("ops_migration_runs", {"status": status, "to_version": after, "seconds": seconds, "error": error}, "id=?", [rid])
        self.app.audit.record(f"ops.migration.{action}", actor=p.user_id, tenant_id=p.tenant_id, target=rid, outcome="ok" if not error else "failed", detail={"from": before, "to": after, "seconds": seconds, "backup": backup_id})
        if error:
            raise Conflict(f"the migration failed and was rolled back: {error}", detail={"run": rid, "backup": backup_id, "version_now": after})
        return {"run_id": rid, "ran": ran, "from_version": before, "to_version": after, "seconds": seconds, "backup": backup_id}

    def apply(self, p: Principal, target: int | None = None, *, skip_backup: bool = False, require_rehearsal: bool = True) -> dict:
        if p.role != "admin":
            raise Forbidden("only an administrator can run migrations")
        st = self.status()
        if st["state"] in ("drifted", "ahead_of_code"):
            raise Conflict(f"cannot migrate while the state is '{st['state']}'", detail={"advice": st["advice"]})
        plan = self.plan("up", target)
        if not plan["steps"]:
            return {"ran": [], "message": "already up to date", "to_version": st["current_version"]}
        if require_rehearsal and self.db.dialect == "sqlite":
            rh = self.rehearse("up", target)
            if not rh["ok"]:
                raise Conflict("the rehearsal on a copy failed; the live database was not touched", detail={"rehearsal": {k: rh.get(k) for k in ("error", "integrity", "foreign_key_violations")}})
        return self._run(p, "upgrade", target, backup=not skip_backup, fn=lambda: self.runner.upgrade(target))

    def rollback(self, p: Principal, target: int, confirm: str, *, skip_backup: bool = False) -> dict:
        if p.role != "admin":
            raise Forbidden("only an administrator can roll the database back")
        plan = self.plan("down", target)
        if not plan["steps"]:
            return {"ran": [], "message": "nothing to roll back"}
        if plan["rows_lost"] and (confirm or "").strip() != CONFIRM_ROLLBACK:
            raise Conflict(f"this removes {plan['rows_lost']} row(s) in {len(plan['data_lost'])} table(s); repeat with confirm='{CONFIRM_ROLLBACK}' to proceed", detail={"data_lost": plan["data_lost"][:10]})
        if not plan["rows_lost"] and (confirm or "").strip() not in (CONFIRM_ROLLBACK, "ROLLBACK"):
            raise Conflict("repeat with confirm='ROLLBACK' to proceed")
        return self._run(p, "downgrade", target, backup=not skip_backup, fn=lambda: self.runner.downgrade(target))

    def history(self, limit: int = 30) -> list[dict]:
        self.ensure_schema()
        return self.db.query("SELECT id, action, from_version, to_version, status, seconds, backup_id, error, actor, started_at FROM ops_migration_runs ORDER BY started_at DESC LIMIT ?", [max(1, min(limit, 200))])

    # ------------------------------------------------------------------ portability
    def portability(self) -> dict:
        findings: dict[str, list[int]] = {}
        for m in self.runner.migrations:
            for st in m.up + m.down:
                for rx, label in SQLITE_ONLY:
                    if rx.search(st):
                        findings.setdefault(label, [])
                        if m.version not in findings[label]:
                            findings[label].append(m.version)
        return {"constructs": [{"construct": k, "migrations": v} for k, v in sorted(findings.items())], "migrations_checked": len(self.runner.migrations),
                "note": "The database layer translates the common cases (AUTOINCREMENT, INSERT OR IGNORE) when it connects to PostgreSQL; the listed constructs are where to look first when verifying on a real PostgreSQL server."}
