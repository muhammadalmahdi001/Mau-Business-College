"""Dataset storage for the ANA microservice: versioned datasets with ownership, sharing and a small frame cache.

Every upload becomes dataset version 1; every transformation (ANA026) or edit creates a *new immutable version* with its lineage, so an analysis can always name the exact version (and content
fingerprint) it ran on (ANA030).  Access follows the platform rule used by RES: an owner, plus users the owner shared with as viewer or editor; confidential / restricted datasets cannot be shared;
administrators can see dataset *metadata* in the tenant but not the rows.  Row data is stored zlib-compressed in the database next to its fingerprint.
"""
from __future__ import annotations

import threading
from collections import OrderedDict

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, Forbidden, NotFound, ValidationError
from .frame import Frame

ROLE_RANK = {"viewer": 1, "editor": 2, "owner": 3}
CLASSIFICATIONS = ("internal", "confidential", "restricted")
MAX_VERSIONS = 60
CACHE_SIZE = 8


class AnaStore:
    def __init__(self, app):
        self.app, self.db = app, app.db
        self._cache: OrderedDict[tuple[str, int], Frame] = OrderedDict()
        self._lock = threading.Lock()

    # ------------------------------------------------------------------ access
    def role(self, p: Principal, dataset_id: str) -> str | None:
        d = self.db.one("SELECT owner_id, tenant_id, deleted_at FROM ana_datasets WHERE id=?", [dataset_id])
        if not d or d["tenant_id"] != p.tenant_id or d["deleted_at"]:
            return None
        if d["owner_id"] == p.user_id:
            return "owner"
        s = self.db.one("SELECT role FROM ana_shares WHERE dataset_id=? AND user_id=?", [dataset_id, p.user_id])
        return s["role"] if s else None

    def meta(self, p: Principal, dataset_id: str, need: str = "viewer", *, metadata_only: bool = False) -> dict:
        d = self.db.one("SELECT * FROM ana_datasets WHERE id=?", [dataset_id])
        if not d or d["tenant_id"] != p.tenant_id or d["deleted_at"]:
            raise NotFound("dataset not found")
        role = self.role(p, dataset_id)
        if role is None:
            if metadata_only and p.can("ana.admin"):
                role = "admin-metadata"
            else:
                self.app.audit.record("ana.access_denied", actor=p.user_id, tenant_id=p.tenant_id, target=dataset_id, outcome="denied", detail={"need": need})
                raise NotFound("dataset not found")
        if role != "admin-metadata" and ROLE_RANK[role] < ROLE_RANK[need]:
            raise Forbidden(f"'{need}' access required on this dataset (you are {role})")
        out = self._public(d)
        out["role"] = role
        return out

    @staticmethod
    def _public(d: dict) -> dict:
        return {"id": d["id"], "name": d["name"], "description": d["description"], "format": d["format"], "source_filename": d["source_filename"], "classification": d["classification"], "owner_id": d["owner_id"],
                "current_version": d["current_version"], "rows": d["rows"], "columns": d["cols"], "tags": jloads(d["tags"], []), "created_at": d["created_at"], "updated_at": d["updated_at"]}

    # ------------------------------------------------------------------ create / versions
    def create(self, p: Principal, name: str, fr: Frame, *, description: str = "", source_filename: str | None = None, fmt: str = "csv", read_report: dict | None = None,
               classification: str = "internal", tags: list[str] | None = None) -> dict:
        p.require("ana.use")
        name = name.strip()
        if not 2 <= len(name) <= 160:
            raise ValidationError("name must be 2-160 characters")
        if classification not in CLASSIFICATIONS:
            raise ValidationError(f"classification must be one of {CLASSIFICATIONS}")
        cap = int(self.app.config.get("ana.max_datasets_per_user", 200))
        if self.db.scalar("SELECT COUNT(*) FROM ana_datasets WHERE tenant_id=? AND owner_id=? AND deleted_at IS NULL", [p.tenant_id, p.user_id], default=0) >= cap:
            raise ValidationError(f"you already have {cap} datasets; delete some first")
        if self.db.one("SELECT id FROM ana_datasets WHERE tenant_id=? AND owner_id=? AND name=? AND deleted_at IS NULL", [p.tenant_id, p.user_id, name]):
            raise Conflict(f"you already have a dataset called '{name}'; choose another name or add a new version to it")
        self.app.metering.check_quota("ana.datasets", tenant_id=p.tenant_id, user_id=p.user_id)
        did, ts = new_id("ds"), now()
        self.db.insert("ana_datasets", {"id": did, "tenant_id": p.tenant_id, "owner_id": p.user_id, "name": name, "description": description, "format": fmt, "source_filename": source_filename,
                                        "classification": classification, "current_version": 1, "rows": fr.nrows, "cols": fr.ncols, "tags": jdumps(tags or []), "created_at": ts, "updated_at": ts, "deleted_at": None})
        self._put_version(p, did, 1, None, fr, [{"op": "upload", "filename": source_filename, "format": fmt}], read_report or {})
        self.app.metering.record("ana.datasets", 1, tenant_id=p.tenant_id, user_id=p.user_id)
        self.app.audit.record("ana.dataset_created", actor=p.user_id, tenant_id=p.tenant_id, target=did, detail={"rows": fr.nrows, "columns": fr.ncols, "classification": classification})
        return self.meta(p, did)

    def _put_version(self, p: Principal, did: str, version: int, parent: int | None, fr: Frame, lineage: list, read_report: dict) -> None:
        schema = [{"name": n, "dtype": d, "unit": fr.units.get(n)} for n, d in zip(fr.names, fr.dtypes)]
        self.db.insert("ana_versions", {"id": new_id("dv"), "dataset_id": did, "tenant_id": p.tenant_id, "version": version, "parent_version": parent, "blob": fr.dumps(), "fingerprint": fr.fingerprint(),
                                        "rows": fr.nrows, "cols": fr.ncols, "schema": jdumps(schema), "read_report": jdumps(read_report), "lineage": jdumps(lineage), "created_by": p.user_id, "created_at": now()})

    def add_version(self, p: Principal, dataset_id: str, fr: Frame, lineage: list, *, parent_version: int | None = None, read_report: dict | None = None) -> dict:
        d = self.meta(p, dataset_id, "editor")
        n = self.db.scalar("SELECT COUNT(*) FROM ana_versions WHERE dataset_id=?", [dataset_id], default=0)
        if n >= MAX_VERSIONS:
            raise ValidationError(f"a dataset keeps at most {MAX_VERSIONS} versions; create a new dataset for further work")
        v = self.db.scalar("SELECT MAX(version) FROM ana_versions WHERE dataset_id=?", [dataset_id], default=0) + 1
        self._put_version(p, dataset_id, v, parent_version or d["current_version"], fr, lineage, read_report or {})
        self.db.update("ana_datasets", {"current_version": v, "rows": fr.nrows, "cols": fr.ncols, "updated_at": now()}, "id=?", [dataset_id])
        self.app.audit.record("ana.dataset_version", actor=p.user_id, tenant_id=p.tenant_id, target=dataset_id, detail={"version": v, "rows": fr.nrows})
        return {**self.meta(p, dataset_id), "new_version": v}

    # ------------------------------------------------------------------ read
    def frame(self, p: Principal, dataset_id: str, version: int | None = None, need: str = "viewer") -> tuple[Frame, dict]:
        d = self.meta(p, dataset_id, need)
        v = version or d["current_version"]
        key = (dataset_id, v)
        with self._lock:
            fr = self._cache.get(key)
            if fr is not None:
                self._cache.move_to_end(key)
        row = self.db.one("SELECT fingerprint, rows, cols FROM ana_versions WHERE dataset_id=? AND version=?", [dataset_id, v])
        if not row:
            raise NotFound(f"version {v} of this dataset does not exist")
        if fr is None:
            blob = self.db.one("SELECT blob FROM ana_versions WHERE dataset_id=? AND version=?", [dataset_id, v])["blob"]
            fr = Frame.loads(bytes(blob))
            with self._lock:
                self._cache[key] = fr
                while len(self._cache) > CACHE_SIZE:
                    self._cache.popitem(last=False)
        return fr, {"dataset_id": dataset_id, "name": d["name"], "version": v, "fingerprint": row["fingerprint"], "rows": row["rows"], "columns": row["cols"], "role": d["role"], "classification": d["classification"]}

    def versions(self, p: Principal, dataset_id: str) -> list[dict]:
        self.meta(p, dataset_id)
        rows = self.db.query("SELECT version, parent_version, fingerprint, rows, cols, lineage, created_by, created_at FROM ana_versions WHERE dataset_id=? ORDER BY version", [dataset_id])
        return [{"version": r["version"], "parent_version": r["parent_version"], "fingerprint": r["fingerprint"], "rows": r["rows"], "columns": r["cols"], "lineage": jloads(r["lineage"], []), "created_by": r["created_by"], "created_at": r["created_at"]} for r in rows]

    def version_info(self, p: Principal, dataset_id: str, version: int | None = None) -> dict:
        d = self.meta(p, dataset_id)
        v = version or d["current_version"]
        r = self.db.one("SELECT schema, read_report, lineage, fingerprint, rows, cols, created_at FROM ana_versions WHERE dataset_id=? AND version=?", [dataset_id, v])
        if not r:
            raise NotFound("version not found")
        return {"dataset": d, "version": v, "schema": jloads(r["schema"], []), "read_report": jloads(r["read_report"], {}), "lineage": jloads(r["lineage"], []), "fingerprint": r["fingerprint"], "rows": r["rows"], "columns": r["cols"], "created_at": r["created_at"]}

    def list(self, p: Principal, *, q: str | None = None, limit: int = 100) -> list[dict]:
        rows = self.db.query("""SELECT * FROM ana_datasets WHERE tenant_id=? AND deleted_at IS NULL AND (owner_id=? OR id IN (SELECT dataset_id FROM ana_shares WHERE user_id=?))"""
                             + (" AND LOWER(name) LIKE ?" if q else "") + " ORDER BY updated_at DESC LIMIT ?", [p.tenant_id, p.user_id, p.user_id] + ([f"%{q.lower()}%"] if q else []) + [limit])
        return [{**self._public(r), "role": "owner" if r["owner_id"] == p.user_id else self.role(p, r["id"])} for r in rows]

    # ------------------------------------------------------------------ edit / share / delete
    def update(self, p: Principal, dataset_id: str, **f) -> dict:
        self.meta(p, dataset_id, "owner")
        upd = {}
        if f.get("name"):
            nm_ = f["name"].strip()
            if not 2 <= len(nm_) <= 160:
                raise ValidationError("name must be 2-160 characters")
            clash = self.db.one("SELECT id FROM ana_datasets WHERE tenant_id=? AND owner_id=? AND name=? AND id<>? AND deleted_at IS NULL", [p.tenant_id, p.user_id, nm_, dataset_id])
            if clash:
                raise Conflict(f"you already have a dataset called '{nm_}'")
            upd["name"] = nm_
        if "description" in f:
            upd["description"] = str(f["description"])[:2000]
        if "tags" in f:
            upd["tags"] = jdumps([str(t)[:40] for t in (f["tags"] or [])][:20])
        if f.get("classification"):
            if f["classification"] not in CLASSIFICATIONS:
                raise ValidationError(f"classification must be one of {CLASSIFICATIONS}")
            if f["classification"] != "internal" and self.db.scalar("SELECT COUNT(*) FROM ana_shares WHERE dataset_id=?", [dataset_id], default=0):
                raise ValidationError("remove the existing shares before marking a dataset confidential or restricted")
            upd["classification"] = f["classification"]
        if upd:
            self.db.update("ana_datasets", {**upd, "updated_at": now()}, "id=?", [dataset_id])
        return self.meta(p, dataset_id)

    def share(self, p: Principal, dataset_id: str, user_id: str, role: str) -> dict:
        d = self.meta(p, dataset_id, "owner")
        if role not in ("viewer", "editor"):
            raise ValidationError("role must be viewer or editor")
        if d["classification"] != "internal":
            raise ValidationError(f"a {d['classification']} dataset cannot be shared; it stays with its owner")
        if user_id == p.user_id:
            raise ValidationError("you already own this dataset")
        u = self.db.one("SELECT id FROM users WHERE id=? AND tenant_id=?", [user_id, p.tenant_id]) if self._has_users() else {"id": user_id}
        if not u:
            raise NotFound("user not found in this tenant")
        self.db.execute("DELETE FROM ana_shares WHERE dataset_id=? AND user_id=?", [dataset_id, user_id])
        self.db.insert("ana_shares", {"dataset_id": dataset_id, "user_id": user_id, "role": role, "created_at": now()})
        self.app.audit.record("ana.dataset_shared", actor=p.user_id, tenant_id=p.tenant_id, target=dataset_id, detail={"with": user_id, "role": role})
        return {"dataset_id": dataset_id, "shares": self.shares(p, dataset_id)}

    def _has_users(self) -> bool:
        try:
            self.db.scalar("SELECT COUNT(*) FROM users")
            return True
        except Exception:
            return False

    def unshare(self, p: Principal, dataset_id: str, user_id: str) -> dict:
        self.meta(p, dataset_id, "owner")
        self.db.execute("DELETE FROM ana_shares WHERE dataset_id=? AND user_id=?", [dataset_id, user_id])
        self.app.audit.record("ana.dataset_unshared", actor=p.user_id, tenant_id=p.tenant_id, target=dataset_id, detail={"user": user_id})
        return {"dataset_id": dataset_id, "shares": self.shares(p, dataset_id)}

    def shares(self, p: Principal, dataset_id: str) -> list[dict]:
        self.meta(p, dataset_id, "owner")
        return [{"user_id": r["user_id"], "role": r["role"], "created_at": r["created_at"]} for r in self.db.query("SELECT * FROM ana_shares WHERE dataset_id=? ORDER BY created_at", [dataset_id])]

    def delete(self, p: Principal, dataset_id: str) -> dict:
        self.meta(p, dataset_id, "owner")
        self.db.update("ana_datasets", {"deleted_at": now()}, "id=?", [dataset_id])
        self.db.execute("DELETE FROM ana_shares WHERE dataset_id=?", [dataset_id])
        with self._lock:
            for k in [k for k in self._cache if k[0] == dataset_id]:
                self._cache.pop(k, None)
        self.app.audit.record("ana.dataset_deleted", actor=p.user_id, tenant_id=p.tenant_id, target=dataset_id)
        return {"deleted": dataset_id, "note": "the dataset is removed from your list; stored runs and reports that cite it keep their fingerprints"}

    def purge_deleted(self, older_than_s: float = 30 * 86400) -> int:
        cutoff = now() - older_than_s
        ids = [r["id"] for r in self.db.query("SELECT id FROM ana_datasets WHERE deleted_at IS NOT NULL AND deleted_at<?", [cutoff])]
        for i in ids:
            self.db.execute("DELETE FROM ana_versions WHERE dataset_id=?", [i])
            self.db.execute("DELETE FROM ana_datasets WHERE id=?", [i])
        return len(ids)
