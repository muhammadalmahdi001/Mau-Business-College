"""ANA029 Evidence-Based Recommendations.

Maps insights (ANA028) to concrete recommendations, each carrying:
  * the action, who should own it and the effort,
  * the evidence it rests on (insight ids and the numbers),
  * an **evidence grade A-D** computed by an explicit rubric (sample size, statistical certainty, effect size, data quality, whether the pattern repeats in sub-groups),
  * an expected effect quantified from the data where possible,
  * how to tell if it worked (metric, baseline, target, review date),
  * risks and an alternative.
A recommendation with weak evidence is labelled as 'pilot or investigate' rather than 'do', and every number in a recommendation is checked against the evidence it cites.  Recommendations suggest decisions
for people to make; they are not instructions and not a substitute for local knowledge.
"""
from __future__ import annotations

import datetime as dt

from ..errors import ValidationError
from .common import unsupported_numbers

GRADE_TEXT = {"A": "strong evidence: act", "B": "good evidence: act with monitoring", "C": "moderate evidence: pilot before scaling", "D": "weak evidence: investigate before acting"}


def grade_evidence(*, n: int | None, p: float | None, effect: float | None, quality_score: float | None, replicated: bool | None = None) -> dict:
    pts, parts = 0.0, []
    if n is not None:
        v = 2.0 if n >= 200 else 1.0 if n >= 50 else 0.0
        pts += v; parts.append(f"sample size {n}: {v:g}/2")
    if p is not None:
        v = 2.0 if p < 0.001 else 1.5 if p < 0.01 else 1.0 if p < 0.05 else 0.0
        pts += v; parts.append(f"p-value: {v:g}/2")
    if effect is not None:
        v = 2.0 if effect >= 0.5 else 1.0 if effect >= 0.25 else 0.0
        pts += v; parts.append(f"effect size {effect:.2f}: {v:g}/2")
    if quality_score is not None:
        v = 1.0 if quality_score >= 85 else 0.5 if quality_score >= 70 else 0.0
        pts += v; parts.append(f"data quality {quality_score:.0f}: {v:g}/1")
    if replicated is not None:
        v = 1.0 if replicated else 0.0
        pts += v; parts.append(f"holds in sub-groups: {v:g}/1")
    mx = 2.0 * (n is not None) + 2.0 * (p is not None) + 2.0 * (effect is not None) + 1.0 * (quality_score is not None) + 1.0 * (replicated is not None)
    share = pts / mx if mx else 0.0
    g = "A" if share >= 0.8 else "B" if share >= 0.6 else "C" if share >= 0.4 else "D"
    return {"grade": g, "meaning": GRADE_TEXT[g], "points": pts, "out_of": mx, "breakdown": parts}


def from_insights(insights: list[dict], *, quality_score: float | None = None, context: dict | None = None, max_items: int = 10, today: dt.date | None = None) -> dict:
    if insights is None:
        raise ValidationError("insights are required; run insight extraction first")
    if not insights:
        return {"recommendations": [], "count": 0, "grading_rubric": "n/a", "note": "no finding was strong enough to support a recommendation; that is a valid result - the data show no clear lever to act on",
                "disclaimer": "Recommendations are decision aids derived from this dataset only."}
    ctx = context or {}
    ref = today or dt.date.today()
    _review = lambda days: (ref + dt.timedelta(days=days)).isoformat()
    recs = []
    for i in insights:
        ev, t = i["evidence"], i["type"]
        eff = {"association": abs(ev.get("r") or ev.get("cramers_v") or 0), "group_difference": min(1.0, (ev.get("eta2") or 0) * 3), "trend": abs(ev.get("tau") or 0), "concentration": ev.get("top20_share"),
               "quality": None, "missing": None, "outliers": None, "distribution": None}.get(t)
        gr = grade_evidence(n=i.get("n"), p=i.get("p"), effect=eff, quality_score=quality_score)
        base = {"insight_id": i["id"], "insight": i["headline"], "evidence_grade": gr, "evidence": ev}
        r = None
        if t == "quality":
            r = {"title": "Fix the data problems that most affect the figures", "action": "Assign a data owner to resolve the high-severity quality findings at source, then re-run this analysis.", "owner": "Registrar / data officer", "effort": "medium",
                 "measure": {"metric": "overall data quality score", "baseline": ev.get("overall_score"), "target": 90, "review": _review(30)}, "risks": ["fixing values without checking source records can introduce new errors"], "alternative": "analyse only the columns that pass the quality checks"}
        elif t == "missing":
            r = {"title": f"Close the gap in {i['columns'][0]}", "action": f"Find out why {i['columns'][0]} is blank for {ev['pct']:.0f}% of records; make the field required at capture if it is needed, or stop using it in decisions.", "owner": "Admissions / data officer", "effort": "low",
                 "measure": {"metric": f"% missing in {i['columns'][0]}", "baseline": ev["pct"], "target": 5, "review": _review(60)}, "risks": ["forcing entry can produce made-up values"], "alternative": "record 'not provided' explicitly"}
        elif t == "group_difference":
            gm = ev.get("group_means") or {}
            if len(gm) >= 2:
                hi, lo = list(gm.items())[0], list(gm.items())[-1]
                gap = hi[1] - lo[1]
                r = {"title": f"Understand why {i['columns'][1]} is lower for {lo[0]}", "action": f"Investigate the {i['columns'][0]} gap ({hi[0]} {hi[1]:.4g} vs {lo[0]} {lo[1]:.4g}); compare resources, entry profile, timetabling and assessment before intervening.", "owner": "Programme / campus manager", "effort": "medium",
                     "derived": {"gap": gap, "half_gap": gap / 2, "target": lo[1] + gap / 2}, "expected_effect": f"closing half of the {gap:.4g} gap would move the {lo[0]} average to about {lo[1] + gap / 2:.4g}", "measure": {"metric": f"mean {i['columns'][1]} for {lo[0]}", "baseline": lo[1], "target": lo[1] + gap / 2, "review": _review(120)},
                     "risks": ["the gap may reflect differences in student mix rather than teaching or resources", "intervening on a single term's data may chase noise"], "alternative": "track the gap for another term before committing resources"}
        elif t == "association":
            cols = i["columns"]
            r = {"title": f"Test whether {cols[0]} drives {cols[1]} with a small pilot", "action": f"The two move together; run a pilot that changes {cols[0]} for one group and compare with a similar group before rolling out.", "owner": "Academic office", "effort": "medium",
                 "measure": {"metric": f"{cols[1]} in pilot vs comparison group", "baseline": None, "target": "difference larger than the current spread within groups", "review": _review(90)},
                 "risks": ["association may be due to a third factor", "a pilot without a comparison group cannot show cause"], "alternative": "collect more variables to rule out confounders"}
        elif t == "trend":
            col = i["columns"][-1]
            rising = ev.get("overall_change", {}).get("absolute", 0) > 0
            r = {"title": f"{'Plan for continued growth' if rising else 'Respond to the decline'} in {col}", "action": (f"Budget and staff for {col} continuing to rise, while checking it is not driven by one-off months." if rising else f"Find the cause of the fall in {col} (intake, fees, competition, data capture) before the next planning cycle."), "owner": "Management / finance", "effort": "medium",
                 "measure": {"metric": f"monthly {col}", "baseline": ev.get("overall_change", {}).get("last"), "target": "trend direction reversed" if not rising else "growth sustained", "review": _review(90)}, "risks": ["extrapolating a short series overstates certainty"], "alternative": "use the forecast with its intervals for planning"}
        elif t == "concentration":
            share = ev["top20_share"]
            r = {"title": f"Focus effort on the few units that carry most of {i['columns'][0]}", "action": f"The top 20% of rows hold {100 * share:.0f}% of {i['columns'][0]}; target follow-up, retention or collection effort at them first.", "owner": "Finance / management", "effort": "low",
                 "expected_effect": f"working the top 20% reaches up to {100 * share:.0f}% of the total", "measure": {"metric": f"share of {i['columns'][0]} recovered from the top 20%", "baseline": 0, "target": round(share, 2), "review": _review(60)}, "risks": ["over-reliance on a few accounts is a risk in itself"], "alternative": "broaden the base"}
        elif t == "outliers":
            r = {"title": f"Verify the unusual values in {i['columns'][0]}", "action": f"Check rows {ev.get('rows', [])[:5]} against source records; correct errors, keep genuine extremes and use robust statistics.", "owner": "Data officer", "effort": "low",
                 "measure": {"metric": "flagged values unresolved", "baseline": ev.get("count"), "target": 0, "review": _review(14)}, "risks": ["deleting genuine extremes biases results"], "alternative": "winsorise for reporting and keep raw data"}
        elif t == "distribution":
            r = {"title": f"Report {i['columns'][0]} with the median, not the mean", "action": "Use medians and percentiles in reports and rank-based tests in analysis for this skewed measure.", "owner": "Analyst", "effort": "low", "measure": {"metric": "reports using median", "baseline": None, "target": "all", "review": _review(30)},
                 "risks": ["stakeholders may expect averages"], "alternative": "show both with the skew explained"}
        if not r:
            continue
        stance = "recommend" if gr["grade"] in ("A", "B") else "pilot" if gr["grade"] == "C" else "investigate"
        r.update(base)
        r["stance"] = stance
        r["priority"] = round(i["importance"] * {"A": 1.0, "B": 0.85, "C": 0.6, "D": 0.35}[gr["grade"]], 1)
        text = " ".join(str(r.get(k, "")) for k in ("title", "action", "expected_effect"))
        allowed = {"ev": ev, "insight": i["headline"], "measure": r.get("measure"), "detail": i.get("detail"), "derived": r.get("derived")}
        r["numbers_verified"] = not unsupported_numbers(text, allowed)
        recs.append(r)
    recs.sort(key=lambda r: -r["priority"])
    return {"recommendations": recs[:max_items], "count": len(recs), "grading_rubric": "points for sample size, p-value, effect size, data quality and replication; share of available points >= 80% A, >= 60% B, >= 40% C, else D",
            "disclaimer": "These are decision aids derived from this dataset only. They do not account for context the data does not hold; a person who knows the college must weigh them."}
