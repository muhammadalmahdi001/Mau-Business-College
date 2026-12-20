"""ANA023 Statistical Explanation Engine.

Turns a computed result (from ANA006/ANA013/ANA012/ANA007 or the RES engine) into a plain-language explanation a first-year student or a college manager can follow: what question the test answers, what it
found, how to read the p-value and the effect size, what the result does *not* show, and a one-sentence write-up in the conventional reporting style.  The explanation is produced by deterministic rules
from the numbers, so it cannot drift from the result.  ``narrate`` optionally asks a Hugging Face model to re-word the same facts for a given audience; its text is accepted only if every number in it can be
traced to the result (otherwise the rule-based explanation is returned), so a fluent paragraph can never smuggle in a made-up figure.  ``glossary`` defines ~40 terms with college-flavoured examples.
"""
from __future__ import annotations

import math

from ..errors import ValidationError
from .common import AnaLLM, collect_numbers, grounded, unsupported_numbers

GLOSSARY = {
    "p-value": ("The probability of seeing a result at least this extreme if there were really no effect or difference.", "p = 0.03 means: if mean marks were truly equal in the two campuses, a gap this big would appear in about 3 of 100 samples."),
    "significance level": ("The cut-off for p below which a result is called statistically significant; 0.05 is conventional, chosen before looking at the data.", "With alpha = 0.05 you accept a 5% chance of calling a difference real when it is chance."),
    "confidence interval": ("A range of values consistent with the data; a 95% interval would contain the true value in 95 of 100 repeated studies.", "Mean mark 58.2, 95% CI 55.9 to 60.5: the true campus average is plausibly anywhere in that range."),
    "effect size": ("How big a difference or relationship is, independent of sample size.", "Two campuses differing by 0.1 SD is tiny even if the p-value is small in a huge sample."),
    "cohen's d": ("Difference between two means in standard-deviation units. About 0.2 small, 0.5 medium, 0.8 large.", "d = 0.5: the average student in one group scores half a standard deviation above the other group's average."),
    "eta squared": ("Share of the variation in the outcome that lies between groups. About 0.01 small, 0.06 medium, 0.14 large.", "eta squared = 0.10: ten percent of the variation in marks is explained by programme."),
    "r": ("Pearson correlation: strength and direction of a straight-line relationship, from -1 to +1.", "r = 0.45 between attendance and marks: students who attend more tend to score higher, moderately."),
    "r squared": ("Share of the variation in the outcome explained by the model.", "R squared = 0.25: attendance and study hours together explain a quarter of the differences in marks."),
    "regression coefficient": ("The expected change in the outcome for a one-unit rise in the predictor, holding the other predictors fixed.", "Coefficient 0.5 on attendance: each extra percentage point goes with 0.5 more marks."),
    "standard deviation": ("Typical distance of values from the mean.", "SD 12 on marks: most students are within 12 marks of the average."),
    "standard error": ("How much a sample statistic (such as a mean) would vary from sample to sample; SD divided by the square root of n for a mean.", "Bigger samples give smaller standard errors and more precise estimates."),
    "median": ("The middle value when sorted; half the values are below it. Resistant to extreme values.", "Median fee balance KES 8,000 while the mean is KES 21,000: a few very large balances pull the mean up."),
    "skewness": ("Asymmetry of a distribution. Positive: a long tail of large values; negative: a long tail of small values.", "Fee balances are usually right-skewed."),
    "outlier": ("A value far from the rest. It may be an error or a genuine extreme; investigate before removing.", "A mark of 400 out of 100 is an entry error; a KES 900,000 payment may be a genuine corporate sponsor."),
    "null hypothesis": ("The default claim of no effect or no difference that a test tries to find evidence against.", "H0: average marks are the same on both campuses."),
    "type i error": ("Declaring an effect when there is none (false positive); its probability is alpha.", "Testing 20 unrelated pairs at 0.05 will flag about one by chance."),
    "type ii error": ("Missing a real effect (false negative); related to low sample size.", "A tiny class may show no significant difference even when one exists."),
    "power": ("The chance a test detects a real effect of a given size; 0.8 is the usual target.", "To detect d = 0.5 with 80% power you need about 64 students per group."),
    "degrees of freedom": ("The number of independent pieces of information used to estimate a quantity; affects the shape of the reference distribution.", "For two groups of 30 the t-test has about 58 degrees of freedom."),
    "t-test": ("Compares two means.", "Do ICT and Business students differ in average marks?"),
    "anova": ("Compares means across three or more groups at once.", "Do marks differ across the four campuses?"),
    "chi-square test": ("Checks whether two categorical variables are associated.", "Is programme choice associated with gender?"),
    "mann-whitney u": ("A rank-based comparison of two groups that does not assume normal data.", "Compare fee-payment delays (days) between two intakes when delays are very skewed."),
    "kruskal-wallis": ("A rank-based comparison of three or more groups.", "Compare satisfaction scores across departments."),
    "spearman correlation": ("Correlation of ranks; captures any steadily rising or falling relationship and resists outliers.", "Rank of attendance vs rank of marks."),
    "normal distribution": ("The bell-shaped distribution many tests assume for the data or the errors.", "Marks often look roughly normal; fee balances do not."),
    "sample": ("The subset of a population actually measured.", "The 120 students who answered the survey out of 2,400 enrolled."),
    "population": ("The whole group you want to learn about.", "All current students of MAU Business College."),
    "correlation vs causation": ("Two things moving together does not mean one causes the other; a third factor or chance may explain it.", "Students who attend more may also study more; attendance alone may not cause higher marks."),
    "bias": ("A systematic error that pushes results one way.", "A survey completed only by students present on the last day over-represents regular attenders."),
    "sensitivity analysis": ("Repeating an analysis under different reasonable assumptions to see if conclusions hold.", "Results with and without the three outliers."),
    "multiple comparisons": ("Running many tests inflates false positives; adjust p-values (Bonferroni, Holm).", "Comparing 6 campuses pairwise means 15 tests."),
    "mann-kendall": ("A rank-based test for a consistent upward or downward trend over time.", "Is monthly fee collection trending up?"),
    "forecast interval": ("A range expected to contain a future value with a stated probability.", "Next month's collection: KES 8.1M, 95% interval 7.0M to 9.3M."),
    "mase": ("Forecast error scaled by the error of a naive forecast; below 1 beats the naive method.", "MASE 0.6: this model's errors are 40% smaller than simply repeating last period."),
    "cronbach's alpha": ("Internal consistency of a set of items; 0.7 or more is usually acceptable.", "Do the five satisfaction questions measure the same thing?"),
    "missing at random": ("Missingness that depends on other recorded variables but not on the missing value itself.", "Younger students skip the income question more often."),
    "imputation": ("Filling in missing values with estimates.", "Replacing a missing mark with the median; flag the filled cells."),
    "percentile": ("The value below which a given percentage of observations fall.", "A mark at the 90th percentile beats 90% of students."),
    "interquartile range": ("The spread of the middle half of the data (Q3 minus Q1).", "IQR 14: the middle half of students lie within 14 marks of each other."),
    "variance": ("The average squared distance from the mean; the square of the standard deviation.", "Variance 144 = SD 12."),
}


def glossary(term: str | None = None) -> dict:
    if term:
        key = term.strip().lower()
        hit = GLOSSARY.get(key) or next((v for k, v in GLOSSARY.items() if key in k or k in key), None)
        if not hit:
            close = sorted(k for k in GLOSSARY if key[:3] in k)[:8]
            raise ValidationError(f"no glossary entry for '{term}'", detail={"try": close or sorted(GLOSSARY)[:12]})
        name = next(k for k, v in GLOSSARY.items() if v is hit)
        return {"term": name, "definition": hit[0], "example": hit[1]}
    return {"terms": sorted(GLOSSARY)}


def p_text(p: float | None) -> str:
    if p is None:
        return "no p-value was computed"
    if p < 0.001:
        return "p < 0.001: very strong evidence against 'no effect'"
    if p < 0.01:
        return f"p = {p:.3f}: strong evidence against 'no effect'"
    if p < 0.05:
        return f"p = {p:.3f}: moderate evidence against 'no effect'"
    if p < 0.10:
        return f"p = {p:.3f}: weak, borderline evidence; not significant at the usual 5% level"
    return f"p = {p:.2f}: little or no evidence against 'no effect' (this does not prove there is no effect)"


def fmtp(p: float | None) -> str:
    if p is None:
        return "p = n/a"
    return "p < .001" if p < 0.001 else f"p = {p:.3f}".replace("0.", ".")


def _mag(kind: str, v: float | None) -> str:
    if v is None:
        return "unknown size"
    a = abs(v)
    cuts = {"d": (0.2, 0.5, 0.8), "r": (0.1, 0.3, 0.5), "eta2": (0.01, 0.06, 0.14), "v": (0.1, 0.3, 0.5)}[kind]
    return "negligible" if a < cuts[0] else "small" if a < cuts[1] else "medium" if a < cuts[2] else "large"


def explain_result(kind: str, result: dict, *, alpha: float = 0.05) -> dict:
    """kind: t_test, mann_whitney, anova, kruskal, chi_square, correlation, regression, trend, normality, proportions, compare_groups."""
    fn = {"t_test": _t, "mann_whitney": _mw, "anova": _anova, "kruskal": _kw, "chi_square": _chi, "correlation": _corr, "pearson": _corr, "spearman": _corr, "regression": _reg, "trend": _trend, "normality": _norm,
          "proportions": _prop, "compare_groups": _cg}.get(kind)
    if fn is None:
        raise ValidationError(f"cannot explain '{kind}'", detail={"kinds": ["t_test", "mann_whitney", "anova", "kruskal", "chi_square", "correlation", "regression", "trend", "normality", "proportions", "compare_groups"]})
    try:
        out = fn(result, alpha)
    except (KeyError, TypeError, ValueError, AttributeError) as exc:
        raise ValidationError(f"the result does not have the fields needed to explain a {kind} (missing {exc})") from exc
    out["kind"] = kind
    out["alpha"] = alpha
    out["glossary"] = {t: GLOSSARY[t][0] for t in out.pop("terms", []) if t in GLOSSARY}
    return out


def _wrap(question, found, how_to_read, not_show, write_up, terms, significant=None, extra=None):
    d = {"question": question, "finding": found, "how_to_read_it": how_to_read, "what_it_does_not_show": not_show, "write_up": write_up, "terms": terms, "significant": significant}
    if extra:
        d.update(extra)
    return d


def _core(r):
    return r.get("result", r)


def _t(r, alpha):
    c = _core(r)
    p, t, df = c.get("p", c.get("p_value")), c.get("t", c.get("statistic")), c.get("df")
    diff = c.get("mean_diff", c.get("diff"))
    d = c.get("cohens_d", c.get("d"))
    sig = p is not None and p < alpha
    found = f"The two group means {'differ' if sig else 'do not differ'} by more than chance would explain ({p_text(p)})."
    if diff is not None:
        found += f" The observed difference is {diff:+.4g}."
    return _wrap("Are the average values of the two groups different?", found,
                 "A small p-value says the gap is unlikely to be pure sampling noise. It does not say the gap is large - read the effect size and the confidence interval." + (f" Here d = {d:.2f} ({_mag('d', d)})." if d is not None else ""),
                 ["It does not show why the groups differ.", "It does not say the difference matters in practice.", "A non-significant result does not prove the groups are equal; the sample may be too small."],
                 f"An independent-samples (Welch) t-test {'found' if sig else 'did not find'} a difference between the groups, t({df:.1f}) = {t:.2f}, {fmtp(p)}" + (f", d = {d:.2f}." if d is not None else ".") if t is not None and df is not None else "",
                 ["t-test", "p-value", "effect size", "cohen's d", "confidence interval"], sig)


def _mw(r, alpha):
    c = _core(r)
    p = c.get("p", c.get("p_value"))
    sig = p is not None and p < alpha
    rb = c.get("rank_biserial")
    return _wrap("Do values in one group tend to be higher than in the other (without assuming normal data)?",
                 f"The groups {'differ' if sig else 'do not differ'} in where their values tend to lie ({p_text(p)})." + (f" The rank-biserial correlation is {rb:.2f}." if rb is not None else ""),
                 "The Mann-Whitney test compares ranks, so it is not thrown off by outliers or skew. It tests whether a random value from one group tends to exceed one from the other.",
                 ["It is not a test of means or medians unless the two distributions have the same shape.", "It does not show why the groups differ."],
                 f"A Mann-Whitney U test {'indicated' if sig else 'did not indicate'} a difference between the groups, U = {c.get('U', c.get('statistic', float('nan'))):.1f}, {fmtp(p)}.", ["mann-whitney u", "p-value"], sig)


def _anova(r, alpha):
    c = _core(r)
    p = c.get("p", c.get("p_value"))
    sig = p is not None and p < alpha
    e = c.get("eta2", c.get("eta_squared"))
    f = c.get("F", c.get("f"))
    return _wrap("Do the group averages differ somewhere among three or more groups?",
                 f"{'At least one group mean differs from the others' if sig else 'The group means are not distinguishable from chance variation'} ({p_text(p)})." + (f" Group membership explains {100 * e:.1f}% of the variation ({_mag('eta2', e)} effect)." if e is not None else ""),
                 "ANOVA only says that the groups are not all alike; it does not say which ones differ. Follow a significant result with pairwise comparisons that adjust for multiple tests (Holm or Tukey).",
                 ["It does not identify which groups differ.", "It does not show cause.", "A non-significant result with small groups is inconclusive, not proof of equality."],
                 f"A one-way ANOVA {'showed' if sig else 'did not show'} a difference among the groups" + (f", F({c.get('df1', c.get('df_between'))}, {c.get('df2', c.get('df_within'))}) = {f:.2f}, {fmtp(p)}" if f is not None else "") + (f", eta squared = {e:.2f}." if e is not None else "."),
                 ["anova", "p-value", "eta squared", "multiple comparisons"], sig)


def _kw(r, alpha):
    c = _core(r)
    p = c.get("p")
    sig = p is not None and p < alpha
    return _wrap("Do values tend to differ among three or more groups (rank-based)?", f"The groups {'differ' if sig else 'do not differ'} overall ({p_text(p)}).",
                 "Kruskal-Wallis compares rank sums, so it suits skewed or ordinal data. Follow a significant result with Holm-adjusted pairwise tests.", ["It does not say which groups differ.", "It does not show cause."],
                 f"A Kruskal-Wallis test {'indicated' if sig else 'did not indicate'} a difference among groups, H({c.get('df')}) = {c.get('H', float('nan')):.2f}, {fmtp(p)}.", ["kruskal-wallis", "p-value"], sig)


def _chi(r, alpha):
    c = _core(r)
    p = c.get("p", c.get("p_value"))
    sig = p is not None and p < alpha
    v = c.get("cramers_v")
    return _wrap("Are the two categorical variables related?", f"The variables are {'associated' if sig else 'not detectably associated'} ({p_text(p)})." + (f" Cramer's V = {v:.2f} ({_mag('v', v)})." if v is not None else ""),
                 "The chi-square test compares the counts you observed with the counts expected if the variables were unrelated. Look at which cells deviate most to see the pattern.",
                 ["It does not show the direction or cause of the association.", "With expected counts below 5 the p-value is unreliable.", "With very large samples trivial associations become significant: check Cramer's V."],
                 f"A chi-square test of independence {'showed' if sig else 'did not show'} an association, chi-square({c.get('df')}) = {c.get('chi2', c.get('statistic', float('nan'))):.2f}, {fmtp(p)}" + (f", V = {v:.2f}." if v is not None else "."), ["chi-square test", "p-value", "effect size"], sig)


def _corr(r, alpha):
    c = _core(r)
    rr = c.get("r", c.get("rho", c.get("coefficient")))
    p = c.get("p", c.get("p_value"))
    sig = p is not None and p < alpha
    direction = "rise together" if rr and rr > 0 else "move in opposite directions"
    return _wrap("Do the two measures move together?", f"The measures {direction} (r = {rr:.2f}, {_mag('r', rr)} strength); {p_text(p)}." if rr is not None else f"{p_text(p)}.",
                 "r runs from -1 to +1. Squaring it gives the share of variation the two measures share" + (f" (here {100 * rr * rr:.0f}%)." if rr is not None else "."),
                 ["Correlation is not causation: a third factor or chance may explain the link.", "A correlation near zero can still hide a curved relationship - look at the scatter plot.", "Outliers can create or hide a correlation."],
                 f"There was a {'significant' if sig else 'non-significant'} {_mag('r', rr)} {'positive' if rr and rr > 0 else 'negative'} correlation, r({c.get('n', c.get('df', 0))}) = {rr:.2f}, {fmtp(p)}." if rr is not None else "",
                 ["r", "p-value", "correlation vs causation", "spearman correlation"], sig)


def _reg(r, alpha):
    c = _core(r)
    r2 = c.get("r_squared")
    coefs = c.get("coefficients") or c.get("terms") or []
    sig_terms = [t for t in coefs if isinstance(t, dict) and t.get("p") is not None and t["p"] < alpha and t.get("name") not in ("intercept", "(Intercept)", "const")]
    found = f"The model explains {100 * r2:.1f}% of the variation in the outcome." if r2 is not None else "Model fitted."
    if sig_terms:
        found += " Significant predictors: " + "; ".join(f"{t['name']} (coefficient {t.get('coef', t.get('estimate', float('nan'))):.3g}, {fmtp(t['p'])})" for t in sig_terms[:5]) + "."
    else:
        found += " No individual predictor is statistically significant."
    return _wrap("Which predictors go with the outcome, and how strongly?", found,
                 "Each coefficient is the expected change in the outcome for a one-unit rise in that predictor with the others held fixed. R squared is the overall share of variation explained; adjusted R squared penalises extra predictors.",
                 ["Coefficients describe association, not cause.", "Predictors that are strongly correlated with each other make individual coefficients unstable.", "A good fit on this data does not guarantee good prediction on new students."],
                 f"The regression model explained {100 * r2:.0f}% of the variance in the outcome (R squared = {r2:.2f})." if r2 is not None else "", ["regression coefficient", "r squared", "p-value", "correlation vs causation"], bool(sig_terms))


def _trend(r, alpha):
    mk = r.get("mann_kendall") or r
    p = mk.get("p")
    sig = p is not None and p < alpha
    ch = r.get("overall_change") or {}
    return _wrap("Is the measure consistently rising or falling over time?", r.get("conclusion") or f"{'A consistent trend is present' if sig else 'No consistent trend'} ({p_text(p)}).",
                 "The Mann-Kendall test asks whether later values tend to be higher (or lower) than earlier ones, without assuming a straight line or normal data. Sen's slope gives the typical change per period.",
                 ["A trend in past data is not a forecast.", "Seasonality and one-off events can mimic or hide a trend.", "Few periods give a weak test."],
                 f"A Mann-Kendall test {'detected' if sig else 'did not detect'} a monotonic trend (tau = {mk.get('tau', float('nan')):.2f}, {fmtp(p)}).", ["mann-kendall", "p-value"], sig)


def _norm(r, alpha):
    n = _core(r).get("normality") or _core(r)
    p = n.get("p")
    ok = n.get("normal", p is not None and p >= alpha)
    return _wrap("Does the variable follow a roughly bell-shaped (normal) distribution?", f"The data {'look consistent with' if ok else 'depart from'} a normal distribution ({p_text(p)}).",
                 "Many tests assume normality of the data or residuals. Small samples can look non-normal by chance and very large samples reject normality for trivial reasons - check a histogram too.",
                 ["Passing a normality test does not prove normality."], f"A Jarque-Bera test {'did not reject' if ok else 'rejected'} normality, {fmtp(p)}.", ["normal distribution", "p-value", "skewness"], not ok)


def _prop(r, alpha):
    t = r.get("test") or {}
    p = t.get("p")
    sig = p is not None and p < alpha
    return _wrap("Do the groups differ in how often the outcome happens?", r.get("conclusion") or f"{p_text(p)}.", "Compare the rates and their confidence intervals; overlapping intervals mean the data cannot separate the groups well.",
                 ["It does not explain why rates differ."], f"A chi-square test {'found' if sig else 'did not find'} different rates across groups, {fmtp(p)}.", ["chi-square test", "confidence interval", "p-value"], sig)


def _cg(r, alpha):
    t = r.get("test") or {}
    name = t.get("name", "test")
    inner = {"Welch t-test": ("t_test", {"p": t.get("p"), "t": t.get("statistic"), "df": t.get("df"), "mean_diff": t.get("diff"), "d": (r.get("effect_size") or {}).get("d")}),
             "Mann-Whitney U": ("mann_whitney", t), "One-way ANOVA": ("anova", t), "Welch ANOVA": ("anova", {**t, "p": t.get("p_welch", t.get("p"))}), "Kruskal-Wallis H": ("kruskal", t)}.get(name)
    if inner:
        out = explain_result(inner[0], inner[1], alpha=alpha)
        out["finding"] = r.get("conclusion", out["finding"])
        return {k: v for k, v in out.items() if k not in ("kind", "alpha", "glossary")} | {"terms": list(out.get("glossary", {}))}
    return _wrap("Do the groups differ?", r.get("conclusion", ""), "", [], "", [], r.get("significant"))


def narrate(app, p, kind: str, result: dict, *, audience: str = "first-year student", alpha: float = 0.05) -> dict:
    """Optionally re-words the rule-based explanation with a Hugging Face model; falls back when the model is unavailable or invents numbers."""
    base = explain_result(kind, result, alpha=alpha)
    facts = {"result": result, "explanation": {k: base[k] for k in ("finding", "how_to_read_it", "write_up")}}
    instruction = (f"Explain this statistical result to a {audience}. Keep it under 120 words, in plain English, no jargon without a one-line definition. Use ONLY these facts and numbers; do not add any other number.\n"
                   f"FACTS:\n{base['finding']}\n{base['how_to_read_it']}\nWrite-up: {base['write_up']}")
    out = {**base, "source": "rules"}
    try:
        res = AnaLLM(app).text(p, "explain", instruction, temperature=0.2, max_tokens=260)
    except Exception as exc:                                   # model not installed / not downloaded: the rules still answer
        out["model_note"] = f"model narration unavailable ({type(exc).__name__}); showing the rule-based explanation"
        return out
    text = res.data if isinstance(res.data, str) else str(res.data or "")
    ok, why = grounded(text, facts)
    if not ok:
        out["model_note"] = f"model narration rejected: {why}"
        return out
    out.update({"narration": text.strip(), "source": "model+rules", "numbers_verified": True, "model": res.model})
    return out
