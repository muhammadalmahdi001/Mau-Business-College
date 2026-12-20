"""DOC024 Document Access Control.

Model: a document has an owner (admin rights) and explicit grants to a user, a role, a collection's members or the whole tenant, each with a permission
(view < comment < edit < admin) and an optional expiry.  Classification caps what can be granted:

* ``restricted``    - only the owner and explicit *user* grants; no role, tenant or collection grants (refused at grant time and ignored at check time)
* ``confidential``  - no tenant-wide grants
* ``internal`` / ``public`` - any grant

Platform administrators can inspect and revoke access (``doc.admin``) but do not get content access they were not granted.  Documents of other tenants are invisible
(NotFound, not Forbidden, so existence is not leaked).  Grants, revocations and denials are audited.
"""
from __future__ import annotations
from ..core.db import now
from ..core.security import ROLES, Principal
from ..errors import Forbidden, NotFound, ValidationError
from .common import CLASS_ORDER, PERM_RANK, RANK_PERM

PRINCIPAL_TYPES = ("user", "role", "tenant")


class AccessControl:
    def __init__(self, app):
        self.app, self.db = app, app.db

    # ---- evaluation
    def _grants(self, f: dict, p: Principal) -> int:
        cls, best, t = f["classification"], 0, now()
        if f["owner_id"] == p.user_id:
            return PERM_RANK["admin"]
        rows = self.db.query("SELECT principal_type, principal_id, permission, expires_at FROM doc_acl WHERE file_id=?", [f["id"]])
        for r in rows:
            if r["expires_at"] and r["expires_at"] <= t:
                continue
            pt, pid = r["principal_type"], r["principal_id"]
            ok = (pt == "user" and pid == p.user_id) or (pt == "role" and pid == p.role and cls != "restricted") or (pt == "tenant" and cls in ("public", "internal"))
            if ok:
                best = max(best, PERM_RANK.get(r["permission"], 0))
        if cls != "restricted":
            best = max(best, self._via_collections(f, p))
        return best

    def _via_collections(self, f: dict, p: Principal) -> int:
        rows = self.db.query("""SELECT m.permission FROM doc_collection_items i JOIN doc_collections c ON c.id=i.collection_id
            JOIN doc_collection_members m ON m.collection_id=c.id WHERE i.file_id=? AND m.user_id=? AND c.owner_id=? AND c.tenant_id=?""", [f["id"], p.user_id, f["owner_id"], p.tenant_id])
        return max((PERM_RANK.get(r["permission"], 0) for r in rows), default=0)

    def effective(self, p: Principal, f: dict) -> str | None:
        if f["tenant_id"] != p.tenant_id:
            return None
        r = self._grants(f, p)
        return RANK_PERM.get(r)

    def file(self, p: Principal, file_id: str, need: str = "view") -> dict:
        f = self.db.one("SELECT * FROM doc_files WHERE id=?", [file_id])
        if not f or f["tenant_id"] != p.tenant_id:
            raise NotFound("document not found")
        have = self._grants(f, p)
        if have == 0:
            self.app.audit.record("doc.access_denied", actor=p.user_id, tenant_id=p.tenant_id, target=file_id, outcome="denied", detail={"need": need})
            raise NotFound("document not found")
        if have < PERM_RANK[need]:
            self.app.audit.record("doc.access_denied", actor=p.user_id, tenant_id=p.tenant_id, target=file_id, outcome="denied", detail={"need": need, "have": RANK_PERM[have]})
            raise Forbidden(f"'{need}' permission required on this document (you have '{RANK_PERM[have]}')")
        return f

    def can(self, p: Principal, file_id: str, need: str = "view") -> bool:
        try:
            self.file(p, file_id, need)
            return True
        except (NotFound, Forbidden):
            return False

    def visible(self, p: Principal, *, owner: str | None = None, ids: list[str] | None = None, where: str = "", args: list | None = None, need: str = "view", limit: int = 2000) -> list[dict]:
        """Files the principal may access at `need` level (candidate rows from SQL, final decision from `_grants`)."""
        q, a = "SELECT * FROM doc_files WHERE tenant_id=? AND status!='deleted'", [p.tenant_id]
        if owner:
            q += " AND owner_id=?"; a.append(owner)
        if ids is not None:
            if not ids:
                return []
            q += f" AND id IN ({','.join('?' * len(ids))})"; a += ids
        if where:
            q += " AND (" + where + ")"; a += list(args or [])
        out = []
        for f in self.db.query(q + " ORDER BY created_at DESC LIMIT ?", a + [limit * 3]):
            if self._grants(f, p) >= PERM_RANK[need]:
                out.append(f)
                if len(out) >= limit:
                    break
        return out

    # ---- administration of grants
    def share(self, p: Principal, file_id: str, principal_type: str, principal_id: str, permission: str, *, expires_at: float | None = None) -> dict:
        f = self.file(p, file_id, "admin")
        if principal_type not in PRINCIPAL_TYPES:
            raise ValidationError("principal_type must be user, role or tenant")
        if permission not in PERM_RANK:
            raise ValidationError("permission must be view, comment, edit or admin")
        cls = f["classification"]
        if principal_type == "role":
            if principal_id not in ROLES:
                raise ValidationError(f"unknown role '{principal_id}'")
            if cls == "restricted":
                raise ValidationError("restricted documents cannot be shared with a role; grant individual users instead", detail={"classification": cls})
        if principal_type == "tenant":
            principal_id = "*"
            if cls in ("confidential", "restricted"):
                raise ValidationError(f"{cls} documents cannot be shared tenant-wide", detail={"classification": cls})
            if permission in ("edit", "admin"):
                raise ValidationError("tenant-wide grants are limited to view and comment")
        if principal_type == "user":
            u = self.db.one("SELECT id FROM users WHERE id=? AND tenant_id=? AND status='active'", [principal_id, p.tenant_id])
            if not u:
                raise NotFound("user not found in this tenant")
            if principal_id == f["owner_id"]:
                raise ValidationError("the owner already has full access")
        if expires_at is not None and expires_at <= now():
            raise ValidationError("expires_at must be in the future")
        self.db.execute("DELETE FROM doc_acl WHERE file_id=? AND principal_type=? AND principal_id=?", [file_id, principal_type, principal_id])
        self.db.insert("doc_acl", {"file_id": file_id, "tenant_id": p.tenant_id, "principal_type": principal_type, "principal_id": principal_id, "permission": permission,
                                   "expires_at": expires_at, "granted_by": p.user_id, "created_at": now()})
        self.app.audit.record("doc.share", actor=p.user_id, tenant_id=p.tenant_id, target=file_id, detail={"to": f"{principal_type}:{principal_id}", "permission": permission, "classification": cls})
        return {"file_id": file_id, "principal_type": principal_type, "principal_id": principal_id, "permission": permission, "expires_at": expires_at}

    def revoke(self, p: Principal, file_id: str, principal_type: str, principal_id: str) -> dict:
        f = self.db.one("SELECT * FROM doc_files WHERE id=?", [file_id])
        if not f or f["tenant_id"] != p.tenant_id:
            raise NotFound("document not found")
        if not (p.can("doc.admin") or self._grants(f, p) >= PERM_RANK["admin"]):
            raise Forbidden("only document admins or platform administrators can revoke access")
        n = self.db.execute("DELETE FROM doc_acl WHERE file_id=? AND principal_type=? AND principal_id=?", [file_id, principal_type, principal_id])
        if not n:
            raise NotFound("no such grant")
        self.app.audit.record("doc.revoke", actor=p.user_id, tenant_id=p.tenant_id, target=file_id, detail={"from": f"{principal_type}:{principal_id}"})
        return {"revoked": True}

    def set_classification(self, p: Principal, file_id: str, classification: str) -> dict:
        f = self.file(p, file_id, "admin")
        if classification not in CLASS_ORDER:
            raise ValidationError("classification must be one of " + ", ".join(CLASS_ORDER))
        removed = []
        if CLASS_ORDER.index(classification) > CLASS_ORDER.index(f["classification"]):     # tightening revokes grants the new level forbids
            for g in self.db.query("SELECT principal_type, principal_id FROM doc_acl WHERE file_id=?", [file_id]):
                bad = (classification == "restricted" and g["principal_type"] in ("role", "tenant")) or (classification == "confidential" and g["principal_type"] == "tenant")
                if bad:
                    self.db.execute("DELETE FROM doc_acl WHERE file_id=? AND principal_type=? AND principal_id=?", [file_id, g["principal_type"], g["principal_id"]])
                    removed.append(f"{g['principal_type']}:{g['principal_id']}")
        self.db.update("doc_files", {"classification": classification, "updated_at": now()}, "id=?", [file_id])
        self.app.audit.record("doc.classification", actor=p.user_id, tenant_id=p.tenant_id, target=file_id, detail={"from": f["classification"], "to": classification, "grants_removed": removed})
        return {"classification": classification, "grants_removed": removed}

    def grants(self, p: Principal, file_id: str) -> dict:
        f = self.file(p, file_id, "admin")
        t = now()
        rows = self.db.query("SELECT principal_type, principal_id, permission, expires_at, granted_by, created_at FROM doc_acl WHERE file_id=? ORDER BY created_at", [file_id])
        names = {u["id"]: u["display_name"] for u in self.db.query("SELECT id, display_name FROM users WHERE tenant_id=?", [p.tenant_id])}
        colls = self.db.query("""SELECT c.id, c.name, m.user_id, m.permission FROM doc_collection_items i JOIN doc_collections c ON c.id=i.collection_id
            JOIN doc_collection_members m ON m.collection_id=c.id WHERE i.file_id=? AND c.owner_id=?""", [file_id, f["owner_id"]]) if f["classification"] != "restricted" else []
        return {"owner": {"id": f["owner_id"], "name": names.get(f["owner_id"])}, "classification": f["classification"],
                "grants": [{**r, "name": names.get(r["principal_id"]), "active": not (r["expires_at"] and r["expires_at"] <= t)} for r in rows],
                "via_collections": [{"collection": c["name"], "user_id": c["user_id"], "name": names.get(c["user_id"]), "permission": c["permission"]} for c in colls]}

    def effective_access(self, p: Principal, file_id: str) -> dict:
        """Who can actually open the document right now (expands role and tenant grants to users) - for sharing reviews."""
        f = self.file(p, file_id, "admin")
        out = []
        for u in self.db.query("SELECT id, display_name, role FROM users WHERE tenant_id=? AND status='active'", [p.tenant_id]):
            up = Principal(user_id=u["id"], tenant_id=p.tenant_id, role=u["role"], display_name=u["display_name"] or "")
            perm = self.effective(up, f)
            if perm:
                out.append({"user_id": u["id"], "name": u["display_name"], "role": u["role"], "permission": perm})
        return {"count": len(out), "users": sorted(out, key=lambda x: (-PERM_RANK[x["permission"]], x["name"] or ""))}

    def admin_overview(self, p: Principal) -> dict:
        """Platform administrators: metadata-only inventory of sharing exposure (never content)."""
        p.require("doc.admin")
        t = now()
        total = self.db.scalar("SELECT COUNT(*) FROM doc_files WHERE tenant_id=? AND status!='deleted'", [p.tenant_id], default=0)
        by_cls = {r["classification"]: r["n"] for r in self.db.query("SELECT classification, COUNT(*) n FROM doc_files WHERE tenant_id=? AND status!='deleted' GROUP BY classification", [p.tenant_id])}
        wide = self.db.query("""SELECT f.id, f.title, f.classification, a.principal_type, a.principal_id, a.permission FROM doc_acl a JOIN doc_files f ON f.id=a.file_id
            WHERE a.tenant_id=? AND a.principal_type IN ('tenant','role') AND (a.expires_at IS NULL OR a.expires_at>?) ORDER BY f.created_at DESC LIMIT 200""", [p.tenant_id, t])
        denied = self.db.scalar("SELECT COUNT(*) FROM audit_log WHERE tenant_id=? AND action='doc.access_denied' AND created_at>?", [p.tenant_id, t - 7 * 86400], default=0)
        return {"documents": total, "by_classification": by_cls, "broad_shares": wide, "access_denials_7d": denied}
