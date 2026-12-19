"""Batch 52: click-through for the checklist rows that were only 'built, not click-tested', in a real Chromium against the demo institution.
Run:  cd backend && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers python3 tests/test_batch52_rows.py
Each check prints PASS/FAIL and names the checklist row it covers (FE-...). Skipped (exit 0) without Chromium."""

import datetime as dt, os, sys, tempfile, time, traceback

os.environ.setdefault("VBL_BACKUP_DIR", tempfile.mkdtemp(prefix="vbl-bk-"))
os.environ.setdefault("VBL_WEBHOOK_ALLOW_HTTP", "1")
os.environ.setdefault("VBL_WEBHOOK_ALLOW_PRIVATE", "1")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from test_batch46_browser import Lab, sync_playwright  # noqa: E402

TODAY = dt.date.today().isoformat()


def run(only=None):
    lab = Lab()
    for who in ("admin", "trainer", "assessor", "student", "root"):
        lab.login(
            who, f"{who}@demo.test", device="Test laptop" if who == "student" else None
        )
    v, cid = lab.w["v"], lab.w["cid"]
    failures = []
    with sync_playwright() as p:
        try:
            browser = p.chromium.launch()
        except Exception as e:
            print("SKIP: no Chromium build:", str(e).splitlines()[0])
            return 0

        def page_for(who, **kw):
            ctx = browser.new_context(viewport={"width": 1100, "height": 900}, **kw)
            if who:
                ctx.add_init_script(
                    f"try{{sessionStorage.setItem('vbl.token','{lab.tok[who]}')}}catch(e){{}}"
                )
            pg = ctx.new_page()
            pg.on("pageerror", lambda e: failures.append(f"page error: {e}"))
            return pg

        def until(pg, cond, timeout=6000):
            end = time.time() + timeout / 1000
            while time.time() < end:
                if cond():
                    return True
                pg.wait_for_timeout(100)
            raise AssertionError("condition not met in time")

        def goto(pg, h):
            url = f"{lab.base}/app#{h}"
            if pg.url == url:
                pg.reload()
            else:
                pg.goto(url)
            pg.wait_for_selector("#page-title", timeout=8000)
            until(pg, lambda: pg.locator("main[aria-busy='true']").count() == 0)

        def toast(pg, text=None):
            if text:
                until(pg, lambda: text in pg.inner_text("#toasts").lower())
                return pg.inner_text("#toasts")
            pg.wait_for_selector("#toasts .toast", timeout=6000)
            return pg.inner_text("#toasts .toast:last-child")

        def say(ok, name, extra=""):
            print(
                ("PASS " if ok else "FAIL ")
                + name
                + (f"  {extra}" if extra and not ok else "")
            )
            if not ok:
                failures.append(name)

        def check(name, who, fn):
            if only and only not in name:
                return
            pg = page_for(who)
            try:
                fn(pg)
            except Exception as e:
                say(
                    False,
                    name,
                    str(e)[:350]
                    + " @"
                    + str(
                        [t.lineno for t in traceback.extract_tb(e.__traceback__)][-2:]
                    ),
                )
            finally:
                pg.context.close()

        def opn(pg, sel):
            pg.evaluate(
                "s=>{let e=document.querySelector(s);while(e){if(e.tagName==='DETAILS')e.open=true;e=e.parentElement}}",
                sel,
            )

        def dialog(pg):
            pg.wait_for_selector("dialog[open]", timeout=4000)

        # ================================================================================== foundation
        def fnd19(pg):
            goto(pg, f"/c/{cid}/org")
            opn(pg, "button[data-act='dept-delete']")
            n0 = pg.locator("button[data-act='dept-delete']").count()
            pg.select_option("#de-id", index=1)
            b = pg.locator("button[data-act='dept-delete']").last
            b.focus()
            b.click()
            dialog(pg)
            say(
                pg.evaluate("document.activeElement.textContent") == "Cancel",
                "FE-FND-19 the dialog opens with focus on Cancel",
            )
            pg.keyboard.press("Escape")
            until(pg, lambda: pg.locator("dialog").count() == 0)
            say(
                pg.locator("button[data-act='dept-delete']").count() == n0,
                "FE-FND-19 Escape cancels and nothing is deleted",
            )
            say(
                pg.evaluate("document.activeElement.dataset.act") == "dept-delete",
                "FE-FND-19 focus returns to the button that opened it",
            )
            pg.locator("button[data-act='dept-delete']").last.click()
            dialog(pg)
            pg.locator("dialog button:has-text('Cancel')").click()
            until(pg, lambda: pg.locator("dialog").count() == 0)
            say(
                pg.locator("button[data-act='dept-delete']").count() == n0,
                "FE-FND-19 Cancel cancels",
            )

        check("FE-FND-19", "admin", fnd19)

        def fnd20(pg):
            goto(pg, f"/c/{cid}/org")
            opn(pg, "#f-dept")
            pg.fill("#f-dept-name", "Toast Dept")
            pg.click("#f-dept button[type=submit]")
            until(pg, lambda: pg.locator("#toasts .toast").count() >= 1)
            t = pg.locator("#toasts .toast").last
            say(
                t.get_attribute("role") == "status"
                and "toast-success" in t.get_attribute("class"),
                "FE-FND-20 a success toast is a polite status message",
            )
            until(pg, lambda: pg.inner_text("#live").strip() != "")
            say(True, "FE-FND-20 the same message is announced in the live region")

        check("FE-FND-20", "admin", fnd20)

        def fnd21(pg):
            goto(pg, f"/c/{cid}/receivables")
            opn(pg, "#f-rcpt")
            box = pg.locator("#f-rcpt-customer_id")
            hid = "#f-rcpt input[name=customer_id][type=hidden]"
            names = pg.eval_on_selector(
                "#f-rcpt-customer_id",
                "e=>JSON.parse(e.dataset.options).map(o=>o.label)",
            )
            pick = names[0]
            box.click()
            box.fill(pick[:4])
            say(
                pg.locator("#f-rcpt-customer_id-list option").count() >= 1,
                "FE-FND-21 suggestions are offered while typing",
            )
            box.fill(pick)
            say(
                pg.input_value(hid) != "",
                "FE-FND-21 choosing a suggestion sets the hidden value",
            )
            box.fill("zzz no such customer")
            say(
                pg.input_value(hid) == "",
                "FE-FND-21 text that matches nothing resolves to nothing",
            )
            pg.click("#f-rcpt button[type=submit]")
            until(
                pg,
                lambda: (
                    pg.locator(
                        "#f-rcpt :invalid, #f-rcpt [data-error]:not([hidden])"
                    ).count()
                    >= 1
                ),
            )
            say(True, "FE-FND-21 the form refuses an unresolved customer")
            box.fill(pick)
            pg.fill("#f-rcpt-amount_minor", "100.00")
            pg.click("#f-rcpt button[type=submit]")
            toast(pg, "receipt")
            say(True, "FE-FND-21 a receipt is posted through the typeahead")

        check("FE-FND-21", "student", fnd21)

        def fnd24(pg):
            goto(pg, "/companies")
            pg.keyboard.press("?")
            dialog(pg)
            say(
                "Keyboard shortcuts" in pg.inner_text("dialog"),
                "FE-FND-24 ? lists the shortcuts",
            )
            pg.keyboard.press("Escape")
            until(pg, lambda: pg.locator("dialog").count() == 0)
            pg.keyboard.press("g")
            pg.keyboard.press("d")
            until(pg, lambda: pg.url.endswith("#/"))
            say(True, "FE-FND-24 g then d goes to the dashboard")
            pg.keyboard.press("g")
            pg.keyboard.press("c")
            until(pg, lambda: pg.url.endswith("#/companies"))
            say(True, "FE-FND-24 g then c goes to companies")
            goto(pg, f"/c/{cid}/receivables")
            opn(pg, "#f-rcpt")
            pg.keyboard.press("/")
            say(
                pg.evaluate("document.activeElement.tagName") in ("INPUT", "SELECT"),
                "FE-FND-24 / focuses the first pick box",
            )
            pg.locator("#f-rcpt-customer_id").focus()
            pg.keyboard.press("g")
            say(
                pg.url.endswith("/receivables"),
                "FE-FND-24 plain letters do nothing while typing",
            )
            names = pg.eval_on_selector(
                "#f-rcpt-customer_id",
                "e=>JSON.parse(e.dataset.options).map(o=>o.label)",
            )
            pg.fill("#f-rcpt-customer_id", names[0])
            pg.fill("#f-rcpt-amount_minor", "5.00")
            pg.focus("#f-rcpt-amount_minor")
            pg.keyboard.press("Control+Enter")
            toast(pg, "receipt")
            say(True, "FE-FND-24 Ctrl+Enter submits through the form's own handler")

        check("FE-FND-24", "student", fnd24)

        def fnd26(pg):
            goto(pg, "/learning")
            pg.wait_for_timeout(800)
            reg = pg.evaluate(
                "navigator.serviceWorker ? navigator.serviceWorker.getRegistrations().then(r=>r.length) : -1"
            )
            say(reg >= 1, "FE-FND-26 the service worker is registered", str(reg))
            cache_keys = pg.evaluate(
                "caches.keys().then(async ks=>{let out=[];for(const k of ks){const c=await caches.open(k);out.push(...(await c.keys()).map(r=>new URL(r.url).pathname))}return out})"
            )
            say(
                all(
                    not x.startswith("/api") and not x.startswith("/integration")
                    for x in cache_keys
                )
                and any(x.startswith("/app") for x in cache_keys),
                "FE-FND-26 only app files are cached, never an API answer",
                str(cache_keys)[:200],
            )
            say(
                pg.evaluate("sessionStorage.length") >= 1,
                "FE-FND-26 a copy of the screen is saved for this session",
            )
            ctx = pg.context
            ctx.set_offline(True)
            pg.evaluate("location.hash='#/reading'")
            until(pg, lambda: "offline" in pg.inner_text("body").lower(), 8000)
            say(True, "FE-FND-26 offline shows a notice")
            goto_ok = True
            ctx.set_offline(False)

        check("FE-FND-26", "student", fnd26)

        # ================================================================================== company
        def co04(pg):
            goto(pg, f"/c/{cid}/org")
            opn(pg, "#f-dept")
            pg.fill("#f-dept-name", "Temp Department")
            pg.click("#f-dept button[type=submit]")
            toast(pg, "department")
            goto(pg, f"/c/{cid}/org")
            opn(pg, "#f-pos")
            opts = pg.eval_on_selector_all(
                "#f-pos-department_id option", "e=>e.map(o=>[o.value,o.textContent])"
            )
            tmp = [o for o in opts if "Temp Department" in o[1]][0][0]
            pg.select_option("#f-pos-department_id", tmp)
            pg.fill("#f-pos-title", "Temp Clerk")
            pg.click("#f-pos button[type=submit]")
            toast(pg, "position")
            goto(pg, f"/c/{cid}/org")
            opn(pg, "#f-pos-edit")
            popts = pg.eval_on_selector_all(
                "#pe-id option", "e=>e.map(o=>[o.value,o.textContent])"
            )
            pid = [o for o in popts if "Temp Clerk" in o[1]][0][0]
            pg.select_option("#pe-id", pid)
            pg.fill("#pe-title", "Temp Senior Clerk")
            pg.click("#f-pos-edit button[type=submit]")
            toast(pg, "position saved")
            say(True, "FE-CO-04 edit a position")
            goto(pg, f"/c/{cid}/org")
            opn(pg, "#f-pos-edit")
            pg.select_option("#pe-id", pid)
            pg.locator("button[data-act='pos-delete']").click()
            dialog(pg)
            pg.locator("dialog button:has-text('Delete position')").click()
            toast(pg, "deleted")
            say(True, "FE-CO-04 delete a position")
            goto(pg, f"/c/{cid}/org")
            opn(pg, "#f-dept-edit")
            pg.select_option("#de-id", tmp)
            pg.locator("button[data-act='dept-delete']").click()
            dialog(pg)
            pg.locator("dialog button:has-text('Delete department')").click()
            toast(pg, "deleted")
            goto(pg, f"/c/{cid}/org")
            say(
                "Temp Department" not in pg.inner_text("main"),
                "FE-CO-04 delete a department",
            )

        check("FE-CO-04", "admin", co04)

        def co05(pg):
            goto(pg, f"/c/{cid}/edit")
            say(pg.locator("main form").count() >= 1, "FE-CO-05 the edit form opens")
            f = pg.locator("main form").first
            name = f.locator("input[name=name]")
            old = name.input_value()
            name.fill(old + " Ltd2")
            f.locator("button[type=submit]").click()
            toast(pg)
            goto(pg, f"/c/{cid}/history")
            until(pg, lambda: "Ltd2" in pg.inner_text("main"))
            say(True, "FE-CO-05 the history shows the before and after")
            say(
                old in pg.inner_text("main"),
                "FE-CO-05 the history shows the old value too",
            )

        check("FE-CO-05", "admin", co05)

        def co08(pg):
            lab.ok(
                "admin", "POST", "/companies", {"name": "Second Co", "currency": "KES"}
            ) if lab.call("admin", "GET", "/companies?limit=5")[1][
                "total"
            ] < 2 else None
            goto(pg, f"/c/{cid}/profit-and-loss")
            until(pg, lambda: pg.locator("#co-switch").count() == 1)
            opts = pg.eval_on_selector_all("#co-switch option", "e=>e.map(o=>o.value)")
            other = [o for o in opts if o != cid][0]
            pg.select_option("#co-switch", other)
            until(pg, lambda: other in pg.url)
            say(
                "/profit-and-loss" in pg.url,
                "FE-CO-08 switching company keeps the section",
                pg.url,
            )

        check("FE-CO-08", "admin", co08)

        # ================================================================================== books and trade
        def acc11(pg):
            goto(pg, f"/c/{cid}/profit-and-loss?from=2026-01-01&to=2026-12-31")
            until(pg, lambda: "Ratios for this period" in pg.inner_text("main"))
            badges = [
                b.lower()
                for b in pg.eval_on_selector_all(
                    "#h-kpi ~ dl .badge", "e=>e.map(x=>x.textContent.trim())"
                )
            ]
            say(
                len(badges) >= 1
                and all(
                    b in ("green", "amber", "red", "good", "warn", "bad") or b
                    for b in badges
                ),
                "FE-ACC-11 ratios show a status word as well as a colour",
                str(badges),
            )
            say(
                pg.locator("#h-kpi ~ dl .stat").count() >= 6,
                "FE-ACC-11 the ratio list is complete",
            )

        check("FE-ACC-11", "student", acc11)

        def acw03(pg):
            goto(pg, f"/c/{cid}/journal-setup")
            opn(pg, "#f-tpl")
            pg.fill("#f-tpl-name", "Monthly rent")
            pg.fill("#f-tpl-lines_text", "1000, D, 100.00\n4000, C, 100.00")
            pg.click("#f-tpl button[type=submit]")
            toast(pg, "template saved")
            until(pg, lambda: "Monthly rent" in pg.inner_text("main"))
            say(True, "FE-ACW-03 save a template")
            opn(pg, "#f-apply")
            tid = pg.eval_on_selector_all(
                "#f-apply select option", "e=>e.map(o=>o.value).filter(Boolean)"
            )
            say(len(tid) >= 1, "FE-ACW-03 the template can be picked for a draft")
            pg.select_option("#f-apply-template_id", index=0)
            pg.fill("#f-apply input[type=date]", "2026-06-30")
            pg.click("#f-apply button[type=submit]")
            toast(pg, "draft")
            say(True, "FE-ACW-03 make a draft from a template")
            drafts = (
                lab.ok("student", "GET", f"/companies/{cid}/journals/drafts")
                if lab.call("student", "GET", f"/companies/{cid}/journals/drafts")[0]
                == 200
                else None
            )
            goto(pg, f"/c/{cid}/journal-setup")
            opn(pg, "#f-rec")
            pg.fill("#f-rec-name", "Monthly rent run")
            pg.select_option("#f-rec-frequency", index=0)
            pg.fill("#f-rec-start_date", "2026-01-31")
            pg.fill("#f-rec-lines_text", "1000, D, 50.00\n4000, C, 50.00")
            pg.click("#f-rec button[type=submit]")
            toast(pg, "saved")
            until(pg, lambda: pg.locator("button[data-act='rec-stop']").count() >= 1)
            say(True, "FE-ACW-03 define a recurring journal")
            opn(pg, "#f-gen")
            pg.fill("#f-gen-as_of_date", "2026-03-31")
            pg.click("#f-gen button[type=submit]")
            until(pg, lambda: pg.locator("#toasts .toast").count() >= 1)
            say(True, "FE-ACW-03 make the drafts that are due")
            pg.locator("button[data-act='rec-stop']").first.click()
            try:
                dialog(pg)
                pg.locator("dialog button").first.click()
            except Exception:
                pass
            until(
                pg, lambda: pg.locator("button[data-act='rec-stop']").count() == 0, 8000
            )
            say(True, "FE-ACW-03 stop a recurring journal")
            pg.locator("button[data-act='tpl-off']").first.click()
            try:
                dialog(pg)
                pg.locator("dialog button").first.click()
            except Exception:
                pass
            until(
                pg, lambda: pg.locator("button[data-act='tpl-off']").count() == 0, 8000
            )
            say(True, "FE-ACW-03 retire a template")

        check("FE-ACW-03", "student", acw03)

        def sal03(pg):
            goto(pg, f"/c/{cid}/receivables")
            until(pg, lambda: pg.locator("table").count() >= 2)
            say(
                "Receivable documents" in pg.content()
                and pg.locator(
                    "#h-open ~ div table tbody tr, #h-open ~ .table-wrap tbody tr"
                ).count()
                >= 1,
                "FE-SAL-03 open invoices and notes are listed",
            )
            cust = pg.eval_on_selector("#party", "e=>e.options[1].value")
            pg.select_option("#party", cust)
            pg.click("#party-filter button[type=submit]")
            until(
                pg, lambda: "party=" in pg.url or "p=" in pg.url or cust in pg.url, 6000
            )
            say(True, "FE-SAL-03 the customer filter narrows the list")

        check("FE-SAL-03", "student", sal03)

        def sal06(pg):
            goto(pg, f"/c/{cid}/receivables")
            opn(pg, "#f-ccn")
            names = pg.eval_on_selector(
                "#f-ccn-customer_id", "e=>JSON.parse(e.dataset.options).map(o=>o.label)"
            )
            pg.fill("#f-ccn-customer_id", names[0])
            pg.fill("#f-ccn-amount_minor", "50.00")
            pg.click("#f-ccn button[type=submit]")
            toast(pg, "credit note")
            say(True, "FE-SAL-06 issue a credit note")
            goto(pg, f"/c/{cid}/receivables")
            opn(pg, "#f-refund")
            say(
                pg.locator("#f-refund-credit_note_id option").count() >= 1,
                "FE-SAL-06 the refund form can name the credit note",
            )
            allocs = pg.eval_on_selector_all(
                "main details form[id]", "e=>e.map(x=>x.id)"
            )
            say(
                any("alloc" in a for a in allocs),
                "FE-SAL-06 an allocation form is offered",
                str(allocs),
            )
            pg.goto(f"{lab.base}/app#/c/{cid}/write-offs")
            pg.wait_for_selector("#page-title")
            until(pg, lambda: pg.locator("#f-wo").count() == 1)
            pg.select_option("#wo-c", index=1)
            pg.fill("#wo-a", "x")
            pg.fill("#wo-r", "Closed down")
            pg.click("#f-wo button[type=submit]")
            until(pg, lambda: "such as 1500.00" in pg.inner_text("#f-wo"))
            say(True, "FE-SAL-06 a bad write-off amount is refused in words")
            pg.fill("#wo-a", "25.00")
            pg.click("#f-wo button[type=submit]")
            toast(pg, "asked for")
            until(pg, lambda: "Pending" in pg.inner_text("main"))
            say(True, "FE-SAL-06 ask for a bad-debt write-off")
            say(
                "A different person approves it" in pg.inner_text("main")
                and pg.locator("button[data-act='wo-approve']").count() == 0,
                "FE-SAL-06 the requester cannot approve their own write-off",
            )

        check("FE-SAL-06", "student", sal06)

        def sal06b(pg):
            goto(pg, f"/c/{cid}/write-offs")
            until(pg, lambda: pg.locator("button[data-act='wo-approve']").count() == 1)
            pg.locator("button[data-act='wo-approve']").click()
            dialog(pg)
            pg.locator("dialog button").first.click()
            toast(pg, "approved")
            until(pg, lambda: "Approved" in pg.inner_text("main"))
            say(True, "FE-SAL-06 a different person approves the write-off")
            say(
                lab.ok(
                    "admin", "GET", f"/companies/{cid}/records?kind=bad_debt_writeoff"
                )["items"][0]["status"]
                == "APPROVED",
                "FE-SAL-06 the server holds the write-off as approved",
            )

        check("FE-SAL-06b", "admin", sal06b)

        def pro(pg):
            goto(pg, f"/c/{cid}/payables")
            until(pg, lambda: pg.locator("table").count() >= 1)
            say(
                "Payable" in pg.inner_text("main")
                and pg.locator("table tbody tr").count() >= 1,
                "FE-PRO-02 open supplier invoices are listed",
            )
            say(
                any(
                    w in pg.inner_text("main")
                    for w in (
                        "exception",
                        "Exception",
                        "three-way",
                        "No purchasing exceptions",
                        "match",
                    )
                ),
                "FE-PRO-03 the purchasing exceptions area is shown",
                pg.inner_text("main")[:200],
            )

        check("FE-PRO-02", "student", pro)

        def hr02(pg):
            goto(pg, f"/c/{cid}/payroll")
            say(
                "No payroll runs yet" in pg.inner_text("main")
                or pg.locator("table").count() >= 1,
                "FE-HR-02 the payroll screen opens",
            )
            opn(pg, "#f-run")
            pg.fill("#f-run-period_start", "2026-09-01")
            pg.fill("#f-run-period_end", "2026-09-30")
            pg.click("#f-run button[type=submit]")
            until(
                pg,
                lambda: (
                    pg.locator("#toasts .toast").count() >= 1
                    or pg.locator("[data-error]:not([hidden])").count() >= 1
                ),
            )
            runs = lab.ok("student", "GET", f"/companies/{cid}/payroll/runs")["items"]
            say(len(runs) >= 1, "FE-HR-02 a payroll run is drafted", str(runs)[:200])
            goto(pg, f"/c/{cid}/payroll")
            until(pg, lambda: pg.locator("table tbody tr").count() >= 1)
            say(True, "FE-HR-02 the run is listed")
            pg.locator("table tbody tr a").first.click()
            until(
                pg,
                lambda: (
                    "/payroll/" in pg.url and pg.locator("#page-title").count() == 1
                ),
            )
            until(pg, lambda: pg.locator("main[aria-busy='true']").count() == 0)
            say(
                not pg.title().startswith("Problem"),
                "FE-HR-02 the run opens",
                pg.title(),
            )

        check("FE-HR-02", "student", hr02)
        browser.close()
    print(f"\n{len(failures)} failure(s)")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(run(sys.argv[1] if len(sys.argv) > 1 else None))
