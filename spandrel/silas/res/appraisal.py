"""RES028 Research Quality Assessment.

Design-specific appraisal checklists (RCT risk-of-bias, cohort/longitudinal, cross-sectional/survey, qualitative (CASP-style), case study, systematic review (AMSTAR-style), mixed methods and a
generic list).  Each item is answered automatically from the source text *with the quotation that justifies it* (yes / no / unclear), and the appraiser can override any answer with a note;
overrides are kept apart from automatic answers.  The overall rating follows explicit rules (share of 'yes', and no 'no' on a critical item), and a body-of-evidence certainty summary in the
style of GRADE (start level from design, downgrades for risk of bias, inconsistency and imprecision) is computed from the appraised sources and open contradictions.
"""
from __future__ import annotations
import re

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import NotFound, ValidationError
from .common import Analyses, Projects
from .sources import classify_source


def I(id_, q, yes, no=None, critical=False):
    return {"id": id_, "question": q, "yes": yes, "no": no, "critical": critical}


CHECKLISTS = {
    "rct": {"title": "Randomised trial (risk of bias)", "items": [
        I("random_sequence", "Was the allocation sequence randomly generated?", [r"random(?:ly|i[sz]ed)? (?:assign|alloc)|computer-generated|random number", r"randomi[sz]ation"], [r"not randomi[sz]ed|non-?random"], True),
        I("concealment", "Was allocation concealed?", [r"conceal|sealed (?:opaque )?envelopes|central(?:ised|ized) randomi[sz]ation"], None),
        I("blinding", "Were participants and/or assessors blinded?", [r"blind(?:ed|ing)|double-blind|masked"], [r"not blind|unblinded|open-label"]),
        I("attrition", "Was incomplete outcome data addressed (attrition reported)?", [r"attrition|drop-?outs?|lost to follow-?up|intention-to-treat|withdrew"], None),
        I("baseline", "Were the groups similar at baseline?", [r"baseline (?:characteristics|equivalence|differences)|groups were (?:similar|comparable)"], None),
        I("prespecified", "Were outcomes pre-specified (protocol / registration)?", [r"pre-?regist|protocol|clinicaltrials|pactr|pre-?specified"], None),
        I("sample", "Was the sample size justified?", [r"power (?:analysis|calculation)|sample size (?:was )?(?:calculated|determined)"], None)]},
    "cohort": {"title": "Cohort / longitudinal", "items": [
        I("representative", "Was the cohort representative of the population?", [r"representative|random sample|probability sampl"], [r"convenience sampl"]),
        I("exposure", "Was the exposure measured in a valid, reliable way?", [r"validated|reliab|cronbach|instrument|standardi[sz]ed measure"], None, True),
        I("confounders", "Were confounders identified and controlled?", [r"confound|control(?:led)? for|covariates?|adjusted for|multivariate"], None, True),
        I("followup", "Was follow-up long enough and complete?", [r"follow-?up|waves?|retention|attrition"], None),
        I("outcome", "Were outcomes measured objectively?", [r"objective|records|registry|administrative data|blind"], [r"self-report"]),
        I("analysis", "Was the statistical analysis appropriate?", [r"regression|survival|hazard|mixed[- ]effects|repeated measures|time series"], None)]},
    "survey": {"title": "Cross-sectional survey", "items": [
        I("frame", "Was the sample frame appropriate for the target population?", [r"sampling frame|register|list of|target population"], None),
        I("sampling", "Was the sampling method appropriate (probability sampling)?", [r"random|stratified|systematic sampl|probability sampl|cluster sampl|cochran|yamane|krejcie"], [r"convenience|snowball|purposive"], True),
        I("size", "Was the sample size adequate and justified?", [r"sample size|n\s*=\s*\d{3,}|\d{3,}\s+respondents|cochran|yamane|krejcie|power"], None),
        I("instrument", "Were the measures valid and reliable?", [r"cronbach|reliab|validity|validated|pilot(?:ed)? (?:test|study)|pre-?test"], None, True),
        I("response", "Was the response rate reported and adequate?", [r"response rate|non-?response|returned questionnaires"], None),
        I("confounders", "Were confounding factors identified and handled?", [r"confound|control(?:led)? for|covariates?|adjusted"], None),
        I("analysis", "Was the analysis appropriate and fully reported?", [r"regression|anova|chi-square|t-test|correlation|p\s*[<=>]|confidence interval"], None),
        I("limitations", "Were limitations acknowledged?", [r"limitations?|self-report|cross-sectional nature"], None)]},
    "qualitative": {"title": "Qualitative study (CASP-style)", "items": [
        I("aims", "Was there a clear statement of the aims?", [r"aim|objective|purpose of (?:this|the) study"], None),
        I("fit", "Is a qualitative methodology appropriate?", [r"qualitative|interviews?|focus groups?|thematic|grounded theory|phenomenolog"], None, True),
        I("sampling", "Was the recruitment strategy appropriate?", [r"purposive|snowball|theoretical sampl|recruited|saturation"], None),
        I("collection", "Was the data collected in a way that addresses the question?", [r"interview guide|semi-?structured|audio-?record|transcrib|field notes"], None),
        I("reflexivity", "Has the researcher-participant relationship been considered (reflexivity)?", [r"reflexiv|positionality|researcher bias|my role"], None),
        I("ethics", "Have ethical issues been considered?", [r"ethic|informed consent|confidential|anonym|approval"], None, True),
        I("rigour", "Was the analysis rigorous (coding, triangulation, member checking)?", [r"triangulat|member check|inter-?coder|double[- ]cod|audit trail|trustworth|credib"], None),
        I("findings", "Is there a clear statement of findings supported by data (quotations)?", [r"themes?|quot(?:e|ation)|participant \d|respondent [A-Z0-9]"], None)]},
    "case_study": {"title": "Case study", "items": [
        I("boundary", "Is the case clearly defined and bounded?", [r"case (?:was|were) selected|unit of analysis|bounded|case selection"], None, True),
        I("sources", "Were multiple sources of evidence used?", [r"triangulat|multiple sources|documents.{0,40}interviews|interviews.{0,40}documents|observation"], None),
        I("protocol", "Was a case study protocol or guide used?", [r"protocol|interview guide|case study database"], None),
        I("chain", "Is there a chain of evidence from data to conclusions?", [r"chain of evidence|pattern matching|cross-case|within-case|coding"], None),
        I("ethics", "Were ethical issues addressed?", [r"ethic|consent|confidential|anonym"], None),
        I("limits", "Are the limits of generalisation acknowledged?", [r"generali[sz]|limitations?|transferab"], None)]},
    "review": {"title": "Systematic review (AMSTAR-style)", "items": [
        I("question", "Did the review state its question and inclusion criteria up front?", [r"inclusion criteria|research question|pico|protocol|prisma"], None, True),
        I("search", "Was the literature search comprehensive and documented?", [r"databases? (?:were|was) searched|search strategy|search terms|scopus|web of science|pubmed|google scholar"], None, True),
        I("selection", "Was study selection done in duplicate?", [r"two (?:reviewers|authors)|independently (?:screened|selected|reviewed)|duplicate"], None),
        I("list", "Is there a list of included (and excluded) studies?", [r"flow ?chart|prisma|excluded (?:studies|articles)|included (?:studies|articles)"], None),
        I("quality", "Was the quality/risk of bias of included studies assessed?", [r"risk of bias|quality assessment|casp|jbi|newcastle|cochrane|mmat"], None, True),
        I("synthesis", "Was the synthesis method appropriate?", [r"meta-analysis|narrative synthesis|thematic synthesis|random[- ]effects|heterogeneity|i2"], None),
        I("bias", "Was publication bias assessed?", [r"publication bias|funnel plot|egger"], None),
        I("coi", "Were conflicts of interest and funding reported?", [r"conflicts? of interest|competing interests?|funding"], None)]},
    "mixed": {"title": "Mixed methods (MMAT-style)", "items": [
        I("rationale", "Is there an adequate rationale for mixing methods?", [r"rationale|mixed[- ]methods?.{0,80}(?:because|in order|to)|complementar|triangulat"], None, True),
        I("integration", "Are the components effectively integrated?", [r"integrat|joint display|merged|connecting|explanatory sequential|convergent"], None),
        I("quant", "Is the quantitative component sound (sampling, measures, analysis)?", [r"questionnaire|survey|regression|descriptive statistics|cronbach"], None),
        I("qual", "Is the qualitative component sound (sampling, collection, analysis)?", [r"interview|focus group|thematic|coding"], None),
        I("divergence", "Are divergences between components addressed?", [r"inconsisten|divergen|contradict|discrepan"], None)]},
    "generic": {"title": "Generic study appraisal", "items": [
        I("aim", "Is the aim clearly stated?", [r"aim|objective|purpose"], None),
        I("method", "Is the method described well enough to be repeated?", [r"method(?:s|ology)?|procedure|data (?:was|were) collected|sample"], None, True),
        I("analysis", "Is the analysis described and appropriate?", [r"analys[ie]s|regression|thematic|statistical|coded"], None),
        I("ethics", "Are ethical considerations stated?", [r"ethic|consent|confidential"], None),
        I("limits", "Are limitations acknowledged?", [r"limitations?"], None)]},
}
DESIGN_TO_CHECKLIST = {"randomised_trial": "rct", "quasi_experiment": "cohort", "cohort_longitudinal": "cohort", "cross_sectional_survey": "survey", "qualitative_interviews": "qualitative", "ethnography": "qualitative", "case_study": "case_study",
                       "systematic_review": "review", "mixed_methods": "mixed", "secondary_data": "survey", "action_research": "qualitative", "content_analysis": "qualitative"}
START_LEVEL = {"rct": 4, "review": 3, "cohort": 2, "survey": 2, "qualitative": 2, "case_study": 1, "mixed": 2, "generic": 1}
GRADE_NAMES = {4: "high", 3: "moderate", 2: "low", 1: "very low", 0: "very low"}
PRISMA = [("title", r"systematic review|scoping review|meta-analysis", "identified as a review in the title/abstract"), ("rationale", r"rationale|background|previous reviews", "rationale"), ("objectives", r"objectives?|research question|pico", "objectives"),
          ("eligibility", r"eligibility|inclusion criteria|exclusion criteria", "eligibility criteria"), ("sources", r"databases?|scopus|web of science|google scholar|pubmed", "information sources"), ("search", r"search (?:strategy|terms|string)", "search strategy"),
          ("selection", r"screen(?:ed|ing)|selection process|two reviewers", "selection process"), ("extraction", r"data (?:extraction|collection) (?:process|form)|extracted", "data collection process"), ("bias", r"risk of bias|quality assessment|appraisal", "risk of bias assessment"),
          ("synthesis", r"synthesis|meta-analysis|narrative", "synthesis methods"), ("flow", r"flow ?chart|prisma flow|records (?:identified|screened)", "study selection results"), ("limitations", r"limitations?", "limitations")]


def auto_answer(text: str, item: dict) -> dict:
    for rx in item["yes"]:
        m = re.search(rx, text, re.I)
        if m:
            s0, s1 = max(text.rfind(".", 0, m.start()) + 1, 0), text.find(".", m.end())
            s1 = s1 + 1 if s1 > 0 else min(len(text), m.end() + 120)
            return {"answer": "yes", "evidence": {"quote": text[s0:s1].strip()[:300], "start": s0, "end": s1}}
    for rx in item.get("no") or []:
        m = re.search(rx, text, re.I)
        if m:
            s0, s1 = max(text.rfind(".", 0, m.start()) + 1, 0), text.find(".", m.end())
            s1 = s1 + 1 if s1 > 0 else min(len(text), m.end() + 120)
            return {"answer": "no", "evidence": {"quote": text[s0:s1].strip()[:300], "start": s0, "end": s1}}
    return {"answer": "unclear", "evidence": None}


def overall(items: dict, checklist: dict) -> dict:
    crit = {i["id"] for i in checklist["items"] if i["critical"]}
    n = len(checklist["items"])
    yes = sum(1 for v in items.values() if v["answer"] == "yes")
    no = sum(1 for v in items.values() if v["answer"] == "no")
    unclear = n - yes - no
    crit_no = [k for k in crit if items.get(k, {}).get("answer") == "no"]
    crit_unclear = [k for k in crit if items.get(k, {}).get("answer") == "unclear"]
    share = yes / n
    if crit_no or share < 0.4:
        rating = "low"
    elif share >= 0.8 and not crit_unclear:
        rating = "high"
    elif share >= 0.6:
        rating = "moderate"
    else:
        rating = "low"
    return {"yes": yes, "no": no, "unclear": unclear, "share_yes": round(share, 2), "rating": rating, "critical_problems": crit_no, "critical_unclear": crit_unclear,
            "rule": "high: >=80% yes and no critical item missing; moderate: >=60% yes and no critical 'no'; otherwise low. Any critical 'no' = low."}


class AppraisalService:
    def __init__(self, app, projects: Projects, analyses: Analyses):
        self.app, self.db, self.pr, self.an = app, app.db, projects, analyses

    def checklists(self) -> list[dict]:
        return [{"name": k, "title": v["title"], "items": [{"id": i["id"], "question": i["question"], "critical": i["critical"]} for i in v["items"]]} for k, v in CHECKLISTS.items()]

    def _row(self, pid, sid):
        r = self.db.one("SELECT * FROM res_sources WHERE project_id=? AND (id=? OR cite_key=?)", [pid, sid, sid])
        if not r:
            raise NotFound("source not found")
        return dict(r)

    def _pub(self, a: dict, s: dict) -> dict:
        items = jloads(a["items"], {})
        cl = CHECKLISTS[a["checklist"]]
        return {"id": a["id"], "source": s["cite_key"], "checklist": a["checklist"], "title": cl["title"], "items": [{"id": i["id"], "question": i["question"], "critical": i["critical"], **items.get(i["id"], {"answer": "unclear"})} for i in cl["items"]],
                "overall": jloads(a["overall"], {}), "appraiser": a["appraiser"], "updated_at": a["updated_at"]}

    def appraise(self, p: Principal, pid: str, sid: str, *, checklist: str | None = None) -> dict:
        self.pr.writable(p, pid)
        s = self._row(pid, sid)
        text = s["text"] or ""
        if len(text) < 200:
            raise ValidationError("the source needs at least a paragraph of text (abstract or full text) to appraise")
        cls = jloads(s["classification"], {}) or classify_source(jloads(s["data"], {}), text)
        if not checklist:
            d = (cls.get("designs") or [{}])[0].get("design")
            checklist = DESIGN_TO_CHECKLIST.get(d, "generic")
        if checklist not in CHECKLISTS:
            raise ValidationError("checklist must be one of " + ", ".join(CHECKLISTS))
        cl = CHECKLISTS[checklist]
        existing = self.db.one("SELECT * FROM res_appraisals WHERE source_id=? AND checklist=?", [s["id"], checklist])
        old = jloads(existing["items"], {}) if existing else {}
        items = {}
        for it in cl["items"]:
            prev = old.get(it["id"])
            items[it["id"]] = prev if prev and not prev.get("auto", True) else {**auto_answer(text, it), "auto": True}
        ov = overall(items, cl)
        row = {"items": jdumps(items), "overall": jdumps(ov), "appraiser": p.user_id, "updated_at": now()}
        if existing:
            self.db.update("res_appraisals", row, "id=?", [existing["id"]])
            aid = existing["id"]
        else:
            aid = new_id("rap")
            self.db.insert("res_appraisals", {"id": aid, "project_id": pid, "tenant_id": p.tenant_id, "source_id": s["id"], "checklist": checklist, "created_at": now(), **row})
        self.pr.log(p, pid, "appraisal.done", s["id"], {"checklist": checklist, "rating": ov["rating"]})
        return self._pub(dict(self.db.one("SELECT * FROM res_appraisals WHERE id=?", [aid])), s)

    def override(self, p: Principal, pid: str, sid: str, checklist: str, item_id: str, answer: str, note: str = "") -> dict:
        self.pr.writable(p, pid)
        s = self._row(pid, sid)
        a = self.db.one("SELECT * FROM res_appraisals WHERE source_id=? AND checklist=?", [s["id"], checklist])
        if not a:
            raise NotFound("appraise the source first")
        if answer not in ("yes", "no", "unclear"):
            raise ValidationError("answer must be yes, no or unclear")
        cl = CHECKLISTS[checklist]
        if item_id not in {i["id"] for i in cl["items"]}:
            raise NotFound("checklist item not found")
        items = jloads(a["items"], {})
        items[item_id] = {**items.get(item_id, {}), "answer": answer, "auto": False, "note": note[:500], "by": p.user_id}
        self.db.update("res_appraisals", {"items": jdumps(items), "overall": jdumps(overall(items, cl)), "updated_at": now()}, "id=?", [a["id"]])
        return self._pub(dict(self.db.one("SELECT * FROM res_appraisals WHERE id=?", [a["id"]])), s)

    def list(self, p: Principal, pid: str) -> list[dict]:
        self.pr.project(p, pid)
        out = []
        for a in self.db.query("SELECT a.*, s.cite_key FROM res_appraisals a JOIN res_sources s ON s.id=a.source_id WHERE a.project_id=? ORDER BY a.created_at", [pid]):
            ov = jloads(a["overall"], {})
            out.append({"source": a["cite_key"], "checklist": a["checklist"], "rating": ov.get("rating"), "share_yes": ov.get("share_yes"), "critical_problems": ov.get("critical_problems")})
        return out

    def certainty(self, p: Principal, pid: str) -> dict:
        """GRADE-style certainty for the body of evidence in the project (transparent rules, not a substitute for a full GRADE assessment)."""
        self.pr.project(p, pid)
        apps = self.db.query("SELECT a.checklist, a.overall, s.cite_key, s.text FROM res_appraisals a JOIN res_sources s ON s.id=a.source_id WHERE a.project_id=?", [pid])
        if not apps:
            raise ValidationError("appraise at least one source first")
        counts = {}
        for a in apps:
            counts[a["checklist"]] = counts.get(a["checklist"], 0) + 1
        main = max(counts, key=counts.get)
        level = START_LEVEL.get(main, 1)
        notes = [f"start at {GRADE_NAMES[level]} because most appraised studies are '{CHECKLISTS[main]['title']}'"]
        low = [a["cite_key"] for a in apps if jloads(a["overall"], {}).get("rating") == "low"]
        if len(low) / len(apps) > 0.5:
            level -= 1; notes.append(f"downgrade (risk of bias): {len(low)} of {len(apps)} studies are rated low quality")
        open_c = self.db.scalar("SELECT COUNT(*) FROM res_contradictions WHERE project_id=? AND status='open' AND severity>=0.5", [pid], default=0)
        if open_c:
            level -= 1; notes.append(f"downgrade (inconsistency): {open_c} unresolved contradiction(s) between sources")
        ns = []
        for a in apps:
            m = re.search(r"\bn\s*=\s*(\d[\d,]*)|(\d[\d,]*) (?:respondents|participants)", a["text"] or "")
            if m:
                ns.append(int((m.group(1) or m.group(2)).replace(",", "")))
        if ns and sorted(ns)[len(ns) // 2] < 100:
            level -= 1; notes.append(f"downgrade (imprecision): median sample size {sorted(ns)[len(ns) // 2]} is small")
        if len(apps) < 3:
            notes.append("fewer than 3 appraised studies: certainty is provisional")
        level = max(0, min(4, level))
        return {"certainty": GRADE_NAMES[level], "appraised_sources": len(apps), "checklist_mix": counts, "reasoning": notes, "caveat": "Simplified GRADE-style summary; indirectness and publication bias are not assessed automatically."}

    def prisma_check(self, p: Principal, text: str) -> dict:
        p.require("res.use")
        res = []
        for k, rx, label in PRISMA:
            m = re.search(rx, text, re.I)
            res.append({"item": k, "label": label, "present": bool(m), "evidence": text[max(0, m.start() - 40):m.end() + 60].replace("\n", " ") if m else None})
        return {"reported": sum(1 for r in res if r["present"]), "of": len(PRISMA), "items": res, "missing": [r["label"] for r in res if not r["present"]]}
