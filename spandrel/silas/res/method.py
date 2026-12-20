"""RES013 Research Methodology Assistance.

* design recommender - a transparent rule base: research-question type x constraints (timeline, budget, access, sensitivity, existing data, need to generalise, ability to manipulate)
                       -> ranked designs with reasons, requirements, sampling, instruments, analysis plan, limitations and indicative cost/time
* sample size        - Cochran (with finite-population correction), Yamane, Krejcie-Morgan, two means, two proportions, correlation, regression (Green's rules), adjustment for non-response
* instruments        - Cronbach's alpha with corrected item-total correlations and alpha-if-deleted, split-half (Spearman-Brown), content validity index (I-CVI, S-CVI/Ave, S-CVI/UA)
* ethics             - a checklist built from the study's features (Kenyan context: institutional ethics review, NACOSTI research licence, Data Protection Act 2019, minors, sensitive topics)
Nothing here calls a model: every number is computed and every recommendation shows the rule that produced it.
"""
from __future__ import annotations
import math

from ..ai.dist import norm_ppf
from ..errors import ValidationError
from .stats import choose_test, mean, sd, var, _nums

RQ_TYPES = ("descriptive", "comparative", "relationship", "causal", "exploratory", "evaluative")
DESIGNS = {
    "survey": {"label": "Cross-sectional survey", "kind": "quantitative", "base": {"descriptive": 3, "comparative": 2, "relationship": 3, "causal": 0.5, "exploratory": 1, "evaluative": 2}, "weeks": (6, 14), "cost": (40000, 250000),
               "instruments": ["structured questionnaire (Likert items + demographics)", "pilot with 5-10% of the sample"], "limits": ["cannot establish causation", "self-report and response bias", "non-response"]},
    "experiment": {"label": "Randomised experiment", "kind": "quantitative", "base": {"causal": 3, "comparative": 2, "evaluative": 1.5}, "weeks": (10, 30), "cost": (100000, 600000),
                   "instruments": ["pre/post test or measurement protocol", "randomisation procedure", "manipulation check"], "limits": ["artificial settings reduce generalisability", "ethical limits on assigning conditions", "attrition"]},
    "quasi_experiment": {"label": "Quasi-experiment (non-equivalent groups / pre-post)", "kind": "quantitative", "base": {"causal": 2.5, "evaluative": 2.5, "comparative": 2}, "weeks": (8, 24), "cost": (60000, 350000),
                         "instruments": ["pre/post measures", "matching or covariate measures"], "limits": ["selection bias and confounding", "causal claims must be cautious"]},
    "case_study": {"label": "Case study", "kind": "qualitative", "base": {"exploratory": 3, "descriptive": 2, "evaluative": 2, "relationship": 1}, "weeks": (6, 20), "cost": (20000, 150000),
                   "instruments": ["interview guide", "document checklist", "observation protocol"], "limits": ["limited generalisability", "researcher subjectivity"]},
    "interviews": {"label": "Semi-structured interviews", "kind": "qualitative", "base": {"exploratory": 3, "descriptive": 2, "evaluative": 1.5, "relationship": 1}, "weeks": (6, 16), "cost": (15000, 120000),
                   "instruments": ["interview guide (8-12 open questions)", "consent form", "audio recorder + transcription plan"], "limits": ["time-consuming analysis", "small samples", "interviewer effects"]},
    "focus_groups": {"label": "Focus group discussions", "kind": "qualitative", "base": {"exploratory": 2.5, "evaluative": 2, "descriptive": 1.5}, "weeks": (4, 12), "cost": (20000, 140000),
                     "instruments": ["moderator guide", "recording and note-taker", "consent and confidentiality agreement"], "limits": ["group dynamics and dominant voices", "sensitive topics are hard to discuss"]},
    "mixed_methods": {"label": "Mixed methods (explanatory sequential)", "kind": "mixed", "base": {"relationship": 2, "evaluative": 2.5, "exploratory": 2.5, "causal": 1, "descriptive": 2}, "weeks": (14, 36), "cost": (80000, 500000),
                      "instruments": ["survey instrument", "follow-up interview guide", "integration (joint display) plan"], "limits": ["needs both skill sets", "longest timeline", "integration is difficult"]},
    "document_analysis": {"label": "Document / content analysis", "kind": "qualitative", "base": {"descriptive": 2.5, "exploratory": 2, "evaluative": 1.5}, "weeks": (3, 10), "cost": (5000, 50000),
                          "instruments": ["coding scheme", "inter-coder agreement check"], "limits": ["documents may be incomplete or biased", "no direct access to views"], "needs": "existing_data"},
    "secondary_data": {"label": "Secondary data analysis", "kind": "quantitative", "base": {"relationship": 2.5, "comparative": 2, "descriptive": 2, "causal": 1}, "weeks": (3, 12), "cost": (5000, 60000),
                       "instruments": ["data dictionary", "cleaning log"], "limits": ["variables you need may be missing", "data quality is outside your control"], "needs": "existing_data"},
    "action_research": {"label": "Action research", "kind": "mixed", "base": {"evaluative": 2.5, "exploratory": 1.5, "causal": 1}, "weeks": (12, 40), "cost": (20000, 150000),
                        "instruments": ["reflective journal", "pre/post indicators", "stakeholder feedback forms"], "limits": ["researcher is also a participant", "context-specific findings"]},
    "systematic_review": {"label": "Systematic literature review", "kind": "secondary", "base": {"descriptive": 2.5, "comparative": 2, "evaluative": 2, "relationship": 1.5}, "weeks": (6, 20), "cost": (0, 30000),
                          "instruments": ["search protocol", "inclusion/exclusion criteria", "quality appraisal checklist", "data extraction form"], "limits": ["only as good as published studies", "publication bias"], "needs": "literature_exists"},
}
SAMPLING = {"probability": "simple random or stratified random sampling from a sampling frame", "cluster": "cluster sampling (e.g. by campus/class/county) when no complete list exists", "purposive": "purposive sampling of information-rich participants",
            "snowball": "snowball sampling for hard-to-reach groups", "census": "census (everyone) because the population is small", "convenience": "convenience sampling (state the limitation openly)"}


def z_of(conf: float) -> float:
    if not 0.5 < conf < 1:
        raise ValidationError("confidence must be between 0.5 and 1 (e.g. 0.95)")
    return norm_ppf(1 - (1 - conf) / 2)


def adjust_nonresponse(n: int, rate: float | None) -> int:
    if not rate:
        return n
    if not 0 <= rate < 0.9:
        raise ValidationError("non-response rate must be between 0 and 0.9")
    return math.ceil(n / (1 - rate))


def sample_size(method: str, **kw) -> dict:
    nr = kw.pop("nonresponse", None)
    out: dict
    if method == "cochran":
        p, e, conf, N = kw.get("p", 0.5), kw.get("margin", 0.05), kw.get("confidence", 0.95), kw.get("population")
        if not 0 < p < 1 or not 0 < e < 0.5:
            raise ValidationError("p must be in (0,1) and margin in (0,0.5)")
        z = z_of(conf)
        n0 = z * z * p * (1 - p) / (e * e)
        n = n0 / (1 + (n0 - 1) / N) if N else n0
        out = {"n": math.ceil(n), "unadjusted_n0": round(n0, 2), "formula": "n0 = z^2 p(1-p) / e^2" + ("; n = n0 / (1 + (n0 - 1)/N)" if N else ""), "assumptions": {"z": round(z, 4), "p": p, "margin": e, "confidence": conf, "population": N}}
    elif method == "yamane":
        N, e = kw.get("population"), kw.get("margin", 0.05)
        if not N or N < 1:
            raise ValidationError("population is required for Yamane's formula")
        out = {"n": math.ceil(N / (1 + N * e * e)), "formula": "n = N / (1 + N e^2)", "assumptions": {"population": N, "margin": e}, "note": "assumes 95% confidence and maximum variability (p = 0.5)"}
    elif method == "krejcie_morgan":
        N = kw.get("population")
        if not N or N < 1:
            raise ValidationError("population is required")
        chi = 3.841
        out = {"n": math.ceil(chi * N * 0.25 / (0.05 ** 2 * (N - 1) + chi * 0.25)) if N > 1 else 1, "formula": "n = chi2 N P(1-P) / (d^2 (N-1) + chi2 P(1-P)), chi2 = 3.841, P = 0.5, d = 0.05", "assumptions": {"population": N}}
    elif method == "two_means":
        d, a, pw = kw.get("effect_size"), kw.get("alpha", 0.05), kw.get("power", 0.8)
        if not d or d <= 0:
            raise ValidationError("effect_size (Cohen's d) must be positive")
        za, zb = norm_ppf(1 - a / 2), norm_ppf(pw)
        n = 2 * ((za + zb) / d) ** 2
        out = {"n": math.ceil(n), "per_group": math.ceil(n), "total": 2 * math.ceil(n), "formula": "n per group = 2 ((z_alpha/2 + z_beta) / d)^2", "assumptions": {"d": d, "alpha": a, "power": pw, "z_alpha": round(za, 4), "z_beta": round(zb, 4)}}
        out["n"] = out["total"]
    elif method == "two_proportions":
        p1, p2, a, pw = kw.get("p1"), kw.get("p2"), kw.get("alpha", 0.05), kw.get("power", 0.8)
        if p1 is None or p2 is None or not (0 < p1 < 1 and 0 < p2 < 1) or p1 == p2:
            raise ValidationError("p1 and p2 must be different proportions between 0 and 1")
        za, zb, pb = norm_ppf(1 - a / 2), norm_ppf(pw), (p1 + p2) / 2
        n = (za * math.sqrt(2 * pb * (1 - pb)) + zb * math.sqrt(p1 * (1 - p1) + p2 * (1 - p2))) ** 2 / (p1 - p2) ** 2
        out = {"n": 2 * math.ceil(n), "per_group": math.ceil(n), "total": 2 * math.ceil(n), "formula": "n per group = (z_a sqrt(2 pbar qbar) + z_b sqrt(p1q1 + p2q2))^2 / (p1 - p2)^2", "assumptions": {"p1": p1, "p2": p2, "alpha": a, "power": pw}}
    elif method == "correlation":
        r, a, pw = kw.get("r"), kw.get("alpha", 0.05), kw.get("power", 0.8)
        if not r or not 0 < abs(r) < 1:
            raise ValidationError("r must be between -1 and 1 (not 0)")
        n = ((norm_ppf(1 - a / 2) + norm_ppf(pw)) / math.atanh(abs(r))) ** 2 + 3
        out = {"n": math.ceil(n), "formula": "n = ((z_alpha/2 + z_beta) / atanh(r))^2 + 3", "assumptions": {"r": r, "alpha": a, "power": pw}}
    elif method == "regression":
        k = kw.get("predictors")
        if not k or k < 1:
            raise ValidationError("predictors (number of independent variables) is required")
        out = {"n": max(50 + 8 * k, 104 + k), "overall_model": 50 + 8 * k, "individual_predictors": 104 + k, "formula": "Green (1991): N >= 50 + 8k (overall model) and N >= 104 + k (individual predictors); take the larger", "assumptions": {"predictors": k, "effect": "medium"}}
    else:
        raise ValidationError("method must be cochran, yamane, krejcie_morgan, two_means, two_proportions, correlation or regression")
    out["method"] = method
    if nr:
        out["with_nonresponse"] = {"rate": nr, "n_to_recruit": adjust_nonresponse(out["n"], nr)}
    return out


def cronbach_alpha(rows: list[list[float]], *, labels: list[str] | None = None) -> dict:
    if not isinstance(rows, list) or len(rows) < 3:
        raise ValidationError("need at least 3 respondents")
    k = len(rows[0])
    if k < 2 or any(len(r) != k for r in rows):
        raise ValidationError("every respondent needs the same number of items (at least 2)")
    data = [[float(v) for v in r] for r in rows]
    items = [[r[j] for r in data] for j in range(k)]
    totals = [sum(r) for r in data]
    vt = var(totals)
    if vt == 0:
        raise ValidationError("total scores have no variation")
    alpha = k / (k - 1) * (1 - sum(var(i) for i in items) / vt)
    out_items = []
    for j in range(k):
        rest = [t - data[i][j] for i, t in enumerate(totals)]
        sx, sy = sd(items[j]) if var(items[j]) else 0, sd(rest) if var(rest) else 0
        r = (sum((a - mean(items[j])) * (b - mean(rest)) for a, b in zip(items[j], rest)) / (len(rest) - 1) / (sx * sy)) if sx and sy else None
        sub = [[v for jj, v in enumerate(row) if jj != j] for row in data]
        if k > 2:
            tv = var([sum(r_) for r_ in sub])
            a_del = (k - 1) / (k - 2) * (1 - sum(var([r_[jj] for r_ in sub]) for jj in range(k - 1)) / tv) if tv else None
        else:
            a_del = None
        out_items.append({"item": (labels[j] if labels and j < len(labels) else f"item{j + 1}"), "mean": round(mean(items[j]), 3), "sd": round(sd(items[j]), 3), "corrected_item_total_r": round(r, 3) if r is not None else None,
                          "alpha_if_deleted": round(a_del, 3) if a_del is not None else None, "flag": ("low item-total correlation (< .30); consider revising or removing" if r is not None and r < 0.3 else None) if r is not None else "no variation"})
    band = "excellent" if alpha >= 0.9 else "good" if alpha >= 0.8 else "acceptable" if alpha >= 0.7 else "questionable" if alpha >= 0.6 else "poor"
    helps = [i for i in out_items if i["alpha_if_deleted"] is not None and i["alpha_if_deleted"] > alpha + 0.02]
    half1, half2 = [sum(r[0::2]) for r in data], [sum(r[1::2]) for r in data]
    a_, b_ = mean(half1), mean(half2)
    sxy = sum((x - a_) * (y - b_) for x, y in zip(half1, half2))
    den = math.sqrt(sum((x - a_) ** 2 for x in half1) * sum((y - b_) ** 2 for y in half2))
    rh = sxy / den if den else 0.0
    return {"alpha": round(alpha, 4), "reliability": band, "n": len(data), "items": k, "item_statistics": out_items, "split_half": {"r": round(rh, 4), "spearman_brown": round(2 * rh / (1 + rh), 4) if rh > -1 else None},
            "items_hurting_reliability": [i["item"] for i in helps], "warnings": ["alpha rises when some items are removed"] if helps else [] + (["fewer than 30 respondents: alpha is unstable"] if len(data) < 30 else [])}


def content_validity(ratings: list[list[int]], *, labels: list[str] | None = None) -> dict:
    """ratings[expert][item] on the 4-point relevance scale; I-CVI = share of experts rating 3 or 4."""
    if not isinstance(ratings, list) or len(ratings) < 2:
        raise ValidationError("at least 2 experts are needed")
    k = len(ratings[0])
    if k < 1 or any(len(r) != k for r in ratings) or any(v not in (1, 2, 3, 4) for r in ratings for v in r):
        raise ValidationError("ratings must be 1-4 for every item from every expert")
    n = len(ratings)
    cut = 1.0 if n <= 5 else 0.83
    items = []
    for j in range(k):
        agree = sum(1 for r in ratings if r[j] >= 3)
        icvi = agree / n
        pc = math.comb(n, agree) * 0.5 ** n
        kappa = (icvi - pc) / (1 - pc) if pc < 1 else 1.0
        items.append({"item": labels[j] if labels and j < len(labels) else f"item{j + 1}", "i_cvi": round(icvi, 3), "modified_kappa": round(kappa, 3), "decision": "retain" if icvi >= cut else "revise or drop"})
    s_ave = sum(i["i_cvi"] for i in items) / k
    s_ua = sum(1 for i in items if i["i_cvi"] == 1.0) / k
    return {"experts": n, "items": items, "s_cvi_ave": round(s_ave, 3), "s_cvi_ua": round(s_ua, 3), "criterion": f"I-CVI >= {cut} for {n} experts (Lynn, 1986); S-CVI/Ave >= 0.90 is excellent", "acceptable": s_ave >= 0.9}


def ethics_checklist(*, human_participants: bool = True, minors: bool = False, personal_data: bool = True, sensitive_topic: bool = False, audio_video: bool = False, organisation_access: bool = False,
                     vulnerable: bool = False, incentives: bool = False, online: bool = False, ai_assisted: bool = True, collects_health_or_biometric: bool = False) -> dict:
    items: list[dict] = []

    def add(item, why, ref=None, required=True):
        items.append({"item": item, "why": why, "required": required, **({"reference": ref} if ref else {})})
    if human_participants:
        add("Institutional ethics review / approval before data collection", "research with people needs independent review of risks to participants", "college research ethics committee")
        add("Informed consent form (purpose, procedures, risks, benefits, voluntariness, right to withdraw, contact)", "participation must be informed and free")
        add("NACOSTI research licence (check whether it applies to your level and topic)", "research conducted in Kenya generally needs a licence from the National Commission for Science, Technology and Innovation", "Science, Technology and Innovation Act, 2013")
        add("Confidentiality and anonymisation plan", "participants must not be identifiable in outputs")
    if personal_data:
        add("Data Protection Act compliance: lawful basis, purpose limitation, data minimisation, retention period, secure storage", "you are processing personal data", "Data Protection Act, 2019")
        add("Check whether registration with the Office of the Data Protection Commissioner is required for your processing", "data controllers and processors may have to register", "Data Protection Act, 2019 s.18")
        add("Data management plan: where data is stored, who has access, when it is destroyed", "reduces breach and misuse risk")
    if minors:
        add("Parent/guardian consent plus child assent in age-appropriate language", "minors cannot consent on their own", "Children Act, 2022")
        add("School/institution gatekeeper permission", "access to learners is controlled by the school")
    if vulnerable:
        add("Extra safeguards for vulnerable participants (capacity to consent, coercion, power relationships)", "risk of undue influence")
    if sensitive_topic:
        add("Referral and support information for distress; debrief procedure", "sensitive topics can cause harm")
        add("Stronger anonymity (no names, small-cell suppression, secure transcripts)", "disclosure could harm participants")
    if collects_health_or_biometric:
        add("Treat health/biometric data as sensitive personal data with explicit consent and enhanced protection", "special category of data", "Data Protection Act, 2019 s.2 and s.44")
    if audio_video:
        add("Explicit consent to recording; transcription and deletion plan for recordings", "recordings identify people by voice or face")
    if organisation_access:
        add("Written permission from the organisation (gatekeeper letter); clarify what is reported back", "access to staff/customers requires authorisation")
    if incentives:
        add("Incentives must not be so large that they coerce participation; state them in the consent form", "undue inducement")
    if online:
        add("Secure survey platform; do not collect IP/location unless needed; consent on the first page", "online collection leaves digital traces")
    if ai_assisted:
        add("Declare the use of AI assistance (SILAS) in the methods/acknowledgements and verify every AI-generated citation and number", "academic integrity", required=False)
    add("Declare conflicts of interest and funding", "transparency", required=False)
    return {"count": len(items), "required": sum(1 for i in items if i["required"]), "items": items}


def recommend(rq_type: str, *, data_preference: str = "any", population_size: int | None = None, access: str = "moderate", timeline_weeks: int | None = None, budget_kes: int | None = None, sensitive: bool = False,
              generalise: bool = False, can_manipulate: bool = False, existing_data: bool = False, literature_exists: bool = False, top: int = 4) -> dict:
    if rq_type not in RQ_TYPES:
        raise ValidationError("rq_type must be one of " + ", ".join(RQ_TYPES))
    if data_preference not in ("any", "quantitative", "qualitative", "mixed"):
        raise ValidationError("data_preference must be any, quantitative, qualitative or mixed")
    if access not in ("easy", "moderate", "hard"):
        raise ValidationError("access must be easy, moderate or hard")
    ranked = []
    for key, d in DESIGNS.items():
        base = d["base"].get(rq_type)
        if base is None:
            continue
        score, why, against = float(base), [f"suits {rq_type} questions (base {base})"], []
        if d.get("needs") == "existing_data" and not existing_data:
            continue
        if d.get("needs") == "literature_exists" and not literature_exists:
            continue
        if d.get("needs") == "existing_data":
            score += 0.5; why.append("existing data/documents are available, so it is quick and cheap")
        if key == "experiment" and not can_manipulate:
            score -= 2.5; against.append("you cannot assign conditions to participants")
        if key == "quasi_experiment" and can_manipulate:
            score -= 0.5
        if data_preference != "any":
            if d["kind"] == data_preference or (data_preference == "mixed" and d["kind"] == "mixed"):
                score += 1; why.append(f"matches your {data_preference} preference")
            elif d["kind"] in ("quantitative", "qualitative") and data_preference in ("quantitative", "qualitative"):
                score -= 1.5; against.append(f"is {d['kind']}, you prefer {data_preference}")
        lo, hi = d["weeks"]
        if timeline_weeks is not None:
            if timeline_weeks < lo:
                score -= 1.5; against.append(f"needs about {lo}-{hi} weeks, you have {timeline_weeks}")
            elif timeline_weeks >= hi:
                score += 0.25; why.append("fits comfortably in your timeline")
        clo, chi = d["cost"]
        if budget_kes is not None:
            if budget_kes < clo:
                score -= 1.5; against.append(f"typically costs KES {clo:,}-{chi:,}; your budget is KES {budget_kes:,}")
            elif budget_kes >= chi:
                score += 0.25
        if access == "hard" and key in ("survey", "experiment", "quasi_experiment", "focus_groups"):
            score -= 1; against.append("needs access to many participants, which is hard for you")
        if access == "hard" and key in ("document_analysis", "secondary_data", "systematic_review", "case_study"):
            score += 0.5; why.append("needs little participant access")
        if sensitive and key in ("interviews", "document_analysis", "secondary_data"):
            score += 0.75; why.append("private or anonymous settings suit a sensitive topic")
        if sensitive and key == "focus_groups":
            score -= 1; against.append("group settings are poor for sensitive topics")
        if generalise and key in ("survey", "experiment", "secondary_data"):
            score += 1; why.append("can support generalisation if sampling is probabilistic")
        if generalise and key in ("case_study", "interviews", "focus_groups"):
            score -= 1; against.append("findings will not generalise statistically")
        ranked.append((score, key, why, against))
    ranked.sort(key=lambda t: (-t[0], t[1]))
    top_score = ranked[0][0] if ranked else 1
    out = []
    for score, key, why, against in ranked[:max(1, min(top, 8))]:
        d = DESIGNS[key]
        quant = d["kind"] in ("quantitative", "mixed")
        if quant and population_size and population_size <= 200:
            samp, sm = SAMPLING["census"], None
        elif quant and population_size:
            samp = SAMPLING["probability"]; sm = sample_size("cochran", population=population_size)["n"]
        elif quant:
            samp, sm = SAMPLING["cluster"] if access != "easy" else SAMPLING["probability"], sample_size("cochran")["n"]
        else:
            samp, sm = (SAMPLING["snowball"] if access == "hard" else SAMPLING["purposive"]), None
        out.append({"design": key, "label": d["label"], "kind": d["kind"], "fit": round(max(0.0, min(1.0, score / max(top_score, 1))), 2), "score": round(score, 2), "why": why, "concerns": against, "sampling": samp,
                    "indicative_sample": sm if sm else ("12-30 participants, until no new themes emerge (saturation)" if not quant else None), "instruments": d["instruments"], "limitations": d["limits"],
                    "indicative_weeks": list(d["weeks"]), "indicative_cost_kes": list(d["cost"]),
                    "analysis": (choose_test(outcome="continuous", predictors="categorical" if rq_type in ("comparative", "causal") else "continuous", groups=2)["recommended"] if quant and rq_type != "descriptive" else
                                 "descriptive statistics (frequencies, means, SD)" if quant else "thematic analysis (familiarisation, coding, themes, review) with an audit trail")})
    return {"rq_type": rq_type, "constraints": {"timeline_weeks": timeline_weeks, "budget_kes": budget_kes, "access": access, "sensitive": sensitive, "population_size": population_size}, "recommendations": out,
            "note": "Rule-based guidance for planning; confirm the choice with your supervisor."}
