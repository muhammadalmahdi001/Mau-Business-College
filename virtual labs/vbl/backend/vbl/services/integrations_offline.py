"""Batch 30: four integrations that need no outside system to run. Each is a clean seam: where a real system exists, a connector can sit in front of it.

IN002 SisService      student information system: a CSV roster (admission no., name, email, programme, cohort, status) is validated, then applied
                      all-or-nothing; rows are linked to Lab students by e-mail (never creating accounts); reconciliation report; results CSV back out.
IN006 StorageService  files behind a pluggable backend (in-memory for tests, a sandboxed local directory for real use; `VBL_STORAGE_DIR`). Every upload goes
                      through the SXSEC011/012 checks, keys are generated (no client-chosen paths), content is checksummed on write and on read, per-institution quota.
IN007/IN008 LearningLinksService  video lessons and live sessions as vetted https links (YouTube, Vimeo, Meet, Zoom, Teams, Jitsi) with watch progress;
                      a digital library catalogue (ISBN-checked, searchable, per-unit reading lists, student shelf).
None of these fetches anything from the internet: links are stored and shown, never opened by the server."""

import csv, hashlib, io, os, re, uuid
from urllib.parse import parse_qs, urlparse
from .. import crypto
from ..audit import record
from ..db import dumps, loads, new_id, now
from ..errors import Conflict, Forbidden, IntegrityError, NotFound, ValidationFailed
from ..security import require, require_institution
from .email_outbox import ADDRESS

CT = {
    "pdf": "application/pdf",
    "png": "image/png",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "csv": "text/csv",
    "txt": "text/plain",
    "md": "text/plain",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}
DEFAULT_QUOTA = 200 * 1024 * 1024


def _safe(v):
    v = "" if v is None else str(v)
    return "'" + v if v[:1] in ("=", "+", "-", "@", "\t", "\r") else v


def _text(v, label, n, required=True):
    if v is None or (isinstance(v, str) and not v.strip()):
        if required:
            raise ValidationFailed(f"{label} is required")
        return None
    if not isinstance(v, str) or len(v) > n or re.search(r"[\x00-\x1f\x7f]", v):
        raise ValidationFailed(
            f"{label}: plain text, at most {n} characters, no control characters"
        )
    return v.strip()


def _https(url, label="url"):
    """https only, a real host name (no IP literal, no localhost), no credentials, no odd port. Returns (normalised url, host)."""
    if not isinstance(url, str) or len(url) > 500 or re.search(r"[\s\x00-\x1f]", url):
        raise ValidationFailed(
            f"{label} must be an https link (at most 500 characters, no spaces)"
        )
    u = urlparse(url)
    host = (u.hostname or "").lower()
    if (
        u.scheme != "https"
        or not host
        or u.username
        or u.password
        or u.port not in (None, 443)
    ):
        raise ValidationFailed(
            f"{label} must be a plain https link without credentials or a custom port"
        )
    if (
        host == "localhost"
        or re.match(r"^[\d.]+$", host)
        or ":" in host
        or "." not in host
        or not re.match(r"^[a-z0-9.\-]+$", host)
    ):
        raise ValidationFailed(f"{label} must point to a public host name")
    return u.geturl(), host


# ===================================================== IN002 student information system =====================================================
SIS_STATUS = ("ACTIVE", "WITHDRAWN", "GRADUATED", "DEFERRED")
ADM = re.compile(r"^[A-Za-z0-9/_.\-]{2,30}$")
SIS_MAX_ROWS = 5000


class SisService:
    def __init__(self, db, competency=None):
        self.db, self.competency = db, competency

    def _admin(self, actor):
        if actor is None or actor.kind != "human":
            raise Forbidden("the roster is managed by signed-in administrators")
        require(actor, "user.manage")
        return require_institution(actor)

    def _staff(self, actor):
        require(actor, "cohort.manage")
        return require_institution(actor)

    def validate(self, actor, csv_text):
        inst = self._admin(actor)
        if (
            not isinstance(csv_text, str)
            or not csv_text.strip()
            or len(csv_text) > 2_000_000
        ):
            raise ValidationFailed("csv text required (at most 2 MB)")
        rdr = csv.DictReader(io.StringIO(csv_text.lstrip("﻿")))
        cols = {h.strip().lower(): h for h in (rdr.fieldnames or []) if h}
        missing = [c for c in ("admission_no", "name", "email") if c not in cols]
        if missing:
            raise ValidationFailed(
                "required column(s) not found: " + ", ".join(missing)
            )
        cur = {
            r["admission_no"]: r
            for r in self.db.all(
                "SELECT * FROM sis_records WHERE institution_id=?", (inst,)
            )
        }
        rows, errors, seen, seen_mail = [], [], set(), set()
        adds = changes = same = 0
        for i, raw in enumerate(rdr, start=2):
            if i - 1 > SIS_MAX_ROWS:
                raise ValidationFailed(f"at most {SIS_MAX_ROWS} rows per file")
            g = lambda k: (raw.get(cols[k]) or "").strip() if k in cols else ""
            bad = []
            row = {
                "admission_no": g("admission_no"),
                "name": g("name"),
                "email": g("email").lower(),
                "programme_code": g("programme_code") or None,
                "cohort": g("cohort") or None,
                "status": (g("status") or "ACTIVE").upper(),
            }
            if not ADM.match(row["admission_no"]):
                bad.append("admission_no must be 2-30 letters, digits or / _ . -")
            if (
                not row["name"]
                or len(row["name"]) > 120
                or re.search(r"[\x00-\x1f]", row["name"])
            ):
                bad.append("name required (at most 120 characters)")
            if not ADDRESS.match(row["email"]) or len(row["email"]) > 254:
                bad.append("email is not a valid address")
            if row["status"] not in SIS_STATUS:
                bad.append("status must be one of " + ", ".join(SIS_STATUS))
            for k, n in (("programme_code", 40), ("cohort", 60)):
                if row[k] and (len(row[k]) > n or re.search(r"[\x00-\x1f]", row[k])):
                    bad.append(f"{k} too long or has control characters")
            if row["admission_no"] in seen:
                bad.append("duplicate admission_no in the file")
            if row["email"] in seen_mail:
                bad.append("duplicate email in the file")
            seen.add(row["admission_no"])
            seen_mail.add(row["email"])
            if bad:
                errors.append({"line": i, "problems": bad})
                continue
            old = cur.get(row["admission_no"])
            if not old:
                adds += 1
            elif any(
                old[k] != row[k]
                for k in ("name", "email", "programme_code", "cohort", "status")
            ):
                changes += 1
            else:
                same += 1
            rows.append(row)
        absent = len([a for a in cur if a not in seen])
        with self.db.tx():
            sid = self.db.insert(
                "sis_syncs",
                institution_id=inst,
                status="VALIDATED",
                total=len(rows) + len(errors),
                adds=adds,
                changes=changes,
                unchanged=same,
                errors=dumps(errors[:200]),
                rows=dumps(rows),
                source_hash=hashlib.sha256(csv_text.encode()).hexdigest(),
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "sis.validate",
                "sis_sync",
                sid,
                {
                    "rows": len(rows),
                    "errors": len(errors),
                    "adds": adds,
                    "changes": changes,
                },
            )
        return {
            "sync_id": sid,
            "valid": len(rows),
            "error_count": len(errors),
            "errors": errors[:50],
            "would_add": adds,
            "would_change": changes,
            "unchanged": same,
            "absent_from_file": absent,
        }

    def apply(self, actor, sync_id):
        inst = self._admin(actor)
        j = self.db.one(
            "SELECT * FROM sis_syncs WHERE id=? AND institution_id=?", (sync_id, inst)
        )
        if not j:
            raise NotFound("sync")
        if j["status"] != "VALIDATED":
            raise Conflict("this sync was already applied")
        if loads(j["errors"]):
            raise ValidationFailed("the file has errors; fix it and validate again")
        rows, linked = loads(j["rows"]), 0
        with self.db.tx():
            for r in rows:
                old = self.db.one(
                    "SELECT user_id FROM sis_records WHERE institution_id=? AND admission_no=?",
                    (inst, r["admission_no"]),
                )
                clash = self.db.one(
                    "SELECT admission_no FROM sis_records WHERE institution_id=? AND email=? AND admission_no<>?",
                    (inst, r["email"], r["admission_no"]),
                )
                if clash:
                    raise Conflict(
                        f"email of {r['admission_no']} is already used by {clash['admission_no']}"
                    )
                self.db.run(
                    "INSERT INTO sis_records(institution_id,admission_no,name,email,programme_code,cohort,status,user_id,updated_at) VALUES (?,?,?,?,?,?,?,?,?) "
                    "ON CONFLICT(institution_id,admission_no) DO UPDATE SET name=excluded.name,email=excluded.email,programme_code=excluded.programme_code,cohort=excluded.cohort,"
                    "status=excluded.status,updated_at=excluded.updated_at",
                    (
                        inst,
                        r["admission_no"],
                        r["name"],
                        r["email"],
                        r["programme_code"],
                        r["cohort"],
                        r["status"],
                        None,
                        now(),
                    ),
                )
                if not (old and old["user_id"]):
                    u = self.db.one(
                        "SELECT id FROM users WHERE institution_id=? AND lower(email)=? AND role='student'",
                        (inst, r["email"]),
                    )
                    if u and not self.db.one(
                        "SELECT 1 x FROM sis_records WHERE institution_id=? AND user_id=?",
                        (inst, u["id"]),
                    ):
                        self.db.run(
                            "UPDATE sis_records SET user_id=? WHERE institution_id=? AND admission_no=?",
                            (u["id"], inst, r["admission_no"]),
                        )
                        linked += 1
            self.db.run(
                "UPDATE sis_syncs SET status='APPLIED', applied_at=? WHERE id=?",
                (now(), sync_id),
            )
            record(
                self.db,
                actor,
                "sis.apply",
                "sis_sync",
                sync_id,
                {
                    "rows": len(rows),
                    "linked": linked,
                    "adds": j["adds"],
                    "changes": j["changes"],
                },
            )
        return {
            "sync_id": sync_id,
            "applied": len(rows),
            "added": j["adds"],
            "changed": j["changes"],
            "newly_linked": linked,
        }

    def link(self, actor, admission_no, user_id):
        inst = self._admin(actor)
        r = self.db.one(
            "SELECT * FROM sis_records WHERE institution_id=? AND admission_no=?",
            (inst, admission_no),
        )
        if not r:
            raise NotFound("roster entry")
        if not self.db.one(
            "SELECT 1 x FROM users WHERE id=? AND institution_id=? AND role='student'",
            (user_id, inst),
        ):
            raise NotFound("student")
        if self.db.one(
            "SELECT 1 x FROM sis_records WHERE institution_id=? AND user_id=? AND admission_no<>?",
            (inst, user_id, admission_no),
        ):
            raise Conflict("that student is already linked to another roster entry")
        with self.db.tx():
            self.db.run(
                "UPDATE sis_records SET user_id=? WHERE institution_id=? AND admission_no=?",
                (user_id, inst, admission_no),
            )
            record(
                self.db,
                actor,
                "sis.link",
                "sis_record",
                admission_no,
                {"user_id": user_id},
            )
        return {"admission_no": admission_no, "user_id": user_id}

    def list_records(self, actor, status=None, linked=None):
        inst = self._staff(actor)
        if status is not None and status not in SIS_STATUS:
            raise ValidationFailed("status must be one of " + ", ".join(SIS_STATUS))
        q, a = (
            "SELECT admission_no,name,email,programme_code,cohort,status,user_id,updated_at FROM sis_records WHERE institution_id=?",
            [inst],
        )
        if status:
            q, a = q + " AND status=?", a + [status]
        if linked is not None:
            q += " AND user_id IS NOT NULL" if linked else " AND user_id IS NULL"
        return self.db.all(q + " ORDER BY admission_no", tuple(a))

    def reconcile(self, actor):
        inst = self._staff(actor)
        unlinked = self.db.all(
            "SELECT admission_no,name,email,status FROM sis_records WHERE institution_id=? AND user_id IS NULL AND status='ACTIVE' ORDER BY admission_no",
            (inst,),
        )
        no_sis = self.db.all(
            "SELECT id,name,email FROM users WHERE institution_id=? AND role='student' AND active=1 AND id NOT IN (SELECT user_id FROM sis_records WHERE institution_id=? AND user_id IS NOT NULL) ORDER BY email",
            (inst, inst),
        )
        still_active = self.db.all(
            "SELECT s.admission_no,s.status,u.id user_id,u.email FROM sis_records s JOIN users u ON u.id=s.user_id WHERE s.institution_id=? AND s.status IN ('WITHDRAWN','GRADUATED') AND u.active=1 ORDER BY s.admission_no",
            (inst,),
        )
        return {
            "sis_active_without_lab_account": unlinked,
            "lab_students_missing_from_sis": no_sis,
            "left_but_account_active": still_active,
            "clean": not (unlinked or no_sis or still_active),
        }

    def export_results(self, actor):
        """Competency status per linked student (ACTIVE and GRADUATED) as CSV for the student information system."""
        inst = self._staff(actor)
        require(actor, "assessment.read_all")
        comps = self.db.all(
            "SELECT c.id,c.code FROM competencies c WHERE c.institution_id=? ORDER BY c.code",
            (inst,),
        )
        buf = io.StringIO()
        w = csv.writer(buf, lineterminator="\n")
        w.writerow(
            ["admission_no", "name", "programme_code", "competency_code", "status"]
        )
        n = 0
        for s in self.db.all(
            "SELECT * FROM sis_records WHERE institution_id=? AND user_id IS NOT NULL AND status IN ('ACTIVE','GRADUATED') ORDER BY admission_no",
            (inst,),
        ):
            for c in comps:
                w.writerow(
                    [
                        s["admission_no"],
                        _safe(s["name"]),
                        _safe(s["programme_code"]),
                        c["code"],
                        self.competency._status(s["user_id"], c["id"]),
                    ]
                )
                n += 1
        record(self.db, actor, "sis.export_results", "institution", inst, {"rows": n})
        return buf.getvalue()


# ===================================================== IN006 storage =====================================================
class MemoryBackend:
    """For tests and for development. Nothing survives a restart."""

    def __init__(self):
        self.d = {}

    def put(self, key, data):
        self.d[key] = bytes(data)

    def get(self, key):
        return self.d[key]

    def delete(self, key):
        self.d.pop(key, None)

    def exists(self, key):
        return key in self.d


class LocalDirBackend:
    """Files in a directory. Keys are `<32 hex>/<32 hex>` made by the Lab; anything else is refused, and the resolved path must stay inside the root."""

    KEY = re.compile(r"^[0-9a-f]{32}/[0-9a-f]{32}$")

    def __init__(self, root):
        self.root = os.path.realpath(root)
        os.makedirs(self.root, exist_ok=True)

    def _path(self, key):
        if not self.KEY.match(key):
            raise ValueError("bad storage key")
        p = os.path.realpath(os.path.join(self.root, key))
        if not p.startswith(self.root + os.sep):
            raise ValueError("bad storage key")
        return p

    def put(self, key, data):
        p = self._path(key)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        tmp = p + ".tmp"
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        os.replace(tmp, p)

    def get(self, key):
        with open(self._path(key), "rb") as f:
            return f.read()

    def delete(self, key):
        try:
            os.remove(self._path(key))
        except FileNotFoundError:
            pass

    def exists(self, key):
        return os.path.exists(self._path(key))


class EncryptedBackend:
    """Batch 50 (IN006): wraps any backend so the bytes at rest are Fernet-sealed with the same keys as the field secrets (VBL_DATA_KEY, with rotation).
    The checksum the Lab keeps is of the plain content, so a download is still verified after decryption. Files written before the wrapper stay readable."""

    def __init__(self, inner):
        self.inner = inner

    def put(self, key, data):
        self.inner.put(key, crypto.seal_bytes(data))

    def get(self, key):
        return crypto.unseal_bytes(self.inner.get(key))

    def delete(self, key):
        self.inner.delete(key)

    def exists(self, key):
        return self.inner.exists(key)


def _encrypt_wanted():
    """On when VBL_STORAGE_ENCRYPT=1, or when a real key is configured (VBL_DATA_KEY) unless VBL_STORAGE_ENCRYPT=0. A key derived from VBL_SECRET (development) does not switch it on by itself."""
    flag = os.environ.get("VBL_STORAGE_ENCRYPT")
    if flag == "0" or crypto.plaintext_mode():
        return False
    return flag == "1" or bool(os.environ.get("VBL_DATA_KEY", "").strip())


class StorageService:
    def __init__(self, v):
        self.v, self.db = v, v.db
        self.backends = {"memory": MemoryBackend()}
        self.default = "memory"
        if os.environ.get("VBL_STORAGE_DIR"):
            self.register_backend(
                "local", LocalDirBackend(os.environ["VBL_STORAGE_DIR"]), default=True
            )
        from .s3 import S3Backend

        s3 = S3Backend.from_env(
            self.v.outbound
        )  # batch 52 (IN006): object storage when VBL_S3_* is set
        if s3:
            self.register_backend("s3", s3, default=True)
        if _encrypt_wanted():
            self.enable_encryption()

    def enable_encryption(self):
        """New files go to the sealed variant of the default backend (named '<backend>+enc'); older files keep their backend until `encrypt_existing` moves them."""
        base = self.default.split("+")[0]
        self.register_backend(
            base + "+enc", EncryptedBackend(self.backends[base]), default=True
        )

    @property
    def encrypted(self):
        return self.default.endswith("+enc")

    def encrypt_existing(self, actor):
        """Platform administrator: re-store every active plain file through the sealed backend (checksum verified first, old bytes deleted after the record is updated)."""
        if actor is None or actor.role != "platform_admin":
            raise Forbidden("only the platform administrator re-encrypts stored files")
        if not self.encrypted:
            raise Conflict(
                "stored-file encryption is not on: set VBL_DATA_KEY (or VBL_STORAGE_ENCRYPT=1) and restart"
            )
        target, moved, failed = self.default, 0, []
        for r in self.db.all(
            "SELECT * FROM stored_files WHERE status='ACTIVE' AND backend<>?", (target,)
        ):
            try:
                old = self.backends[r["backend"]]
                data = old.get(r["key"])
                if hashlib.sha256(data).hexdigest() != r["sha256"]:
                    failed.append(
                        {"id": r["id"], "problem": "checksum failed; left as it was"}
                    )
                    continue
                self.backends[target].put(r["key"], data)
                with self.db.tx():
                    self.db.run(
                        "UPDATE stored_files SET backend=? WHERE id=?",
                        (target, r["id"]),
                    )
                    record(
                        self.db,
                        actor,
                        "storage.encrypt_existing",
                        "file",
                        r["id"],
                        {"from": r["backend"]},
                    )
                if self.backends[target].inner is not old:
                    old.delete(r["key"])
                moved += 1
            except (KeyError, FileNotFoundError):
                failed.append(
                    {"id": r["id"], "problem": "bytes missing from their backend"}
                )
        return {"re_encrypted": moved, "failed": failed}

    def register_backend(self, name, backend, default=False):
        if not all(
            callable(getattr(backend, m, None))
            for m in ("put", "get", "delete", "exists")
        ):
            raise ValidationFailed("a backend needs put, get, delete and exists")
        self.backends[name] = backend
        if default:
            self.default = name

    def quota(self, inst):
        r = self.db.one(
            "SELECT quota_bytes FROM storage_quota WHERE institution_id=?", (inst,)
        )
        return r["quota_bytes"] if r else DEFAULT_QUOTA

    def _used(self, inst):
        return self.db.one(
            "SELECT COALESCE(SUM(size),0) n FROM stored_files WHERE institution_id=? AND status='ACTIVE'",
            (inst,),
        )["n"]

    def set_quota(self, actor, institution_id, quota_bytes):
        if actor is None or actor.role != "platform_admin":
            raise Forbidden("only the platform administrator sets storage quotas")
        if (
            not isinstance(quota_bytes, int)
            or isinstance(quota_bytes, bool)
            or not 1024 * 1024 <= quota_bytes <= 5 * 1024**3
        ):
            raise ValidationFailed("quota_bytes must be between 1 MB and 5 GB")
        if not self.db.one(
            "SELECT 1 x FROM institutions WHERE id=?", (institution_id,)
        ):
            raise NotFound("institution")
        with self.db.tx():
            self.db.run(
                "INSERT INTO storage_quota(institution_id,quota_bytes,updated_by,updated_at) VALUES (?,?,?,?) ON CONFLICT(institution_id) DO UPDATE SET quota_bytes=excluded.quota_bytes,updated_by=excluded.updated_by,updated_at=excluded.updated_at",
                (institution_id, quota_bytes, actor.user_id, now()),
            )
            record(
                self.db,
                actor,
                "storage.set_quota",
                "institution",
                institution_id,
                {"quota_bytes": quota_bytes},
                institution_id=institution_id,
            )
        return {"institution_id": institution_id, "quota_bytes": quota_bytes}

    def usage(self, actor):
        inst = require_institution(actor)
        require(actor, "user.manage")
        n = self.db.one(
            "SELECT COUNT(*) n FROM stored_files WHERE institution_id=? AND status='ACTIVE'",
            (inst,),
        )["n"]
        plain = self.db.one(
            "SELECT COUNT(*) n FROM stored_files WHERE institution_id=? AND status='ACTIVE' AND backend NOT LIKE '%+enc'",
            (inst,),
        )["n"]
        return {
            "files": n,
            "used_bytes": self._used(inst),
            "quota_bytes": self.quota(inst),
            "backend": self.default,
            "encrypted_at_rest": self.encrypted,
            "files_not_encrypted": plain,
        }

    @staticmethod
    def _prefix(inst):
        return (
            inst
            if re.match(r"^[0-9a-f]{32}$", inst)
            else uuid.uuid5(uuid.NAMESPACE_OID, inst).hex
        )

    def put(self, actor, name, data, company_id=None):
        inst = require_institution(actor)
        if actor.kind != "human":
            raise Forbidden("files are uploaded by people")
        if company_id is not None:
            self.v.company._company(actor, company_id, write=True)
        elif actor.role not in (
            "student",
            "institution_admin",
            "trainer",
            "assessor",
            "qa",
        ):
            raise Forbidden("this role cannot upload files")
        if not isinstance(data, (bytes, bytearray)):
            raise ValidationFailed("content must be bytes")
        chk = self.v.secctl.check_upload(actor, name, bytes(data))
        if chk["status"] != "CLEAN":
            raise ValidationFailed(f"upload refused: {chk['reason']}")
        if self._used(inst) + len(data) > self.quota(inst):
            raise Conflict("the institution's storage quota is full")
        ext = name.lower().rsplit(".", 1)[-1]
        shown = re.sub(r"[^A-Za-z0-9._ ()\-]", "_", name)[:120]
        fid, key = new_id(), f"{self._prefix(inst)}/{new_id()}"
        be = self.backends[self.default]
        be.put(key, bytes(data))
        try:
            with self.db.tx():
                self.db.insert(
                    "stored_files",
                    id=fid,
                    institution_id=inst,
                    owner_id=actor.user_id,
                    company_id=company_id,
                    name=shown,
                    content_type=CT[ext],
                    size=len(data),
                    sha256=hashlib.sha256(bytes(data)).hexdigest(),
                    backend=self.default,
                    key=key,
                    status="ACTIVE",
                    created_at=now(),
                )
                record(
                    self.db,
                    actor,
                    "storage.put",
                    "file",
                    fid,
                    {"size": len(data), "type": CT[ext], "company": company_id},
                )
        except Exception:
            be.delete(key)  # no orphan bytes if the record could not be written
            raise
        return self._view(self.db.one("SELECT * FROM stored_files WHERE id=?", (fid,)))

    @staticmethod
    def _view(r):
        return {
            k: r[k]
            for k in (
                "id",
                "name",
                "content_type",
                "size",
                "sha256",
                "company_id",
                "owner_id",
                "status",
                "created_at",
            )
        }

    def _file(self, actor, file_id):
        inst = require_institution(actor)
        r = self.db.one(
            "SELECT * FROM stored_files WHERE id=? AND institution_id=? AND status='ACTIVE'",
            (file_id, inst),
        )
        if not r:
            raise NotFound("file")
        if r["owner_id"] == actor.user_id or actor.can("evidence.read_all"):
            return r
        if r["company_id"]:
            self.v.company._company(
                actor, r["company_id"]
            )  # a team mate sees the company's files
            return r
        raise NotFound("file")

    def meta(self, actor, file_id):
        return self._view(self._file(actor, file_id))

    def get(self, actor, file_id):
        r = self._file(actor, file_id)
        try:
            data = self.backends[r["backend"]].get(r["key"])
        except (KeyError, FileNotFoundError):
            raise IntegrityError("the stored file is missing from its backend")
        if hashlib.sha256(data).hexdigest() != r["sha256"]:
            record(self.db, actor, "storage.checksum_failed", "file", file_id, {})
            raise IntegrityError(
                "the stored file failed its checksum and was not released"
            )
        record(self.db, actor, "storage.get", "file", file_id, {})
        return self._view(r), data

    def list(self, actor, company_id=None):
        inst = require_institution(actor)
        if company_id:
            self.v.company._company(actor, company_id)
            rows = self.db.all(
                "SELECT * FROM stored_files WHERE institution_id=? AND company_id=? AND status='ACTIVE' ORDER BY created_at DESC",
                (inst, company_id),
            )
        elif actor.can("evidence.read_all"):
            rows = self.db.all(
                "SELECT * FROM stored_files WHERE institution_id=? AND status='ACTIVE' ORDER BY created_at DESC LIMIT 1000",
                (inst,),
            )
        else:
            rows = self.db.all(
                "SELECT * FROM stored_files WHERE institution_id=? AND owner_id=? AND status='ACTIVE' ORDER BY created_at DESC",
                (inst, actor.user_id),
            )
        return [self._view(r) for r in rows]

    def delete(self, actor, file_id):
        r = self._file(actor, file_id)
        if r["owner_id"] != actor.user_id and not actor.can("company.manage"):
            raise Forbidden("only the owner or staff can delete a file")
        with self.db.tx():
            self.db.run(
                "UPDATE stored_files SET status='DELETED', deleted_at=? WHERE id=?",
                (now(), file_id),
            )
            record(self.db, actor, "storage.delete", "file", file_id, {})
        self.backends[r["backend"]].delete(r["key"])
        return {"id": file_id, "status": "DELETED"}


# ===================================================== IN007 video / IN008 library =====================================================
VIDEO_HOSTS = {
    "YOUTUBE": ("youtube.com", "youtu.be", "youtube-nocookie.com"),
    "VIMEO": ("vimeo.com",),
    "MEET": ("meet.google.com",),
    "ZOOM": ("zoom.us",),
    "TEAMS": ("teams.microsoft.com", "teams.live.com"),
    "JITSI": ("meet.jit.si",),
}
LIVE_PROVIDERS = ("MEET", "ZOOM", "TEAMS", "JITSI")
YT = re.compile(r"^[A-Za-z0-9_\-]{11}$")


def parse_video_url(url):
    """-> (provider, normalised url, embed url or None). Only the listed hosts are accepted; embed URLs are rebuilt from the id, never copied."""
    url, host = _https(url)
    prov = next(
        (
            p
            for p, hs in VIDEO_HOSTS.items()
            if any(host == h or host.endswith("." + h) for h in hs)
        ),
        None,
    )
    if not prov:
        raise ValidationFailed(
            "video links must be on YouTube, Vimeo, Google Meet, Zoom, Microsoft Teams or Jitsi"
        )
    u = urlparse(url)
    if prov == "YOUTUBE":
        vid = None
        if host.endswith("youtu.be"):
            vid = u.path.strip("/").split("/")[0]
        elif u.path == "/watch":
            vid = (parse_qs(u.query).get("v") or [None])[0]
        elif u.path.startswith(("/embed/", "/shorts/", "/live/")):
            vid = u.path.split("/")[2] if len(u.path.split("/")) > 2 else None
        if not vid or not YT.match(vid):
            raise ValidationFailed("that does not look like a YouTube video link")
        return (
            prov,
            f"https://www.youtube.com/watch?v={vid}",
            f"https://www.youtube-nocookie.com/embed/{vid}",
        )
    if prov == "VIMEO":
        m = re.match(r"^/(?:video/)?(\d{5,12})$", u.path)
        if not m:
            raise ValidationFailed("that does not look like a Vimeo video link")
        return (
            prov,
            f"https://vimeo.com/{m.group(1)}",
            f"https://player.vimeo.com/video/{m.group(1)}",
        )
    return prov, url, None


def isbn13(raw):
    """Normalise and check an ISBN-10 or ISBN-13; returns the ISBN-13 digits."""
    s = re.sub(r"[\s\-]", "", raw or "").upper()
    if re.match(r"^\d{9}[\dX]$", s):
        if sum((10 - i) * (10 if c == "X" else int(c)) for i, c in enumerate(s)) % 11:
            raise ValidationFailed("ISBN-10 check digit is wrong")
        s = "978" + s[:9]
        return s + str(
            (10 - sum(int(c) * (3 if i % 2 else 1) for i, c in enumerate(s)) % 10) % 10
        )
    if re.match(r"^97[89]\d{10}$", s):
        if sum(int(c) * (3 if i % 2 else 1) for i, c in enumerate(s)) % 10:
            raise ValidationFailed("ISBN-13 check digit is wrong")
        return s
    raise ValidationFailed("ISBN must be a valid ISBN-10 or ISBN-13")


LIB_KINDS = ("BOOK", "ARTICLE", "STANDARD", "REPORT", "LINK")


class LearningLinksService:
    def __init__(self, v):
        self.v, self.db = v, v.db

    def _staff(self, actor):
        if actor is None or actor.kind != "human":
            raise Forbidden("signed-in staff only")
        require(actor, "company.manage")
        return require_institution(actor)

    def _unit(self, inst, unit_id):
        if not self.db.one(
            "SELECT 1 x FROM units WHERE id=? AND institution_id=?", (unit_id, inst)
        ):
            raise NotFound("unit")

    # ---- IN007 --------------------------------------------------------------------------------------------------
    def add_video(
        self, actor, title, url, unit_id=None, duration_s=None, starts_at=None
    ):
        inst = self._staff(actor)
        title = _text(title, "title", 160)
        prov, norm, embed = parse_video_url(url)
        live = prov in LIVE_PROVIDERS
        if live and not (
            isinstance(starts_at, str)
            and re.match(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}", starts_at)
        ):
            raise ValidationFailed("a live session needs starts_at (YYYY-MM-DDTHH:MM)")
        if not live:
            if (
                not isinstance(duration_s, int)
                or isinstance(duration_s, bool)
                or not 1 <= duration_s <= 4 * 3600
            ):
                raise ValidationFailed("duration_s: 1 to 14400 seconds")
        else:
            duration_s = None
        if unit_id:
            self._unit(inst, unit_id)
        with self.db.tx():
            vid = self.db.insert(
                "video_resources",
                institution_id=inst,
                unit_id=unit_id,
                title=title,
                provider=prov,
                kind="LIVE" if live else "RECORDED",
                url=norm,
                embed_url=embed,
                duration_s=duration_s,
                starts_at=starts_at if live else None,
                status="PUBLISHED",
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "video.add",
                "video",
                vid,
                {"provider": prov, "unit": unit_id},
            )
        return self._video(
            self.db.one("SELECT * FROM video_resources WHERE id=?", (vid,))
        )

    @staticmethod
    def _video(r):
        return {
            k: r[k]
            for k in (
                "id",
                "title",
                "provider",
                "kind",
                "url",
                "embed_url",
                "unit_id",
                "duration_s",
                "starts_at",
                "status",
                "created_at",
            )
        }

    def list_videos(self, actor, unit_id=None):
        inst = require_institution(actor)
        staff = actor.can("company.manage")
        q, a = "SELECT * FROM video_resources WHERE institution_id=?", [inst]
        if unit_id:
            q, a = q + " AND unit_id=?", a + [unit_id]
        if not staff:
            q += " AND status='PUBLISHED'"
        return [
            self._video(r) for r in self.db.all(q + " ORDER BY created_at,id", tuple(a))
        ]

    def set_video_status(self, actor, video_id, status):
        inst = self._staff(actor)
        if status not in ("PUBLISHED", "HIDDEN"):
            raise ValidationFailed("status must be PUBLISHED or HIDDEN")
        if not self.db.run(
            "UPDATE video_resources SET status=? WHERE id=? AND institution_id=?",
            (status, video_id, inst),
        ).rowcount:
            raise NotFound("video")
        record(self.db, actor, "video.status", "video", video_id, {"status": status})
        return {"id": video_id, "status": status}

    def record_progress(self, actor, video_id, seconds):
        """Watch position for a recorded video. It only moves forward; reaching 90% of the length completes it."""
        inst = require_institution(actor)
        if actor.role != "student":
            raise Forbidden("progress is recorded for students")
        v = self.db.one(
            "SELECT * FROM video_resources WHERE id=? AND institution_id=? AND status='PUBLISHED'",
            (video_id, inst),
        )
        if not v:
            raise NotFound("video")
        if v["kind"] != "RECORDED":
            raise Conflict("progress is kept for recorded videos only")
        if (
            not isinstance(seconds, int)
            or isinstance(seconds, bool)
            or not 0 <= seconds <= v["duration_s"]
        ):
            raise ValidationFailed(f"seconds must be between 0 and {v['duration_s']}")
        old = self.db.one(
            "SELECT seconds,completed FROM video_progress WHERE video_id=? AND student_id=?",
            (video_id, actor.user_id),
        )
        best = max(seconds, old["seconds"] if old else 0)
        done = int(bool(old and old["completed"]) or best * 100 >= v["duration_s"] * 90)
        with self.db.tx():
            self.db.run(
                "INSERT INTO video_progress(video_id,student_id,institution_id,seconds,completed,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(video_id,student_id) DO UPDATE SET seconds=excluded.seconds,completed=excluded.completed,updated_at=excluded.updated_at",
                (video_id, actor.user_id, inst, best, done, now()),
            )
            if done and not (old and old["completed"]):
                record(self.db, actor, "video.completed", "video", video_id, {})
        return {
            "video_id": video_id,
            "seconds": best,
            "completed": bool(done),
            "percent": min(100, best * 100 // v["duration_s"]),
        }

    def my_progress(self, actor):
        inst = require_institution(actor)
        return self.db.all(
            "SELECT p.video_id,v.title,p.seconds,v.duration_s,p.completed,p.updated_at FROM video_progress p JOIN video_resources v ON v.id=p.video_id WHERE p.student_id=? AND p.institution_id=? ORDER BY p.updated_at DESC",
            (actor.user_id, inst),
        )

    def video_report(self, actor, video_id):
        inst = self._staff(actor)
        v = self.db.one(
            "SELECT * FROM video_resources WHERE id=? AND institution_id=?",
            (video_id, inst),
        )
        if not v:
            raise NotFound("video")
        rows = self.db.all(
            "SELECT student_id,seconds,completed FROM video_progress WHERE video_id=? AND institution_id=?",
            (video_id, inst),
        )
        return {
            "video_id": video_id,
            "title": v["title"],
            "started": len(rows),
            "completed": sum(1 for r in rows if r["completed"]),
            "average_percent": round(
                sum(min(100, r["seconds"] * 100 // v["duration_s"]) for r in rows)
                / len(rows)
            )
            if rows and v["duration_s"]
            else None,
        }

    # ---- IN008 --------------------------------------------------------------------------------------------------
    def _item_fields(self, d):
        kind = (d.get("kind") or "BOOK").upper()
        if kind not in LIB_KINDS:
            raise ValidationFailed("kind must be one of " + ", ".join(LIB_KINDS))
        tags = d.get("tags") or []
        if isinstance(tags, str):
            tags = [t for t in re.split(r"[;,]", tags) if t.strip()]
        if (
            not isinstance(tags, list)
            or len(tags) > 10
            or not all(
                isinstance(t, str) and re.match(r"^[A-Za-z0-9 \-]{1,30}$", t.strip())
                for t in tags
            )
        ):
            raise ValidationFailed(
                "tags: up to 10, letters, digits, spaces and hyphens"
            )
        year = d.get("year")
        if year not in (None, "") and not (
            re.match(r"^\d{4}$", str(year)) and 1500 <= int(year) <= 2100
        ):
            raise ValidationFailed("year must be four digits")
        url = _https(d["url"], "url")[0] if d.get("url") else None
        return dict(
            title=_text(d.get("title"), "title", 200),
            authors=_text(d.get("authors"), "authors", 200, False),
            kind=kind,
            isbn=isbn13(str(d["isbn"])) if d.get("isbn") else None,
            url=url,
            publisher=_text(d.get("publisher"), "publisher", 120, False),
            year=int(year) if year not in (None, "") else None,
            tags=dumps(sorted({t.strip().lower() for t in tags})),
        )

    def add_item(self, actor, **d):
        inst = self._staff(actor)
        f = self._item_fields(d)
        if f["isbn"] and self.db.one(
            "SELECT 1 x FROM library_items WHERE institution_id=? AND isbn=? AND status='ACTIVE'",
            (inst, f["isbn"]),
        ):
            raise Conflict("an item with this ISBN is already in the catalogue")
        with self.db.tx():
            iid = self.db.insert(
                "library_items",
                institution_id=inst,
                status="ACTIVE",
                created_by=actor.user_id,
                created_at=now(),
                **f,
            )
            record(
                self.db, actor, "library.add", "library_item", iid, {"kind": f["kind"]}
            )
        return self._item(self.db.one("SELECT * FROM library_items WHERE id=?", (iid,)))

    @staticmethod
    def _item(r):
        return {
            "id": r["id"],
            "title": r["title"],
            "authors": r["authors"],
            "kind": r["kind"],
            "isbn": r["isbn"],
            "url": r["url"],
            "publisher": r["publisher"],
            "year": r["year"],
            "tags": loads(r["tags"]),
            "status": r["status"],
        }

    def retire_item(self, actor, item_id):
        inst = self._staff(actor)
        if not self.db.run(
            "UPDATE library_items SET status='RETIRED' WHERE id=? AND institution_id=? AND status='ACTIVE'",
            (item_id, inst),
        ).rowcount:
            raise NotFound("item")
        record(self.db, actor, "library.retire", "library_item", item_id, {})
        return {"id": item_id, "status": "RETIRED"}

    def search(self, actor, q=None, kind=None, tag=None, limit=50):
        inst = require_institution(actor)
        sql, a = (
            "SELECT * FROM library_items WHERE institution_id=? AND status='ACTIVE'",
            [inst],
        )
        esc = lambda s: s.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        if q:
            if not isinstance(q, str) or len(q) > 100:
                raise ValidationFailed("q: at most 100 characters")
            for w in q.lower().split()[:6]:
                sql, a = (
                    sql
                    + " AND (lower(title) LIKE ? ESCAPE '\\' OR lower(COALESCE(authors,'')) LIKE ? ESCAPE '\\' OR tags LIKE ? ESCAPE '\\' OR COALESCE(isbn,'')=?)",
                    a + [f"%{esc(w)}%"] * 3 + [re.sub(r"[\s\-]", "", w)],
                )
        if kind:
            if kind.upper() not in LIB_KINDS:
                raise ValidationFailed("kind must be one of " + ", ".join(LIB_KINDS))
            sql, a = sql + " AND kind=?", a + [kind.upper()]
        if tag:
            sql, a = (
                sql + " AND tags LIKE ? ESCAPE '\\'",
                a + [f'%"{esc(tag.lower())}"%'],
            )
        return [
            self._item(r)
            for r in self.db.all(
                sql + " ORDER BY title LIMIT ?",
                tuple(a) + (max(1, min(int(limit), 200)),),
            )
        ]

    def import_catalog(self, actor, csv_text):
        """CSV with title (required), authors, kind, isbn, url, publisher, year, tags. All or nothing; ISBN duplicates are reported, not added."""
        inst = self._staff(actor)
        if (
            not isinstance(csv_text, str)
            or not csv_text.strip()
            or len(csv_text) > 1_000_000
        ):
            raise ValidationFailed("csv text required (at most 1 MB)")
        rdr = csv.DictReader(io.StringIO(csv_text.lstrip("﻿")))
        if "title" not in {(h or "").strip().lower() for h in rdr.fieldnames or []}:
            raise ValidationFailed("a title column is required")
        rows, errors, dups, seen = [], [], [], set()
        have = {
            r["isbn"]
            for r in self.db.all(
                "SELECT isbn FROM library_items WHERE institution_id=? AND status='ACTIVE' AND isbn IS NOT NULL",
                (inst,),
            )
        }
        for i, raw in enumerate(rdr, start=2):
            if i - 1 > 500:
                raise ValidationFailed("at most 500 rows per import")
            try:
                f = self._item_fields(
                    {
                        (k or "").strip().lower(): (v or "").strip()
                        for k, v in raw.items()
                    }
                )
            except ValidationFailed as e:
                errors.append({"line": i, "problem": str(e)})
                continue
            if f["isbn"] and (f["isbn"] in have or f["isbn"] in seen):
                dups.append({"line": i, "isbn": f["isbn"]})
                continue
            seen.add(f["isbn"])
            rows.append(f)
        if errors:
            raise ValidationFailed(
                "nothing imported; fix these rows: "
                + "; ".join(f"line {e['line']}: {e['problem']}" for e in errors[:5])
            )
        with self.db.tx():
            for f in rows:
                self.db.insert(
                    "library_items",
                    institution_id=inst,
                    status="ACTIVE",
                    created_by=actor.user_id,
                    created_at=now(),
                    **f,
                )
            record(
                self.db,
                actor,
                "library.import",
                "institution",
                inst,
                {"added": len(rows), "duplicates": len(dups)},
            )
        return {"added": len(rows), "duplicates": dups}

    # reading lists and the student's shelf
    def set_reading(self, actor, unit_id, item_id, required=False):
        inst = self._staff(actor)
        self._unit(inst, unit_id)
        if not self.db.one(
            "SELECT 1 x FROM library_items WHERE id=? AND institution_id=? AND status='ACTIVE'",
            (item_id, inst),
        ):
            raise NotFound("item")
        with self.db.tx():
            self.db.run(
                "INSERT INTO reading_list(institution_id,unit_id,item_id,required) VALUES (?,?,?,?) ON CONFLICT(unit_id,item_id) DO UPDATE SET required=excluded.required",
                (inst, unit_id, item_id, int(bool(required))),
            )
            record(
                self.db,
                actor,
                "library.reading_set",
                "unit",
                unit_id,
                {"item": item_id, "required": bool(required)},
            )
        return {"unit_id": unit_id, "item_id": item_id, "required": bool(required)}

    def remove_reading(self, actor, unit_id, item_id):
        inst = self._staff(actor)
        if not self.db.run(
            "DELETE FROM reading_list WHERE institution_id=? AND unit_id=? AND item_id=?",
            (inst, unit_id, item_id),
        ).rowcount:
            raise NotFound("reading list entry")
        record(
            self.db, actor, "library.reading_remove", "unit", unit_id, {"item": item_id}
        )
        return {"unit_id": unit_id, "item_id": item_id, "removed": True}

    def reading_list(self, actor, unit_id):
        inst = require_institution(actor)
        self._unit(inst, unit_id)
        rows = self.db.all(
            "SELECT i.*,r.required FROM reading_list r JOIN library_items i ON i.id=r.item_id WHERE r.institution_id=? AND r.unit_id=? AND i.status='ACTIVE' ORDER BY r.required DESC, i.title",
            (inst, unit_id),
        )
        return [self._item(r) | {"required": bool(r["required"])} for r in rows]

    def shelf_add(self, actor, item_id, note=None):
        inst = require_institution(actor)
        if actor.role != "student":
            raise Forbidden("the shelf is a student's")
        if not self.db.one(
            "SELECT 1 x FROM library_items WHERE id=? AND institution_id=? AND status='ACTIVE'",
            (item_id, inst),
        ):
            raise NotFound("item")
        note = _text(note, "note", 300, False)
        with self.db.tx():
            self.db.run(
                "INSERT INTO library_shelf(student_id,item_id,institution_id,note,created_at) VALUES (?,?,?,?,?) ON CONFLICT(student_id,item_id) DO UPDATE SET note=excluded.note",
                (actor.user_id, item_id, inst, note, now()),
            )
        return {"item_id": item_id, "saved": True}

    def shelf_remove(self, actor, item_id):
        inst = require_institution(actor)
        if not self.db.run(
            "DELETE FROM library_shelf WHERE student_id=? AND item_id=? AND institution_id=?",
            (actor.user_id, item_id, inst),
        ).rowcount:
            raise NotFound("shelf entry")
        return {"item_id": item_id, "saved": False}

    def shelf(self, actor):
        inst = require_institution(actor)
        rows = self.db.all(
            "SELECT i.*,s.note FROM library_shelf s JOIN library_items i ON i.id=s.item_id WHERE s.student_id=? AND s.institution_id=? ORDER BY i.title",
            (actor.user_id, inst),
        )
        return [self._item(r) | {"note": r["note"]} for r in rows]
