"""RES002 Research Topic Discovery and RES003 Research Question Generation.

Topic discovery clusters the material the user can already see (project sources, working documents, knowledge-base hits for the interests) and proposes topics from each cluster's key
phrases, scored for relevance to the stated interests, novelty (how thinly the corpus covers it) and feasibility (how much material exists and how focused the phrase is).  When the
corpus is too small it says so and falls back to a seed bank of business-research topics instead of pretending.  The model may re-phrase a topic title, but only if the title still uses the
cluster's own terms.

Question generation produces candidate questions from templates (deterministic) or the model, then *evaluates every question the same way*: well-formedness, single question, researchable
(no 'should'), vague terms, variables extracted from the wording, type, and FINER-style scores (feasible, novel, ethical, relevant) with concrete rewrite hints and a matching objective.
"""
from __future__ import annotations
import math
import re
from collections import Counter

from ..ai.textkit import cluster_terms, cosine, kmeans, nstems, rake, tfidf_vectors
from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import NotFound, ValidationError
from .common import Analyses, Projects, ResLLM

SEED_TOPICS = {
    "accounting": ["The effect of IFRS adoption on the quality of financial reporting in Kenyan SMEs", "Digital bookkeeping tools and financial record keeping among micro-enterprises", "Internal controls and fraud prevention in SACCOs"],
    "finance": ["Mobile money use and savings behaviour among youth in Kenya", "Financial literacy and loan repayment performance in microfinance institutions", "Digital lending apps and household over-indebtedness"],
    "marketing": ["Social media marketing and customer retention in Kenyan retail businesses", "Customer satisfaction and brand loyalty in the telecommunications sector", "Influencer marketing and purchase intention among university students"],
    "management": ["Leadership style and employee performance in public sector organisations", "Strategic planning and organisational performance of TVET institutions", "Remote work practices and productivity in Kenyan SMEs"],
    "human resources": ["Training and development and employee retention in hospitality firms", "Performance appraisal fairness and employee motivation", "Employee wellness programmes and absenteeism"],
    "entrepreneurship": ["Business incubation and survival of start-ups in Kenya", "Women's access to credit and growth of micro-enterprises", "Entrepreneurial education and venture creation intentions among TVET graduates"],
    "ict": ["Adoption of cloud accounting software by small businesses", "E-learning platforms and learner engagement in technical colleges", "Cybersecurity awareness among mobile money agents"],
    "supply chain": ["Procurement practices and service delivery in county governments", "Inventory management systems and stock-out reduction in retail", "Supplier relationship management and firm performance"],
    "education": ["Competency-based curriculum implementation in TVET colleges", "Assessment feedback and student achievement in business studies", "Industry attachment and graduate employability"]}
TYPE_CUES = [("causal", r"\b(?:effect|impact|influence|affect|cause|lead to|result in|improve|determine)\b"), ("relationship", r"\b(?:relationship|association|correlation|link|related to)\b"), ("comparative", r"\b(?:differ|difference|compare|comparison|versus|between .{2,40} and)\b"),
             ("evaluative", r"\b(?:how effective|effectiveness|evaluate|success of|performance of|adequate)\b"), ("exploratory", r"\b(?:how do|how does|why|experience|perceive|perception|understand|explore|meaning|barriers?|challenges?)\b"), ("descriptive", r"\b(?:what is|what are|level of|extent of|prevalence|how many|how much|proportion)\b")]
VAGUE = ["good", "bad", "better", "best", "worse", "successful", "effective", "impact", "things", "issues", "problems", "many", "some", "a lot", "important", "significant"]
SENSITIVE = ["hiv", "abuse", "rape", "violence", "suicide", "mental", "disability", "refugee", "sexual", "criminal", "corruption", "minor", "child", "bribe", "drug"]
Q_SCHEMA = {"type": "object", "required": ["questions"], "properties": {"questions": {"type": "array", "items": {"type": "object", "required": ["question"], "properties": {"question": {"type": "string", "minLength": 15}, "type": {"type": "string"}}}}}}
T_SCHEMA = {"type": "object", "required": ["title"], "properties": {"title": {"type": "string", "minLength": 15}}}


def classify_question(q: str) -> str:
    low = q.lower()
    for name, rx in TYPE_CUES:
        if re.search(rx, low):
            return name
    return "unclassified"


def variables_of(q: str) -> dict:
    out = {}
    m = re.search(r"(?i)\b(?:effect|impact|influence)s? of (?P<iv>.{3,80}?) (?:on|upon|to) (?P<dv>.{3,80}?)(?: among| in| of| for|\?|$)", q)
    if m:
        out = {"independent": m.group("iv").strip(), "dependent": m.group("dv").strip()}
    else:
        m = re.search(r"(?i)\b(?:relationship|association|link|correlation) between (?P<a>.{3,80}?) and (?P<b>.{3,80}?)(?: among| in| of| for|\?|$)", q)
        if m:
            out = {"variable_a": m.group("a").strip(), "variable_b": m.group("b").strip()}
        else:
            m = re.search(r"(?i)\bdifference in (?P<dv>.{3,80}?) between (?P<g1>.{3,60}?) and (?P<g2>.{3,60}?)(?: in| among|\?|$)", q)
            if m:
                out = {"dependent": m.group("dv").strip(), "group_1": m.group("g1").strip(), "group_2": m.group("g2").strip()}
    pop = re.search(r"(?i)\b(?:among|for|of) ((?:[A-Za-z\-]+ ){0,4}(?:students|employees|managers|owners|customers|firms|businesses|enterprises|SMEs|MSMEs|SACCOs|households|farmers|traders|graduates|teachers|trainers|institutions|colleges|women|youth|members))\b", q)
    ctx = re.search(r"(?i)\b(?:in|within|across) ((?:[A-Z][a-z]+ ?){1,3}(?:County|Kenya|Nairobi|Thika|Mombasa|Nakuru|Kisumu|East Africa)?)", q)
    if pop:
        out["population"] = pop.group(1)
    if ctx:
        out["context"] = ctx.group(1).strip()
    return out


def objective_for(q: str) -> str:
    t = classify_question(q)
    core = re.sub(r"(?i)^(?:what|how|to what extent|is there|does|do|are|is|why)\s+(?:is|are|does|do|has|have|the)?\s*", "", q.strip().rstrip("?"))
    verb = {"causal": "determine", "relationship": "establish", "comparative": "compare", "evaluative": "evaluate", "exploratory": "explore", "descriptive": "assess"}.get(t, "examine")
    return f"To {verb} {core[0].lower() + core[1:] if core else 'the phenomenon'}"


def evaluate_question(q: str, *, existing: list[str] | None = None, titles: list[str] | None = None, context: str = "") -> dict:
    q = q.strip()
    issues, hints = [], []
    n = len(q.split())
    well = q.endswith("?") and 8 <= n <= 35
    if not q.endswith("?"):
        issues.append("a research question should end with a question mark"); hints.append("phrase it as a question")
    if n < 8:
        issues.append("too short to be specific"); hints.append("name the variables, the population and the setting")
    if n > 35:
        issues.append("too long; it probably contains more than one question"); hints.append("split it into separate questions")
    if q.count("?") > 1 or re.search(r"(?i)\band how\b|\band what\b|\band why\b", q):
        issues.append("seems to ask more than one question"); hints.append("keep one question per sentence")
    if re.search(r"(?i)\bshould\b|\bought to\b|\bbetter than\b(?! .* in terms)", q):
        issues.append("asks for an opinion or a value judgement rather than something that can be investigated"); hints.append("replace 'should' with 'to what extent' or 'how'")
    if re.match(r"(?i)^(?:is|are|does|do|can|will|has|have)\b", q) and classify_question(q) not in ("comparative",):
        issues.append("a yes/no question gives little information"); hints.append("start with 'To what extent', 'How' or 'What'")
    vague = [w for w in VAGUE if re.search(r"\b" + re.escape(w) + r"\b", q, re.I)]
    if vague:
        issues.append(f"vague words: {', '.join(vague[:4])}"); hints.append("define how each vague term will be measured")
    qtype, var = classify_question(q), variables_of(q)
    if qtype == "causal" and "independent" not in var:
        issues.append("looks causal but the cause and effect are not clearly stated"); hints.append("use the form 'What is the effect of X on Y among P in C?'")
    if not var.get("population") and not var.get("context"):
        issues.append("no population or setting named"); hints.append("add who (e.g. SACCO members) and where (e.g. Thika) the study covers")
    low = q.lower()
    sens = [w for w in SENSITIVE if re.search(r"\b" + w, low)]
    stems_q = set(nstems(q))
    novelty = 1.0
    refs = [e for e in (existing or [])] + [t for t in (titles or [])]
    if refs and stems_q:
        vecs, _ = tfidf_vectors([q] + refs)
        novelty = round(1 - max(cosine(vecs[0], v) for v in vecs[1:]), 2)
    relevance = None
    if context:
        ctx = set(nstems(context))
        relevance = round(min(1.0, len(stems_q & ctx) / max(1, min(len(ctx), 6)) * 1.5), 2)
    feasible = 0.3 + (0.2 if var.get("population") else 0) + (0.2 if var.get("context") else 0) + (0.15 if 10 <= n <= 28 else 0) + (0.15 if not vague else 0)
    ethical = 1.0 - min(0.8, 0.25 * len(sens))
    scores = {"feasible": round(min(feasible, 1.0), 2), "novel": novelty, "ethical": round(ethical, 2), "relevant": relevance}
    avail = [v for v in scores.values() if v is not None]
    overall = round(sum(avail) / len(avail) - 0.08 * len(issues), 2)
    return {"question": q, "well_formed": well and not issues[:0], "type": qtype, "variables": var, "issues": issues, "improvements": list(dict.fromkeys(hints)), "sensitive_terms": sens, "scores": scores, "overall": max(0.0, overall), "objective": objective_for(q),
            "ethics_note": "sensitive topic: plan consent, anonymity and referral support" if sens else None}


def template_questions(topic: str, *, iv: str | None, dv: str | None, population: str | None, context: str | None, group_a: str | None, group_b: str | None, rq_types: list[str] | None) -> list[dict]:
    pop = f" among {population}" if population else ""
    ctx = f" in {context}" if context else ""
    t = topic.strip().rstrip(".")
    out = []
    want = set(rq_types or ["descriptive", "relationship", "causal", "comparative", "exploratory", "evaluative"])
    if "descriptive" in want:
        out.append(("descriptive", f"What is the level of {dv or t}{pop}{ctx}?"))
    if "relationship" in want and iv and dv:
        out.append(("relationship", f"What is the relationship between {iv} and {dv}{pop}{ctx}?"))
    if "causal" in want and iv and dv:
        out.append(("causal", f"What is the effect of {iv} on {dv}{pop}{ctx}?"))
    if "comparative" in want and dv and group_a and group_b:
        out.append(("comparative", f"Is there a difference in {dv} between {group_a} and {group_b}{ctx}?"))
    if "exploratory" in want:
        out.append(("exploratory", f"How do {population or 'participants'} experience {iv or t}{ctx}?"))
        out.append(("exploratory", f"What challenges do {population or 'organisations'} face in relation to {iv or t}{ctx}?"))
    if "evaluative" in want and (iv or t):
        out.append(("evaluative", f"How effective is {iv or t} in improving {dv or 'performance'}{pop}{ctx}?"))
    return [{"question": re.sub(r"\s+", " ", q), "type": ty, "source": "template"} for ty, q in out]


class TopicsService:
    def __init__(self, app, projects: Projects, analyses: Analyses):
        self.app, self.db, self.pr, self.an, self.llm = app, app.db, projects, analyses, ResLLM(app)

    # ---------------------------------------------------------------- RES002
    def _corpus(self, p: Principal, project_id: str | None, interests: str) -> list[dict]:
        docs = []
        if project_id:
            for r in self.db.query("SELECT cite_key, data, text FROM res_sources WHERE project_id=?", [project_id]):
                d = jloads(r["data"], {})
                docs.append({"ref": f"[{r['cite_key']}]", "title": d.get("title") or r["cite_key"], "text": (d.get("title") or "") + ". " + (d.get("abstract") or "") + " " + r["text"][:3000]})
        try:
            for r in self.app.doc.search.search(p, interests, limit=15)["results"]:
                docs.append({"ref": f"doc:{r['title']}", "title": r["title"], "text": r["title"] + ". " + r["snippet"]["text"]})
        except Exception:
            pass
        k = getattr(self.app, "knowledge", None)
        if k is not None:
            try:
                seen = set()
                for h in k.search.keyword(p, interests, top_k=20):
                    d = h.to_dict(with_text=True) if hasattr(h, "to_dict") else {}
                    did = d.get("document_id")
                    if did and did not in seen:
                        seen.add(did)
                        docs.append({"ref": f"kb:{d.get('title') or did}", "title": d.get("title") or did, "text": (d.get("title") or "") + ". " + (d.get("text") or "")[:1500]})
            except Exception:
                pass
        return docs

    def discover(self, p: Principal, interests: str, *, project_id: str | None = None, programme: str | None = None, k: int = 6, use_model: bool = False) -> dict:
        p.require("res.use")
        if project_id:
            self.pr.project(p, project_id)
        interests = (interests or "").strip()
        if len(interests) < 5:
            raise ValidationError("describe your interests (at least a few words)")
        docs = self._corpus(p, project_id, interests + (" " + programme if programme else ""))
        topics, mode, note = [], "corpus", None
        if len(docs) >= 5:
            texts = [d["text"] for d in docs]
            vecs, _ = tfidf_vectors(texts + [interests])
            iv, dv = vecs[-1], vecs[:-1]
            kk = max(2, min(k, len(docs) // 2))
            labels = kmeans(dv, kk)
            terms = cluster_terms(texts, labels, 6)
            sizes = Counter(labels)
            for c in sorted(set(labels), key=lambda x: -sizes[x]):
                members = [i for i in range(len(docs)) if labels[i] == c]
                phrases = [ph for ph, _ in rake(" ".join(texts[i] for i in members), 5, 4)]
                rel = max(cosine(iv, dv[i]) for i in members)
                novelty = 1 - sizes[c] / len(docs)
                phrase = phrases[0] if phrases else " ".join(terms[c][:3])
                words = len(phrase.split())
                feas = min(1.0, 0.3 + 0.12 * len(members)) * (1.0 if 2 <= words <= 4 else 0.8) + (0.1 if re.search(r"(?i)kenya|county|nairobi|sacco|m-pesa|msme", " ".join(texts[i] for i in members)) else 0)
                topics.append({"title": phrase.title(), "key_phrases": phrases[:5], "terms": terms[c], "documents": [{"ref": docs[i]["ref"], "title": docs[i]["title"]} for i in members[:5]], "size": len(members),
                                "scores": {"relevance": round(rel, 3), "novelty": round(novelty, 3), "feasibility": round(min(1.0, feas), 3)}, "rationale": [f"{len(members)} document(s) share these terms: {', '.join(terms[c][:4])}", "candidate phrase taken from the cluster's own key phrases"]})
        else:
            mode, note = "seed-bank", f"only {len(docs)} relevant document(s) were found, too few to find topics from; showing established business-research topics that match your interests instead"
            iv_stems = set(nstems(interests + " " + (programme or "")))
            for disc, titles in SEED_TOPICS.items():
                for t in titles:
                    ov = len(set(nstems(t + " " + disc)) & iv_stems) / max(1, len(iv_stems))
                    if ov > 0 or not iv_stems:
                        topics.append({"title": t, "key_phrases": [disc], "terms": [], "documents": [], "size": 0, "scores": {"relevance": round(min(1.0, ov * 1.5), 3), "novelty": 0.5, "feasibility": 0.7}, "rationale": [f"seed topic in {disc}; matches {int(ov * 100)}% of your interest terms"]})
            if not topics:
                topics = [{"title": t, "key_phrases": [d], "terms": [], "documents": [], "size": 0, "scores": {"relevance": 0.1, "novelty": 0.5, "feasibility": 0.7}, "rationale": ["general suggestion"]} for d, ts in list(SEED_TOPICS.items())[:3] for t in ts[:1]]
        for t in topics:
            s = t["scores"]
            t["overall"] = round(0.45 * s["relevance"] + 0.25 * s["novelty"] + 0.30 * s["feasibility"], 3)
        topics.sort(key=lambda t: -t["overall"])
        model_meta = None
        if use_model and mode == "corpus":
            for t in topics[:5]:
                r = self.llm.structured(p, "topic-title", f"Write one specific research topic title (max 18 words) for a business-college student about: {', '.join(t['key_phrases'][:3])}. Interests: {interests[:200]}", T_SCHEMA, classification="internal", max_tokens=100, soft=True,
                                        validators=[lambda d, t=t: [] if set(nstems(d.get("title", ""))) & set(nstems(" ".join(t["terms"] + t["key_phrases"]))) and len(d.get("title", "").split()) <= 22 else ["the title must use the cluster's own terms and be at most 22 words"]])
                if isinstance(r.data, dict) and r.data.get("title") and set(nstems(r.data["title"])) & set(nstems(" ".join(t["terms"] + t["key_phrases"]))):
                    t["suggested_title"] = r.data["title"].strip()
                model_meta = {"model": r.model}
        out = {"mode": mode, "note": note, "interests": interests, "corpus_size": len(docs), "topics": topics[:max(1, min(k, 12))], "model": model_meta}
        if project_id:
            self.an.put(p, project_id, "topics", None, {"mode": mode, "topics": [{"title": t["title"], "overall": t["overall"]} for t in out["topics"]]})
            self.pr.log(p, project_id, "topics.discovered", None, {"mode": mode, "n": len(out["topics"])})
        return out

    # ---------------------------------------------------------------- RES003
    def evaluate(self, p: Principal, question: str, *, project_id: str | None = None) -> dict:
        p.require("res.use")
        existing, titles, context = [], [], ""
        if project_id:
            pr = self.pr.project(p, project_id)
            existing = [r["text"] for r in self.db.query("SELECT text FROM res_questions WHERE project_id=?", [project_id])]
            titles = [jloads(r["data"], {}).get("title", "") for r in self.db.query("SELECT data FROM res_sources WHERE project_id=?", [project_id])]
            context = pr["title"] + " " + (pr["description"] or "")
        return evaluate_question(question, existing=[e for e in existing if e.strip() != question.strip()], titles=titles, context=context)

    def generate(self, p: Principal, topic: str, *, project_id: str | None = None, n: int = 6, iv: str | None = None, dv: str | None = None, population: str | None = None, context: str | None = None,
                 group_a: str | None = None, group_b: str | None = None, rq_types: list[str] | None = None, use_model: bool = False, save: bool = False) -> dict:
        p.require("res.use")
        if len(topic.strip()) < 5:
            raise ValidationError("give a topic (at least a few words)")
        cands = template_questions(topic, iv=iv, dv=dv, population=population, context=context, group_a=group_a, group_b=group_b, rq_types=rq_types)
        model_meta = None
        if use_model:
            facts = f"Topic: {topic}. " + "; ".join(f"{k}: {v}" for k, v in (("independent variable", iv), ("dependent variable", dv), ("population", population), ("context", context)) if v)
            r = self.llm.structured(p, "rq-generate", f"Write {n} distinct researchable questions for a business-college research project. Each must be one question, name the population or setting, avoid yes/no and avoid 'should'. {facts}",
                                    Q_SCHEMA, classification="internal", max_tokens=700, soft=True,
                                    validators=[lambda d: [f"question {i + 1} does not end with '?'" for i, x in enumerate(d.get("questions", [])) if not x["question"].strip().endswith("?")]])
            model_meta = r.meta()
            tstems = set(nstems(topic + " " + (iv or "") + " " + (dv or "")))
            for x in (r.data or {}).get("questions", []) if isinstance(r.data, dict) else []:
                qq = x["question"].strip()
                if qq.endswith("?") and len(tstems & set(nstems(qq))) >= 1:
                    cands.append({"question": qq, "type": classify_question(qq), "source": "model"})
        seen, out = set(), []
        for c in cands:
            key = re.sub(r"\W+", " ", c["question"].lower()).strip()
            if key in seen:
                continue
            seen.add(key)
            ev = self.evaluate(p, c["question"], project_id=project_id)
            out.append({**c, **{k: ev[k] for k in ("type", "variables", "issues", "improvements", "scores", "overall", "objective", "sensitive_terms")}})
        out.sort(key=lambda x: (-x["overall"], x["question"]))
        out = out[:max(1, min(n, 20))]
        saved = []
        if save and project_id:
            self.pr.writable(p, project_id)
            for x in out:
                if not self.db.one("SELECT 1 FROM res_questions WHERE project_id=? AND lower(text)=?", [project_id, x["question"].lower()]):
                    qid = new_id("rq")
                    self.db.insert("res_questions", {"id": qid, "project_id": project_id, "tenant_id": p.tenant_id, "text": x["question"], "qtype": x["type"], "scores": jdumps({"scores": x["scores"], "overall": x["overall"], "objective": x["objective"]}), "status": "candidate", "created_by": p.user_id, "created_at": now()})
                    saved.append(qid)
        return {"topic": topic, "questions": out, "model": model_meta, "saved": saved}

    def questions(self, p: Principal, pid: str) -> list[dict]:
        self.pr.project(p, pid)
        return [{"id": r["id"], "text": r["text"], "type": r["qtype"], "status": r["status"], **jloads(r["scores"], {})} for r in self.db.query("SELECT * FROM res_questions WHERE project_id=? ORDER BY created_at", [pid])]

    def add_question(self, p: Principal, pid: str, text: str, status: str = "candidate") -> dict:
        self.pr.writable(p, pid)
        ev = self.evaluate(p, text, project_id=pid)
        qid = new_id("rq")
        self.db.insert("res_questions", {"id": qid, "project_id": pid, "tenant_id": p.tenant_id, "text": text.strip(), "qtype": ev["type"], "scores": jdumps({"scores": ev["scores"], "overall": ev["overall"], "objective": ev["objective"]}), "status": status, "created_by": p.user_id, "created_at": now()})
        return {"id": qid, **ev}

    def set_status(self, p: Principal, pid: str, qid: str, status: str) -> dict:
        self.pr.writable(p, pid)
        if status not in ("candidate", "selected", "rejected"):
            raise ValidationError("status must be candidate, selected or rejected")
        if not self.db.execute("UPDATE res_questions SET status=? WHERE id=? AND project_id=?", [status, qid, pid]):
            raise NotFound("question not found")
        return {"id": qid, "status": status}
