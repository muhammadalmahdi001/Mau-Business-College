"""EDU003 Course-Aware AI Assistance - curriculum model + course context assembly.
EDU005 Learning Objective Recognition - extracts, classifies (Bloom) and quality-checks learning objectives from syllabus text.

The curriculum (courses, units, objectives, competencies, concepts) is SILAS-owned data so the tutor never depends on the LMS being
online.  It can be imported as JSON, derived from approved syllabus documents in the knowledge base (KNO), and will be synchronised
from the MAU portal/LMS by the INTG module (batch 7).
"""
from __future__ import annotations
import re
from dataclasses import dataclass, field

from ..core.db import Database, now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, Forbidden, NotFound, ValidationError
from .common import BLOOM_LEVELS, BLOOM_RANK, EduLLM, Grounder, bloom_of, fingerprint, tfidf_cosine

STAFF_ROLES = ("trainer", "staff", "registrar", "admin")
NON_MEASURABLE = {
    "know": ["list", "state", "identify"], "understand": ["explain", "describe", "summarise"], "learn": ["describe", "demonstrate"], "appreciate": ["evaluate", "justify"],
    "be aware of": ["identify", "describe"], "be familiar with": ["describe", "outline"], "comprehend": ["explain", "interpret"], "grasp": ["explain", "illustrate"],
    "realise": ["recognise", "justify"], "realize": ["recognise", "justify"], "believe": ["justify", "argue"], "enjoy": ["participate in", "demonstrate"], "be exposed to": ["describe", "discuss"],
}
_HEADING = re.compile(r"(?im)^\s*(?:#{1,4}\s*)?(learning\s+(?:outcomes?|objectives?)|course\s+(?:outcomes?|objectives?)|unit\s+(?:outcomes?|objectives?)|objectives?|specific\s+outcomes?|"
                      r"competenc(?:e|ies)|performance\s+criteria|at\s+the\s+end\s+of\s+(?:the|this)\s+(?:unit|course|module|topic|lesson)[^:\n]*|upon\s+(?:successful\s+)?completion[^:\n]*|"
                      r"by\s+the\s+end\s+of\s+(?:the|this)\s+(?:unit|course|module|topic|lesson)[^:\n]*)\s*[:\-]?\s*$")
_UNIT_HEAD = re.compile(r"(?im)^\s*(?:#{1,4}\s*)?(?:unit|topic|module|chapter|week|session)\s*(\d+)\s*[:.\-\u2013]?\s*(.{3,100})$")
_ABLE = re.compile(r"(?i)\b(?:learners?|students?|trainees?|participants?|candidates?)\s+(?:will|should|shall|must|are expected to)\s+be able to\s+(.+)")
_INLINE_ABLE = re.compile(r"(?i)\b(?:be able to|ability to)\s+(.+)")
_BULLET = re.compile(r"^\s*(?:[-*\u2022\u25CF\u25AA]|\(?[a-z0-9ivx]{1,4}[.)])\s+(.+)$", re.I)
_ALL_VERBS = {v for vs in __import__("silas.edu.common", fromlist=["BLOOM_VERBS"]).BLOOM_VERBS.values() for v in vs}


@dataclass
class RecognizedObjective:
    text: str
    bloom_level: str | None
    verb: str | None
    measurable: bool
    confidence: float
    unit_hint: str | None = None
    suggestion: str | None = None
    offset: int = 0

    def to_dict(self) -> dict:
        return dict(self.__dict__)


def _clean(s: str) -> str:
    s = re.sub(r"\s+", " ", s).strip(" \t-*\u2022;:,.")
    return s[:1].upper() + s[1:] if s else s


def _split_enum(s: str) -> list[str]:
    """'calculate X; prepare Y and record Z' -> separate objectives when each part starts with a verb."""
    parts = [p.strip() for p in re.split(r";|\bas well as\b", s) if p.strip()]
    out: list[str] = []
    for part in parts:
        sub = re.split(r",\s*(?:and\s+)?(?=(?:" + "|".join(sorted(_ALL_VERBS, key=len, reverse=True)) + r")\b)|\s+and\s+(?=(?:" + "|".join(sorted(_ALL_VERBS, key=len, reverse=True)) + r")\b)", part, flags=re.I)
        out += [x.strip() for x in sub if x and x.strip()]
    return out or [s]


def recognize_objectives(text: str) -> list[RecognizedObjective]:
    """Rule-based recognition: (1) 'learners will be able to ...' sentences, (2) bullet lists under outcome headings, (3) verb-led lines inside outcome sections."""
    found: dict[str, RecognizedObjective] = {}
    lines = (text or "").splitlines()
    unit_hint, in_section, offset = None, False, 0
    pending_able = False
    for raw in lines:
        line = raw.strip()
        start = offset
        offset += len(raw) + 1
        if not line:
            in_section = in_section and False if pending_able is False else in_section
            continue
        mu = _UNIT_HEAD.match(line)
        if mu:
            unit_hint = _clean(mu.group(2))
            in_section = False
            pending_able = False
            continue
        if _HEADING.match(line):
            in_section, pending_able = True, True
            continue
        candidates: list[str] = []
        m = _ABLE.search(line)
        if m:
            candidates += _split_enum(m.group(1))
            pending_able = True
        elif in_section or pending_able:
            b = _BULLET.match(line)
            body = b.group(1) if b else line
            first = re.findall(r"[A-Za-z]+", body)[:1]
            if (b or in_section) and first and (first[0].lower() in _ALL_VERBS or first[0].lower() in NON_MEASURABLE or body.lower().startswith(tuple(NON_MEASURABLE))):
                candidates += _split_enum(body)
            elif b and in_section and len(body.split()) >= 3:
                candidates.append(body)
            elif not b and not first:
                in_section = False
        else:
            m2 = _INLINE_ABLE.search(line)
            if m2 and len(line.split()) <= 40:
                candidates += _split_enum(m2.group(1))
        for c in candidates:
            c = _clean(c)
            if len(c.split()) < 3 or len(c) > 300:
                continue
            level, verb, conf = bloom_of(c)
            measurable, suggestion = True, None
            lead = c.lower()
            for nm, alts in NON_MEASURABLE.items():
                if lead.startswith(nm + " ") or (verb == nm):
                    measurable = False
                    suggestion = f"'{nm}' is not observable; consider '{alts[0]}' or '{alts[1]}' ({'/'.join(alts)})"
                    level = level or {"know": "remember", "understand": "understand", "appreciate": "evaluate"}.get(nm, "understand")
                    verb = nm
                    conf = max(conf, 0.5)
                    break
            key = fingerprint(c)
            if key not in found:
                found[key] = RecognizedObjective(c, level, verb, measurable, round(conf, 2) if conf else 0.3, unit_hint, suggestion, start)
    return sorted(found.values(), key=lambda o: o.offset)


def objective_quality(text: str) -> dict:
    """Heuristic SMART-style check used when objectives are authored or recognised."""
    level, verb, conf = bloom_of(text)
    issues = []
    words = text.split()
    if not verb or verb in NON_MEASURABLE:
        issues.append("uses a non-observable or missing action verb")
    if len(words) < 5:
        issues.append("too short to state a condition or standard")
    if len(words) > 35:
        issues.append("too long; split into separate objectives")
    if re.search(r"(?i)\band\b.*\band\b", text) and len(words) > 20:
        issues.append("compound objective (several 'and' clauses)")
    if not re.search(r"(?i)\b(using|given|from|with|in|for|by|according|based|within|to)\b", text):
        issues.append("no context/condition stated (e.g. 'using...', 'given...')")
    return {"bloom_level": level, "verb": verb, "issues": issues, "score": round(max(0.0, 1 - 0.25 * len(issues)), 2)}


class CurriculumService:
    def __init__(self, app):
        self.app, self.db, self.llm, self.grounder = app, app.db, EduLLM(app), Grounder(app)

    # ------------------------------------------------------------------ authz
    def _staff(self, p: Principal):
        if p.role not in STAFF_ROLES:
            raise Forbidden("only trainers and staff may manage curriculum")

    def course(self, p: Principal, course_id: str) -> dict:
        r = self.db.one("SELECT * FROM edu_courses WHERE id=? AND tenant_id=?", [course_id, p.tenant_id])
        if not r:
            raise NotFound("course not found")
        r["document_ids"] = jloads(r["document_ids"], [])
        return r

    def course_by_code(self, p: Principal, code: str) -> dict:
        r = self.db.one("SELECT id FROM edu_courses WHERE tenant_id=? AND lower(code)=lower(?)", [p.tenant_id, code])
        if not r:
            raise NotFound(f"course '{code}' not found")
        return self.course(p, r["id"])

    def is_member(self, p: Principal, course_id: str) -> bool:
        if p.role in ("registrar", "admin", "staff"):
            return True
        return bool(self.db.one("SELECT 1 AS x FROM edu_enrolments WHERE course_id=? AND user_id=?", [course_id, p.user_id]))

    def require_member(self, p: Principal, course_id: str) -> dict:
        c = self.course(p, course_id)
        if not self.is_member(p, course_id):
            raise Forbidden("you are not enrolled in this course")
        return c

    # ------------------------------------------------------------------ courses / import
    def create_course(self, p: Principal, *, code: str, title: str, subject: str = "general", level: str | None = None, programme: str | None = None,
                      description: str = "", language: str = "en", document_ids: list[str] | None = None) -> dict:
        self._staff(p)
        if self.db.one("SELECT 1 AS x FROM edu_courses WHERE tenant_id=? AND lower(code)=lower(?)", [p.tenant_id, code]):
            raise Conflict(f"course code '{code}' already exists")
        cid, t = new_id("crs"), now()
        self.db.insert("edu_courses", {"id": cid, "tenant_id": p.tenant_id, "code": code.strip(), "title": title.strip(), "subject": subject, "level": level, "programme": programme,
                                       "description": description, "language": language, "document_ids": jdumps(document_ids or []), "created_by": p.user_id, "created_at": t, "updated_at": t})
        if p.role == "trainer":
            self.enrol(p, cid, p.user_id, "trainer")
        self.app.audit.record("edu.course.create", actor=p.user_id, tenant_id=p.tenant_id, target=cid)
        return self.course(p, cid)

    def set_documents(self, p: Principal, course_id: str, document_ids: list[str]) -> dict:
        self._staff(p)
        self.course(p, course_id)
        k = getattr(self.app, "knowledge", None)
        if k:
            for d in document_ids:
                k.repo.get_document(p, d)          # raises NotFound/Forbidden for documents the caller cannot read
        self.db.update("edu_courses", {"document_ids": jdumps(list(dict.fromkeys(document_ids))), "updated_at": now()}, "id=?", [course_id])
        return self.course(p, course_id)

    def list_courses(self, p: Principal, *, mine: bool = False) -> list[dict]:
        if mine or p.role in ("student", "trainer"):
            rows = self.db.query("SELECT c.*, e.role AS my_role FROM edu_courses c JOIN edu_enrolments e ON e.course_id=c.id WHERE c.tenant_id=? AND e.user_id=? ORDER BY c.code", [p.tenant_id, p.user_id])
        else:
            rows = self.db.query("SELECT c.*, NULL AS my_role FROM edu_courses c WHERE c.tenant_id=? ORDER BY c.code", [p.tenant_id])
        for r in rows:
            r["document_ids"] = jloads(r["document_ids"], [])
        return rows

    def enrol(self, p: Principal, course_id: str, user_id: str, role: str = "learner") -> dict:
        self._staff(p)
        self.course(p, course_id)
        if role not in ("learner", "trainer"):
            raise ValidationError("role must be learner or trainer")
        if not self.db.one("SELECT 1 AS x FROM users WHERE id=? AND tenant_id=?", [user_id, p.tenant_id]):
            raise NotFound("user not found")
        self.db.insert("edu_enrolments", {"tenant_id": p.tenant_id, "course_id": course_id, "user_id": user_id, "role": role, "created_at": now()}, ignore=True)
        return {"course_id": course_id, "user_id": user_id, "role": role}

    def members(self, p: Principal, course_id: str, role: str | None = None) -> list[dict]:
        self._staff(p)
        self.course(p, course_id)
        sql, prm = "SELECT e.user_id, e.role, u.display_name, u.email FROM edu_enrolments e JOIN users u ON u.id=e.user_id WHERE e.course_id=?", [course_id]
        if role:
            sql, prm = sql + " AND e.role=?", prm + [role]
        return self.db.query(sql + " ORDER BY u.display_name", prm)

    def import_curriculum(self, p: Principal, data: dict, *, replace: bool = False) -> dict:
        """Creates/updates a course with units, objectives, concepts (+prerequisite edges) and competencies in one transaction."""
        self._staff(p)
        code = (data.get("code") or "").strip()
        if not code or not data.get("title"):
            raise ValidationError("curriculum needs 'code' and 'title'")
        existing = self.db.one("SELECT id FROM edu_courses WHERE tenant_id=? AND lower(code)=lower(?)", [p.tenant_id, code])
        if existing and not replace:
            raise Conflict(f"course '{code}' exists; pass replace=true to overwrite its structure")
        from .knowledgemap import ConceptGraph
        units, comps = data.get("units") or [], data.get("competencies") or []
        names, edges = {}, []
        for u in units:
            for c in u.get("concepts") or []:
                nm = (c["name"] if isinstance(c, dict) else str(c)).strip()
                if nm.lower() in names:
                    raise ValidationError(f"duplicate concept '{nm}'")
                names[nm.lower()] = nm
        for u in units:
            for c in u.get("concepts") or []:
                if isinstance(c, dict):
                    for pre in c.get("prerequisites") or []:
                        if pre.lower() not in names:
                            raise ValidationError(f"concept '{c['name']}' lists unknown prerequisite '{pre}'")
                        edges.append((names[pre.lower()], c["name"].strip()))
        cyc = ConceptGraph.find_cycle(list(names.values()), edges)
        if cyc:
            raise ValidationError("prerequisite cycle in concepts", detail={"cycle": cyc})
        t = now()
        with self.db.transaction():
            if existing:
                cid = existing["id"]
                for tbl in ("edu_concept_edges", "edu_concepts", "edu_objectives", "edu_units", "edu_competencies"):
                    self.db.execute(f"DELETE FROM {tbl} WHERE course_id=?", [cid])
                self.db.update("edu_courses", {"title": data["title"], "subject": data.get("subject", "general"), "level": data.get("level"), "programme": data.get("programme"),
                                               "description": data.get("description", ""), "language": data.get("language", "en"), "updated_at": t}, "id=?", [cid])
            else:
                cid = new_id("crs")
                self.db.insert("edu_courses", {"id": cid, "tenant_id": p.tenant_id, "code": code, "title": data["title"], "subject": data.get("subject", "general"), "level": data.get("level"),
                                               "programme": data.get("programme"), "description": data.get("description", ""), "language": data.get("language", "en"),
                                               "document_ids": jdumps(data.get("document_ids") or []), "created_by": p.user_id, "created_at": t, "updated_at": t})
            cmap: dict[str, str] = {}
            n_obj = 0
            for i, u in enumerate(units, 1):
                uid = new_id("unt")
                self.db.insert("edu_units", {"id": uid, "tenant_id": p.tenant_id, "course_id": cid, "ordinal": i, "title": u["title"], "description": u.get("description"),
                                             "weight": float(u.get("weight", 1.0)), "hours": u.get("hours")})
                for j, o in enumerate(u.get("objectives") or [], 1):
                    txt = o if isinstance(o, str) else o["text"]
                    lvl, verb, _ = bloom_of(txt)
                    self.db.insert("edu_objectives", {"id": new_id("obj"), "tenant_id": p.tenant_id, "course_id": cid, "unit_id": uid, "code": f"U{i}.{j}", "text": txt,
                                                      "bloom_level": lvl, "bloom_verb": verb, "source": "manual", "created_at": t})
                    n_obj += 1
                for c in u.get("concepts") or []:
                    d = c if isinstance(c, dict) else {"name": c}
                    k = new_id("cpt")
                    cmap[d["name"].strip().lower()] = k
                    self.db.insert("edu_concepts", {"id": k, "tenant_id": p.tenant_id, "course_id": cid, "unit_id": uid, "name": d["name"].strip(), "description": d.get("description"),
                                                    "bloom_level": d.get("bloom_level"), "importance": float(d.get("importance", 0.5)), "aliases": jdumps(d.get("aliases") or []), "created_at": t})
            for a, b in edges:
                self.db.insert("edu_concept_edges", {"id": new_id("edg"), "tenant_id": p.tenant_id, "course_id": cid, "src": cmap[a.lower()], "dst": cmap[b.lower()], "kind": "prerequisite", "weight": 1.0, "source": "import"})
            for comp in comps:
                self._insert_competency(p, cid, comp, t)
        self.app.audit.record("edu.curriculum.import", actor=p.user_id, tenant_id=p.tenant_id, target=cid, detail={"units": len(units), "objectives": n_obj, "concepts": len(names), "competencies": len(comps)})
        return {"course": self.course(p, cid), "units": len(units), "objectives": n_obj, "concepts": len(names), "prerequisite_edges": len(edges), "competencies": len(comps)}

    def _insert_competency(self, p: Principal, cid: str, comp: dict, t: float):
        if not comp.get("code") or not comp.get("title"):
            raise ValidationError("competency needs code and title")
        elements = []
        for ei, el in enumerate(comp.get("elements") or [], 1):
            crit = []
            for ci, cr in enumerate(el.get("criteria") or [], 1):
                crit.append({"code": cr.get("code") if isinstance(cr, dict) and cr.get("code") else f"{el.get('code', ei)}.{ci}", "text": cr["text"] if isinstance(cr, dict) else str(cr)})
            elements.append({"code": str(el.get("code", ei)), "title": el.get("title", ""), "criteria": crit})
        self.db.insert("edu_competencies", {"id": new_id("cmp"), "tenant_id": p.tenant_id, "course_id": cid, "code": comp["code"], "title": comp["title"],
                                            "description": comp.get("description"), "elements": jdumps(elements), "level": comp.get("level"), "required": int(comp.get("required", True)), "created_at": t})

    # ------------------------------------------------------------------ reads
    def units(self, course_id: str) -> list[dict]:
        return self.db.query("SELECT * FROM edu_units WHERE course_id=? ORDER BY ordinal", [course_id])

    def objectives(self, course_id: str, unit_id: str | None = None) -> list[dict]:
        sql, prm = "SELECT * FROM edu_objectives WHERE course_id=?", [course_id]
        if unit_id:
            sql, prm = sql + " AND unit_id=?", prm + [unit_id]
        return self.db.query(sql + " ORDER BY code", prm)

    def concepts(self, course_id: str, unit_id: str | None = None) -> list[dict]:
        sql, prm = "SELECT * FROM edu_concepts WHERE course_id=?", [course_id]
        if unit_id:
            sql, prm = sql + " AND unit_id=?", prm + [unit_id]
        rows = self.db.query(sql + " ORDER BY name", prm)
        for r in rows:
            r["aliases"] = jloads(r["aliases"], [])
        return rows

    def competencies(self, course_id: str) -> list[dict]:
        rows = self.db.query("SELECT * FROM edu_competencies WHERE course_id=? ORDER BY code", [course_id])
        for r in rows:
            r["elements"] = jloads(r["elements"], [])
        return rows

    def outline(self, p: Principal, course_id: str) -> dict:
        c = self.require_member(p, course_id)
        us = self.units(course_id)
        obj_by_unit: dict[str, list] = {}
        for o in self.objectives(course_id):
            obj_by_unit.setdefault(o["unit_id"] or "", []).append(o)
        cpt_by_unit: dict[str, list] = {}
        for k in self.concepts(course_id):
            cpt_by_unit.setdefault(k["unit_id"] or "", []).append({"id": k["id"], "name": k["name"]})
        return {"course": c, "units": [{**u, "objectives": obj_by_unit.get(u["id"], []), "concepts": cpt_by_unit.get(u["id"], [])} for u in us],
                "unassigned_objectives": obj_by_unit.get("", []), "competencies": self.competencies(course_id)}

    # ------------------------------------------------------------------ EDU005 recognition
    def recognize(self, p: Principal, *, text: str | None = None, document_ids: list[str] | None = None, course_id: str | None = None, use_model: bool = False,
                  save: bool = False, create_units: bool = True) -> dict:
        if not text and not document_ids:
            raise ValidationError("provide 'text' or 'document_ids'")
        if text is None:
            text = self.grounder.source_text(p, document_ids or [], max_chars=60000)
        objs = recognize_objectives(text)
        method = "rules"
        if use_model:
            known = {fingerprint(o.text) for o in objs}
            res = self.llm.structured(p, "objectives_extract", "Extract the learning objectives/outcomes that the syllabus text below states or clearly implies. Each must start with an observable action verb "
                                      "(e.g. 'Calculate ...') and keep the original meaning. Do not invent topics that the text does not cover.\n\nTEXT:\n" + text[:9000],
                                      {"type": "object", "required": ["objectives"], "properties": {"objectives": {"type": "array", "items": {"type": "object", "required": ["text"], "properties": {
                                          "text": {"type": "string", "minLength": 8, "maxLength": 300}, "unit": {"type": "string"}}}}}}, temperature=0.1, soft=True)
            extra = 0
            for o in (res.data or {}).get("objectives", []) if isinstance(res.data, dict) else []:
                t = _clean(o.get("text", ""))
                if len(t.split()) < 3 or fingerprint(t) in known:
                    continue
                if not self._supported_by_text(t, text):
                    continue                                   # drop objectives the source text does not support (anti-hallucination)
                lvl, verb, conf = bloom_of(t)
                objs.append(RecognizedObjective(t, lvl, verb, verb not in NON_MEASURABLE, round(min(conf, 0.6), 2), o.get("unit"), None, 10 ** 9))
                known.add(fingerprint(t)); extra += 1
            method = f"rules+model(+{extra})"
        out = {"method": method, "count": len(objs), "objectives": [o.to_dict() for o in objs],
               "by_bloom": {b: sum(1 for o in objs if o.bloom_level == b) for b in BLOOM_LEVELS}, "not_measurable": sum(1 for o in objs if not o.measurable)}
        if save:
            if not course_id:
                raise ValidationError("course_id is required to save objectives")
            out["saved"] = self._save_recognized(p, course_id, objs, create_units)
        return out

    @staticmethod
    def _supported_by_text(obj: str, text: str, min_cover: float = 0.5) -> bool:
        from .common import stems
        ts, tx = set(stems(obj)), set(stems(text))
        return bool(ts) and len(ts & tx) / len(ts) >= min_cover

    def _save_recognized(self, p: Principal, course_id: str, objs: list[RecognizedObjective], create_units: bool) -> int:
        self._staff(p)
        self.course(p, course_id)
        units = {u["title"].lower(): u["id"] for u in self.units(course_id)}
        have = {fingerprint(o["text"]) for o in self.objectives(course_id)}
        n, t = 0, now()
        for o in objs:
            if fingerprint(o.text) in have:
                continue
            uid = None
            if o.unit_hint:
                uid = units.get(o.unit_hint.lower())
                if uid is None and create_units:
                    uid = new_id("unt")
                    self.db.insert("edu_units", {"id": uid, "tenant_id": p.tenant_id, "course_id": course_id, "ordinal": len(units) + 1, "title": o.unit_hint, "weight": 1.0})
                    units[o.unit_hint.lower()] = uid
            idx = self.db.scalar("SELECT COUNT(*) FROM edu_objectives WHERE course_id=? AND unit_id IS ?", [course_id, uid], default=0) + 1
            self.db.insert("edu_objectives", {"id": new_id("obj"), "tenant_id": p.tenant_id, "course_id": course_id, "unit_id": uid, "code": f"R{idx}", "text": o.text, "bloom_level": o.bloom_level,
                                              "bloom_verb": o.verb, "source": "recognized", "created_at": t})
            n += 1
        return n

    def check_objective(self, text: str) -> dict:
        return objective_quality(text)

    # ------------------------------------------------------------------ EDU003 course-aware context
    def context(self, p: Principal, course_id: str, *, query: str | None = None, unit_id: str | None = None, retrieve: bool = True, top_k: int = 4) -> dict:
        """Everything an assistant needs to answer *within* a course: the best-matching unit, ranked objectives and concepts, the learner's
        standing on those concepts, upcoming assessment windows, and (optionally) permission-filtered passages pinned to the course documents."""
        c = self.require_member(p, course_id)
        us = self.units(course_id)
        objs, cpts = self.objectives(course_id), self.concepts(course_id)
        unit = next((u for u in us if u["id"] == unit_id), None) if unit_id else None
        if unit_id and unit is None:
            raise NotFound("unit not found in this course")
        if query and us and unit is None:
            texts = [u["title"] + " " + (u["description"] or "") + " " + " ".join(o["text"] for o in objs if o["unit_id"] == u["id"]) + " " + " ".join(k["name"] for k in cpts if k["unit_id"] == u["id"]) for u in us]
            sims = tfidf_cosine(texts, query)
            best = max(range(len(us)), key=lambda i: sims[i])
            if sims[best] > 0.05:
                unit = {**us[best], "match_score": sims[best]}
        scope_o = [o for o in objs if not unit or o["unit_id"] == unit["id"]]
        scope_c = [k for k in cpts if not unit or k["unit_id"] == unit["id"]]
        if query and scope_o:
            sims = tfidf_cosine([o["text"] for o in scope_o], query)
            scope_o = [o for _, o in sorted(zip(sims, scope_o), key=lambda x: -x[0]) if _ > 0][:6] or scope_o[:6]
        if query and scope_c:
            sims = tfidf_cosine([k["name"] + " " + (k["description"] or "") for k in scope_c], query)
            scope_c = [k for s, k in sorted(zip(sims, scope_c), key=lambda x: -x[0]) if s > 0][:8] or scope_c[:8]
        mastery = {r["concept_id"]: r for r in self.db.query("SELECT * FROM edu_mastery WHERE user_id=? AND course_id=?", [p.user_id, course_id])}
        t = now()
        windows = self.db.query("SELECT id,title,starts_at,ends_at,policy FROM edu_assessment_windows WHERE course_id=? AND ends_at>? ORDER BY starts_at LIMIT 5", [course_id, t])
        g = self.grounder.retrieve(p, query, course_id=course_id, top_k=top_k) if (query and retrieve) else None
        return {"course": {k: c[k] for k in ("id", "code", "title", "subject", "level", "programme", "language")}, "unit": unit, "objectives": scope_o,
                "concepts": [{"id": k["id"], "name": k["name"], "p_known": round(mastery[k["id"]]["p_known"], 3) if k["id"] in mastery else None} for k in scope_c],
                "assessment_windows": [{**w, "live": w["starts_at"] <= t <= w["ends_at"]} for w in windows],
                "grounding": g.to_dict() if g else None, "passages": [{"marker": x.marker, "title": x.hit.title, "text": x.text[:700]} for x in (g.passages if g else [])]}

    def prompt_block(self, ctx: dict) -> str:
        """Compact text rendering of `context()` for inclusion in a model prompt."""
        lines = [f"Course: {ctx['course']['code']} - {ctx['course']['title']} ({ctx['course']['subject']}{', ' + ctx['course']['level'] if ctx['course'].get('level') else ''})"]
        if ctx.get("unit"):
            lines.append(f"Current unit: {ctx['unit']['title']}")
        if ctx.get("objectives"):
            lines.append("Learning objectives in scope:\n" + "\n".join(f"- {o['text']} [{o.get('bloom_level') or '?'}]" for o in ctx["objectives"]))
        if ctx.get("concepts"):
            lines.append("Concepts in scope (learner mastery): " + ", ".join(f"{k['name']} ({'new' if k['p_known'] is None else str(round(k['p_known'] * 100)) + '%'})" for k in ctx["concepts"]))
        return "\n".join(lines)
