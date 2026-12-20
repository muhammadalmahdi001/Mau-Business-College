"""RES007 Research Source Discovery, RES008 Research Source Classification, RES009 Research Reliability Assessment.

Discovery searches the college's own material (project sources, working documents, the knowledge base) and, when an administrator enables it, the scholarly indexes Crossref and
OpenAlex over HTTPS.  Queries are sanitised before they leave the college (e-mail addresses, phone numbers and IDs are removed), results are normalised, de-duplicated by DOI/title,
ranked (relevance, recency, citations, agreement between providers) and every provider's failure is reported instead of hidden.

Classification assigns source type, discipline, level (primary/secondary/tertiary), study design (with the verbatim sentence that shows it) and a peer-review likelihood.
Reliability is CRAAP-style (currency, relevance, authority, accuracy, purpose): every sub-score lists the indicators that produced it, uncertainty is explicit, a retracted DOI or a
watch-listed publisher is a hard flag, and the result is an aid to judgement, never a verdict.
"""
from __future__ import annotations
import difflib
import html
import json
import math
import re
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from datetime import date

from ..ai.textkit import BM25, PATTERNS, nstems, rake
from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Conflict, NotFound, ValidationError
from .citations import to_ref
from .common import Analyses, Projects, ResLLM, usage

SYNONYMS = {"sacco": ["cooperative society", "savings and credit cooperative"], "mobile money": ["m-pesa", "digital payments"], "msme": ["small business", "small and medium enterprises", "sme"], "sme": ["msme", "small business"],
            "customer satisfaction": ["customer experience", "client satisfaction"], "employee performance": ["staff productivity", "job performance"], "financial literacy": ["financial inclusion", "money management skills"],
            "e-learning": ["online learning", "digital learning"], "entrepreneurship": ["startup", "business creation"], "procurement": ["supply chain", "purchasing"], "microfinance": ["microcredit", "small loans"],
            "tvet": ["technical and vocational education", "vocational training"], "e-commerce": ["online retail", "digital commerce"]}
TRUSTED_PUBLISHERS = ["elsevier", "springer", "wiley", "taylor & francis", "taylor and francis", "sage", "emerald", "oxford university press", "cambridge university press", "ieee", "acm", "jstor", "mdpi", "plos", "bmj", "nature",
                      "kenya institute for public policy research", "kippra", "kenya national bureau of statistics", "knbs", "central bank of kenya", "world bank", "imf", "oecd", "african economic research consortium", "aerc"]
TRUSTED_DOMAINS = (".ac.ke", ".go.ke", ".edu", ".gov", ".ac.uk", ".int", "worldbank.org", "imf.org", "oecd.org", "un.org", "ilo.org", "doi.org")
NEWS_DOMAINS = ("nation.africa", "standardmedia.co.ke", "businessdailyafrica.com", "the-star.co.ke", "bbc.", "reuters.", "cnn.", "theguardian.", "aljazeera.", "kenyans.co.ke", "citizen.digital")
SENSATIONAL = ["shocking", "miracle", "guaranteed", "secret", "revolutionary", "you won't believe", "amazing", "instantly", "get rich", "100% proven", "exposed", "scam alert", "must-see"]
PROMO = ["buy now", "limited offer", "sign up today", "click here", "our product", "our services", "contact us today", "discount"]
DISCIPLINES = {"accounting": ["accounting", "audit", "ifrs", "financial reporting", "bookkeeping", "taxation", "ledger"], "finance": ["finance", "investment", "interest rate", "capital", "banking", "credit", "microfinance", "sacco", "portfolio", "mobile money"],
               "marketing": ["marketing", "brand", "consumer", "customer satisfaction", "advertising", "segmentation", "retail"], "management": ["management", "leadership", "strategy", "organisational", "organizational", "governance", "performance"],
               "human resources": ["human resource", "employee", "recruitment", "training and development", "motivation", "talent", "workforce"], "entrepreneurship": ["entrepreneur", "startup", "start-up", "msme", "small business", "innovation", "incubat"],
               "ict": ["information technology", "software", "digital", "artificial intelligence", "machine learning", "cybersecurity", "e-commerce", "database", "cloud"], "economics": ["economic growth", "inflation", "gdp", "unemployment", "trade", "fiscal", "monetary"],
               "supply chain": ["supply chain", "procurement", "logistics", "inventory", "warehouse"], "education": ["education", "curriculum", "pedagogy", "learners", "teaching", "tvet", "assessment"], "law": ["act", "statute", "regulation", "court", "legal", "compliance"],
               "agriculture": ["agricultur", "farm", "crop", "livestock", "agribusiness"], "health": ["health", "clinical", "patients", "public health", "nutrition"]}
DESIGN_CUES = [
    ("systematic_review", 3, r"systematic (?:literature )?review|meta-analysis|prisma|scoping review|pooled (?:effect|estimate)"), ("randomised_trial", 3, r"randomi[sz]ed|randomly assigned|control group.{0,60}treatment group|rct\b"),
    ("quasi_experiment", 2.5, r"quasi-?experiment|non-?equivalent|difference-in-differences|pre-?test.{0,40}post-?test|interrupted time series"), ("cohort_longitudinal", 2, r"longitudinal|cohort|panel data|followed (?:up )?for|repeated measures"),
    ("cross_sectional_survey", 2.5, r"cross-?sectional|survey(?:ed)?|questionnaire|likert|respondents|self-administered"), ("case_study", 2, r"case study|case-study|single case|multiple case"),
    ("qualitative_interviews", 2.5, r"semi-?structured interview|in-depth interview|focus group|thematic analysis|grounded theory|purposive sampl|phenomenolog"), ("ethnography", 2, r"ethnograph|participant observation|field notes"),
    ("mixed_methods", 2.5, r"mixed[- ]methods?|sequential explanatory|convergent design|both quantitative and qualitative"), ("secondary_data", 2, r"secondary data|panel regression|time series data|world bank data|archival data|administrative data"),
    ("action_research", 2, r"action research|participatory action"), ("content_analysis", 2, r"content analysis|document analysis|textual analysis|discourse analysis"), ("conceptual_theoretical", 1.5, r"conceptual (?:paper|framework)|theoretical (?:paper|framework|model)|we propose a framework|this paper argues")]
LEVEL_DESIGNS = {"systematic_review": "secondary", "conceptual_theoretical": "secondary"}
SOURCE_RULES = [("legal", r"\b(?:act|regulations?|legal notice|gazette|statute|constitution)\b.{0,40}\b(?:19|20)\d{2}\b|kenya gazette|laws of kenya"), ("standard", r"\b(?:ISO|KS|IFRS|IAS|ISA)\s?\d{2,5}"), ("thesis", r"\b(?:thesis|dissertation)\b.{0,80}\b(?:submitted|partial fulfil)|master of|doctor of philosophy"),
                ("dataset", r"\bdata ?set\b|codebook|data dictionary|survey microdata"), ("conference", r"proceedings of|conference on|symposium|workshop on"), ("report", r"working paper|discussion paper|policy brief|annual report|technical report|white paper|situation analysis|baseline survey report")]


def sanitise_query(q: str) -> str:
    for key in ("email", "phone_ke", "kra_pin", "national_id", "url"):
        q = PATTERNS[key].sub(" ", q)
    return re.sub(r"\s+", " ", q).strip()[:200]


def _strip_jats(s: str | None) -> str | None:
    return html.unescape(re.sub(r"<[^>]+>", " ", s)).strip() if s else None


class Provider:
    name = "provider"

    def search(self, query: str, limit: int, filters: dict) -> list[dict]:
        raise NotImplementedError


def _http_json(url: str, timeout: float = 8.0, max_bytes: int = 2_000_000) -> dict:
    if not url.startswith(("https://", "http://")):
        raise ValueError("only http(s) URLs are allowed")
    req = urllib.request.Request(url, headers={"User-Agent": "SILAS-Research/1.0 (mailto:research@mau.ac.ke)", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:                      # noqa: S310 - scheme checked above, host comes from administrator configuration
        raw = r.read(max_bytes + 1)
    if len(raw) > max_bytes:
        raise ValueError("response too large")
    return json.loads(raw)


class CrossrefProvider(Provider):
    name = "crossref"

    def __init__(self, base: str = "https://api.crossref.org", mailto: str = "research@mau.ac.ke"):
        self.base, self.mailto = base.rstrip("/"), mailto

    def search(self, query, limit, filters):
        q = {"query": query, "rows": limit, "mailto": self.mailto}
        flt = []
        if filters.get("year_from"):
            flt.append(f"from-pub-date:{filters['year_from']}")
        if filters.get("year_to"):
            flt.append(f"until-pub-date:{filters['year_to']}")
        if flt:
            q["filter"] = ",".join(flt)
        data = _http_json(f"{self.base}/works?" + urllib.parse.urlencode(q))
        out = []
        for it in data.get("message", {}).get("items", []):
            title = (it.get("title") or [""])[0]
            if not title:
                continue
            year = ((it.get("issued") or {}).get("date-parts") or [[None]])[0][0]
            out.append({"provider": self.name, "title": html.unescape(title), "authors": [{"family": a.get("family", a.get("name", "")), "given": a.get("given", "")} for a in it.get("author", []) if a.get("family") or a.get("name")],
                        "year": str(year) if year else None, "container": (it.get("container-title") or [None])[0], "doi": it.get("DOI"), "url": it.get("URL"), "abstract": _strip_jats(it.get("abstract")),
                        "type": {"journal-article": "journal", "book": "book", "book-chapter": "chapter", "proceedings-article": "conference", "report": "report", "dissertation": "thesis", "posted-content": "preprint"}.get(it.get("type"), "other"),
                        "citations": it.get("is-referenced-by-count"), "open_access": None, "volume": it.get("volume"), "issue": it.get("issue"), "pages": it.get("page"), "publisher": it.get("publisher")})
        return out


class OpenAlexProvider(Provider):
    name = "openalex"

    def __init__(self, base: str = "https://api.openalex.org", mailto: str = "research@mau.ac.ke"):
        self.base, self.mailto = base.rstrip("/"), mailto

    @staticmethod
    def _abstract(inv: dict | None) -> str | None:
        if not inv:
            return None
        pos = {}
        for w, idxs in inv.items():
            for i in idxs:
                pos[i] = w
        return " ".join(pos[i] for i in sorted(pos))

    def search(self, query, limit, filters):
        q = {"search": query, "per-page": limit, "mailto": self.mailto}
        flt = []
        if filters.get("year_from"):
            flt.append(f"from_publication_date:{filters['year_from']}-01-01")
        if filters.get("year_to"):
            flt.append(f"to_publication_date:{filters['year_to']}-12-31")
        if filters.get("open_access_only"):
            flt.append("is_oa:true")
        if flt:
            q["filter"] = ",".join(flt)
        data = _http_json(f"{self.base}/works?" + urllib.parse.urlencode(q))
        out = []
        for it in data.get("results", []):
            title = it.get("title") or it.get("display_name")
            if not title:
                continue
            loc = (it.get("primary_location") or {}).get("source") or {}
            doi = (it.get("doi") or "")
            out.append({"provider": self.name, "title": title, "authors": [{"family": (a["author"]["display_name"] or "").split()[-1], "given": " ".join((a["author"]["display_name"] or "").split()[:-1])} for a in it.get("authorships", []) if a.get("author", {}).get("display_name")],
                        "year": str(it["publication_year"]) if it.get("publication_year") else None, "container": loc.get("display_name"), "doi": re.sub(r"^https?://doi\.org/", "", doi) or None, "url": (it.get("primary_location") or {}).get("landing_page_url") or it.get("id"),
                        "abstract": self._abstract(it.get("abstract_inverted_index")), "type": {"article": "journal", "book": "book", "book-chapter": "chapter", "dissertation": "thesis", "preprint": "preprint", "report": "report", "dataset": "dataset"}.get(it.get("type"), "other"),
                        "citations": it.get("cited_by_count"), "open_access": (it.get("open_access") or {}).get("is_oa"), "publisher": loc.get("host_organization_name")})
        return out


class DiscoveryService:
    def __init__(self, app, projects: Projects, analyses: Analyses, workspace):
        self.app, self.db, self.pr, self.an, self.ws, self.llm = app, app.db, projects, analyses, workspace, ResLLM(app)

    def providers(self) -> dict:
        cfg = self.app.config
        if not cfg.get("res.external_search", default=False):
            return {}
        out = {}
        for name, cls, key, default in (("crossref", CrossrefProvider, "res.crossref_url", "https://api.crossref.org"), ("openalex", OpenAlexProvider, "res.openalex_url", "https://api.openalex.org")):
            if name in cfg.get("res.providers", default=["crossref", "openalex"]):
                out[name] = cls(cfg.get(key, default=default))
        return out

    def expand(self, p: Principal, query: str, *, use_model: bool = False) -> dict:
        q = sanitise_query(query)
        if not q:
            raise ValidationError("query is empty after removing personal identifiers")
        variants, low = [q], q.lower()
        for k, syns in SYNONYMS.items():
            if re.search(r"\b" + re.escape(k) + r"\b", low):
                variants += [re.sub(r"\b" + re.escape(k) + r"\b", s, low) for s in syns[:2]]
        model_meta = None
        if use_model:
            r = self.llm.structured(p, "query-expand", f"Suggest up to 4 alternative search queries (2-6 words each) for finding scholarly sources about: {q}", {"type": "object", "required": ["queries"], "properties": {"queries": {"type": "array", "items": {"type": "string"}}}},
                                    classification="public", max_tokens=200, soft=True)
            model_meta = r.meta()
            base_terms = set(nstems(q))
            for s in (r.data or {}).get("queries", []) if isinstance(r.data, dict) else []:
                s = sanitise_query(str(s))
                if 1 <= len(s.split()) <= 6 and re.fullmatch(r"[A-Za-z0-9 \-'/&]+", s) and base_terms & set(nstems(s)):
                    variants.append(s)
        return {"original": query, "sanitised": q, "variants": list(dict.fromkeys(variants))[:6], "model": model_meta}

    def _internal(self, p: Principal, pid: str | None, query: str, limit: int) -> list[dict]:
        out = []
        try:
            for r in self.app.doc.search.search(p, query, limit=limit)["results"]:
                out.append({"provider": "documents", "title": r["title"], "authors": [], "year": None, "container": None, "doi": None, "url": None, "abstract": r["snippet"]["text"], "type": "report", "citations": None, "doc_file_id": r["file_id"], "internal_score": r["score"]})
        except Exception:
            pass
        k = getattr(self.app, "knowledge", None)
        if k is not None:
            try:
                seen = set()
                for h in k.search.keyword(p, query, top_k=limit * 2):
                    d = h.to_dict(with_text=True) if hasattr(h, "to_dict") else {}
                    did = d.get("document_id")
                    if did and did not in seen:
                        seen.add(did)
                        out.append({"provider": "knowledge-base", "title": d.get("title") or d.get("document_title") or did, "authors": [], "year": None, "container": None, "doi": None, "url": None, "abstract": (d.get("text") or "")[:400],
                                    "type": "policy", "citations": None, "kno_document_id": did, "internal_score": float(d.get("score", 0))})
            except Exception:
                pass
        return out[:limit * 2]

    def discover(self, p: Principal, query: str, *, project_id: str | None = None, limit: int = 10, year_from: int | None = None, year_to: int | None = None, source_types: list[str] | None = None,
                 open_access_only: bool = False, external: bool = True, use_model: bool = False) -> dict:
        p.require("res.use")
        if project_id:
            self.pr.project(p, project_id)
        exp = self.expand(p, query, use_model=use_model)
        filters = {"year_from": year_from, "year_to": year_to, "open_access_only": open_access_only}
        results, errors, used = [], [], ["internal"]
        for v in exp["variants"][:3]:
            results += self._internal(p, project_id, v, limit)
        provs = self.providers() if external else {}
        for name, prov in provs.items():
            used.append(name)
            for v in exp["variants"][:2]:
                try:
                    results += prov.search(v, limit, filters)
                except (urllib.error.URLError, OSError, ValueError, json.JSONDecodeError) as e:
                    errors.append({"provider": name, "query": v, "error": str(getattr(e, "reason", e))[:160]})
                    break
        if external and not provs:
            errors.append({"provider": "external", "error": "external scholarly search is disabled (an administrator can enable it with res.external_search)"})
        merged: list[dict] = []
        for r in results:
            if source_types and r.get("type") not in source_types:
                continue
            try:
                y = int(r["year"]) if r.get("year") else None
            except ValueError:
                y = None
            if y and ((year_from and y < year_from) or (year_to and y > year_to)):
                continue
            if open_access_only and r.get("open_access") is False:
                continue
            hit = None
            for m in merged:
                if (r.get("doi") and m.get("doi") and r["doi"].lower() == m["doi"].lower()) or difflib.SequenceMatcher(None, r["title"].lower(), m["title"].lower()).ratio() >= 0.92:
                    hit = m
                    break
            if hit:
                hit["providers"] = sorted(set(hit["providers"]) | {r["provider"]})
                for k in ("abstract", "doi", "url", "container", "citations", "year", "doc_file_id", "kno_document_id"):
                    if not hit.get(k) and r.get(k):
                        hit[k] = r[k]
                if not hit["authors"] and r["authors"]:
                    hit["authors"] = r["authors"]
            else:
                merged.append({**r, "providers": [r["provider"]]})
        existing = []
        if project_id:
            for s in self.db.query("SELECT cite_key, data FROM res_sources WHERE project_id=?", [project_id]):
                existing.append((s["cite_key"], jloads(s["data"], {})))
        corpus = [m["title"] + " " + (m.get("abstract") or "") for m in merged]
        bm = BM25(corpus) if corpus else None
        qterms = " ".join(exp["variants"])
        raw = dict(bm.search(qterms, limit=len(corpus))) if bm else {}
        top = max(raw.values()) if raw else 1.0
        this_year = date.today().year
        for i, m in enumerate(merged):
            rel = raw.get(i, 0.0) / top if top else 0.0
            try:
                age = this_year - int(m["year"]) if m.get("year") else None
            except ValueError:
                age = None
            rec = 0.5 if age is None else max(0.0, 1 - age / 25)
            cit = min(1.0, math.log1p(m["citations"]) / math.log1p(500)) if m.get("citations") else 0.0
            agree = min(1.0, (len(m["providers"]) - 1) / 2)
            m["score"] = round(0.6 * rel + 0.15 * rec + 0.15 * cit + 0.1 * agree, 4)
            m["in_project"] = next((k for k, d in existing if (m.get("doi") and d.get("doi") and m["doi"].lower() == str(d["doi"]).lower()) or difflib.SequenceMatcher(None, m["title"].lower(), (d.get("title") or "").lower()).ratio() >= 0.92), None)
            m.pop("provider", None)
        merged.sort(key=lambda m: -m["score"])
        self.db.insert("res_search_log", {"id": new_id("rsl"), "tenant_id": p.tenant_id, "user_id": p.user_id, "project_id": project_id, "query": exp["sanitised"], "providers": jdumps(used), "n_results": len(merged), "created_at": now()})
        self.app.metering.record("res.searches", 1, tenant_id=p.tenant_id, user_id=p.user_id)
        return {"query": exp, "providers_used": used, "errors": errors, "total": len(merged), "results": merged[:max(1, min(limit, 50))]}

    def add_result(self, p: Principal, pid: str, result: dict) -> dict:
        meta = {k: result.get(k) for k in ("title", "authors", "year", "container", "doi", "url", "abstract", "volume", "issue", "pages", "publisher", "citations", "open_access")}
        meta["type"] = result.get("type") or "journal"
        meta["authors"] = [a for a in (result.get("authors") or [])]
        return self.ws.add_source(p, pid, meta, text=result.get("abstract") or "", doc_file_id=result.get("doc_file_id"), kno_document_id=result.get("kno_document_id"))


# =============================================================================================== classification and reliability
def classify_source(meta: dict, text: str) -> dict:
    head = (meta.get("title") or "") + " " + (meta.get("container") or "") + " " + (meta.get("publisher") or "") + " " + text[:3000]
    low = head.lower()
    url = (meta.get("url") or "").lower()
    cues, stype = [], None
    for name, rx in SOURCE_RULES:
        m = re.search(rx, head, re.I)
        if m:
            cues.append({"cue": name, "evidence": m.group(0)[:80]})
            stype = stype or name
    if any(d in url for d in NEWS_DOMAINS):
        stype, cues = "news", cues + [{"cue": "news domain", "evidence": url[:60]}]
    declared = (meta.get("type") or "").lower()
    if not stype:
        if meta.get("doi") and re.search(r"journal|review|quarterly|letters|annals|transactions|bulletin|proceedings", (meta.get("container") or ""), re.I):
            stype, cues = "journal", cues + [{"cue": "DOI + journal title", "evidence": meta.get("container", "")[:60]}]
        elif re.search(r"\bisbn\b", head, re.I) or (meta.get("publisher") and not meta.get("container") and declared in ("book", "")):
            stype, cues = "book", cues + [{"cue": "ISBN/publisher without container"}]
        elif url and not meta.get("doi") and not meta.get("container"):
            stype, cues = "web", cues + [{"cue": "URL only"}]
        else:
            stype = declared if declared and declared != "other" else "journal" if meta.get("container") else "report"
    if any(url.endswith(t) or t in url for t in (".go.ke", ".gov")) and stype in ("web", "report"):
        cues.append({"cue": "government domain", "evidence": url[:60]})
    designs = []
    for name, w, rx in DESIGN_CUES:
        m = re.search(rx, text, re.I | re.S)
        if m:
            s0 = max(text.rfind(".", 0, m.start()) + 1, 0)
            s1 = text.find(".", m.end())
            designs.append({"design": name, "weight": w, "evidence": text[s0:(s1 + 1 if s1 > 0 else m.end() + 80)].strip()[:260], "start": s0})
    designs.sort(key=lambda d: (-d["weight"], d["start"]))
    if sum(1 for d in designs if d["design"] in ("cross_sectional_survey", "qualitative_interviews", "case_study")) >= 2 and len({d["design"] for d in designs} & {"cross_sectional_survey", "qualitative_interviews"}) == 2:
        designs.insert(0, {"design": "mixed_methods", "weight": 2.5, "evidence": "both survey and interview methods are reported", "start": 0})
    discip = {k: sum(low.count(w) for w in ws) for k, ws in DISCIPLINES.items()}
    disciplines = [k for k, v in sorted(discip.items(), key=lambda kv: -kv[1]) if v >= 2][:3]
    top = designs[0]["design"] if designs else None
    level = LEVEL_DESIGNS.get(top) or ("primary" if top else None)
    if stype in ("book",) and not top:
        level = "secondary"
    if re.search(r"\b(?:encyclopedia|handbook|dictionary|almanac|index of)\b", low):
        level = "tertiary"
    if stype in ("legal", "standard", "dataset") or (stype == "report" and not top):
        level = level or "primary"
    pr_signals = []
    score = 0.0
    if meta.get("doi"):
        score += 0.2; pr_signals.append("has a DOI")
    if stype == "journal":
        score += 0.25; pr_signals.append("published in a journal")
    if re.search(r"received[:\s].{0,40}accepted|accepted[:\s]\s*\d|peer[- ]review", text[:4000], re.I):
        score += 0.2; pr_signals.append("states received/accepted dates or peer review")
    if re.search(r"\babstract\b", text[:1500], re.I) and re.search(r"\bkeywords?\b", text[:3000], re.I):
        score += 0.1; pr_signals.append("has abstract and keywords")
    if len(re.findall(r"\(\w[\w\-]+(?: et al\.)?,? (?:19|20)\d{2}[a-z]?\)", text)) >= 8 or re.search(r"(?im)^\s*references\s*$", text):
        score += 0.15; pr_signals.append("has a reference list")
    pub = ((meta.get("publisher") or "") + " " + (meta.get("container") or "")).lower()
    if any(t in pub for t in TRUSTED_PUBLISHERS):
        score += 0.1; pr_signals.append("recognised scholarly publisher")
    if stype in ("news", "web", "dataset", "legal", "standard"):
        score = min(score, 0.15)
    return {"source_type": stype, "type_cues": cues, "disciplines": disciplines, "level": level, "designs": designs[:3], "peer_review_likelihood": round(min(score, 1.0), 2), "peer_review_signals": pr_signals,
            "note": "peer-review likelihood is an estimate from visible signals, not a confirmation"}


def _age_score(year: int | None, citations: int | None, stype: str) -> tuple[float | None, list[dict]]:
    if not year:
        return None, [{"signal": "no publication year", "effect": "unknown"}]
    age = date.today().year - year
    s = 1.0 if age <= 3 else 0.85 if age <= 5 else 0.6 if age <= 10 else 0.35 if age <= 20 else 0.15
    ind = [{"signal": f"published {age} year(s) ago", "effect": f"{s:.2f}"}]
    if citations and citations >= 500 and age > 10:
        s = max(s, 0.6); ind.append({"signal": f"{citations} citations: likely a foundational work", "effect": "age penalty reduced"})
    if stype in ("legal", "standard", "policy"):
        ind.append({"signal": "laws, standards and policies change; check that this version is still in force", "effect": "caution"})
    return s, ind


class ReliabilityService:
    def __init__(self, app, projects: Projects, analyses: Analyses, workspace):
        self.app, self.db, self.pr, self.an, self.ws = app, app.db, projects, analyses, workspace

    # ---- watch lists (tenant managed)
    def watchlist(self, p: Principal) -> list[dict]:
        return [{"id": r["id"], "kind": r["kind"], "value": r["value"], "note": r["note"]} for r in self.db.query("SELECT * FROM res_watchlist WHERE tenant_id=? ORDER BY kind, value", [p.tenant_id])]

    def watch_add(self, p: Principal, kind: str, value: str, note: str = "") -> dict:
        p.require("res.admin")
        if kind not in ("retracted_doi", "predatory_publisher", "trusted_publisher", "trusted_domain"):
            raise ValidationError("kind must be retracted_doi, predatory_publisher, trusted_publisher or trusted_domain")
        value = value.strip().lower()
        if len(value) < 3:
            raise ValidationError("value is too short")
        if kind == "retracted_doi":
            value = re.sub(r"^(?:https?://(?:dx\.)?doi\.org/|doi:\s*)", "", value)
        if self.db.one("SELECT 1 FROM res_watchlist WHERE tenant_id=? AND kind=? AND value=?", [p.tenant_id, kind, value]):
            raise Conflict("already on the list")
        wid = new_id("rw")
        self.db.insert("res_watchlist", {"id": wid, "tenant_id": p.tenant_id, "kind": kind, "value": value, "note": note[:300], "created_by": p.user_id, "created_at": now()})
        self.app.audit.record("res.watchlist_add", actor=p.user_id, tenant_id=p.tenant_id, target=wid, detail={"kind": kind, "value": value})
        return {"id": wid, "kind": kind, "value": value}

    def watch_remove(self, p: Principal, wid: str) -> dict:
        p.require("res.admin")
        if not self.db.execute("DELETE FROM res_watchlist WHERE id=? AND tenant_id=?", [wid, p.tenant_id]):
            raise NotFound("entry not found")
        return {"removed": True}

    def _lists(self, tenant_id: str) -> dict[str, list[str]]:
        out: dict[str, list[str]] = {"retracted_doi": [], "predatory_publisher": [], "trusted_publisher": [], "trusted_domain": []}
        for r in self.db.query("SELECT kind, value FROM res_watchlist WHERE tenant_id=?", [tenant_id]):
            out[r["kind"]].append(r["value"])
        return out

    # ---- classification
    def classify(self, p: Principal, pid: str, sid: str) -> dict:
        self.pr.writable(p, pid)
        row = self.db.one("SELECT * FROM res_sources WHERE project_id=? AND (id=? OR cite_key=?)", [pid, sid, sid])
        if not row:
            raise NotFound("source not found")
        meta = jloads(row["data"], {})
        res = classify_source(meta, row["text"] or "")
        self.db.update("res_sources", {"classification": jdumps(res), "source_type": res["source_type"] or row["source_type"]}, "id=?", [row["id"]])
        self.pr.log(p, pid, "source.classified", row["id"], {"type": res["source_type"], "design": (res["designs"] or [{}])[0].get("design")})
        return {"source_id": row["id"], "cite_key": row["cite_key"], **res}

    def classify_text(self, p: Principal, meta: dict, text: str) -> dict:
        p.require("res.use")
        return classify_source(meta, text)

    # ---- reliability
    def assess_data(self, tenant_id: str, meta: dict, text: str, *, topic: str | None = None, cls: dict | None = None) -> dict:
        lists = self._lists(tenant_id)
        cls = cls or classify_source(meta, text)
        stype = cls["source_type"] or meta.get("type") or ""
        pub = ((meta.get("publisher") or "") + " " + (meta.get("container") or "")).lower()
        url = (meta.get("url") or "").lower()
        flags: list[dict] = []
        doi = (meta.get("doi") or "").lower()
        if doi and doi in lists["retracted_doi"]:
            flags.append({"flag": "retracted", "severity": "critical", "detail": f"DOI {doi} is on the college's retraction list"})
        pred = next((v for v in lists["predatory_publisher"] if v in pub or v in url), None)
        if pred:
            flags.append({"flag": "watch-listed publisher", "severity": "high", "detail": f"'{pred}' is on the college's list of publishers to treat with caution"})
        # --- currency
        cur, cur_ind = _age_score(int(meta["year"]) if str(meta.get("year") or "").isdigit() else None, meta.get("citations"), stype)
        # --- relevance
        rel, rel_ind = None, []
        if topic:
            t = set(nstems(topic))
            d = set(nstems((meta.get("title") or "") + " " + (meta.get("abstract") or "") + " " + text[:3000]))
            ov = len(t & d) / max(1, len(t))
            rel = round(min(1.0, ov * 1.2), 2)
            rel_ind = [{"signal": f"{len(t & d)} of {len(t)} topic terms appear in the title/abstract/text", "effect": f"{rel:.2f}"}]
        # --- authority
        au, au_ind = 0.3, []
        if meta.get("authors"):
            au += 0.15; au_ind.append({"signal": f"{len(meta['authors'])} named author(s)", "effect": "+0.15"})
        else:
            au_ind.append({"signal": "no named author", "effect": "no bonus"})
        if re.search(r"\b(?:ph\.?d|prof(?:essor)?|dr\.|lecturer|university|institute|college|department of)\b", text[:1200], re.I):
            au += 0.1; au_ind.append({"signal": "author credentials/affiliation visible", "effect": "+0.1"})
        if any(t in pub for t in TRUSTED_PUBLISHERS + lists["trusted_publisher"]):
            au += 0.25; au_ind.append({"signal": "recognised publisher/venue", "effect": "+0.25"})
        if any(d in url for d in TRUSTED_DOMAINS + tuple(lists["trusted_domain"])):
            au += 0.2; au_ind.append({"signal": "institutional or governmental domain", "effect": "+0.2"})
        if stype in ("news", "web") and not any(d in url for d in TRUSTED_DOMAINS):
            au -= 0.15; au_ind.append({"signal": f"{stype} source without institutional backing", "effect": "-0.15"})
        if pred:
            au -= 0.4; au_ind.append({"signal": "publisher is watch-listed", "effect": "-0.4"})
        au = round(max(0.0, min(1.0, au)), 2)
        # --- accuracy
        acc, acc_ind = 0.2, []
        refs = len(re.findall(r"\(\w[\w\-]+(?: et al\.)?,? (?:19|20)\d{2}[a-z]?\)", text)) + len(re.findall(r"\[\d{1,3}\]", text))
        if refs >= 8:
            acc += 0.2; acc_ind.append({"signal": f"{refs} in-text citations", "effect": "+0.2"})
        elif refs:
            acc += 0.1; acc_ind.append({"signal": f"only {refs} in-text citations", "effect": "+0.1"})
        else:
            acc_ind.append({"signal": "no in-text citations found", "effect": "no bonus"})
        if cls["designs"]:
            acc += 0.15; acc_ind.append({"signal": f"method described ({cls['designs'][0]['design'].replace('_', ' ')})", "effect": "+0.15"})
        if re.search(r"\bn\s*=\s*\d+|\bsample (?:size )?of \d+|\b\d{2,5} (?:respondents|participants|students|firms|households)", text, re.I):
            acc += 0.1; acc_ind.append({"signal": "sample size reported", "effect": "+0.1"})
        if re.search(r"\bp\s*[<=>]\s*0?\.\d+|confidence interval|standard deviation|regression|chi-square|anova", text, re.I):
            acc += 0.1; acc_ind.append({"signal": "statistical results reported", "effect": "+0.1"})
        if re.search(r"limitations?|future research|further research", text, re.I):
            acc += 0.05; acc_ind.append({"signal": "acknowledges limitations", "effect": "+0.05"})
        acc += 0.2 * cls["peer_review_likelihood"]
        if cls["peer_review_likelihood"]:
            acc_ind.append({"signal": f"peer-review likelihood {cls['peer_review_likelihood']}", "effect": f"+{0.2 * cls['peer_review_likelihood']:.2f}"})
        if doi and doi in lists["retracted_doi"]:
            acc = 0.0
        acc = round(max(0.0, min(1.0, acc)), 2)
        # --- purpose
        pur, pur_ind = 0.8, []
        sens = [w for w in SENSATIONAL if w in text.lower() or w in (meta.get("title") or "").lower()]
        promo = [w for w in PROMO if w in text.lower()]
        if sens:
            pur -= min(0.4, 0.15 * len(sens)); pur_ind.append({"signal": "sensational wording: " + ", ".join(sens[:4]), "effect": f"-{min(0.4, 0.15 * len(sens)):.2f}"})
        if promo:
            pur -= min(0.3, 0.15 * len(promo)); pur_ind.append({"signal": "promotional wording: " + ", ".join(promo[:3]), "effect": f"-{min(0.3, 0.15 * len(promo)):.2f}"})
        if re.search(r"conflicts? of interest|competing interests?|funding|funded by|sponsored by", text, re.I):
            pur_ind.append({"signal": "funding / conflict-of-interest statement present", "effect": "transparency (no change)"})
            if re.search(r"(?:funded|sponsored) by [^.]{0,60}(?:company|ltd|limited|corporation|bank)", text, re.I):
                pur -= 0.1; pur_ind.append({"signal": "sponsored by a commercial body", "effect": "-0.1"})
        if stype == "news":
            pur -= 0.15; pur_ind.append({"signal": "news reporting is not scholarly analysis", "effect": "-0.15"})
        if not pur_ind:
            pur_ind.append({"signal": "no bias or promotion markers detected", "effect": "baseline"})
        pur = round(max(0.0, min(1.0, pur)), 2)
        scores = {"currency": cur, "relevance": rel, "authority": au, "accuracy": acc, "purpose": pur}
        weights = {"currency": 0.15, "relevance": 0.15, "authority": 0.25, "accuracy": 0.30, "purpose": 0.15}
        used = {k: v for k, v in scores.items() if v is not None}
        overall = sum(weights[k] * v for k, v in used.items()) / sum(weights[k] for k in used)
        confidence = round(min(1.0, 0.2 + min(0.3, len(text) / 10000 * 0.3) + 0.1 * bool(doi) + 0.1 * bool(meta.get("authors")) + 0.1 * bool(meta.get("year")) + 0.1 * bool(meta.get("container") or meta.get("publisher")) + 0.1 * (refs > 0)), 2)
        for f in flags:
            overall = min(overall, 0.1 if f["severity"] == "critical" else 0.3)
        overall = round(overall, 2)
        grade = "do not rely" if overall < 0.3 else "use with caution" if overall < 0.5 else "moderate" if overall < 0.7 else "high"
        if confidence < 0.45 and grade in ("moderate", "high"):
            grade = grade + " (limited information)"
        return {"overall": overall, "grade": grade, "confidence": confidence, "scores": scores, "indicators": {"currency": cur_ind, "relevance": rel_ind, "authority": au_ind, "accuracy": acc_ind, "purpose": pur_ind}, "flags": flags,
                "caveats": ["This is a transparent indicator-based screen. It cannot detect fabricated data or subtle bias; read the source critically.", f"Confidence in this assessment: {confidence} (more text and metadata raise it)."]
                + (["No topic was given, so relevance is not scored."] if rel is None else [])}

    def assess(self, p: Principal, pid: str, sid: str, *, topic: str | None = None) -> dict:
        self.pr.writable(p, pid)
        row = self.db.one("SELECT * FROM res_sources WHERE project_id=? AND (id=? OR cite_key=?)", [pid, sid, sid])
        if not row:
            raise NotFound("source not found")
        meta = jloads(row["data"], {})
        cls = jloads(row["classification"], {}) or classify_source(meta, row["text"] or "")
        if not topic:
            pr = self.pr.project(p, pid)
            topic = pr["title"] + " " + (pr["description"] or "")
        res = self.assess_data(p.tenant_id, meta, row["text"] or "", topic=topic, cls=cls)
        self.db.update("res_sources", {"reliability": jdumps(res), "classification": jdumps(cls)}, "id=?", [row["id"]])
        self.pr.log(p, pid, "source.assessed", row["id"], {"overall": res["overall"], "grade": res["grade"]})
        return {"source_id": row["id"], "cite_key": row["cite_key"], **res}

    def assess_all(self, p: Principal, pid: str, *, topic: str | None = None) -> dict:
        self.pr.writable(p, pid)
        out = [self.assess(p, pid, r["id"], topic=topic) for r in self.db.query("SELECT id FROM res_sources WHERE project_id=?", [pid])]
        out.sort(key=lambda r: r["overall"])
        return {"count": len(out), "ranked": [{"cite_key": r["cite_key"], "overall": r["overall"], "grade": r["grade"], "flags": [f["flag"] for f in r["flags"]]} for r in out]}

    def assess_text(self, p: Principal, meta: dict, text: str, topic: str | None = None) -> dict:
        p.require("res.use")
        return self.assess_data(p.tenant_id, meta, text, topic=topic)
