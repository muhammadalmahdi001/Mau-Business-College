"""EDU020 Subject Knowledge Mapping.

Builds and analyses a per-course concept graph: concepts (nodes) linked by prerequisite / related edges.  Graph algorithms are
deterministic (cycle detection, topological layering, centrality, critical paths, learning paths, orphan detection).  Edges can be
proposed from course text by combining co-occurrence statistics with an optional model judgement; proposals are validated (no cycles,
both concepts must exist, evidence must appear in the text) before being stored, so the model can never corrupt the DAG.
"""
from __future__ import annotations
import itertools
import re
from collections import defaultdict, deque

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, NotFound, ValidationError
from .common import EduLLM, Grounder, content_terms, stems


class ConceptGraph:
    """Pure graph logic over names or ids: edges are (prerequisite, dependent)."""

    def __init__(self, nodes: list[str], edges: list[tuple[str, str]]):
        self.nodes = list(dict.fromkeys(nodes))
        self.out: dict[str, set[str]] = defaultdict(set)
        self.inc: dict[str, set[str]] = defaultdict(set)
        for a, b in edges:
            if a in self.nodes and b in self.nodes and a != b:
                self.out[a].add(b)
                self.inc[b].add(a)

    @staticmethod
    def find_cycle(nodes: list[str], edges: list[tuple[str, str]]) -> list[str] | None:
        adj: dict[str, list[str]] = defaultdict(list)
        for a, b in edges:
            adj[a].append(b)
        state: dict[str, int] = {}
        stack: list[str] = []

        def dfs(u):
            state[u] = 1
            stack.append(u)
            for v in adj.get(u, []):
                if state.get(v) == 1:
                    return stack[stack.index(v):] + [v]
                if state.get(v) is None:
                    r = dfs(v)
                    if r:
                        return r
            stack.pop()
            state[u] = 2
            return None
        for n in nodes:
            if state.get(n) is None:
                r = dfs(n)
                if r:
                    return r
        return None

    def layers(self) -> list[list[str]]:
        """Kahn layering: layer 0 has no prerequisites; every concept sits after all its prerequisites."""
        indeg = {n: len(self.inc[n]) for n in self.nodes}
        cur = sorted(n for n, d in indeg.items() if d == 0)
        out = []
        seen = 0
        while cur:
            out.append(cur)
            seen += len(cur)
            nxt = []
            for n in cur:
                for m in sorted(self.out[n]):
                    indeg[m] -= 1
                    if indeg[m] == 0:
                        nxt.append(m)
            cur = sorted(nxt)
        if seen != len(self.nodes):
            raise ValidationError("graph contains a cycle")
        return out

    def topological(self) -> list[str]:
        return [n for layer in self.layers() for n in layer]

    def ancestors(self, n: str) -> set[str]:
        seen, q = set(), deque([n])
        while q:
            for m in self.inc[q.popleft()]:
                if m not in seen:
                    seen.add(m)
                    q.append(m)
        return seen

    def descendants(self, n: str) -> set[str]:
        seen, q = set(), deque([n])
        while q:
            for m in self.out[q.popleft()]:
                if m not in seen:
                    seen.add(m)
                    q.append(m)
        return seen

    def depth(self) -> dict[str, int]:
        d = {}
        for i, layer in enumerate(self.layers()):
            for n in layer:
                d[n] = i
        return d

    def longest_chain(self) -> list[str]:
        order = self.topological()
        best: dict[str, tuple[int, str | None]] = {n: (1, None) for n in order}
        for n in order:
            for m in self.out[n]:
                if best[n][0] + 1 > best[m][0]:
                    best[m] = (best[n][0] + 1, n)
        if not best:
            return []
        end = max(best, key=lambda n: best[n][0])
        chain = []
        while end is not None:
            chain.append(end)
            end = best[end][1]
        return chain[::-1]

    def importance(self) -> dict[str, float]:
        """Gateway score: how many concepts transitively depend on this one (normalised) - foundational concepts score high."""
        n = max(1, len(self.nodes) - 1)
        return {x: round(len(self.descendants(x)) / n, 4) for x in self.nodes}

    def transitive_reduction(self) -> list[tuple[str, str]]:
        keep = []
        for a in self.nodes:
            for b in self.out[a]:
                if not any(b in self.descendants(c) for c in self.out[a] if c != b):
                    keep.append((a, b))
        return keep

    def path_to(self, target: str, known: set[str] | None = None) -> list[str]:
        """Minimal ordered study path to reach `target`: all unmastered ancestors in dependency order, then the target."""
        known = known or set()
        need = {a for a in self.ancestors(target) if a not in known} | {target}
        return [n for n in self.topological() if n in need]


class KnowledgeMapService:
    def __init__(self, app, curriculum):
        self.app, self.db, self.cur, self.llm, self.grounder = app, app.db, curriculum, EduLLM(app), Grounder(app)

    # ------------------------------------------------------------------ loading
    def _graph(self, course_id: str, kinds=("prerequisite",)) -> tuple[ConceptGraph, dict[str, dict]]:
        cpts = {c["id"]: c for c in self.cur.concepts(course_id)}
        edges = [(e["src"], e["dst"]) for e in self.db.query("SELECT src,dst FROM edu_concept_edges WHERE course_id=? AND kind IN (%s)" % ",".join("?" * len(kinds)), [course_id, *kinds])]
        return ConceptGraph(list(cpts), edges), cpts

    def add_concept(self, p: Principal, course_id: str, name: str, *, unit_id: str | None = None, description: str = "", importance: float = 0.5,
                    prerequisites: list[str] | None = None, aliases: list[str] | None = None) -> dict:
        self.cur._staff(p)
        self.cur.course(p, course_id)
        name = name.strip()
        if not name:
            raise ValidationError("concept name required")
        if self.db.one("SELECT 1 AS x FROM edu_concepts WHERE course_id=? AND lower(name)=lower(?)", [course_id, name]):
            raise Conflict(f"concept '{name}' already exists")
        cid = new_id("cpt")
        self.db.insert("edu_concepts", {"id": cid, "tenant_id": p.tenant_id, "course_id": course_id, "unit_id": unit_id, "name": name, "description": description,
                                        "importance": importance, "aliases": jdumps(aliases or []), "created_at": now()})
        for pre in prerequisites or []:
            self.add_edge(p, course_id, pre, cid)
        return self.db.one("SELECT * FROM edu_concepts WHERE id=?", [cid])

    def _resolve(self, course_id: str, ref: str) -> str:
        r = self.db.one("SELECT id FROM edu_concepts WHERE course_id=? AND (id=? OR lower(name)=lower(?))", [course_id, ref, ref])
        if not r:
            raise NotFound(f"concept '{ref}' not found in this course")
        return r["id"]

    def add_edge(self, p: Principal, course_id: str, src: str, dst: str, *, kind: str = "prerequisite", weight: float = 1.0, source: str = "manual") -> dict:
        self.cur._staff(p)
        a, b = self._resolve(course_id, src), self._resolve(course_id, dst)
        if a == b:
            raise ValidationError("a concept cannot depend on itself")
        if kind == "prerequisite":
            g, _ = self._graph(course_id)
            if ConceptGraph.find_cycle(g.nodes, [(x, y) for x in g.out for y in g.out[x]] + [(a, b)]):
                raise ValidationError("this prerequisite would create a cycle", detail={"src": src, "dst": dst})
        eid = new_id("edg")
        if not self.db.insert("edu_concept_edges", {"id": eid, "tenant_id": p.tenant_id, "course_id": course_id, "src": a, "dst": b, "kind": kind, "weight": weight, "source": source}, ignore=True):
            pass
        return {"src": a, "dst": b, "kind": kind}

    # ------------------------------------------------------------------ analysis (deterministic)
    def map(self, p: Principal, course_id: str, *, unit_id: str | None = None, include_related: bool = True, mastery: bool = True) -> dict:
        self.cur.require_member(p, course_id)
        g, cpts = self._graph(course_id)
        related = self.db.query("SELECT src,dst,weight FROM edu_concept_edges WHERE course_id=? AND kind='related'", [course_id]) if include_related else []
        depth, imp = g.depth(), g.importance()
        mast = {r["concept_id"]: r["p_known"] for r in self.db.query("SELECT concept_id,p_known FROM edu_mastery WHERE user_id=? AND course_id=?", [p.user_id, course_id])} if mastery else {}
        nodes = []
        for cid, c in cpts.items():
            if unit_id and c["unit_id"] != unit_id:
                continue
            nodes.append({"id": cid, "name": c["name"], "unit_id": c["unit_id"], "depth": depth.get(cid, 0), "importance": imp.get(cid, 0), "prerequisites": sorted(g.inc[cid]),
                          "dependents": sorted(g.out[cid]), "p_known": round(mast[cid], 3) if cid in mast else None, "bloom_level": c["bloom_level"]})
        visible = {n["id"] for n in nodes}
        return {"nodes": nodes, "edges": [{"src": a, "dst": b, "kind": "prerequisite"} for a in g.out for b in sorted(g.out[a]) if a in visible and b in visible] +
                [{"src": r["src"], "dst": r["dst"], "kind": "related", "weight": r["weight"]} for r in related if r["src"] in visible and r["dst"] in visible],
                "layers": [[cpts[x]["name"] for x in layer if x in visible] for layer in g.layers()], "longest_chain": [cpts[x]["name"] for x in g.longest_chain()],
                "orphans": [cpts[n]["name"] for n in g.nodes if not g.inc[n] and not g.out[n]], "stats": {"concepts": len(g.nodes), "edges": sum(len(v) for v in g.out.values()), "max_depth": max(depth.values(), default=0)}}

    def learning_path(self, p: Principal, course_id: str, target: str, *, mastery_threshold: float = 0.7) -> dict:
        self.cur.require_member(p, course_id)
        g, cpts = self._graph(course_id)
        tid = self._resolve(course_id, target)
        mast = {r["concept_id"]: r for r in self.db.query("SELECT * FROM edu_mastery WHERE user_id=? AND course_id=?", [p.user_id, course_id])}
        known = {c for c, r in mast.items() if r["p_known"] >= mastery_threshold}
        path = g.path_to(tid, known)
        return {"target": cpts[tid]["name"], "already_mastered": sorted(cpts[c]["name"] for c in g.ancestors(tid) if c in known),
                "path": [{"concept_id": c, "name": cpts[c]["name"], "p_known": round(mast[c]["p_known"], 3) if c in mast else None, "depth": g.depth()[c]} for c in path],
                "steps": len(path)}

    def to_dot(self, p: Principal, course_id: str) -> str:
        m = self.map(p, course_id, mastery=False)
        esc = lambda s: s.replace('"', "'")
        lines = ["digraph concepts {", "  rankdir=LR;", "  node [shape=box, style=rounded];"]
        names = {n["id"]: n["name"] for n in m["nodes"]}
        for i, n in names.items():
            lines.append(f'  "{i}" [label="{esc(n)}"];')
        for e in m["edges"]:
            lines.append(f'  "{e["src"]}" -> "{e["dst"]}"' + (' [style=dashed, dir=none]' if e["kind"] == "related" else "") + ";")
        return "\n".join(lines + ["}"])

    def validate(self, p: Principal, course_id: str) -> dict:
        """Curriculum health: cycles (should be impossible), concepts without any objective coverage, units without concepts, redundant prerequisite edges."""
        self.cur._staff(p)
        g, cpts = self._graph(course_id)
        objs = self.cur.objectives(course_id)
        from .common import tfidf_cosine
        uncovered = []
        if objs and cpts:
            ids = list(cpts)
            sims = tfidf_cosine([o["text"] for o in objs] + [cpts[i]["name"] for i in ids])
            for j, i in enumerate(ids):
                row = sims[len(objs) + j]
                if max(row[: len(objs)], default=0) < 0.12:
                    uncovered.append(cpts[i]["name"])
        reduced = set(g.transitive_reduction())
        redundant = [(cpts[a]["name"], cpts[b]["name"]) for a in g.out for b in g.out[a] if (a, b) not in reduced]
        units = self.cur.units(course_id)
        empty_units = [u["title"] for u in units if not any(c["unit_id"] == u["id"] for c in cpts.values())]
        return {"cycle": ConceptGraph.find_cycle(g.nodes, [(a, b) for a in g.out for b in g.out[a]]), "concepts_without_objective_coverage": uncovered,
                "units_without_concepts": empty_units, "redundant_prerequisites": redundant, "ok": not uncovered and not empty_units and not redundant}

    # ------------------------------------------------------------------ proposing structure from text (model-assisted, validated)
    def propose_from_text(self, p: Principal, course_id: str, *, document_ids: list[str] | None = None, text: str | None = None, max_concepts: int = 25, apply: bool = False) -> dict:
        """Extracts candidate concepts and prerequisite links from course text.  Concepts must literally occur in the text; prerequisite proposals
        are checked against the existing DAG and dropped when they would create a cycle or reference unknown concepts."""
        self.cur._staff(p)
        c = self.cur.course(p, course_id)
        src = text or self.grounder.source_text(p, document_ids or c["document_ids"], max_chars=14000)
        if not src.strip():
            raise ValidationError("no source text: provide text or document_ids (or link documents to the course)")
        schema = {"type": "object", "required": ["concepts"], "properties": {
            "concepts": {"type": "array", "items": {"type": "object", "required": ["name"], "properties": {"name": {"type": "string", "minLength": 2, "maxLength": 80}, "description": {"type": "string", "maxLength": 300},
                                                                                                         "prerequisites": {"type": "array", "items": {"type": "string"}}}}}}}
        res = self.llm.structured(p, "concept_map", f"List up to {max_concepts} key concepts a learner must master from this course text, with one-sentence descriptions, and for each the other listed concepts "
                                  f"that must be understood first. Use the text's own terminology.\n\nTEXT:\n{src[:12000]}", schema, temperature=0.1, soft=True)
        cand = (res.data or {}).get("concepts", []) if isinstance(res.data, dict) else []
        tx = " ".join(stems(src))
        existing = {x["name"].lower(): x["id"] for x in self.cur.concepts(course_id)}
        accepted, rejected = [], []
        for cd in cand[:max_concepts]:
            nm = (cd.get("name") or "").strip()
            st = " ".join(stems(nm))
            if not st or st not in tx:
                rejected.append({"name": nm, "reason": "term does not occur in the source text"})
                continue
            if nm.lower() in existing or any(a["name"].lower() == nm.lower() for a in accepted):
                rejected.append({"name": nm, "reason": "duplicate"})
                continue
            accepted.append({"name": nm, "description": cd.get("description", ""), "prerequisites": cd.get("prerequisites") or []})
        names = {a["name"].lower(): a["name"] for a in accepted} | {k: v for k, v in ((n.lower(), n) for n in (x["name"] for x in self.cur.concepts(course_id)))}
        edges, bad_edges = [], []
        g, cp = self._graph(course_id)
        base = [(cp[a]["name"], cp[b]["name"]) for a in g.out for b in g.out[a]]
        all_names = list(names.values())
        for a in accepted:
            for pre in a["prerequisites"]:
                pre_n = names.get(str(pre).lower())
                if not pre_n or pre_n == a["name"]:
                    bad_edges.append({"edge": [pre, a["name"]], "reason": "unknown concept"})
                elif ConceptGraph.find_cycle(all_names, base + edges + [(pre_n, a["name"])]):
                    bad_edges.append({"edge": [pre_n, a["name"]], "reason": "would create a cycle"})
                else:
                    edges.append((pre_n, a["name"]))
        out = {"model": res.model, "concepts": accepted, "edges": [list(e) for e in edges], "rejected_concepts": rejected, "rejected_edges": bad_edges, "applied": False}
        if apply:
            with self.db.transaction():
                for a in accepted:
                    self.db.insert("edu_concepts", {"id": new_id("cpt"), "tenant_id": p.tenant_id, "course_id": course_id, "name": a["name"], "description": a["description"], "importance": 0.5,
                                                    "aliases": "[]", "created_at": now()})
                ids = {r["name"].lower(): r["id"] for r in self.db.query("SELECT id,name FROM edu_concepts WHERE course_id=?", [course_id])}
                for a, b in edges:
                    self.db.insert("edu_concept_edges", {"id": new_id("edg"), "tenant_id": p.tenant_id, "course_id": course_id, "src": ids[a.lower()], "dst": ids[b.lower()], "kind": "prerequisite",
                                                         "weight": 1.0, "source": "model"}, ignore=True)
            out["applied"] = True
        return out

    def cooccurrence_related(self, p: Principal, course_id: str, text: str, *, min_count: int = 2, apply: bool = False) -> dict:
        """Statistical 'related' links: concepts whose names co-occur in the same paragraph at least `min_count` times (no model involved)."""
        self.cur._staff(p)
        cpts = self.cur.concepts(course_id)
        paras = [x for x in re.split(r"\n{2,}", text) if x.strip()]
        keys = {c["id"]: set(stems(c["name"])) for c in cpts}
        counts: dict[tuple[str, str], int] = defaultdict(int)
        for para in paras:
            st = set(stems(para))
            present = [i for i, k in keys.items() if k and k <= st]
            for a, b in itertools.combinations(sorted(present), 2):
                counts[(a, b)] += 1
        links = [{"a": a, "b": b, "count": n} for (a, b), n in sorted(counts.items(), key=lambda kv: -kv[1]) if n >= min_count]
        if apply:
            for l in links:
                self.db.insert("edu_concept_edges", {"id": new_id("edg"), "tenant_id": p.tenant_id, "course_id": course_id, "src": l["a"], "dst": l["b"], "kind": "related",
                                                     "weight": float(l["count"]), "source": "cooccurrence"}, ignore=True)
        return {"links": links, "paragraphs": len(paras), "applied": apply}
