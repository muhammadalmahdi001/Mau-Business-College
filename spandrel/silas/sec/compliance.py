"""SEC025 Regulatory Compliance Reporting, SEC027 Backup Security.

The compliance report maps the Kenya Data Protection Act, 2019 duties that apply to an institution using AI onto *evidence the platform already holds*: consent purposes and coverage, the erasure
queue, retention policies, the AI register and DPIAs, breach-notification deadlines, provider data handling, encryption, audit integrity, access reviews and isolation tests.  Each control is
``pass``, ``partial``, ``fail`` or ``manual`` (a duty only a person can confirm, such as registration with the Office of the Data Protection Commissioner).  The score is the share of automatic
controls that pass, with partial counting half.  It is a self-assessment that supports a lawyer or data protection officer; it is not legal advice or a certificate.

Backup security keeps database backups encrypted at rest with the key ring, checksummed, verified by an actual decrypt-and-open, restricted to administrators, and pruned by policy.
"""
from __future__ import annotations

import io
import json
import os
import sqlite3
import stat
import tempfile
import time

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id, sha256_hex
from ..errors import Conflict, NotFound, ValidationError

CHUNK = 1024 * 1024
MAGIC = b"SILASBAK1\n"


class ComplianceReporter:
    FRAMEWORKS = ("kenya_dpa_2019",)

    def __init__(self, app, sec):
        self.app, self.db, self.sec = app, app.db, sec

    def _controls(self, t: str) -> list[dict]:
        s, cfg = self.sec, lambda k, d=None: self.app.config.get(k, t, d)
        out: list[dict] = []

        def add(cid, ref, title, status, evidence, action=""):
            out.append({"id": cid, "reference": ref, "title": title, "status": status, "evidence": evidence, "action": action if status in ("fail", "partial") else ""})
        purposes = s.consent.purposes(t)
        add("C01", "s.25, s.30", "Lawful basis and consent purposes are defined", "pass" if len(purposes) >= 2 else "fail", {"purposes": len(purposes)}, "Define a purpose and lawful basis for each use of personal data")
        cov = s.consent.coverage(t)["purposes"]
        add("C02", "s.32", "Consent is recorded where consent is the basis", "pass" if any(c["granted"] for c in cov) else "partial", {"coverage": cov}, "Ask people to confirm their choices")
        dels = s.deletions.overdue(t)
        add("C03", "s.40", "Erasure requests are handled within the due date", "pass" if not dels else "fail", {"overdue": len(dels)}, "Decide and execute the overdue erasure requests")
        add("C04", "s.26", "People can see and take a copy of their data", "pass" if len(self.app.privacy.providers) >= 3 else "partial", {"data_areas": sorted(self.app.privacy.providers)}, "Register every module that stores personal data with the privacy hub")
        pols = s.retention.policies(t)
        add("C05", "s.39", "Retention periods are set and enforced", "pass" if pols and all(p["enabled"] for p in pols) else "partial" if pols else "fail", {"policies": len(pols), "enabled": sum(p["enabled"] for p in pols)}, "Create and enable retention policies for stored questions, prompts and notifications")
        gov = s.governance.summary(t)
        add("C06", "s.31", "AI systems are registered and high-risk systems have an impact assessment", "pass" if gov["systems"] and not gov["dpia_missing"] else "partial" if gov["systems"] else "fail", {"systems": gov["systems"], "dpia_missing": gov["dpia_missing"]}, "Register every AI system and complete the DPIA for high-risk ones")
        add("C07", "s.43", "Breaches are notified within 72 hours", "pass" if not s.incidents.notify_overdue(t, 0) else "fail", {"overdue_notifications": len(s.incidents.notify_overdue(t, 0))}, "Record the notification decision for each open breach")
        pa = s.providers.audit(t)
        add("C08", "s.48-s.50", "Data sent to AI providers, and across borders, is controlled", "pass" if pa["ok"] else "fail", {"findings": [f for f in pa["findings"] if f["severity"] != "info"][:8]}, "Resolve the provider findings")
        ka = s.keyring.provider_key_audit()
        add("C09", "s.41", "Credentials and API keys are encrypted at rest", "pass" if ka["ok"] else "fail", ka, "Re-save the provider keys that cannot be decrypted")
        chain = self.app.audit.verify_chain()
        add("C10", "s.41", "Access to personal data is logged and the log is tamper-evident", "pass" if chain["ok"] else "fail", chain, "Investigate the broken audit chain as an incident")
        rv = s.rbac.review(t)
        add("C11", "s.41", "Access is limited by role and reviewed", "pass" if not rv["sod_conflicts"] and not rv["idle_admins"] else "partial", {"sod_conflicts": len(rv["sod_conflicts"]), "idle_admins": len(rv["idle_admins"])}, "Resolve separation-of-duties conflicts and idle administrators")
        run = self.db.one("SELECT passed, failed, ran_at FROM sec_test_runs WHERE tenant_id=? AND suite='tenant-isolation' ORDER BY ran_at DESC LIMIT 1", [t])
        add("C12", "s.41", "Tenant isolation is tested", "pass" if run and not run["failed"] and now() - run["ran_at"] < 90 * 86400 else "partial" if run else "fail", {"last_run": run}, "Run the tenant isolation test")
        dv = s.vault.due(t)
        add("C13", "s.41", "Secrets are rotated on schedule", "pass" if not dv["rotation_due"] and not dv["expired"] else "fail", dv, "Rotate the secrets listed")
        al = self.db.scalar("SELECT COUNT(*) FROM sec_alerts WHERE tenant_id=? AND status='open' AND severity IN ('high','critical')", [t], default=0)
        add("C14", "s.41", "Security alerts are handled", "pass" if not al else "fail", {"open_high_alerts": al}, "Acknowledge or resolve open alerts")
        bk = s.backups.list(limit=5)
        add("C15", "s.41", "Backups are encrypted and verified", "pass" if bk and bk[0]["encrypted"] and bk[0]["verified_at"] else "partial" if bk else "fail", {"latest": bk[0] if bk else None}, "Create an encrypted backup and verify it")
        add("C16", "s.24", "A data protection officer is designated", "pass" if cfg("sec.dpo_contact") else "manual", {"configured": bool(cfg("sec.dpo_contact"))}, "Set config sec.dpo_contact")
        add("C17", "s.18", "The institution is registered with the Data Protection Commissioner", "pass" if cfg("sec.odpc_registration") else "manual", {"configured": bool(cfg("sec.odpc_registration"))}, "Set config sec.odpc_registration")
        pend = len([1 for p in s.policies.list(t) if p["current_version"]])
        add("C18", "s.29", "People are told how AI uses their data", "pass" if pend else "fail", {"published_policies": pend}, "Publish an AI usage policy")
        return out

    def report(self, p: Principal, framework: str = "kenya_dpa_2019", *, persist: bool = True) -> dict:
        if framework not in self.FRAMEWORKS:
            raise ValidationError(f"framework must be one of {list(self.FRAMEWORKS)}")
        controls = self._controls(p.tenant_id)
        auto = [c for c in controls if c["status"] != "manual"]
        score = round(100 * (sum(c["status"] == "pass" for c in auto) + 0.5 * sum(c["status"] == "partial" for c in auto)) / max(1, len(auto)), 1)
        rep = {"framework": framework, "generated_at": now(), "score": score, "controls": controls, "summary": {s: sum(c["status"] == s for c in controls) for s in ("pass", "partial", "fail", "manual")},
               "disclaimer": "Self-assessment built from platform evidence. It supports, and does not replace, review by the data protection officer or a lawyer."}
        if persist:
            rid = new_id("cmp")
            self.db.insert("sec_compliance_reports", {"id": rid, "tenant_id": p.tenant_id, "framework": framework, "score": score, "content": jdumps(rep), "created_by": p.user_id, "created_at": now()})
            rep["id"] = rid
            self.app.audit.record("sec.compliance.report", actor=p.user_id, tenant_id=p.tenant_id, detail={"score": score})
        return rep

    def history(self, tenant_id: str, limit: int = 20) -> list[dict]:
        return self.db.query("SELECT id, framework, score, created_by, created_at FROM sec_compliance_reports WHERE tenant_id=? ORDER BY created_at DESC LIMIT ?", [tenant_id, limit])

    def get(self, tenant_id: str, rid: str) -> dict:
        r = self.db.one("SELECT * FROM sec_compliance_reports WHERE id=? AND tenant_id=?", [rid, tenant_id])
        if not r:
            raise NotFound("report not found")
        return jloads(r["content"], {})

    @staticmethod
    def markdown(rep: dict) -> str:
        icon = {"pass": "PASS", "partial": "PARTIAL", "fail": "FAIL", "manual": "CONFIRM"}
        lines = [f"# Compliance self-assessment: {rep['framework']}", "", f"Score: **{rep['score']}%**  -  " + ", ".join(f"{k}: {v}" for k, v in rep["summary"].items()), ""]
        for c in rep["controls"]:
            lines += [f"## {c['id']} {c['title']} ({c['reference']}) - {icon[c['status']]}", ""] + ([f"Action: {c['action']}", ""] if c["action"] else [])
        return "\n".join(lines + ["", f"_{rep['disclaimer']}_"])

    def trend(self, tenant_id: str) -> dict:
        h = self.history(tenant_id, 12)
        return {"points": [{"at": x["created_at"], "score": x["score"]} for x in reversed(h)], "direction": "up" if len(h) > 1 and h[0]["score"] > h[-1]["score"] else "down" if len(h) > 1 and h[0]["score"] < h[-1]["score"] else "flat"}


class BackupSecurity:
    def __init__(self, app, ring):
        self.app, self.db, self.ring = app, app.db, ring

    @property
    def dir(self) -> str:
        d = os.path.join(self.app.settings.backup_dir, "secure")
        os.makedirs(d, mode=0o700, exist_ok=True)
        return d

    def create(self, p: Principal | None, *, note: str = "") -> dict:
        kid = self.ring.active_id()
        fd, tmp = tempfile.mkstemp(prefix="silas-plain-", suffix=".db", dir=self.dir)
        os.close(fd)
        try:
            size = self.db.backup_to(tmp)
            plain_sha = self._sha_file(tmp)
            bid = new_id("bkp")
            path = os.path.join(self.dir, f"{time.strftime('%Y%m%d-%H%M%S')}-{bid}.silasbak")
            from cryptography.fernet import Fernet
            f = Fernet(self._key_bytes(kid))
            chunks = 0
            with open(tmp, "rb") as src, open(path, "wb") as out:
                header = {"v": 1, "key_id": kid, "created": now(), "plain_sha256": plain_sha, "plain_size": size, "note": note[:100]}
                out.write(MAGIC + (json.dumps(header) + "\n").encode())
                while True:
                    block = src.read(CHUNK)
                    if not block:
                        break
                    tok = f.encrypt(block)
                    out.write(len(tok).to_bytes(4, "big") + tok)
                    chunks += 1
            os.chmod(path, 0o600)
        finally:
            self._shred(tmp)
        sha = self._sha_file(path)
        self.db.insert("sec_backups", {"id": bid, "tenant_id": p.tenant_id if p else None, "path": path, "kind": "database", "size": os.path.getsize(path), "sha256": sha, "encrypted": 1, "key_id": kid,
                                       "manifest": jdumps({"chunks": chunks, "plain_sha256": plain_sha, "plain_size": size, "tables": len(self.db.tables())}), "created_by": p.user_id if p else "system", "created_at": now()})
        self.app.audit.record("sec.backup.create", actor=p.user_id if p else None, tenant_id=p.tenant_id if p else None, target=bid, detail={"bytes": os.path.getsize(path)})
        return self.describe(bid)

    def _key_bytes(self, kid: str) -> bytes:
        row = self.db.one("SELECT key_ct FROM sec_keyring WHERE id=?", [kid])
        return self.app.secret_box.decrypt(row["key_ct"]).encode()

    @staticmethod
    def _sha_file(path: str) -> str:
        import hashlib
        h = hashlib.sha256()
        with open(path, "rb") as f:
            for b in iter(lambda: f.read(CHUNK), b""):
                h.update(b)
        return h.hexdigest()

    @staticmethod
    def _shred(path: str) -> None:
        try:
            n = os.path.getsize(path)
            with open(path, "r+b") as f:
                f.write(b"\0" * n)
                f.flush()
                os.fsync(f.fileno())
        except OSError:
            pass
        try:
            os.remove(path)
        except OSError:
            pass

    def describe(self, bid: str) -> dict:
        r = self.db.one("SELECT * FROM sec_backups WHERE id=?", [bid])
        if not r:
            raise NotFound("backup not found")
        return {**r, "manifest": jloads(r["manifest"], {}), "encrypted": bool(r["encrypted"]), "exists": os.path.exists(r["path"]), "path": os.path.basename(r["path"])}

    def list(self, limit: int = 50) -> list[dict]:
        return [self.describe(r["id"]) for r in self.db.query("SELECT id FROM sec_backups ORDER BY created_at DESC LIMIT ?", [limit])]

    def _decrypt_to(self, r: dict, dest: str) -> str:
        from cryptography.fernet import Fernet, InvalidToken
        with open(r["path"], "rb") as f:
            if f.readline() != MAGIC:
                raise ValidationError("not a SILAS secure backup")
            header = json.loads(f.readline())
            fer = Fernet(self._key_bytes(header["key_id"]))
            with open(dest, "wb") as out:
                while True:
                    n = f.read(4)
                    if not n:
                        break
                    try:
                        out.write(fer.decrypt(f.read(int.from_bytes(n, "big"))))
                    except InvalidToken as exc:
                        raise ValidationError("backup is damaged or the key is wrong") from exc
        return header["plain_sha256"]

    def verify(self, p: Principal, bid: str) -> dict:
        r = self.db.one("SELECT * FROM sec_backups WHERE id=?", [bid])
        if not r:
            raise NotFound("backup not found")
        if not os.path.exists(r["path"]):
            self.db.update("sec_backups", {"status": "missing"}, "id=?", [bid])
            return {"id": bid, "ok": False, "problem": "file is missing"}
        if self._sha_file(r["path"]) != r["sha256"]:
            self.db.update("sec_backups", {"status": "corrupt"}, "id=?", [bid])
            return {"id": bid, "ok": False, "problem": "checksum differs from the recorded value"}
        fd, tmp = tempfile.mkstemp(prefix="silas-verify-", suffix=".db", dir=self.dir)
        os.close(fd)
        try:
            expect = self._decrypt_to(r, tmp)
            if self._sha_file(tmp) != expect:
                raise ValidationError("decrypted content does not match its recorded checksum")
            con = sqlite3.connect(tmp)
            try:
                integrity = con.execute("PRAGMA integrity_check").fetchone()[0]
                tables = con.execute("SELECT COUNT(*) FROM sqlite_master WHERE type='table'").fetchone()[0]
            finally:
                con.close()
        except ValidationError as exc:
            self.db.update("sec_backups", {"status": "corrupt"}, "id=?", [bid])
            return {"id": bid, "ok": False, "problem": exc.message}
        finally:
            self._shred(tmp)
        ok = integrity == "ok" and tables >= 1
        self.db.update("sec_backups", {"verified_at": now() if ok else None, "status": "verified" if ok else "corrupt"}, "id=?", [bid])
        self.app.audit.record("sec.backup.verify", actor=p.user_id, tenant_id=p.tenant_id, target=bid, outcome="ok" if ok else "failed")
        return {"id": bid, "ok": ok, "integrity": integrity, "tables": tables}

    def download(self, p: Principal, bid: str) -> tuple[bytes, str]:
        p.require("sec.admin")
        r = self.db.one("SELECT * FROM sec_backups WHERE id=?", [bid])
        if not r or not os.path.exists(r["path"]):
            raise NotFound("backup not found")
        self.app.audit.record("sec.backup.download", actor=p.user_id, tenant_id=p.tenant_id, target=bid)
        with open(r["path"], "rb") as f:
            return f.read(), os.path.basename(r["path"])

    def prune(self, p: Principal, keep_last: int = 7, keep_days: int = 30) -> dict:
        rows = self.db.query("SELECT id, path, created_at FROM sec_backups ORDER BY created_at DESC")
        drop = [r for i, r in enumerate(rows) if i >= keep_last and r["created_at"] < now() - keep_days * 86400]
        for r in drop:
            self._shred(r["path"])
            self.db.execute("DELETE FROM sec_backups WHERE id=?", [r["id"]])
        self.app.audit.record("sec.backup.prune", actor=p.user_id, tenant_id=p.tenant_id, detail={"removed": len(drop)})
        return {"removed": len(drop), "kept": len(rows) - len(drop)}

    def audit_directory(self, *, fix_permissions: bool = False) -> dict:
        """Looks at the backup folders for files that are not encrypted, not registered, or readable by other users."""
        known = {r["path"] for r in self.db.query("SELECT path FROM sec_backups")}
        findings = []
        base = self.app.settings.backup_dir
        for root, _, files in os.walk(base):
            for fn in files:
                path = os.path.join(root, fn)
                mode = os.stat(path).st_mode
                if path in known:
                    if mode & (stat.S_IRWXG | stat.S_IRWXO):
                        findings.append({"file": path, "issue": "readable by group or others", "fixed": self._chmod(path, fix_permissions)})
                    continue
                with open(path, "rb") as f:
                    head = f.read(16)
                kind = "plain SQLite database" if head.startswith(b"SQLite format 3") else "archive" if head[:2] == b"PK" else "unregistered file"
                findings.append({"file": path, "issue": f"{kind} in the backup folder (not an encrypted SILAS backup)", "severity": "high" if kind == "plain SQLite database" else "medium"})
                if mode & (stat.S_IRWXG | stat.S_IRWXO):
                    findings.append({"file": path, "issue": "readable by group or others", "fixed": self._chmod(path, fix_permissions)})
        return {"folder": base, "findings": findings, "ok": not findings}

    @staticmethod
    def _chmod(path: str, do: bool) -> bool:
        if do:
            os.chmod(path, 0o600)
        return do
