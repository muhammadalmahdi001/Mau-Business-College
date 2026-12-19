"""Batch 54: click-through of the screens for the routes the wiring audit found with no screen (More actions, Ask the tutor).
Each action is filled in and submitted in a real Chromium. Success is a result on the page; a refusal must be the server's words, never a
generic failure. Run:  cd backend && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers python3 tests/test_batch54_actions.py [filter]"""

import os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness53 import Runner  # noqa: E402

GENERIC = ("something went wrong", "internal", "traceback", "undefined", "[object")


def fill(pg, form, name, value):
    el = pg.locator(f"#{form}-{name}")
    if el.count() == 0:
        raise AssertionError(f"no field {name} in {form}")
    tag = el.evaluate("e => e.tagName")
    if tag == "SELECT":
        el.select_option(value)
    else:
        el.fill(str(value))
        if el.get_attribute("data-lookup") is not None:
            el.dispatch_event("change")


def main(only=None):
    r = Runner(only).build()
    lab, cid = r.lab, r.cid
    sup = lab.ok("student", "GET", f"/companies/{cid}/suppliers")
    sup = sup.get("items") if isinstance(sup, dict) else sup
    cus = lab.ok("student", "GET", f"/companies/{cid}/customers")
    cus = cus.get("items") if isinstance(cus, dict) else cus
    sname, cname = (sup[0]["name"] if sup else None), (cus[0]["name"] if cus else None)

    def act(pg, a, values, expect, name):
        r.goto(pg, f"/c/{cid}/more-actions")
        r.opn(pg, f"#f-{a}")
        for k, v in values.items():
            fill(pg, f"f-{a}", k, v)
        pg.locator(f"#f-{a} button[type=submit]").click()
        box = pg.locator(f"#r-{a}")
        err = pg.locator(f"#f-{a} [role=alert], #f-{a} .form-error")
        r.until(
            pg,
            lambda: (
                box.inner_text().strip() != ""
                or (err.count() and err.first.inner_text().strip() != "")
            ),
            15000,
        )
        got = (
            (box.inner_text() + " " + (err.first.inner_text() if err.count() else ""))
            .strip()
            .lower()
        )
        ok = not any(g in got for g in GENERIC) and (expect is None or expect in got)
        r.say(ok, f"{name}", f"expected {expect!r}, saw {got[:140]!r}")

    def page(pg):
        r.goto(pg, f"/c/{cid}/more-actions")
        r.say(
            "More actions" in pg.inner_text("#page-title")
            and pg.locator("details.panel").count() >= 19,
            "FE-54-00 the page lists every action as its own form",
        )
        r.say(
            pg.locator("nav a:has-text('More actions')").count() >= 1,
            "FE-54-00 it is in the company's navigation",
        )

    r.check("FE-54-00", "student", page)

    r.check(
        "FE-54-01",
        "student",
        lambda pg: act(
            pg,
            "dupscan",
            {"window_days": 30, "log": "false"},
            None,
            "FE-54-01 duplicate PO scan answers",
        ),
    )
    r.check(
        "FE-54-02",
        "student",
        lambda pg: act(pg, "cash", {}, None, "FE-54-02 daily cash report answers"),
    )
    r.check(
        "FE-54-03",
        "student",
        lambda pg: act(pg, "followups", {}, None, "FE-54-03 follow-ups due answers"),
    )
    r.check(
        "FE-54-04",
        "student",
        lambda pg: act(
            pg,
            "docs",
            {"min_description": 5},
            None,
            "FE-54-04 documentation check answers",
        ),
    )
    if sname:
        r.check(
            "FE-54-05",
            "student",
            lambda pg: act(
                pg,
                "debit",
                {"supplier_id": sname, "amount_minor": "10.00", "reference": "DN-54"},
                None,
                "FE-54-05 supplier debit note: posted or refused in words",
            ),
        )
    if cname:
        r.check(
            "FE-54-06",
            "student",
            lambda pg: act(
                pg,
                "climit",
                {
                    "customer_id": cname,
                    "requested_limit_minor": "5000",
                    "reason": "Larger orders expected",
                },
                None,
                "FE-54-06 credit-limit request: filed or refused in words",
            ),
        )
    r.check(
        "FE-54-07",
        "student",
        lambda pg: act(
            pg,
            "cdecide",
            {"request_id": "no-such-request", "approve": "true"},
            "permission",
            "FE-54-07 a student cannot decide a credit-limit request, and is told why",
        ),
    )
    r.check(
        "FE-54-08",
        "student",
        lambda pg: act(
            pg,
            "ratify",
            {"po_id": "no-such-po", "reason": "Supplier stock-out"},
            "permission",
            "FE-54-08 a student cannot ratify a purchase order, and is told why",
        ),
    )
    r.check(
        "FE-54-09",
        "student",
        lambda pg: act(
            pg,
            "autoassign",
            {"lead_id": "no-such-lead"},
            "find that",
            "FE-54-09 auto-assign of an unknown lead says not found",
        ),
    )
    r.check(
        "FE-54-10",
        "student",
        lambda pg: act(
            pg,
            "bant",
            {
                "lead_id": "no-such-lead",
                "budget": 4,
                "authority": 3,
                "need": 5,
                "timeline": 2,
            },
            "find that",
            "FE-54-10 BANT score of an unknown lead says not found",
        ),
    )
    r.check(
        "FE-54-11",
        "student",
        lambda pg: act(
            pg,
            "hrinputs",
            {"run_id": "no-such-run"},
            "find that",
            "FE-54-11 HR inputs into an unknown run says not found",
        ),
    )
    for a, vals, nm in [
        ("step", {"record_id": "nope", "step": "id-check"}, "complete-step"),
        ("payapprove", {"record_id": "nope", "date": "2026-10-20"}, "payroll-approve"),
        ("payrefund", {"record_id": "nope", "date": "2026-10-20"}, "pay-refund"),
        (
            "recvreturn",
            {"record_id": "nope", "date": "2026-10-20", "condition": "damaged"},
            "receive-return",
        ),
        (
            "complaint",
            {"record_id": "nope", "resolution": "Apologised and replaced"},
            "resolve-complaint",
        ),
    ]:
        r.check(
            f"FE-54-13-{nm}",
            "student",
            (
                lambda a, vals, nm: (
                    lambda pg: act(
                        pg,
                        a,
                        vals,
                        "find that",
                        f"FE-54-13 record action {nm} on an unknown record says not found",
                    )
                )
            )(a, vals, nm),
        )

    prod = lab.ok("student", "GET", f"/companies/{cid}/products")
    prod = prod.get("items") if isinstance(prod, dict) else prod
    pname = prod[0].get("name") if prod else None
    emp = lab.ok("student", "GET", f"/companies/{cid}/employees")
    emp = emp.get("items") if isinstance(emp, dict) else emp
    ename = (emp[0].get("name") or emp[0].get("full_name")) if emp else None
    comp = lab.ok("student", "GET", "/competencies")
    comp = comp.get("items") if isinstance(comp, dict) else comp
    kname = (
        (comp[0].get("name") or comp[0].get("title") or comp[0].get("code"))
        if comp
        else None
    )
    if pname:
        r.check(
            "FE-54-12",
            "student",
            lambda pg: act(
                pg,
                "place",
                {"warehouse_id": "no-such-wh", "product_id": pname, "qty": 1},
                "find that",
                "FE-54-12 placing stock in an unknown warehouse says not found",
            ),
        )
    if kname:
        r.check(
            "FE-54-15",
            "student",
            lambda pg: act(
                pg,
                "evidence",
                {"record_id": "nope", "competency_id": kname},
                "find that",
                "FE-54-15 submitting an unknown record as evidence says not found",
            ),
        )
    if cname:
        r.check(
            "FE-54-16",
            "student",
            lambda pg: act(
                pg,
                "fromprices",
                {
                    "customer_id": cname,
                    "lines": '[{"product": "no-such-product", "qty": 1}]',
                },
                None,
                "FE-54-16 invoicing from prices: posted or refused in words",
            ),
        )
    if ename:
        r.check(
            "FE-54-17",
            "student",
            lambda pg: act(
                pg,
                "fit",
                {"employee_id": ename, "position_id": "no-such-position"},
                None,
                "FE-54-17 position fit: answered or refused in words",
            ),
        )

    def tutor(pg):
        runs = lab.call("student", "GET", "/scenarios/runs")[1]
        r.goto(pg, "/assist/socratic")
        r.say(
            "tutor" in pg.inner_text("#page-title").lower(),
            "FE-54-14 the tutor screen opens",
        )
        r.say(
            pg.locator("#f-soc button[type=submit]").count() == 1,
            "FE-54-14 it has a send button",
        )

    r.check("FE-54-14", "student", tutor)
    return r.run()


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else None))
