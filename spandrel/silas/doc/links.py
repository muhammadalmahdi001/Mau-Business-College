"""DOC023 Document Knowledge Linking.

Connects working documents to each other and to the institutional knowledge base (KNO):

* ``related``          - TF-IDF cosine over the caller's accessible documents combined with shared entities (people, organisations, course codes, amounts)
* ``mentions``         - other documents whose titles are cited in the text
* ``knowledge_matches``- KNO search using the document's own key phrases; honours KNO's read permissions
* ``link`` / ``unlink``- explicit links (related, supersedes, amends, cites, derived_from) with evidence
* ``publish_to_knowledge`` - sends the document to a KNO source (needs ``knowledge.write``; goes through KNO's approval workflow) and records the link
* ``graph``            - nodes/edges around a document, including backlinks, only through documents the caller may open
"""
from __future__ import annotations
import re

from ..ai.textkit import cosine, rake, tfidf_vectors
from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, NotFound, ValidationError
from .entities import extract_rules, merge_mentions

RELATIONS = ("related", "supersedes", "amends", "cites", "derived_from", "imported_from", "published_as")


class LinkService:
    def __init__(self, app, reader):
        self.app, self.reader, self.db = app, reader, app.db

    def _entity_keys(self, text: str) -> set[tuple[str, str]]:
        return {(g["type"], g["norm"]) for g in merge_mentions(extract_rules(text)) if g["type"] in ("person", "organization", "course_code", "email", "kra_pin", "academic_year", "money")}

    def related(self, p: Principal, file_id: str, *, limit: int = 8, min_score: float = 0.12) -> dict:
        f = self.reader.load(p, file_id)
        others = [x for x in self.reader.acl.visible(p, limit=1500) if x["id"] != file_id]
        if not others:
            return {"file_id": file_id, "related": []}
        vecs, _ = tfidf_vectors([f["title"] + " " + f["text"][:15000]] + [x["title"] + " " + x["text"][:15000] for x in others])
        mine = self._entity_keys(f["text"][:30000])
        scored = []
        for v, x in zip(vecs[1:], others):
            sim = cosine(vecs[0], v)
            if sim < 0.04 and not mine:
                continue
            theirs = self._entity_keys(x["text"][:30000])
            shared = sorted(mine & theirs)
            ent = len(shared) / max(1, len(mine | theirs))
            score = 0.8 * sim + 0.2 * min(1.0, ent * 4)
            if score >= min_score:
                scored.append({"file_id": x["id"], "title": x["title"], "score": round(score, 3), "text_similarity": round(sim, 3), "shared_entities": [{"type": t, "value": n} for t, n in shared[:8]]})
        scored.sort(key=lambda r: -r["score"])
        return {"file_id": file_id, "related": scored[:limit]}

    def mentions(self, p: Principal, file_id: str) -> list[dict]:
        f = self.reader.load(p, file_id)
        out = []
        for x in self.reader.acl.visible(p, limit=1500):
            if x["id"] == file_id or len(x["title"]) < 6:
                continue
            m = re.search(re.escape(x["title"]), f["text"], re.I)
            if m:
                out.append({"file_id": x["id"], "title": x["title"], "start": m.start(), "end": m.end()})
        return out

    def knowledge_matches(self, p: Principal, file_id: str, *, limit: int = 6) -> dict:
        f = self.reader.load(p, file_id)
        k = getattr(self.app, "knowledge", None)
        if k is None:
            raise ValidationError("knowledge service is not available")
        phrases = [ph for ph, _ in rake(f["text"][:8000], 5, 3)]
        query = (f["title"] + " " + " ".join(phrases))[:300]
        hits = k.search.keyword(p, query, top_k=limit * 3)
        seen, out = {}, []
        for h in hits:
            d = h.to_dict(with_text=False) if hasattr(h, "to_dict") else {}
            did = d.get("document_id")
            if not did or did in seen or did == f["kno_document_id"]:
                continue
            seen[did] = 1
            out.append({"kno_document_id": did, "title": d.get("title") or d.get("document_title"), "score": round(float(d.get("score", 0)), 3), "section": d.get("section"), "page": d.get("page")})
        return {"file_id": file_id, "query": query, "matches": out[:limit]}

    def link(self, p: Principal, file_id: str, dst_kind: str, dst_id: str, *, relation: str = "related", note: str | None = None) -> dict:
        self.reader.load(p, file_id, "edit")
        if dst_kind not in ("doc", "kno"):
            raise ValidationError("dst_kind must be doc or kno")
        if relation not in RELATIONS:
            raise ValidationError("relation must be one of " + ", ".join(RELATIONS))
        if dst_kind == "doc":
            if dst_id == file_id:
                raise ValidationError("a document cannot link to itself")
            self.reader.load(p, dst_id, "view")
        else:
            k = self.app.knowledge
            k.repo.get_document(p, dst_id)
        if self.db.one("SELECT 1 FROM doc_links WHERE src_file=? AND dst_kind=? AND dst_id=? AND relation=?", [file_id, dst_kind, dst_id, relation]):
            raise Conflict("this link already exists")
        lid = new_id("dl")
        self.db.insert("doc_links", {"id": lid, "tenant_id": p.tenant_id, "src_file": file_id, "dst_kind": dst_kind, "dst_id": dst_id, "relation": relation, "score": 1.0, "evidence": jdumps({"note": note} if note else {}), "created_by": p.user_id, "created_at": now()})
        self.reader.history.record(p.tenant_id, file_id, "link", actor=p.user_id, params={"to": f"{dst_kind}:{dst_id}", "relation": relation}, result={"id": lid})
        return {"id": lid, "relation": relation, "dst_kind": dst_kind, "dst_id": dst_id}

    def auto_link(self, p: Principal, file_id: str, *, min_score: float = 0.25) -> dict:
        """Creates 'related' links for strong matches (documents the caller can edit-link from) and 'cites' links for titles mentioned."""
        self.reader.load(p, file_id, "edit")
        made = []
        for r in self.related(p, file_id, min_score=min_score)["related"]:
            if not self.db.one("SELECT 1 FROM doc_links WHERE src_file=? AND dst_kind='doc' AND dst_id=? AND relation='related'", [file_id, r["file_id"]]):
                self.db.insert("doc_links", {"id": new_id("dl"), "tenant_id": p.tenant_id, "src_file": file_id, "dst_kind": "doc", "dst_id": r["file_id"], "relation": "related", "score": r["score"],
                                             "evidence": jdumps({"shared_entities": r["shared_entities"], "text_similarity": r["text_similarity"]}), "created_by": p.user_id, "created_at": now()})
                made.append({"dst": r["file_id"], "relation": "related", "score": r["score"]})
        for m in self.mentions(p, file_id):
            if not self.db.one("SELECT 1 FROM doc_links WHERE src_file=? AND dst_kind='doc' AND dst_id=? AND relation='cites'", [file_id, m["file_id"]]):
                self.db.insert("doc_links", {"id": new_id("dl"), "tenant_id": p.tenant_id, "src_file": file_id, "dst_kind": "doc", "dst_id": m["file_id"], "relation": "cites", "score": 1.0,
                                             "evidence": jdumps({"start": m["start"], "end": m["end"]}), "created_by": p.user_id, "created_at": now()})
                made.append({"dst": m["file_id"], "relation": "cites", "score": 1.0})
        self.reader.history.record(p.tenant_id, file_id, "auto_link", actor=p.user_id, result={"links": len(made)})
        return {"created": made}

    def unlink(self, p: Principal, link_id: str) -> dict:
        r = self.db.one("SELECT * FROM doc_links WHERE id=? AND tenant_id=?", [link_id, p.tenant_id])
        if not r:
            raise NotFound("link not found")
        self.reader.load(p, r["src_file"], "edit")
        self.db.execute("DELETE FROM doc_links WHERE id=?", [link_id])
        return {"deleted": True}

    def links(self, p: Principal, file_id: str) -> dict:
        self.reader.acl.file(p, file_id, "view")
        out, back = [], []
        for r in self.db.query("SELECT * FROM doc_links WHERE src_file=? ORDER BY created_at", [file_id]):
            item = {"id": r["id"], "relation": r["relation"], "kind": r["dst_kind"], "id_target": r["dst_id"], "score": r["score"], "evidence": jloads(r["evidence"], {})}
            if r["dst_kind"] == "doc":
                if not self.reader.acl.can(p, r["dst_id"], "view"):
                    continue
                item["title"] = self.db.scalar("SELECT title FROM doc_files WHERE id=?", [r["dst_id"]])
            else:
                try:
                    item["title"] = self.app.knowledge.repo.get_document(p, r["dst_id"]).get("title")
                except Exception:
                    continue
            out.append(item)
        for r in self.db.query("SELECT * FROM doc_links WHERE dst_kind='doc' AND dst_id=?", [file_id]):
            if self.reader.acl.can(p, r["src_file"], "view"):
                back.append({"id": r["id"], "relation": r["relation"], "from": r["src_file"], "title": self.db.scalar("SELECT title FROM doc_files WHERE id=?", [r["src_file"]])})
        return {"file_id": file_id, "links": out, "backlinks": back}

    def graph(self, p: Principal, file_id: str, depth: int = 2) -> dict:
        self.reader.acl.file(p, file_id, "view")
        nodes, edges, frontier = {file_id: {"id": file_id, "kind": "doc"}}, [], [file_id]
        for _ in range(max(1, min(depth, 3))):
            nxt = []
            for fid in frontier:
                data = self.links(p, fid)
                for l in data["links"]:
                    tid = l["id_target"]
                    key = tid if l["kind"] == "doc" else "kno:" + tid
                    if key not in nodes:
                        nodes[key] = {"id": key, "kind": l["kind"], "title": l.get("title")}
                        if l["kind"] == "doc":
                            nxt.append(tid)
                    edges.append({"from": fid, "to": key, "relation": l["relation"]})
                for b in data["backlinks"]:
                    if b["from"] not in nodes:
                        nodes[b["from"]] = {"id": b["from"], "kind": "doc", "title": b["title"]}
                        nxt.append(b["from"])
                    edges.append({"from": b["from"], "to": fid, "relation": b["relation"]})
            frontier = nxt
        for nid, n in nodes.items():
            if n["kind"] == "doc" and "title" not in n:
                n["title"] = self.db.scalar("SELECT title FROM doc_files WHERE id=?", [nid])
        uniq = {(e["from"], e["to"], e["relation"]): e for e in edges}
        return {"root": file_id, "nodes": list(nodes.values()), "edges": list(uniq.values())}

    def publish_to_knowledge(self, p: Principal, file_id: str, source_id: str, *, doc_type: str | None = None) -> dict:
        p.require("knowledge.write")
        f = self.reader.load(p, file_id, "admin")
        if f["classification"] in ("confidential", "restricted"):
            raise ValidationError(f"{f['classification']} documents cannot be published to the shared knowledge base")
        if f["kno_document_id"]:
            raise Conflict("this document came from, or was already published to, the knowledge base")
        data, _ = self.reader.original(p, file_id)
        res = self.app.knowledge.repo.ingest(p, source_id, f["filename"], data, title=f["title"], mime=f["mime"], doc_type=doc_type)
        kid = getattr(res, "document_id", None) or (res.get("document_id") if isinstance(res, dict) else None)
        if kid:
            self.db.update("doc_files", {"kno_document_id": kid}, "id=?", [file_id])
            self.db.insert("doc_links", {"id": new_id("dl"), "tenant_id": p.tenant_id, "src_file": file_id, "dst_kind": "kno", "dst_id": kid, "relation": "published_as", "score": 1.0, "evidence": "{}", "created_by": p.user_id, "created_at": now()}, ignore=True)
        self.reader.history.record(p.tenant_id, file_id, "publish_to_knowledge", actor=p.user_id, params={"source_id": source_id}, result={"kno_document_id": kid})
        self.app.audit.record("doc.publish_knowledge", actor=p.user_id, tenant_id=p.tenant_id, target=file_id, detail={"kno_document_id": kid})
        return {"file_id": file_id, "kno_document_id": kid, "state": getattr(res, "state", None), "status": getattr(res, "status", None)}
