"""Deterministic calculation engine behind subject-specific tutoring (EDU002), answer explanation (EDU017) and academic Q&A (EDU029).

A language model must never be the arbiter of arithmetic.  This module provides:
  * ``safe_eval``       - AST-whitelisted evaluator for expressions typed by learners (no names, attributes, calls to unlisted functions).
  * finance/accounting  - time value of money, NPV/IRR, loan amortisation, depreciation, break-even, ratios, markup/margin, tax-style percentages.
  * statistics          - descriptive statistics, regression, z/t helpers used in business statistics units.
  * ``extract_final_number`` / ``compare_numeric`` - pull a learner's or a model's final numeric answer out of prose and compare with tolerance.
  * ``SOLVERS``         - problem-type registry: parse a word problem's parameters (named by the caller) and compute the reference answer.
"""
from __future__ import annotations
import ast
import math
import operator
import re
import statistics
from dataclasses import dataclass
from typing import Callable, Sequence

from ..errors import ValidationError

# ------------------------------------------------------------------------------------------------------ safe evaluation
_BIN = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv, ast.Pow: operator.pow, ast.Mod: operator.mod, ast.FloorDiv: operator.floordiv}
_UN = {ast.UAdd: operator.pos, ast.USub: operator.neg}


def _fn_table() -> dict[str, Callable]:
    return {"sqrt": math.sqrt, "ln": math.log, "log": math.log10, "exp": math.exp, "abs": abs, "round": round, "min": min, "max": max, "sum": lambda *a: sum(a),
            "pv": pv, "fv": fv, "pmt": pmt, "npv": npv, "irr": irr, "nper": nper, "rate": rate, "mean": lambda *a: statistics.fmean(a), "median": lambda *a: statistics.median(a),
            "stdev": lambda *a: statistics.stdev(a), "pstdev": lambda *a: statistics.pstdev(a), "var": lambda *a: statistics.variance(a), "factorial": math.factorial,
            "comb": math.comb, "perm": math.perm, "pi": math.pi}


CONSTS = {"pi": math.pi, "e": math.e}
MAX_POW = 10_000


def safe_eval(expr: str, variables: dict[str, float] | None = None) -> float:
    """Evaluates arithmetic such as '12000*(1+0.08)**5' or 'npv(0.1, -500, 200, 300)'.  Percent literals ('8%') are supported."""
    if not isinstance(expr, str) or not expr.strip():
        raise ValidationError("empty expression")
    if len(expr) > 600:
        raise ValidationError("expression too long")
    src = expr.strip()
    if not re.search(r"[A-Za-z_]\s*\(", src):          # thousands separators ('12,000') only when no function call can be using commas as argument separators
        src = re.sub(r"(?<=\d),(?=\d{3}(?!\d))", "", src)
    src = re.sub(r"(\d+(?:\.\d+)?)\s*%", r"(\1/100)", src).replace("^", "**").replace("\u00d7", "*").replace("\u00f7", "/")
    src = re.sub(r"(?i)\bKES\b|\bKsh\.?\b|\$", "", src)
    try:
        tree = ast.parse(src, mode="eval")
    except SyntaxError as exc:
        raise ValidationError("expression is not valid arithmetic") from exc
    fns, env = _fn_table(), {**CONSTS, **(variables or {})}

    def ev(n):
        if isinstance(n, ast.Expression):
            return ev(n.body)
        if isinstance(n, ast.Constant) and isinstance(n.value, (int, float)) and not isinstance(n.value, bool):
            return n.value
        if isinstance(n, ast.BinOp) and type(n.op) in _BIN:
            a, b = ev(n.left), ev(n.right)
            if isinstance(n.op, ast.Pow) and (abs(b) > MAX_POW or abs(a) > 1e9 and b > 50):
                raise ValidationError("exponent too large")
            return _BIN[type(n.op)](a, b)
        if isinstance(n, ast.UnaryOp) and type(n.op) in _UN:
            return _UN[type(n.op)](ev(n.operand))
        if isinstance(n, ast.Name) and n.id in env:
            return env[n.id]
        if isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id in fns and not n.keywords and n.func.id != "pi":
            return fns[n.func.id](*[ev(a) for a in n.args])
        raise ValidationError("expression contains unsupported syntax")
    try:
        v = ev(tree)
    except ZeroDivisionError as exc:
        raise ValidationError("division by zero") from exc
    except (OverflowError, ValueError) as exc:
        raise ValidationError(f"calculation error: {exc}") from exc
    if isinstance(v, complex) or v != v or v in (float("inf"), float("-inf")):
        raise ValidationError("result is not a finite real number")
    return float(v)


# ------------------------------------------------------------------------------------------------------ time value of money
def fv(rate_: float, n: float, payment: float = 0.0, present: float = 0.0, when: int = 0) -> float:
    """Future value (cash-flow sign convention: outflows negative).  `when`=1 for annuity-due."""
    if rate_ == 0:
        return -(present + payment * n)
    g = (1 + rate_) ** n
    return -(present * g + payment * (1 + rate_ * when) * (g - 1) / rate_)


def pv(rate_: float, n: float, payment: float = 0.0, future: float = 0.0, when: int = 0) -> float:
    if rate_ == 0:
        return -(future + payment * n)
    g = (1 + rate_) ** n
    return -(future + payment * (1 + rate_ * when) * (g - 1) / rate_) / g


def pmt(rate_: float, n: float, present: float, future: float = 0.0, when: int = 0) -> float:
    if n == 0:
        raise ValidationError("number of periods must be non-zero")
    if rate_ == 0:
        return -(present + future) / n
    g = (1 + rate_) ** n
    return -(future + present * g) * rate_ / ((1 + rate_ * when) * (g - 1))


def nper(rate_: float, payment: float, present: float, future: float = 0.0, when: int = 0) -> float:
    if rate_ == 0:
        if payment == 0:
            raise ValidationError("payment must be non-zero when rate is zero")
        return -(present + future) / payment
    z = payment * (1 + rate_ * when) / rate_
    num, den = -future + z, present + z
    if num / den <= 0:
        raise ValidationError("loan can never be repaid with this payment")
    return math.log(num / den) / math.log(1 + rate_)


def rate(n: float, payment: float, present: float, future: float = 0.0, when: int = 0, guess: float = 0.1) -> float:
    r = guess
    for _ in range(100):
        f = pv(r, n, payment, future, when) - present
        h = 1e-6
        d = (pv(r + h, n, payment, future, when) - pv(r - h, n, payment, future, when)) / (2 * h)
        if d == 0:
            break
        nr = r - f / d
        if abs(nr - r) < 1e-12:
            return nr
        r = nr
    raise ValidationError("rate did not converge")


def npv(rate_: float, *flows: float) -> float:
    """NPV where the first flow occurs at t=0 (textbook convention, unlike spreadsheet NPV())."""
    return sum(cf / (1 + rate_) ** t for t, cf in enumerate(flows))


def irr(*flows: float) -> float:
    if not (any(f < 0 for f in flows) and any(f > 0 for f in flows)):
        raise ValidationError("IRR needs at least one negative and one positive cash flow")
    lo, hi = -0.99, 10.0
    f_lo, f_hi = npv(lo, *flows), npv(hi, *flows)
    if f_lo * f_hi > 0:
        raise ValidationError("IRR not found in the range -99%..1000%")
    for _ in range(200):
        mid = (lo + hi) / 2
        f_mid = npv(mid, *flows)
        if abs(f_mid) < 1e-9 or (hi - lo) < 1e-13:
            return mid
        if f_lo * f_mid < 0:
            hi = mid
        else:
            lo, f_lo = mid, f_mid
    return (lo + hi) / 2


def payback_period(flows: Sequence[float]) -> float | None:
    cum = 0.0
    for t, cf in enumerate(flows):
        prev = cum
        cum += cf
        if cum >= 0 and t > 0 and cf > 0:
            return round(t - 1 + (-prev / cf), 4)
    return None


def discounted_payback(rate_: float, flows: Sequence[float]) -> float | None:
    return payback_period([cf / (1 + rate_) ** t for t, cf in enumerate(flows)])


def profitability_index(rate_: float, flows: Sequence[float]) -> float:
    pv_future = sum(cf / (1 + rate_) ** t for t, cf in enumerate(flows) if t > 0)
    return pv_future / -flows[0] if flows[0] < 0 else float("nan")


def effective_rate(nominal: float, periods_per_year: int) -> float:
    return (1 + nominal / periods_per_year) ** periods_per_year - 1


def amortisation_schedule(principal: float, annual_rate: float, years: float, payments_per_year: int = 12) -> dict:
    n = int(round(years * payments_per_year))
    r = annual_rate / payments_per_year
    pay = -pmt(r, n, principal)
    bal, rows, tot_int = principal, [], 0.0
    for k in range(1, n + 1):
        interest = bal * r
        princ = pay - interest
        bal = max(0.0, bal - princ) if k < n else 0.0
        tot_int += interest
        rows.append({"period": k, "payment": round(pay, 2), "interest": round(interest, 2), "principal": round(princ, 2), "balance": round(bal, 2)})
    return {"payment": round(pay, 2), "periods": n, "total_interest": round(tot_int, 2), "total_paid": round(pay * n, 2), "schedule": rows}


# ------------------------------------------------------------------------------------------------------ accounting
def depreciation(method: str, cost: float, residual: float, life_years: int, *, rate_: float | None = None, units: Sequence[float] | None = None, total_units: float | None = None) -> list[dict]:
    if life_years <= 0 or cost < residual or cost <= 0:
        raise ValidationError("invalid depreciation inputs")
    rows, nbv = [], cost
    if method == "straight_line":
        for y in range(1, life_years + 1):
            d = (cost - residual) / life_years
            nbv -= d
            rows.append({"year": y, "depreciation": round(d, 2), "accumulated": round(cost - nbv, 2), "net_book_value": round(nbv, 2)})
    elif method in ("reducing_balance", "declining_balance"):
        r = rate_ if rate_ is not None else 1 - (residual / cost) ** (1 / life_years) if residual > 0 else 2 / life_years
        for y in range(1, life_years + 1):
            d = min(nbv * r, max(0.0, nbv - residual)) if y < life_years else max(0.0, nbv - residual)
            nbv -= d
            rows.append({"year": y, "depreciation": round(d, 2), "accumulated": round(cost - nbv, 2), "net_book_value": round(nbv, 2)})
    elif method == "sum_of_years":
        syd = life_years * (life_years + 1) / 2
        for y in range(1, life_years + 1):
            d = (cost - residual) * (life_years - y + 1) / syd
            nbv -= d
            rows.append({"year": y, "depreciation": round(d, 2), "accumulated": round(cost - nbv, 2), "net_book_value": round(nbv, 2)})
    elif method == "units_of_production":
        if not units or not total_units:
            raise ValidationError("units_of_production needs units and total_units")
        for y, u in enumerate(units, 1):
            d = (cost - residual) * u / total_units
            nbv -= d
            rows.append({"year": y, "depreciation": round(d, 2), "accumulated": round(cost - nbv, 2), "net_book_value": round(nbv, 2)})
    else:
        raise ValidationError("method must be straight_line|reducing_balance|sum_of_years|units_of_production")
    return rows


def breakeven(fixed_costs: float, price: float, variable_cost: float, target_profit: float = 0.0) -> dict:
    cm = price - variable_cost
    if cm <= 0:
        raise ValidationError("contribution margin must be positive")
    units = (fixed_costs + target_profit) / cm
    return {"contribution_margin": round(cm, 4), "cm_ratio": round(cm / price, 4), "units": round(units, 4), "units_rounded_up": math.ceil(units - 1e-9), "revenue": round(units * price, 2),
            "margin_of_safety_units": None}


def margin_of_safety(actual_units: float, breakeven_units: float) -> dict:
    mos = actual_units - breakeven_units
    return {"units": round(mos, 4), "percent": round(mos / actual_units * 100, 4) if actual_units else None}


def markup_margin(cost: float | None = None, price: float | None = None, markup: float | None = None, margin: float | None = None) -> dict:
    if cost is not None and price is not None:
        pass
    elif cost is not None and markup is not None:
        price = cost * (1 + markup)
    elif price is not None and margin is not None:
        cost = price * (1 - margin)
    elif cost is not None and margin is not None:
        price = cost / (1 - margin)
    else:
        raise ValidationError("give two of cost, price, markup, margin")
    return {"cost": round(cost, 4), "price": round(price, 4), "markup": round((price - cost) / cost, 6), "margin": round((price - cost) / price, 6), "profit": round(price - cost, 4)}


def ratios(**k: float) -> dict:
    """Common financial ratios from named balances; only those computable from supplied inputs are returned."""
    g = k.get
    out: dict[str, float] = {}

    def put(name, num, den, pct=False):
        a, b = g(num), g(den)
        if a is not None and b not in (None, 0):
            out[name] = round(a / b * (100 if pct else 1), 4)
    put("current_ratio", "current_assets", "current_liabilities")
    if g("current_assets") is not None and g("inventory") is not None and g("current_liabilities"):
        out["quick_ratio"] = round((g("current_assets") - g("inventory")) / g("current_liabilities"), 4)
    put("gross_margin_pct", "gross_profit", "revenue", True)
    put("net_margin_pct", "net_profit", "revenue", True)
    put("operating_margin_pct", "operating_profit", "revenue", True)
    put("roa_pct", "net_profit", "total_assets", True)
    put("roe_pct", "net_profit", "equity", True)
    put("debt_to_equity", "total_debt", "equity")
    put("asset_turnover", "revenue", "total_assets")
    put("inventory_turnover", "cogs", "inventory")
    put("interest_cover", "ebit", "interest")
    put("receivable_days", "receivables", "credit_sales")
    if "receivable_days" in out:
        out["receivable_days"] = round(out["receivable_days"] * 365, 2)
    put("payable_days", "payables", "credit_purchases")
    if "payable_days" in out:
        out["payable_days"] = round(out["payable_days"] * 365, 2)
    if "inventory_turnover" in out and out["inventory_turnover"]:
        out["inventory_days"] = round(365 / out["inventory_turnover"], 2)
    put("dividend_cover", "net_profit", "dividends")
    put("earnings_per_share", "net_profit", "shares")
    return out


def percent_change(old: float, new: float) -> float:
    if old == 0:
        raise ValidationError("old value must be non-zero")
    return (new - old) / abs(old) * 100


def cagr(begin: float, end: float, years: float) -> float:
    if begin <= 0 or end <= 0 or years <= 0:
        raise ValidationError("begin, end and years must be positive")
    return (end / begin) ** (1 / years) - 1


def vat(amount: float, rate_: float = 0.16, inclusive: bool = False) -> dict:
    if inclusive:
        net = amount / (1 + rate_)
        return {"net": round(net, 2), "vat": round(amount - net, 2), "gross": round(amount, 2)}
    return {"net": round(amount, 2), "vat": round(amount * rate_, 2), "gross": round(amount * (1 + rate_), 2)}


def trial_balance_check(debits: Sequence[float], credits: Sequence[float]) -> dict:
    d, c = round(sum(debits), 2), round(sum(credits), 2)
    return {"total_debits": d, "total_credits": c, "balanced": d == c, "difference": round(d - c, 2)}


# ------------------------------------------------------------------------------------------------------ statistics
def describe(values: Sequence[float]) -> dict:
    v = [float(x) for x in values]
    if not v:
        raise ValidationError("no data")
    n = len(v)
    s = sorted(v)
    q = lambda f: s[0] if n == 1 else statistics.quantiles(s, n=100, method="inclusive")[int(f) - 1] if 1 <= f <= 99 else (s[0] if f <= 0 else s[-1])
    out = {"n": n, "mean": statistics.fmean(v), "median": statistics.median(v), "min": s[0], "max": s[-1], "range": s[-1] - s[0], "sum": sum(v)}
    if n > 1:
        out.update({"stdev_sample": statistics.stdev(v), "variance_sample": statistics.variance(v), "q1": q(25), "q3": q(75)})
        out["iqr"] = out["q3"] - out["q1"]
        out["coefficient_of_variation"] = out["stdev_sample"] / out["mean"] if out["mean"] else None
    out["stdev_population"] = statistics.pstdev(v)
    try:
        out["mode"] = statistics.multimode(v)
    except statistics.StatisticsError:
        out["mode"] = []
    return {k: (round(x, 6) if isinstance(x, float) else x) for k, x in out.items()}


def linear_regression(x: Sequence[float], y: Sequence[float]) -> dict:
    if len(x) != len(y) or len(x) < 3:
        raise ValidationError("need at least 3 paired observations")
    n = len(x)
    mx, my = statistics.fmean(x), statistics.fmean(y)
    sxx = sum((a - mx) ** 2 for a in x)
    if sxx == 0:
        raise ValidationError("x has no variance")
    sxy = sum((a - mx) * (b - my) for a, b in zip(x, y))
    slope = sxy / sxx
    icpt = my - slope * mx
    ss_tot = sum((b - my) ** 2 for b in y)
    ss_res = sum((b - (icpt + slope * a)) ** 2 for a, b in zip(x, y))
    r2 = 1 - ss_res / ss_tot if ss_tot else 1.0
    se = math.sqrt(ss_res / (n - 2)) if n > 2 else 0.0
    return {"slope": slope, "intercept": icpt, "r": math.copysign(math.sqrt(max(r2, 0)), slope), "r_squared": r2, "std_error": se, "n": n}


def z_score(x: float, mean_: float, sd: float) -> float:
    if sd == 0:
        raise ValidationError("standard deviation must be non-zero")
    return (x - mean_) / sd


def normal_cdf(z: float) -> float:
    return 0.5 * (1 + math.erf(z / math.sqrt(2)))


def confidence_interval_mean(values: Sequence[float], level: float = 0.95) -> dict:
    n = len(values)
    if n < 2:
        raise ValidationError("need at least 2 observations")
    m, sd = statistics.fmean(values), statistics.stdev(values)
    # two-sided normal critical value, with a small-sample inflation (t-approximation by Cornish-Fisher)
    z = statistics.NormalDist().inv_cdf(0.5 + level / 2)
    t = z + (z ** 3 + z) / (4 * (n - 1)) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * (n - 1) ** 2)
    me = t * sd / math.sqrt(n)
    return {"mean": round(m, 6), "margin_of_error": round(me, 6), "lower": round(m - me, 6), "upper": round(m + me, 6), "level": level, "critical_value": round(t, 4)}


def moving_average(values: Sequence[float], window: int) -> list[float | None]:
    if window < 1:
        raise ValidationError("window must be >= 1")
    return [None if i + 1 < window else round(sum(values[i + 1 - window:i + 1]) / window, 6) for i in range(len(values))]


# ------------------------------------------------------------------------------------------------------ answer extraction / comparison
_ANS = re.compile(r"(?i)(?:answer|result|total|therefore|thus|hence|=|is|are|equals?|comes? to|gives?)[^\d\-+]{0,25}(?:kes|ksh\.?|usd|\$)?\s*([-+]?\d[\d,]*(?:\.\d+)?)\s*(%|percent)?")
_ANY = re.compile(r"(?<![\w.])([-+]?\d[\d,]*(?:\.\d+)?)\s*(%)?")


def extract_final_number(text: str) -> float | None:
    """The learner's/model's final numeric claim: the last 'answer-like' number, else the last number in the text."""
    t = text or ""
    ms = list(_ANS.finditer(t))
    m = ms[-1] if ms else None
    if m is None:
        ms = list(_ANY.finditer(t))
        m = ms[-1] if ms else None
    if m is None:
        return None
    try:
        return float(m.group(1).replace(",", ""))
    except ValueError:
        return None


@dataclass
class NumericVerdict:
    correct: bool
    expected: float
    got: float | None
    abs_error: float | None
    rel_error: float | None
    note: str = ""


def compare_numeric(expected: float, got: float | None, *, rel_tol: float = 0.005, abs_tol: float = 0.011) -> NumericVerdict:
    """True if within tolerance; also recognises the common slips of x100 (percent vs fraction) and sign errors so the tutor can name them."""
    if got is None:
        return NumericVerdict(False, expected, None, None, None, "no numeric answer found")
    err = abs(got - expected)
    rel = err / abs(expected) if expected else err
    if err <= abs_tol or rel <= rel_tol:
        return NumericVerdict(True, expected, got, err, rel)
    note = ""
    if expected and abs(got * 100 - expected) <= max(abs_tol, abs(expected) * rel_tol):
        note = "x100 slip: your answer is 100 times too small (percent vs fraction, or a units slip)"
    elif expected and abs(got / 100 - expected) <= max(abs_tol, abs(expected) * rel_tol):
        note = "/100 slip: your answer is 100 times too large (percent vs fraction, or a units slip)"
    elif abs(got + expected) <= max(abs_tol, abs(expected) * rel_tol):
        note = "magnitude is right but the sign is reversed"
    elif expected and abs(got - round(expected)) <= abs_tol and abs(expected - round(expected)) > 0.1:
        note = "answer appears to be rounded too early"
    return NumericVerdict(False, expected, got, err, rel, note)


# ------------------------------------------------------------------------------------------------------ solver registry
@dataclass
class Solver:
    name: str
    subject: str
    params: list[str]
    fn: Callable[..., dict]
    doc: str


def _solve_npv(p):
    flows = p["flows"]
    return {"answer": npv(p["rate"], *flows), "unit": "currency", "steps": [f"discount each cash flow at {p['rate']:.4%}: CF_t/(1+r)^t", "sum the discounted flows"]}


def _solve_irr(p):
    return {"answer": irr(*p["flows"]) * 100, "unit": "percent", "steps": ["find r where NPV = 0 (bisection)"]}


def _solve_loan(p):
    s = amortisation_schedule(p["principal"], p["annual_rate"], p["years"], int(p.get("per_year", 12)))
    return {"answer": s["payment"], "unit": "currency", "steps": ["r = annual rate / periods per year", "payment = P*r / (1-(1+r)^-n)"], "extra": {k: s[k] for k in ("total_interest", "total_paid", "periods")}}


def _solve_fv(p):
    return {"answer": fv(p["rate"], p["n"], -p.get("payment", 0), -p.get("present", 0), int(p.get("when", 0))), "unit": "currency", "steps": ["FV = PV(1+r)^n + PMT*((1+r)^n-1)/r"]}


def _solve_pv(p):
    return {"answer": pv(p["rate"], p["n"], -p.get("payment", 0), -p.get("future", 0), int(p.get("when", 0))), "unit": "currency", "steps": ["PV = FV/(1+r)^n + annuity factor * PMT"]}


def _solve_be(p):
    r = breakeven(p["fixed_costs"], p["price"], p["variable_cost"], p.get("target_profit", 0))
    return {"answer": r["units"], "unit": "units", "steps": ["contribution per unit = price - variable cost", "break-even units = (fixed costs + target profit) / contribution per unit"], "extra": r}


def _solve_dep(p):
    rows = depreciation(p["method"], p["cost"], p.get("residual", 0), int(p["life_years"]), rate_=p.get("rate"))
    return {"answer": rows[0]["depreciation"], "unit": "currency", "steps": ["apply the chosen depreciation method"], "extra": {"schedule": rows}}


def _solve_markup(p):
    r = markup_margin(p.get("cost"), p.get("price"), p.get("markup"), p.get("margin"))
    return {"answer": r["price"], "unit": "currency", "steps": ["price = cost x (1+markup) = cost / (1-margin)"], "extra": r}


def _solve_describe(p):
    d = describe(p["values"])
    return {"answer": d["mean"], "unit": "value", "steps": ["mean = sum/n"], "extra": d}


def _solve_ratio(p):
    r = ratios(**{k: v for k, v in p.items() if isinstance(v, (int, float))})
    if not r:
        raise ValidationError("no ratio can be computed from the supplied balances")
    first = next(iter(r))
    return {"answer": r[first], "unit": first, "steps": ["ratio = numerator / denominator"], "extra": r}


def _solve_pctchg(p):
    return {"answer": percent_change(p["old"], p["new"]), "unit": "percent", "steps": ["(new - old) / |old| x 100"]}


def _solve_vat(p):
    r = vat(p["amount"], p.get("rate", 0.16), bool(p.get("inclusive", False)))
    return {"answer": r["vat"], "unit": "currency", "steps": ["VAT = net x rate (or gross - gross/(1+rate) when VAT-inclusive)"], "extra": r}


SOLVERS: dict[str, Solver] = {s.name: s for s in [
    Solver("npv", "finance", ["rate", "flows"], _solve_npv, "Net present value, first flow at t=0"),
    Solver("irr", "finance", ["flows"], _solve_irr, "Internal rate of return in percent"),
    Solver("loan_payment", "finance", ["principal", "annual_rate", "years"], _solve_loan, "Level periodic loan payment"),
    Solver("future_value", "finance", ["rate", "n"], _solve_fv, "Future value of lump sum and/or annuity"),
    Solver("present_value", "finance", ["rate", "n"], _solve_pv, "Present value"),
    Solver("breakeven", "accounting", ["fixed_costs", "price", "variable_cost"], _solve_be, "Break-even units"),
    Solver("depreciation", "accounting", ["method", "cost", "life_years"], _solve_dep, "First-year depreciation and full schedule"),
    Solver("markup_margin", "accounting", [], _solve_markup, "Selling price from cost+markup or price+margin"),
    Solver("ratios", "accounting", [], _solve_ratio, "Financial ratios from supplied balances"),
    Solver("descriptive_statistics", "statistics", ["values"], _solve_describe, "Descriptive statistics"),
    Solver("percent_change", "mathematics", ["old", "new"], _solve_pctchg, "Percentage change"),
    Solver("vat", "accounting", ["amount"], _solve_vat, "VAT (default 16%) exclusive/inclusive"),
]}


def solve(problem_type: str, params: dict) -> dict:
    s = SOLVERS.get(problem_type)
    if not s:
        raise ValidationError(f"unknown problem type '{problem_type}'", detail={"types": sorted(SOLVERS)})
    missing = [k for k in s.params if k not in params]
    if missing:
        raise ValidationError(f"missing parameters for {problem_type}: {missing}")
    out = s.fn(params)
    out["answer"] = round(out["answer"], 6)
    out["problem_type"] = problem_type
    return out
