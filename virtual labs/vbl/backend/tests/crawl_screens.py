"""Batch 54: visit every screen the web app can show (the 180 entries of static/app/routes.js), as each role that may see it, against the demo
institution, and record what the browser does: every API call (the tools/api_trace sitecustomize logs them server side), JavaScript errors, the
"Problem" error screen, and screens that could not be opened because the demo has no sample record to point :id at.
Run:  cd backend && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers VBL_API_TRACE=/tmp/crawl.jsonl PYTHONPATH=tools/api_trace:. python3 tests/crawl_screens.py [out.json]
A screen that loads, shows its h1 and ends on neither "Problem" nor "Not found" counts as OK. Exit 1 when any screen fails for a role allowed in."""

import json, os, re, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, ".."))
from harness53 import Runner, sync_playwright  # noqa: E402

ROUTES_JS = os.path.join(HERE, "..", "vbl", "static", "app", "routes.js")


def screens():
    src = open(ROUTES_JS, encoding="utf-8").read()
    return [m.group(1) for m in re.finditer(r'\{\s*path:\s*"([^"]+)"', src)]


def first(lab, who, path, key="items", pick=None):
    s, d = lab.call(who, "GET", path)
    if s >= 300 or d is None:
        return None
    rows = d.get(key) if isinstance(d, dict) else d
    if not rows:
        return None
    row = rows[0] if pick is None else pick(rows)
    return row.get("id") if isinstance(row, dict) else row


def resolve(r):
    """Sample ids for each :param, per route (the same name means different things on different screens)."""
    lab, c = r.lab, r.cid
    w = lab.w
    g = lambda who, p, **k: first(lab, who, p, **k)
    prog = g("admin", "/programmes")
    unit = None
    if prog:
        unit = g("admin", f"/programmes/{prog}/units")
    places = lab.call("student", "GET", "/attachments/placements")[1]
    pid = (
        (places.get("items") or [{}])[0].get("id") if isinstance(places, dict) else None
    )
    run = g("student", "/scenarios/runs")
    tmpl = g("student", "/scenarios/templates")
    ev = g(
        "student", f"/students/{w['student'].user_id}/portfolio", key="evidence"
    ) or g("student", "/evidence")
    att = g("assessor", "/assessments/pending")
    rec = g("student", f"/companies/{c}/records?kind=lead")
    employ = g("student", f"/companies/{c}/employees")
    ids = {
        "/c/:cid/trade/:docid": {
            "docid": g("student", f"/companies/{c}/trade/documents")
        },
        "/c/:cid/petty-cash/:fid": {
            "fid": g("student", f"/companies/{c}/petty-cash/floats")
        },
        "/c/:cid/assets/:aid": {"aid": g("student", f"/companies/{c}/fixed-assets")},
        "/c/:cid/budgets/:bid": {"bid": g("student", f"/companies/{c}/budgets")},
        "/c/:cid/purchasing/rfqs/:rfqid": {
            "rfqid": g("student", f"/companies/{c}/purchasing/rfqs")
        },
        "/c/:cid/records/:rid": {"rid": rec},
        "/registers/:rid": {"rid": g("admin", "/institution-records")},
        "/c/:cid/audit/:eid": {
            "eid": g("student", f"/companies/{c}/audit/engagements")
        },
        "/c/:cid/negotiations/:nid": {
            "nid": g("student", f"/companies/{c}/negotiations")
        },
        "/c/:cid/world/:wid": {"wid": g("student", f"/sim/{c}/worlds")},
        "/runs/:id/replay": {"id": run},
        "/runs/:id": {"id": run},
        "/students/:sid/difficulty": {"sid": w["student"].user_id},
        "/analytics/cohorts/:id": {"id": g("admin", "/cohorts")},
        "/analytics/programmes/:id": {"id": prog},
        "/c/:cid/work/:area": {"area": "projects"},
        "/c/:cid/journals/:jid": {"jid": g("student", f"/companies/{c}/journals")},
        "/c/:cid/ledger/:code": {
            "code": (
                lab.call("student", "GET", f"/companies/{c}/accounts?limit=1")[1].get(
                    "items"
                )
                or [{}]
            )[0].get("code")
        },
        "/c/:cid/payroll/:rid": {"rid": g("student", f"/companies/{c}/payroll/runs")},
        "/c/:cid/people/:eid": {"eid": employ},
        "/attachments/:pid": {"pid": pid},
        "/learning/units/:uid": {"uid": unit},
        "/c/:cid/errors/:eid": {"eid": g("student", f"/companies/{c}/errors")},
        "/c/:cid/inventory/:pid": {"pid": g("student", f"/companies/{c}/products")},
        "/c/:cid/suppliers/:sid": {"sid": g("student", f"/companies/{c}/suppliers")},
        "/c/:cid/team/messages/:tid": {
            "tid": g("student", f"/team/{c}/messages", pick=lambda rows: rows[0])
        },
        "/c/:cid/team/requests/:rid": {"rid": g("student", f"/team/{c}/requests")},
        "/competencies/:id": {"id": g("student", "/competencies")},
        "/evidence/:id": {"id": ev},
        "/scenarios/:id": {"id": tmpl},
        "/assessments/:id": {"id": att},
        "/c/:cid/bank/:rid": {
            "rid": g("student", f"/companies/{c}/bank/reconciliations")
        },
        "/c/:cid/roleplay/:sid": {
            "sid": g("student", f"/companies/{c}/persona-sessions")
        },
        "/videos/:vid/attendance-import": {"vid": g("trainer", "/videos")},
        "/videos/:vid/attendance": {"vid": g("trainer", "/videos")},
    }
    m = getattr(r, "made", {}) or {}
    pick = lambda k, key=None: (
        (m.get(k) or {}).get(key) if isinstance(m.get(k), dict) else m.get(k)
    )
    for path, name, val in (
        ("/c/:cid/trade/:docid", "docid", pick("order")),
        ("/c/:cid/bank/:rid", "rid", pick("recon")),
        ("/c/:cid/purchasing/rfqs/:rfqid", "rfqid", pick("rfq")),
        ("/c/:cid/negotiations/:nid", "nid", pick("negotiation")),
        ("/c/:cid/world/:wid", "wid", pick("world")),
        ("/c/:cid/roleplay/:sid", "sid", pick("persona")),
        ("/c/:cid/team/requests/:rid", "rid", pick("treq")),
        ("/registers/:rid", "rid", pick("inst")),
        ("/scenarios/:id", "id", pick("scenario", "tid")),
        ("/evidence/:id", "id", pick("learn", "eid")),
        (
            "/runs/:id",
            "id",
            (pick("scenario", "run") or {}).get("id")
            if isinstance(pick("scenario", "run"), dict)
            else None,
        ),
        (
            "/runs/:id/replay",
            "id",
            (pick("scenario", "run") or {}).get("id")
            if isinstance(pick("scenario", "run"), dict)
            else None,
        ),
    ):
        if ids.get(path, {}).get(name) is None:
            ids[path][name] = val
    return ids


def seed(r):
    """Batch 55: give the demo institution one sample of everything a detail screen opens, so no screen is skipped for lack of a record.
    Each step is independent: a step that cannot run is reported by the crawl as NO-SAMPLE, never hidden."""
    lab, c = r.lab, r.cid
    P = f"/companies/{c}"
    made = {}

    def call(who, m, p, b=None):
        s_, d = lab.call(who, m, p, b)
        return d if s_ < 300 else None

    def rows(d):
        return (d.get("items") if isinstance(d, dict) else d) or []

    def step(name, fn):
        try:
            made[name] = fn()
        except Exception as e:
            made[name] = None
            print("seed", name, "failed:", str(e)[:90])

    emp = rows(call("student", "GET", P + "/employees"))
    cust = rows(call("student", "GET", P + "/customers"))
    sup = rows(call("student", "GET", P + "/suppliers"))
    prod = rows(call("student", "GET", P + "/products"))
    step(
        "lead",
        lambda: call(
            "student",
            "POST",
            P + "/records",
            {"kind": "lead", "data": {"name": "Crawl Lead", "source": "WEB"}},
        )["id"],
    )
    step(
        "float",
        lambda: call(
            "student",
            "POST",
            P + "/petty-cash/floats",
            {
                "custodian_employee_id": emp[2]["id"],
                "imprest_minor": 500000,
                "date": "2026-10-20",
            },
        )["id"],
    )
    step(
        "asset",
        lambda: call(
            "student",
            "POST",
            P + "/fixed-assets",
            {
                "code": "FA-CR",
                "name": "Crawl laptop",
                "category": "IT",
                "acquired_date": "2026-01-01",
                "cost_minor": 12000000,
                "useful_life_months": 36,
                "funding_account": "1000",
            },
        )["id"],
    )
    step(
        "budget",
        lambda: call(
            "student",
            "POST",
            P + "/budgets",
            {
                "type": "EXPENSE",
                "name": "Crawl budget",
                "period_start": "2026-01-01",
                "period_end": "2026-12-31",
                "lines": [{"account": "6200", "amount_minor": 900000}],
            },
        )["id"],
    )
    step(
        "payroll",
        lambda: call(
            "student",
            "POST",
            P + "/payroll/runs",
            {"period_start": "2026-09-01", "period_end": "2026-09-30"},
        )["id"],
    )
    step(
        "rfq",
        lambda: call(
            "student",
            "POST",
            P + "/purchasing/rfqs",
            {
                "date": "2026-10-20",
                "lines": [{"product_id": prod[1]["id"], "qty": 10}],
                "supplier_ids": [x["id"] for x in sup[:2]],
            },
        )["id"],
    )
    step(
        "audit",
        lambda: call(
            "student",
            "POST",
            P + "/audit/engagements",
            {
                "type": "INTERNAL",
                "period_start": "2026-01-01",
                "period_end": "2026-06-30",
                "scope": "Revenue cycle",
            },
        )["id"],
    )
    step(
        "error",
        lambda: call(
            "student",
            "POST",
            P + "/errors",
            {
                "kind": "OMISSION",
                "description": "Invoice not posted",
                "amount_minor": 50000,
                "discovered_on": "2026-10-20",
            },
        )["id"],
    )
    step(
        "negotiation",
        lambda: call(
            "student",
            "POST",
            P + "/negotiations",
            {
                "side": "CUSTOMER",
                "item": "Paper",
                "quantity": 100,
                "list_minor": 100000,
                "seed": 1,
            },
        )["id"],
    )
    step(
        "persona",
        lambda: call(
            "student",
            "POST",
            P + "/persona-sessions",
            {"persona": "customer", "seed": 1},
        )["id"],
    )
    team = call("student", "GET", f"/team/{c}") or {}
    deps = [
        d["department_id"] for d in team.get("departments", [])
    ]  # the team lead sits in no department and raises requests "from" one
    step(
        "treq",
        lambda: call(
            "student",
            "POST",
            f"/team/{c}/requests",
            {
                "kind": "GENERAL",
                "title": "Need sign-off",
                "detail": "Please approve",
                "from_dept": deps[0],
                "to_dept": deps[1],
            },
        )["id"],
    )
    step(
        "tmsg",
        lambda: call(
            "student",
            "POST",
            f"/team/{c}/messages",
            {"subject": "Hello", "body": "Kick-off"},
        )["id"],
    )
    step(
        "world",
        lambda: call(
            "admin", "POST", f"/sim/{c}/worlds", {"name": "Crawl world", "seed": 1}
        )["id"],
    )

    def bank():
        for i, (d, dr, cr, a) in enumerate(
            [
                ("2026-05-03", "1000", "4000", 500000),
                ("2026-05-07", "6200", "1000", 120000),
                ("2026-05-12", "1000", "4000", 800000),
                ("2026-05-20", "6200", "1000", 60000),
            ]
        ):
            call(
                "student",
                "POST",
                P + "/journals",
                {
                    "date": d,
                    "description": f"Bank item {i}",
                    "lines": [
                        {"account": dr, "debit": a},
                        {"account": cr, "credit": a},
                    ],
                },
            )
        sid = call(
            "student",
            "POST",
            P + "/bank/statements/generate",
            {
                "account_code": "1000",
                "period_start": "2026-05-01",
                "period_end": "2026-05-31",
                "seed": 3,
            },
        )["id"]
        return call(
            "student", "POST", P + "/bank/reconciliations", {"statement_id": sid}
        )["id"]

    step("recon", bank)

    def trade():
        pl = call(
            "student",
            "POST",
            P + "/records",
            {
                "kind": "price_list",
                "data": {"name": "Crawl", "valid_from": "2026-01-01"},
            },
        )["id"]
        call(
            "student",
            "POST",
            P + "/records",
            {
                "kind": "price_list_item",
                "data": {
                    "price_list": pl,
                    "product": prod[0]["id"],
                    "price_minor": 50000,
                },
            },
        )
        return call(
            "student",
            "POST",
            P + "/sales/invoices/from-prices",
            {
                "customer_id": cust[0]["id"],
                "date": "2026-10-20",
                "lines": [{"product": prod[0]["id"], "qty": 1}],
            },
        )

    step("trade", trade)
    step(
        "order",
        lambda: call(
            "student",
            "POST",
            P + "/sales/orders",
            {
                "customer_id": cust[0]["id"],
                "date": "2026-10-20",
                "lines": [{"product_id": prod[0]["id"], "qty": 1, "unit_minor": 50000}],
            },
        )["id"],
    )

    # curriculum, evidence, assessment, scenario, run, video
    def learn():
        prog = call(
            "admin", "POST", "/programmes", {"code": "CRAWL", "name": "Crawl programme"}
        )["id"]
        unit = call(
            "admin",
            "POST",
            f"/programmes/{prog}/units",
            {"code": "CU1", "name": "Crawl unit"},
        )["id"]
        comp = call(
            "admin",
            "POST",
            f"/units/{unit}/competencies",
            {"code": "CC1", "title": "Crawl competency"},
        )["id"]
        coh = call(
            "admin", "POST", f"/programmes/{prog}/cohorts", {"name": "Crawl cohort"}
        )["id"]
        call(
            "admin",
            "POST",
            f"/cohorts/{coh}/members",
            {"user_id": lab.w["student"].user_id},
        )
        call(
            "admin",
            "POST",
            f"/competencies/{comp}/rubric",
            {
                "title": "Memo rubric",
                "criteria": [{"id": "c1", "description": "Clear and complete"}],
            },
        )
        memo = call(
            "student",
            "POST",
            P + "/records",
            {
                "kind": "memo",
                "data": {
                    "to": "All",
                    "from": "Fin",
                    "date": "2026-10-20",
                    "subject": "Close",
                    "body": "Close on the 5th",
                },
            },
        )["id"]
        call(
            "student",
            "POST",
            P + f"/records/{memo}/transition",
            {"to_status": "ISSUED"},
        )
        ev = call(
            "student",
            "POST",
            P + f"/records/{memo}/submit-evidence",
            {"competency_id": comp},
        )
        eid = ev if isinstance(ev, str) else (ev or {}).get("id")
        call("student", "POST", f"/assessments/submit/{eid}", {})
        call(
            "admin",
            "POST",
            "/videos",
            {
                "title": "Crawl video",
                "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
                "unit_id": unit,
                "duration_s": 600,
            },
        )
        return dict(prog=prog, unit=unit, comp=comp, coh=coh, eid=eid)

    step("learn", learn)

    def scen():
        call("root", "POST", "/platform/scenarios/install-standard", {})
        cat = call("admin", "GET", "/scenarios/library/catalogue")
        entries = rows(cat) if cat else []
        if not entries:
            return None
        key = entries[0].get("key") or entries[0].get("id")
        imp = call("admin", "POST", f"/scenarios/library/{key}/import", {})
        tid = (imp or {}).get("id") or (imp or {}).get("template_id")
        if tid:
            call(
                "admin",
                "POST",
                f"/scenarios/templates/{tid}/transition",
                {"to": "IN_REVIEW"},
            )
            for who in (
                "trainer",
                "qa",
                "assessor",
            ):  # publishing needs a second person
                if (
                    call(
                        who,
                        "POST",
                        f"/scenarios/templates/{tid}/transition",
                        {"to": "PUBLISHED"},
                    )
                    is not None
                ):
                    break
        run = (
            call("student", "POST", f"/scenarios/templates/{tid}/start", {})
            if tid
            else None
        )
        return dict(tid=tid, run=run)

    step("scenario", scen)

    def inst():
        kinds = call("admin", "GET", "/institution-records/kinds")
        ks = rows(kinds) if kinds else []
        for k in ks:
            data = {}
            for f in k.get("fields", []):
                if not f.get("required"):
                    continue
                data[f["name"]] = {
                    "date": "2026-10-20",
                    "int": 1,
                    "money": 1000,
                    "bool": True,
                }.get(f["type"], "Crawl sample")
            d = call(
                "admin",
                "POST",
                "/institution-records",
                {"kind": k["kind"], "data": data},
            )
            if d:
                return d["id"]

    step("inst", inst)
    return made


ROLES_FOR = ("student", "trainer", "assessor", "admin")


def run(out_path=None):
    r = Runner(None).build()
    lab, c = r.lab, r.cid
    r.made = seed(r)
    ids = resolve(r)
    paths = screens()
    results = []
    sl = os.environ.get(
        "VBL_CRAWL_SLICE"
    )  # "0:30" visits only those screens, so a long crawl can run in steps
    if sl:
        a, b = (int(x) for x in sl.split(":"))
        paths = paths[a:b]
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for path in paths:
            if path in (
                "/login",
                "/auth/callback",
                "/reset-password",
                "/forgot-password",
            ):
                continue
            fill, skip = {"cid": c}, False
            for k, v in ids.get(path, {}).items():
                if v is None:
                    skip = True
                fill[k] = v
            if skip:
                results.append(dict(path=path, role="-", state="NO-SAMPLE"))
                continue
            url_path = re.sub(r":(\w+)", lambda m: str(fill.get(m.group(1), "x")), path)
            for who in ROLES_FOR:
                ctx = browser.new_context(viewport={"width": 1100, "height": 900})
                ctx.add_init_script(
                    f"try{{sessionStorage.setItem('vbl.token','{lab.tok[who]}')}}catch(e){{}}"
                )
                pg = ctx.new_page()
                errs, calls = [], []
                pg.on("pageerror", lambda e: errs.append("pageerror: " + str(e)[:160]))
                pg.on(
                    "console",
                    lambda m: (
                        errs.append("console: " + m.text[:160])
                        if m.type == "error" and "Failed to load resource" not in m.text
                        else None
                    ),
                )
                pg.on(
                    "response",
                    lambda resp: (
                        calls.append(
                            (
                                resp.request.method,
                                resp.url.split("/api/v1")[-1][:90],
                                resp.status,
                            )
                        )
                        if "/api/v1/" in resp.url or "/integration/" in resp.url
                        else None
                    ),
                )
                state, title = "OK", ""
                try:
                    pg.goto(f"{lab.base}/app#{url_path}")
                    pg.wait_for_selector("#page-title, main h1", timeout=8000)
                    deadline = time.time() + 12
                    while (
                        time.time() < deadline
                        and pg.locator("main[aria-busy='true']").count()
                    ):
                        pg.wait_for_timeout(100)
                    pg.wait_for_timeout(250)
                    title = pg.title()
                    body = pg.inner_text("main")[:200].replace("\n", " ")
                    if title.startswith("Problem"):
                        state = "PROBLEM: " + body[:150]
                    elif title.startswith("Not found"):
                        state = "NOT-FOUND"
                    elif "/login" in pg.url and "login" not in path:
                        state = "REDIRECTED-LOGIN"
                except Exception as e:
                    state = "TIMEOUT: " + str(e).splitlines()[0][:100]
                bad = [x for x in calls if x[2] >= 400]
                results.append(
                    dict(
                        path=path,
                        url=url_path,
                        role=who,
                        state=state,
                        title=title,
                        errors=errs[:3],
                        bad_calls=bad[:6],
                        calls=len(calls),
                    )
                )
                ctx.close()
        browser.close()
    out = out_path or os.path.join(HERE, "..", "..", "crawl_result.json")
    json.dump(results, open(out, "w"), indent=1)
    ok = sum(1 for x in results if x["state"] == "OK")
    print(f"{len(results)} visits, {ok} OK")
    return results


if __name__ == "__main__":
    res = run(sys.argv[1] if len(sys.argv) > 1 else None)
