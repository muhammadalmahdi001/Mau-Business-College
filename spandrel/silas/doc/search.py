"""DOC017 Document Search and DOC018 Document Collections.

Search runs BM25 over the chunks of the documents the caller may open (ACL enforced before ranking, so nothing leaks through scores or facets).  Query syntax:
``"exact phrase"``, ``+must`` ``-exclude``, ``type:`` (label), ``class:``, ``lang:``, ``in:`` (collection name), ``owner:me``, ``before:YYYY-MM-DD`` / ``after:YYYY-MM-DD``.
Results are grouped per document with the best passage, exact highlight offsets, section/page and facets.  ``semantic=true`` re-ranks with embeddings when an embedding model
is installed and says so honestly when it is not.  Collections group documents, can be shared with members (for the owner's own documents only) and report a digest.
"""
from __future__ import annotations
import math
import re
from collections import Counter

from ..ai.textkit import BM25, nstems
from ..core.db import now
from ..core.security import Principal
from ..core.util import new_id
from ..errors import Conflict, Forbidden, NotFound, ValidationError
from .common import PERM_RANK

TOKEN = re.compile(r'(?P<neg>-)?(?P<pos>\+)?(?:(?P<field>type|class|lang|in|owner|before|after):(?P<fval>"[^"]+"|\S+)|"(?P<phrase>[^"]+)"|(?P<word>[^\s"]+))')


def parse_query(q: str) -> dict:
    out = {"terms": [], "phrases": [], "must": [], "exclude": [], "filters": {}}
    for m in TOKEN.finditer(q or ""):
        if m.group("field"):
            out["filters"][m.group("field")] = m.group("fval").strip('"')
        elif m.group("phrase"):
            (out["exclude"] if m.group("neg") else out["phrases"]).append(m.group("phrase").lower())
        else:
            w = m.group("word")
            if m.group("neg"):
                out["exclude"].append(w.lower())
            else:
                out["terms"].append(w)
                if m.group("pos"):
                    out["must"].append(w.lower())
    return out


def snippet(text: str, terms: list[str], phrases: list[str], width: int = 220) -> dict:
    low = text.lower()
    marks = []
    for ph in phrases:
        marks += [(m.start(), m.end()) for m in re.finditer(re.escape(ph), low)]
    for t in terms:
        marks += [(m.start(), m.end()) for m in re.finditer(r"\b" + re.escape(t.lower()) + r"\w*", low)]
    if not marks:
        return {"text": text[:width], "offset": 0, "spans": []}
    first = min(s for s, _ in marks)
    lo = max(0, first - width // 3)
    hi = min(len(text), lo + width)
    spans = sorted({(s - lo, e - lo) for s, e in marks if s >= lo and e <= hi})
    return {"text": text[lo:hi], "offset": lo, "spans": [list(x) for x in spans]}


class SearchService:
    def __init__(self, app, reader):
        self.app, self.reader, self.db = app, reader, app.db

    def search(self, p: Principal, query: str, *, limit: int = 10, label: str | None = None, collection_id: str | None = None, semantic: bool = False) -> dict:
        pq = parse_query(query)
        f = pq["filters"]
        where, args = [], []
        label = label or f.get("type")
        if label:
            where.append("lower(label)=?"); args.append(label.lower())
        if f.get("class"):
            where.append("classification=?"); args.append(f["class"])
        if f.get("lang"):
            where.append("language=?"); args.append(f["lang"])
        if f.get("owner") == "me":
            where.append("owner_id=?"); args.append(p.user_id)
        for key, op in (("before", "<"), ("after", ">")):
            if f.get(key):
                try:
                    from datetime import datetime, timezone
                    ts = datetime.strptime(f[key], "%Y-%m-%d").replace(tzinfo=timezone.utc).timestamp()
                except ValueError:
                    raise ValidationError(f"{key}: must be YYYY-MM-DD")
                where.append(f"created_at {op} ?"); args.append(ts)
        coll = collection_id
        if f.get("in"):
            c = self.db.one("SELECT id FROM doc_collections WHERE tenant_id=? AND lower(name)=?", [p.tenant_id, f["in"].lower()])
            if not c:
                raise NotFound(f"collection '{f['in']}' not found")
            coll = c["id"]
        if coll:
            where.append("id IN (SELECT file_id FROM doc_collection_items WHERE collection_id=?)"); args.append(coll)
        files = {x["id"]: x for x in self.reader.acl.visible(p, where=" AND ".join(where), args=args, limit=3000)}
        if not files:
            return {"query": query, "total": 0, "results": [], "facets": {}, "semantic": "not requested" if not semantic else "no documents"}
        ids = list(files)
        chunks = []
        for i in range(0, len(ids), 500):
            part = ids[i:i + 500]
            chunks += self.db.query(f"SELECT file_id, ordinal, start_char, end_char, section, page, text FROM doc_chunks WHERE file_id IN ({','.join('?' * len(part))}) ORDER BY file_id, ordinal", part)
        search_text = " ".join(pq["terms"] + pq["phrases"])
        if not search_text.strip():
            return {"query": query, "total": 0, "results": [], "facets": {}, "note": "no search terms"}
        bm = BM25([c["text"] for c in chunks])
        scores = {i: s for i, s in bm.search(search_text, limit=len(chunks) or 1)}
        must = [nstems(w)[0] for w in pq["must"] if nstems(w)]
        best: dict[str, dict] = {}
        for i, sc in scores.items():
            c = chunks[i]
            low = c["text"].lower()
            if any(ph not in low for ph in pq["phrases"]) or any(x in low for x in pq["exclude"]):
                continue
            if must and not all(m in bm.tf[i] for m in must):
                continue
            bonus = 1.0 + 0.5 * len(pq["phrases"])
            d = best.setdefault(c["file_id"], {"score": 0.0, "top": None, "hits": 0})
            d["hits"] += 1
            if d["top"] is None or sc * bonus > d["top"][1]:
                d["top"] = (i, sc * bonus)
            d["score"] = max(d["score"], sc * bonus)
        for fid, d in best.items():
            d["score"] += 0.15 * math.log1p(d["hits"] - 1)
        sem_note = "not requested"
        if semantic:
            sem_note = self._semantic(p, search_text, best, chunks)
        ranked = sorted(best.items(), key=lambda kv: -kv[1]["score"])
        facets = {"label": Counter(files[k]["label"] or "unlabelled" for k, _ in ranked), "classification": Counter(files[k]["classification"] for k, _ in ranked),
                  "language": Counter(files[k]["language"] or "?" for k, _ in ranked), "mime": Counter(files[k]["mime"] for k, _ in ranked)}
        results = []
        for fid, d in ranked[:max(1, min(limit, 50))]:
            c = chunks[d["top"][0]]
            fr = files[fid]
            results.append({"file_id": fid, "title": fr["title"], "label": fr["label"], "classification": fr["classification"], "owner_id": fr["owner_id"], "score": round(d["score"], 3),
                            "matching_passages": d["hits"], "section": c["section"], "page": c["page"], "start": c["start_char"], "end": c["end_char"],
                            "snippet": snippet(c["text"], pq["terms"], pq["phrases"]), "access": self.reader.acl.effective(p, fr)})
        self.app.metering.record("doc.searches", 1, tenant_id=p.tenant_id, user_id=p.user_id)
        return {"query": query, "parsed": {k: v for k, v in pq.items() if v}, "total": len(ranked), "results": results, "facets": {k: dict(v) for k, v in facets.items()}, "semantic": sem_note}

    def _semantic(self, p, text, best, chunks) -> str:
        try:
            tops = [(fid, chunks[d["top"][0]]["text"]) for fid, d in best.items()][:40]
            if not tops:
                return "no candidates"
            r = self.app.models.embed(p, [text] + [t for _, t in tops])
            q, vecs = r.vectors[0], r.vectors[1:]
            nq = math.sqrt(sum(x * x for x in q)) or 1
            for (fid, _), v in zip(tops, vecs):
                nv = math.sqrt(sum(x * x for x in v)) or 1
                cos = sum(a * b for a, b in zip(q, v)) / (nq * nv)
                best[fid]["score"] = 0.5 * best[fid]["score"] + 5.0 * max(0.0, cos)
            return f"re-ranked with {r.model}"
        except Exception as exc:                                  # no embedding model installed / route refused: say so, keep BM25 order
            return f"unavailable ({type(exc).__name__}); keyword ranking used"

    def similar(self, p: Principal, file_id: str, limit: int = 5) -> list[dict]:
        f = self.reader.load(p, file_id)
        vis = [x for x in self.reader.acl.visible(p, limit=2000) if x["id"] != file_id]
        if not vis:
            return []
        from ..ai.textkit import cosine, tfidf_vectors
        vecs, _ = tfidf_vectors([f["title"] + " " + f["text"][:15000]] + [x["title"] + " " + x["text"][:15000] for x in vis])
        scored = sorted(((cosine(vecs[0], v), x) for v, x in zip(vecs[1:], vis)), key=lambda t: -t[0])
        return [{"file_id": x["id"], "title": x["title"], "score": round(s, 3)} for s, x in scored[:limit] if s > 0.05]


class CollectionService:
    def __init__(self, app, reader):
        self.app, self.reader, self.db = app, reader, app.db

    def _own(self, p, cid, owner_only=True) -> dict:
        c = self.db.one("SELECT * FROM doc_collections WHERE id=? AND tenant_id=?", [cid, p.tenant_id])
        if not c:
            raise NotFound("collection not found")
        is_member = self.db.one("SELECT permission FROM doc_collection_members WHERE collection_id=? AND user_id=?", [cid, p.user_id])
        if c["owner_id"] != p.user_id and (owner_only or not is_member):
            raise NotFound("collection not found") if not is_member else Forbidden("only the collection owner can do this")
        return c

    def create(self, p: Principal, name: str, description: str = "") -> dict:
        name = name.strip()
        if not 2 <= len(name) <= 80:
            raise ValidationError("name must be 2-80 characters")
        if self.db.one("SELECT 1 FROM doc_collections WHERE tenant_id=? AND owner_id=? AND lower(name)=?", [p.tenant_id, p.user_id, name.lower()]):
            raise Conflict("you already have a collection with this name")
        cid = new_id("col")
        self.db.insert("doc_collections", {"id": cid, "tenant_id": p.tenant_id, "owner_id": p.user_id, "name": name, "description": description, "created_at": now()})
        return {"id": cid, "name": name, "description": description}

    def list(self, p: Principal) -> list[dict]:
        rows = self.db.query("""SELECT c.*, (SELECT COUNT(*) FROM doc_collection_items i WHERE i.collection_id=c.id) items, (SELECT COUNT(*) FROM doc_collection_members m WHERE m.collection_id=c.id) members
            FROM doc_collections c WHERE c.tenant_id=? AND (c.owner_id=? OR c.id IN (SELECT collection_id FROM doc_collection_members WHERE user_id=?)) ORDER BY c.name""", [p.tenant_id, p.user_id, p.user_id])
        return [{"id": r["id"], "name": r["name"], "description": r["description"], "items": r["items"], "members": r["members"], "owned": r["owner_id"] == p.user_id} for r in rows]

    def get(self, p: Principal, cid: str) -> dict:
        c = self._own(p, cid, owner_only=False)
        ids = [r["file_id"] for r in self.db.query("SELECT file_id FROM doc_collection_items WHERE collection_id=?", [cid])]
        files = self.reader.acl.visible(p, ids=ids, limit=1000)
        members = self.db.query("SELECT m.user_id, m.permission, u.display_name FROM doc_collection_members m LEFT JOIN users u ON u.id=m.user_id WHERE m.collection_id=?", [cid])
        return {"id": cid, "name": c["name"], "description": c["description"], "owner_id": c["owner_id"], "items": [self.reader.public(f) for f in files], "hidden_items": len(ids) - len(files),
                "members": [{"user_id": m["user_id"], "name": m["display_name"], "permission": m["permission"]} for m in members] if c["owner_id"] == p.user_id else None}

    def add(self, p: Principal, cid: str, file_ids: list[str]) -> dict:
        c = self._own(p, cid)
        added, sharing = [], []
        has_members = bool(self.db.scalar("SELECT COUNT(*) FROM doc_collection_members WHERE collection_id=?", [cid], default=0))
        for fid in file_ids:
            f = self.reader.load(p, fid, "edit" if not has_members else "admin")
            if self.db.one("SELECT 1 FROM doc_collection_items WHERE collection_id=? AND file_id=?", [cid, fid]):
                continue
            self.db.insert("doc_collection_items", {"collection_id": cid, "file_id": fid, "added_at": now()})
            added.append(fid)
            if has_members:
                sharing.append({"file_id": fid, "effective": f["owner_id"] == c["owner_id"] and f["classification"] != "restricted", "reason": None if f["owner_id"] == c["owner_id"] and f["classification"] != "restricted" else
                                ("restricted documents are never shared through collections" if f["classification"] == "restricted" else "only the collection owner's own documents are shared with members")})
        return {"added": added, "skipped": len(file_ids) - len(added), "sharing": sharing}

    def remove(self, p: Principal, cid: str, file_id: str) -> dict:
        self._own(p, cid)
        n = self.db.execute("DELETE FROM doc_collection_items WHERE collection_id=? AND file_id=?", [cid, file_id])
        if not n:
            raise NotFound("document is not in this collection")
        return {"removed": True}

    def set_member(self, p: Principal, cid: str, user_id: str, permission: str) -> dict:
        c = self._own(p, cid)
        if permission not in ("view", "comment", "edit"):
            raise ValidationError("permission must be view, comment or edit")
        if user_id == c["owner_id"]:
            raise ValidationError("the owner is already a member")
        if not self.db.one("SELECT 1 FROM users WHERE id=? AND tenant_id=? AND status='active'", [user_id, p.tenant_id]):
            raise NotFound("user not found in this tenant")
        self.db.execute("DELETE FROM doc_collection_members WHERE collection_id=? AND user_id=?", [cid, user_id])
        self.db.insert("doc_collection_members", {"collection_id": cid, "user_id": user_id, "permission": permission, "created_at": now()})
        shared = self.db.query("""SELECT f.id, f.title, f.classification, f.owner_id FROM doc_collection_items i JOIN doc_files f ON f.id=i.file_id WHERE i.collection_id=?""", [cid])
        eff = [x for x in shared if x["owner_id"] == c["owner_id"] and x["classification"] != "restricted"]
        self.app.audit.record("doc.collection_member", actor=p.user_id, tenant_id=p.tenant_id, target=cid, detail={"user": user_id, "permission": permission, "documents_exposed": len(eff)})
        return {"user_id": user_id, "permission": permission, "documents_exposed": [{"id": x["id"], "title": x["title"]} for x in eff], "excluded_restricted": sum(1 for x in shared if x["classification"] == "restricted")}

    def remove_member(self, p: Principal, cid: str, user_id: str) -> dict:
        self._own(p, cid)
        if not self.db.execute("DELETE FROM doc_collection_members WHERE collection_id=? AND user_id=?", [cid, user_id]):
            raise NotFound("not a member")
        self.app.audit.record("doc.collection_member_removed", actor=p.user_id, tenant_id=p.tenant_id, target=cid, detail={"user": user_id})
        return {"removed": True}

    def delete(self, p: Principal, cid: str) -> dict:
        self._own(p, cid)
        for t in ("doc_collection_items", "doc_collection_members"):
            self.db.execute(f"DELETE FROM {t} WHERE collection_id=?", [cid])
        self.db.execute("DELETE FROM doc_collections WHERE id=?", [cid])
        return {"deleted": True}

    def digest(self, p: Principal, cid: str) -> dict:
        c = self.get(p, cid)
        items = c["items"]
        words = sum(i["words"] for i in items)
        return {"collection": c["name"], "documents": len(items), "hidden_documents": c["hidden_items"], "words": words, "reading_minutes": round(words / 230, 1),
                "by_label": dict(Counter(i["label"] or "unlabelled" for i in items)), "by_classification": dict(Counter(i["classification"] for i in items)), "by_language": dict(Counter(i["language"] or "?" for i in items)),
                "oldest": min((i["created_at"] for i in items), default=None), "newest": max((i["updated_at"] for i in items), default=None)}
