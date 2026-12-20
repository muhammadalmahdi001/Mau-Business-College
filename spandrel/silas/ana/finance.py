"""ANA020 Financial Data Interpretation.

Interprets finance data a college actually holds: statement lines (income statement / balance sheet extracts), budgets against actuals, fee ledgers and project cash flows.  The calculators are
exact and textbook-standard; the interpretation text is produced from the computed numbers by explicit rules, with thresholds stated in the output so a finance officer can disagree with them.

* ``detect_lines``   - maps free-text account names (Tuition fees, Salaries, Cash at bank ...) onto standard line items.
* ``ratios``         - liquidity, efficiency, solvency, profitability and fee-collection ratios, only where the inputs exist.
* ``variance``       - budget vs actual with favourable/adverse direction by line type, materiality flags and a ranked driver list.
* ``fee_ledger``     - billed vs collected, collection rate, arrears ageing buckets, concentration of arrears, payment timing.
* ``cash_projection``- NPV, IRR, payback and discounted payback of a cash-flow series, plus a sensitivity table.
* ``amortisation``   - loan schedule (reducing balance), totals and effective cost.
* ``break_even``     - units/revenue to break even with margin of safety.
Amounts are KES unless the data says otherwise.  Nothing here is audit or tax advice.
"""
from __future__ import annotations

import datetime as dt
import math
import re
from collections import defaultdict

from ..errors import ValidationError
from . import numeric as nm
from .frame import Frame, safe_float

LINE_PATTERNS = [
    ("revenue", r"(total\s+)?(revenue|income|sales|turnover|fees?\s+income|tuition|fee\s+revenue|school\s+fees)", "income"),
    ("other_income", r"(other|miscellaneous|grant|donation|interest\s+received)\s*(income|revenue|receipts)?", "income"),
    ("cogs", r"(cost\s+of\s+(sales|goods|services)|direct\s+costs?|cogs|cost\s+of\s+tuition|teaching\s+costs?)", "expense"),
    ("salaries", r"(salar|wage|payroll|staff\s+cost|personnel|emolument)", "expense"),
    ("admin", r"(admin|overhead|general\s+expenses?|office|utilit|rent|insurance|marketing|repairs|maintenance|depreciation|operating\s+expenses?)", "expense"),
    ("interest_expense", r"(interest\s+(expense|paid|charge)|finance\s+cost|loan\s+interest)", "expense"),
    ("tax", r"(income\s+tax|corporate\s+tax|tax\s+expense)", "expense"),
    ("loans", r"(loan|borrowing|overdraft|mortgage|debenture)", "liability"),
    ("cash", r"(cash|bank|m-?pesa|petty)", "asset"),
    ("receivables", r"(receivable|debtors?|fees?\s+owed|arrears)", "asset"),
    ("inventory", r"(inventory|stock|stationery|supplies)", "asset"),
    ("fixed_assets", r"(property|plant|equipment|land|buildings?|fixed\s+assets?|ppe|vehicles?)", "asset"),
    ("payables", r"(payable|creditors?|accruals?)", "liability"),
    ("equity", r"(equity|capital|retained|reserves?|surplus\s+b/?f)", "equity"),
    ("deferred_income", r"(deferred|unearned|fees?\s+in\s+advance|prepaid\s+fees)", "liability"),
]


def detect_lines(names: list[str]) -> list[dict]:
    out = []
    for n in names:
        low = n.lower()
        hit = next(((k, kind) for k, rx, kind in LINE_PATTERNS if re.search(rx, low)), None)
        out.append({"name": n, "item": hit[0] if hit else None, "kind": hit[1] if hit else None, "confidence": "pattern match" if hit else "unrecognised"})
    return out


def pct(a, b):
    return None if b in (0, None) or a is None else 100 * a / b


def ratios(v: dict, *, days: int = 365) -> dict:
    """``v`` maps standard items to amounts (revenue, cogs, opex, salaries, interest, tax, net_income, cash, receivables, inventory, current_assets, current_liabilities, total_assets, total_liabilities, equity, payables, loans, fee_billed, fee_collected)."""
    g = lambda k: safe_float(v.get(k))
    out: dict = {"inputs_used": {k: g(k) for k in v if g(k) is not None}, "ratios": [], "missing": []}

    def add(group, name, value, fmt, formula, reading, needs):
        if value is None:
            out["missing"].append({"ratio": name, "needs": needs})
            return
        out["ratios"].append({"group": group, "ratio": name, "value": value, "format": fmt, "formula": formula, "reading": reading})
    rev, cogs, opex, sal = g("revenue"), g("cogs"), g("opex"), g("salaries")
    ni = g("net_income")
    if ni is None and rev is not None and (cogs is not None or opex is not None):
        ni = rev - (cogs or 0) - (opex or 0) - (g("interest") or 0) - (g("tax") or 0)
        out["derived"] = {"net_income": ni, "how": "revenue - cogs - opex - interest - tax"}
    ca, cl = g("current_assets"), g("current_liabilities")
    if ca is None and g("cash") is not None:
        ca = (g("cash") or 0) + (g("receivables") or 0) + (g("inventory") or 0)
        out.setdefault("derived", {})["current_assets"] = ca
    cr = ca / cl if ca is not None and cl else None
    add("liquidity", "Current ratio", cr, "x", "current assets / current liabilities", None if cr is None else ("below 1: short-term obligations exceed liquid resources" if cr < 1 else "adequate (1-2 is the common comfort range)" if cr < 2 else "strong; check cash is not sitting idle"), "current_assets, current_liabilities")
    qr = (ca - (g("inventory") or 0)) / cl if ca is not None and cl else None
    add("liquidity", "Quick ratio", qr, "x", "(current assets - inventory) / current liabilities", None if qr is None else ("below 1: relies on inventory or new fees to pay bills" if qr < 1 else "covers short-term liabilities without stock"), "current_assets, current_liabilities")
    cash_r = g("cash") / cl if g("cash") is not None and cl else None
    add("liquidity", "Cash ratio", cash_r, "x", "cash / current liabilities", None if cash_r is None else ("cash alone covers less than half of current liabilities" if cash_r < 0.5 else "comfortable cash cover"), "cash, current_liabilities")
    gm = pct(rev - cogs, rev) if rev and cogs is not None else None
    add("profitability", "Gross margin %", gm, "%", "(revenue - cost of sales) / revenue", None if gm is None else f"each KES 100 of revenue leaves KES {gm:.0f} after direct costs", "revenue, cogs")
    nmgn = pct(ni, rev)
    add("profitability", "Net margin %", nmgn, "%", "net income / revenue", None if nmgn is None else ("loss-making" if nmgn < 0 else "thin (<5%)" if nmgn < 5 else "healthy (5-15%)" if nmgn < 15 else "high; confirm nothing is under-recorded"), "net_income (or revenue and costs), revenue")
    roa = pct(ni, g("total_assets"))
    add("profitability", "Return on assets %", roa, "%", "net income / total assets", None if roa is None else f"assets generate {roa:.1f}% a year", "net_income, total_assets")
    roe = pct(ni, g("equity"))
    add("profitability", "Return on equity %", roe, "%", "net income / equity", None if roe is None else f"owners' capital earns {roe:.1f}% a year", "net_income, equity")
    sal_r = pct(sal, rev)
    add("efficiency", "Staff cost % of revenue", sal_r, "%", "salaries / revenue", None if sal_r is None else ("high: above 60% leaves little for other costs" if sal_r > 60 else "within a typical 40-60% band for education" if sal_r >= 40 else "low; check whether staffing is adequate"), "salaries, revenue")
    dso = g("receivables") / rev * days if g("receivables") is not None and rev else None
    add("efficiency", "Days fees outstanding (DSO)", dso, "days", f"receivables / revenue x {days}", None if dso is None else ("fees take over 90 days to collect" if dso > 90 else "fees take 30-90 days to collect" if dso > 30 else "fees are collected quickly"), "receivables, revenue")
    dpo = g("payables") / (cogs or opex) * days if g("payables") is not None and (cogs or opex) else None
    add("efficiency", "Days payables outstanding", dpo, "days", f"payables / {'cost of sales' if cogs else 'operating costs'} x {days}", None if dpo is None else f"suppliers are paid after about {dpo:.0f} days", "payables, cogs or opex")
    at = rev / g("total_assets") if rev and g("total_assets") else None
    add("efficiency", "Asset turnover", at, "x", "revenue / total assets", None if at is None else f"each KES 1 of assets supports KES {at:.2f} of revenue", "revenue, total_assets")
    de = g("total_liabilities") / g("equity") if g("total_liabilities") is not None and g("equity") else None
    add("solvency", "Debt to equity", de, "x", "total liabilities / equity", None if de is None else ("liabilities exceed twice the owners' capital" if de > 2 else "moderate leverage" if de > 1 else "conservative leverage"), "total_liabilities, equity")
    dr = pct(g("total_liabilities"), g("total_assets"))
    add("solvency", "Debt ratio %", dr, "%", "total liabilities / total assets", None if dr is None else f"{dr:.0f}% of assets are financed by creditors", "total_liabilities, total_assets")
    ebit = (ni or 0) + (g("interest") or 0) + (g("tax") or 0) if ni is not None else None
    ic = ebit / g("interest") if ebit is not None and g("interest") else None
    add("solvency", "Interest cover", ic, "x", "EBIT / interest", None if ic is None else ("operating profit barely covers interest" if ic < 1.5 else "adequate cover" if ic < 3 else "comfortable cover"), "net_income, interest")
    cr_ = pct(g("fee_collected"), g("fee_billed"))
    add("fees", "Fee collection rate %", cr_, "%", "fees collected / fees billed", None if cr_ is None else ("below 80%: serious collection problem" if cr_ < 80 else "80-95%: arrears need follow-up" if cr_ < 95 else "excellent collection"), "fee_billed, fee_collected")
    out["ratios"].sort(key=lambda r: ["liquidity", "profitability", "efficiency", "solvency", "fees"].index(r["group"]))
    flags = [r for r in out["ratios"] if r["reading"] and any(w in r["reading"] for w in ("below 1", "loss-making", "serious", "high:", "exceed twice", "barely", "over 90"))]
    out["attention"] = [{"ratio": r["ratio"], "value": r["value"], "why": r["reading"]} for r in flags]
    out["disclaimer"] = "Thresholds are rules of thumb stated in each reading; compare with the college's own history and with similar institutions. This is analysis, not audit or investment advice."
    return out


def variance(fr: Frame, *, line: str, budget: str, actual: str, kind: str | None = None, period: str | None = None, material_pct: float = 10.0, material_abs: float = 0.0) -> dict:
    """Budget vs actual per line.  ``kind`` column holds 'income'/'expense' (or is inferred from the line name)."""
    li, bi, ai = fr.index(line), fr.index(budget), fr.index(actual)
    for i in (bi, ai):
        if fr.dtypes[i] not in ("int", "float"):
            raise ValidationError(f"'{fr.names[i]}' must be numeric")
    ki = fr.index(kind) if kind else None
    rows = []
    for r in range(fr.nrows):
        name = fr.cols[li][r]
        b, a = safe_float(fr.cols[bi][r]), safe_float(fr.cols[ai][r])
        if name is None or b is None or a is None:
            continue
        k = (str(fr.cols[ki][r]).lower() if ki is not None and fr.cols[ki][r] is not None else None) or (next((kk for _, rx, kk in LINE_PATTERNS if re.search(rx, str(name).lower()) and kk in ("income", "expense")), "expense"))
        k = "income" if k.startswith(("inc", "rev")) else "expense"
        var = a - b
        fav = var >= 0 if k == "income" else var <= 0
        p = 100 * var / abs(b) if b else None
        mat = abs(var) >= material_abs and (p is None or abs(p) >= material_pct) and var != 0
        rows.append({"line": name, "kind": k, "budget": b, "actual": a, "variance": var, "variance_pct": p, "direction": "favourable" if fav else "adverse", "material": mat})
    if not rows:
        raise ValidationError("no rows with a line name, a budget and an actual")
    inc = [r for r in rows if r["kind"] == "income"]
    exp = [r for r in rows if r["kind"] == "expense"]
    tot = lambda rs, k: math.fsum(r[k] for r in rs)
    summary = {"income": {"budget": tot(inc, "budget"), "actual": tot(inc, "actual")}, "expense": {"budget": tot(exp, "budget"), "actual": tot(exp, "actual")}}
    for k in summary.values():
        k["variance"] = k["actual"] - k["budget"]
        k["variance_pct"] = pct(k["variance"], abs(k["budget"]))
    surplus_b = summary["income"]["budget"] - summary["expense"]["budget"]
    surplus_a = summary["income"]["actual"] - summary["expense"]["actual"]
    summary["surplus"] = {"budget": surplus_b, "actual": surplus_a, "variance": surplus_a - surplus_b}
    drivers = sorted(rows, key=lambda r: -abs(r["variance"] if r["direction"] == "adverse" else 0))[:5]
    adverse_total = math.fsum(r["variance"] if r["kind"] == "income" else -r["variance"] for r in rows if r["direction"] == "adverse")
    text = (f"Surplus is KES {surplus_a:,.0f} against a budget of KES {surplus_b:,.0f} ({surplus_a - surplus_b:+,.0f}). Income is {summary['income']['variance_pct']:+.1f}% against budget and spending {summary['expense']['variance_pct']:+.1f}%."
            if summary["income"]["variance_pct"] is not None and summary["expense"]["variance_pct"] is not None else f"Surplus is KES {surplus_a:,.0f} against a budget of KES {surplus_b:,.0f}.")
    if drivers and drivers[0]["direction"] == "adverse" and drivers[0]["variance"]:
        text += f" The largest adverse variance is {drivers[0]['line']} ({drivers[0]['variance']:+,.0f})."
    return {"period": period, "lines": sorted(rows, key=lambda r: -abs(r["variance"])), "summary": summary, "material_lines": [r["line"] for r in rows if r["material"]], "adverse_drivers": [{k: d[k] for k in ("line", "variance", "variance_pct")} for d in drivers if d["direction"] == "adverse"],
            "headline": text, "rule": f"a variance is 'material' when it is at least {material_pct:g}% of budget" + (f" and KES {material_abs:,.0f}" if material_abs else ""), "reading_guide": "favourable = more income or less spending than budget"}


def fee_ledger(fr: Frame, *, student: str, billed: str, paid: str, due_date: str | None = None, as_at: dt.date | None = None, group: str | None = None, last_payment: str | None = None) -> dict:
    si, bi, pi = fr.index(student), fr.index(billed), fr.index(paid)
    di = fr.index(due_date) if due_date else None
    gi = fr.index(group) if group else None
    li = fr.index(last_payment) if last_payment else None
    today = as_at or dt.date.today()
    buckets = {"current (not yet due)": 0.0, "1-30 days": 0.0, "31-60 days": 0.0, "61-90 days": 0.0, "over 90 days": 0.0, "no due date": 0.0}
    counts = {k: 0 for k in buckets}
    rows, by_group = [], defaultdict(lambda: [0.0, 0.0, 0])
    overpaid = 0.0
    for r in range(fr.nrows):
        stu = fr.cols[si][r]
        b, p = safe_float(fr.cols[bi][r]), safe_float(fr.cols[pi][r])
        if stu is None or b is None:
            continue
        p = p or 0.0
        bal = b - p
        g = fr.cols[gi][r] if gi is not None else None
        by_group[g][0] += b; by_group[g][1] += p; by_group[g][2] += bal > 0
        if bal < 0:
            overpaid += -bal
            continue
        if bal == 0:
            continue
        due = fr.cols[di][r] if di is not None else None
        if due is None:
            k = "no due date"
        else:
            d = due.date() if isinstance(due, dt.datetime) else due
            late = (today - d).days
            k = "current (not yet due)" if late <= 0 else "1-30 days" if late <= 30 else "31-60 days" if late <= 60 else "61-90 days" if late <= 90 else "over 90 days"
        buckets[k] += bal
        counts[k] += 1
        rows.append({"student": stu, "billed": b, "paid": p, "balance": bal, "bucket": k, "group": g, "pct_paid": 100 * p / b if b else None})
    tb = math.fsum(r["billed"] for r in rows) + math.fsum(safe_float(fr.cols[bi][i]) or 0 for i in range(fr.nrows) if (safe_float(fr.cols[pi][i]) or 0) >= (safe_float(fr.cols[bi][i]) or 0) and fr.cols[si][i] is not None)
    all_billed = math.fsum(safe_float(x) or 0 for x in fr.cols[bi])
    all_paid = math.fsum(safe_float(x) or 0 for x in fr.cols[pi])
    arrears = math.fsum(buckets.values())
    rows.sort(key=lambda r: -r["balance"])
    top_n = max(1, int(0.1 * len(rows))) if rows else 0
    conc = math.fsum(r["balance"] for r in rows[:top_n]) / arrears if arrears else 0
    out = {"billed": all_billed, "collected": all_paid, "collection_rate_pct": pct(all_paid, all_billed), "outstanding": arrears, "students_in_arrears": len(rows), "students": len({fr.cols[si][i] for i in range(fr.nrows) if fr.cols[si][i] is not None}),
           "overpayments": overpaid, "ageing": [{"bucket": k, "amount": v, "students": counts[k], "pct_of_arrears": pct(v, arrears)} for k, v in buckets.items() if v or counts[k]], "largest_balances": rows[:15],
           "top_10pct_share_of_arrears": conc, "as_at": today.isoformat()}
    if group:
        out["by_group"] = sorted([{"group": g, "billed": b, "collected": c, "rate_pct": pct(c, b), "students_in_arrears": n} for g, (b, c, n) in by_group.items()], key=lambda x: x["rate_pct"] if x["rate_pct"] is not None else 101)
    cr = out["collection_rate_pct"]
    out["reading"] = (f"KES {all_paid:,.0f} of KES {all_billed:,.0f} billed has been collected ({cr:.1f}%); KES {arrears:,.0f} is outstanding from {len(rows)} student(s)" if cr is not None else "no billing recorded") + \
                     (f". The 10% of students with the largest balances owe {100 * conc:.0f}% of all arrears - targeted follow-up on a few accounts recovers most of it." if conc > 0.4 else ".")
    if buckets["over 90 days"] > 0.3 * arrears > 0:
        out["warning"] = "more than 30% of arrears are over 90 days old; recovery chances fall sharply with age"
    return out


def cash_projection(flows: list[float], rate: float, *, labels: list[str] | None = None) -> dict:
    """flows[0] is the initial outlay (usually negative); periods are equal-length (years or months consistently)."""
    if len(flows) < 2:
        raise ValidationError("need at least two cash flows")
    if not any(f < 0 for f in flows) or not any(f > 0 for f in flows):
        raise ValidationError("cash flows need at least one outflow and one inflow")
    if rate <= -1:
        raise ValidationError("discount rate must be greater than -100%")
    npv = lambda r: math.fsum(f / (1 + r) ** i for i, f in enumerate(flows))
    irr = None
    lo, hi = -0.95, 1.0
    while npv(hi) > 0 and hi < 1e6:
        hi *= 2
    if npv(lo) * npv(hi) < 0:
        for _ in range(300):
            mid = (lo + hi) / 2
            if npv(lo) * npv(mid) <= 0:
                hi = mid
            else:
                lo = mid
        irr = (lo + hi) / 2
    cum, pay = 0.0, None
    dcum, dpay = 0.0, None
    for i, f in enumerate(flows):
        prev, dprev = cum, dcum
        cum += f
        dcum += f / (1 + rate) ** i
        if pay is None and cum >= 0 and i > 0:
            pay = i - 1 + (-prev / f if f else 0)
        if dpay is None and dcum >= 0 and i > 0:
            dpay = i - 1 + (-dprev / (f / (1 + rate) ** i) if f else 0)
    sens = [{"rate": r, "npv": npv(r)} for r in sorted({max(-0.9, rate + d) for d in (-0.1, -0.05, 0.0, 0.05, 0.1, 0.2)})]
    pi = (npv(rate) + -flows[0]) / -flows[0] if flows[0] < 0 else None
    n = npv(rate)
    return {"npv": n, "rate": rate, "irr": irr, "payback_periods": pay, "discounted_payback_periods": dpay, "profitability_index": pi, "total_inflows": math.fsum(f for f in flows if f > 0), "total_outflows": math.fsum(f for f in flows if f < 0),
            "cumulative": [math.fsum(flows[:i + 1]) for i in range(len(flows))], "sensitivity": sens, "multiple_irr_warning": sum(1 for a, b in zip(flows, flows[1:]) if a * b < 0) > 1,
            "decision_note": ("positive NPV at the chosen rate: the project returns more than its cost of capital" if n > 0 else "negative NPV: the project does not earn the required return") + (f"; IRR {100 * irr:.1f}% vs required {100 * rate:.1f}%" if irr is not None else ""),
            "caveat": "NPV assumes the cash flows and discount rate are right; test the sensitivity table. With several sign changes IRR may not be unique."}


def amortisation(principal: float, annual_rate: float, periods: int, *, per_year: int = 12, start: dt.date | None = None) -> dict:
    if principal <= 0 or periods < 1 or per_year < 1 or annual_rate < 0:
        raise ValidationError("principal, periods and payments per year must be positive and the rate not negative")
    if periods > 600:
        raise ValidationError("schedules are limited to 600 periods")
    i = annual_rate / per_year
    pmt = principal / periods if i == 0 else principal * i / (1 - (1 + i) ** -periods)
    bal, rows, tot_i = principal, [], 0.0
    for k in range(1, periods + 1):
        interest = bal * i
        princ = pmt - interest
        if k == periods:
            princ, pmt_k = bal, bal + interest
        else:
            pmt_k = pmt
        bal -= princ
        tot_i += interest
        row = {"period": k, "payment": pmt_k, "interest": interest, "principal": princ, "balance": max(0.0, bal)}
        if start:
            m = start.month - 1 + k * (12 // per_year if per_year <= 12 else 0)
            row["date"] = dt.date(start.year + m // 12, m % 12 + 1, min(start.day, 28)).isoformat()
        rows.append(row)
    total = pmt * periods
    return {"payment": pmt, "total_paid": math.fsum(r["payment"] for r in rows), "total_interest": tot_i, "interest_share_pct": 100 * tot_i / (principal + tot_i), "schedule": rows, "principal": principal, "annual_rate": annual_rate,
            "reading": f"borrowing KES {principal:,.0f} costs KES {tot_i:,.0f} in interest over {periods} payments of about KES {pmt:,.2f} - {100 * tot_i / principal:.0f}% on top of the amount borrowed"}


def break_even(fixed: float, price: float, variable: float, *, target_profit: float = 0.0, expected_units: float | None = None) -> dict:
    cm = price - variable
    if price <= 0 or variable < 0 or fixed < 0:
        raise ValidationError("price must be positive; fixed and variable costs not negative")
    if cm <= 0:
        raise ValidationError("price does not exceed variable cost per unit: there is no break-even point")
    units = fixed / cm
    out = {"contribution_per_unit": cm, "contribution_margin_pct": 100 * cm / price, "break_even_units": units, "break_even_units_rounded_up": math.ceil(units), "break_even_revenue": units * price,
           "units_for_target_profit": (fixed + target_profit) / cm if target_profit else None, "formula": "fixed costs / (price - variable cost per unit)"}
    if expected_units is not None:
        out["margin_of_safety_pct"] = 100 * (expected_units - units) / expected_units if expected_units else None
        out["expected_profit"] = expected_units * cm - fixed
        out["reading"] = f"at {expected_units:,.0f} units the margin of safety is {out['margin_of_safety_pct']:.0f}%: sales can fall that far before the loss line" if expected_units >= units else f"expected volume ({expected_units:,.0f}) is below break-even ({units:,.0f}): a loss of KES {-out['expected_profit']:,.0f}"
    return out
