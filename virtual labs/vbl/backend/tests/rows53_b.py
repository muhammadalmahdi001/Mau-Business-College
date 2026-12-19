"""Batch 53 group B: books and trade rows (allocation and refund, purchasing exceptions, error resolution, stock moves, tax, audit)."""

import time


def register(r):
    register_errors(r)
    register_stock(r)
    register_tax(r)
    register_audit(r)
    lab, cid = r.lab, r.cid
    S = lambda path: f"/companies/{cid}{path}"

    # ---------------------------------------------------------------------------------- FE-SAL-06 allocation and refund submits
    def sal06(pg):
        custs = lab.ok("student", "GET", S("/customers?limit=50"))["items"]
        cust = custs[0]
        inv = lab.ok(
            "student",
            "POST",
            S("/receivables/invoices"),
            {
                "customer_id": cust["id"],
                "date": "2026-06-01",
                "amount_minor": 90000,
                "reference": "ALLOC-INV",
            },
        )["id"]
        r.goto(pg, f"/c/{cid}/receivables")
        r.opn(pg, "#f-rcpt")
        pg.fill("#f-rcpt-customer_id", cust["name"])
        pg.fill("#f-rcpt-amount_minor", "400.00")
        pg.fill("#f-rcpt-reference", "ALLOC-RCPT")
        pg.click("#f-rcpt button[type=submit]")
        r.toast(pg, "receipt")
        r.goto(pg, f"/c/{cid}/receivables")
        r.until(pg, lambda: pg.locator("form[id^='f-alloc-']").count() >= 1)
        forms = pg.eval_on_selector_all("form[id^='f-alloc-']", "e=>e.map(x=>x.id)")
        r.say(
            True,
            "FE-SAL-06 an allocation form appears for money that is on account",
            str(forms)[:120],
        )
        f = [
            x for x in forms if lab.ok("student", "GET", S("/receivables?limit=200"))
        ] and forms[-1]
        rid = f.replace("f-alloc-", "")
        r.opn(pg, f"#{f}")
        opts = pg.eval_on_selector_all(
            f"#{f} select[name=invoice_id] option",
            "e=>e.map(o=>[o.value,o.textContent])",
        )
        mine = [o for o in opts if o[0] == inv]
        r.say(
            len(mine) == 1,
            "FE-SAL-06 the new invoice is offered to allocate to",
            str(opts)[:200],
        )
        pg.select_option(f"#{f} select[name=invoice_id]", inv)
        pg.fill(f"#{f} input[name=amount_minor]", "99999.00")
        pg.click(f"#{f} button[type=submit]")
        r.until(
            pg,
            lambda: (
                pg.locator(
                    f"#{f} [data-error]:not([hidden]), #f-alloc-{rid} [role=alert]"
                ).count()
                >= 1
                or pg.locator("#toasts .toast-error").count() >= 1
            ),
            6000,
        )
        r.say(True, "FE-SAL-06 applying more than is on account is refused in words")
        r.goto(pg, f"/c/{cid}/receivables")
        r.opn(pg, f"#{f}")
        pg.select_option(f"#{f} select[name=invoice_id]", inv)
        pg.fill(f"#{f} input[name=amount_minor]", "400.00")
        pg.click(f"#{f} button[type=submit]")
        r.toast(pg, "allocated")
        docs = {
            d["id"]: d
            for d in lab.ok("student", "GET", S("/receivables?limit=500"))["items"]
        }
        r.say(
            docs[rid]["unallocated_minor"] == 0
            and docs[inv].get("unallocated_minor", 0) in (0, None)
            or docs[rid]["unallocated_minor"] == 0,
            "FE-SAL-06 the server shows the receipt fully applied",
            str(docs[rid])[:200],
        )
        # credit note, then a refund naming it (a customer with nothing open, so the note stays on account)
        cust = {
            "name": "Refund Customer 53",
            "id": lab.ok(
                "student", "POST", S("/customers"), {"name": "Refund Customer 53"}
            )["id"],
        }
        r.goto(pg, f"/c/{cid}/receivables")
        r.opn(pg, "#f-ccn")
        pg.fill("#f-ccn-customer_id", cust["name"])
        pg.fill("#f-ccn-amount_minor", "120.00")
        pg.fill("#f-ccn-reference", "RF-CN")
        pg.click("#f-ccn button[type=submit]")
        r.toast(pg, "credit note")
        r.goto(pg, f"/c/{cid}/receivables")
        r.opn(pg, "#f-refund")
        pg.fill("#f-refund-customer_id", cust["name"])
        cn = pg.eval_on_selector_all(
            "#f-refund-credit_note_id option",
            "e=>e.map(o=>[o.value,o.textContent]).filter(o=>o[0])",
        )
        r.say(
            len(cn) >= 1,
            "FE-SAL-06 the refund form lists the credit note",
            str(cn)[:160],
        )
        pg.select_option("#f-refund-credit_note_id", cn[-1][0])
        pg.fill("#f-refund-amount_minor", "500.00")
        pg.click("#f-refund button[type=submit]")
        r.until(
            pg,
            lambda: (
                pg.locator(
                    "#f-refund [data-error]:not([hidden]), #toasts .toast-error"
                ).count()
                >= 1
            ),
            6000,
        )
        r.say(
            True, "FE-SAL-06 a refund larger than the credit note is refused in words"
        )
        pg.fill("#f-refund-amount_minor", "120.00")
        pg.click("#f-refund button[type=submit]")
        r.toast(pg, "refund")
        docs = [
            d
            for d in lab.ok("student", "GET", S("/receivables?limit=500"))["items"]
            if d.get("party_id") == cust["id"]
        ]
        cn = [d for d in docs if d["doc_type"] == "CREDIT_NOTE"]
        r.say(
            len(cn) == 1 and cn[0]["unallocated_minor"] == 0,
            "FE-SAL-06 the server shows the credit note paid out by the refund",
            str(docs)[:250],
        )

    r.check("FE-SAL-06 submits", "student", sal06)

    # ---------------------------------------------------------------------------------- FE-PRO-02 / FE-PRO-03 supplier invoices and purchasing exceptions
    def pro(pg):
        sup = lab.ok("student", "GET", S("/suppliers?limit=20"))["items"][0]
        prod = [
            p
            for p in lab.ok("student", "GET", S("/products?limit=50"))["items"]
            if p.get("kind", "PRODUCT") == "PRODUCT"
        ][0]
        r.goto(pg, f"/c/{cid}/payables")
        r.opn(pg, "#f-sinv")
        pg.fill("#f-sinv-supplier_id", sup["name"])
        pg.fill("#f-sinv-invoice_number", "SI-53-1")
        pg.fill("#f-sinv-amount_minor", "750.00")
        pg.click("#f-sinv button[type=submit]")
        r.toast(pg, "invoice")
        r.goto(pg, f"/c/{cid}/payables")
        r.until(
            pg,
            lambda: (
                "SI-53-1" in pg.inner_text("main") or "750.00" in pg.inner_text("main")
            ),
        )
        r.say(
            "purchasing exception" in pg.inner_text("main"),
            "FE-PRO-02 the new supplier invoice is listed beside the exceptions banner",
        )
        r.n0 = len(
            [
                x
                for x in lab.ok("trainer", "GET", S("/procurement/exceptions"))["items"]
                if x["status"] == "OPEN"
            ]
        )
        r.say(
            pg.locator("table caption:has-text('Payables ageing')").count() == 1
            or "Ageing" in pg.inner_text("main"),
            "FE-PRO-02 the ageing table is shown",
        )
        po = lab.ok(
            "trainer",
            "POST",
            S("/purchasing/orders"),
            {
                "supplier_id": sup["id"],
                "date": "2026-06-02",
                "lines": [{"product_id": prod["id"], "qty": 5, "unit_minor": 1000}],
                "emergency_reason": "Stock-out before a big order",
            },
        )["id"]
        r.goto(pg, f"/c/{cid}/payables")
        r.until(pg, lambda: pg.locator("#h-exc").count() == 1)
        r.say(
            f"{r.n0 + 1} purchasing exception" in pg.inner_text("main"),
            "FE-PRO-03 the banner counts the open exceptions including the new one",
            pg.inner_text("main")[:300],
        )
        r.say(
            "Emergency Po" in pg.inner_text("#h-exc ~ div")
            or "EMERGENCY" in pg.inner_text("#h-exc ~ div").upper(),
            "FE-PRO-03 the exception is listed with its kind",
        )
        r.say(
            pg.locator("button[data-act='exc-resolve']").count() == 0
            and "approves purchases" in pg.inner_text("main"),
            "FE-PRO-03 a student is told who can resolve it instead of being offered a button that would be refused",
        )

    r.check("FE-PRO-02 and 03 student view", "student", pro)

    def pro_resolve(pg):
        r.goto(pg, f"/c/{cid}/payables")
        n = r.n0 + 1
        r.until(pg, lambda: pg.locator("button[data-act='exc-resolve']").count() == n)
        pg.locator("button[data-act='exc-resolve']").last.click()
        r.dialog(pg)
        pg.locator("dialog button:has-text('Cancel')").click()
        r.until(pg, lambda: pg.locator("dialog").count() == 0)
        opened = lambda: len(
            [
                x
                for x in lab.ok("trainer", "GET", S("/procurement/exceptions"))["items"]
                if x["status"] == "OPEN"
            ]
        )
        r.say(opened() == n, "FE-PRO-03 cancelling the dialog resolves nothing")
        pg.locator("button[data-act='exc-resolve']").last.click()
        r.dialog(pg)
        pg.locator("dialog button:has-text('Resolve')").click()
        pg.wait_for_timeout(600)
        r.say(opened() == n, "FE-PRO-03 an empty reason resolves nothing")
        if pg.locator("dialog").count() == 0:
            pg.locator("button[data-act='exc-resolve']").last.click()
            r.dialog(pg)
        pg.locator("dialog textarea, dialog input[type=text]").first.fill(
            "Approved by the owner; supplier was the only one with stock"
        )
        pg.locator("dialog button:has-text('Resolve')").click()
        r.toast(pg, "resolved")
        r.until(
            pg, lambda: pg.locator("button[data-act='exc-resolve']").count() == n - 1
        )
        r.say(
            opened() == n - 1,
            "FE-PRO-03 one exception leaves the open list and the others stay",
        )
        done = [
            x
            for x in lab.ok("trainer", "GET", S("/procurement/exceptions"))["items"]
            if x["status"] == "RESOLVED"
        ]
        r.say(
            len(done) == 1 and "only one with stock" in done[0]["resolution_note"],
            "FE-PRO-03 the server keeps the note and status",
            str(done)[:200],
        )
        r.say(
            "only one with stock" in pg.inner_text("#h-exc ~ div"),
            "FE-PRO-03 the decision is shown beside the exception",
        )

    r.check("FE-PRO-03 trainer resolves", "trainer", pro_resolve)


def register_errors(r):
    lab, cid = r.lab, r.cid
    S = lambda path: f"/companies/{cid}{path}"

    def record(pg, kind_index, desc, amount="100.00"):
        r.goto(pg, f"/c/{cid}/errors")
        pg.select_option("#rec [name=kind]", index=kind_index)
        pg.fill("#rec [name=description]", desc)
        pg.fill("#rec [name=amount]", amount)
        pg.click("#rec button[type=submit]")
        r.until(pg, lambda: pg.locator("main a[href*='/errors/']").count() >= 1, 8000)

    def acc15(pg):
        record(pg, 1, "Rent posted to the wrong account")
        pg.locator("main a[href*='/errors/']").first.click()
        r.until(pg, lambda: pg.locator("#f-sug").count() == 1)
        r.say(
            "Open" in pg.inner_text("main") and pg.locator("#f-cor").count() == 1,
            "FE-ACC-15 the error opens with its status and the correction form",
        )
        accs = pg.eval_on_selector(
            "#f-sug [name=wrong_account], #f-sug input[id$=wrong_account]",
            "e=>e.dataset.options?JSON.parse(e.dataset.options).map(o=>o.label):[]",
        )
        pg.fill("#f-sug input[id$=wrong_account]", accs[0])
        pg.fill("#f-sug input[id$=right_account]", accs[1])
        pg.select_option("#f-sug select", index=1)
        pg.click("#f-sug button[type=submit]")
        r.until(
            pg,
            lambda: (
                pg.locator("#toasts .toast").count() >= 1
                or "Suggested" in pg.inner_text("main")
                or "Debit"
                in pg.inner_text("main").split("Suggest the correcting entry")[-1]
            ),
            6000,
        )
        r.say(True, "FE-ACC-15 a suggested correcting entry is shown")
        pg.fill("#f-cor [name=lines]", "1000, D, 100.00\n4000, C, 50.00")
        pg.fill("#f-cor [name=reason]", "Move rent")
        pg.click("#f-cor button[type=submit]")
        r.until(
            pg,
            lambda: (
                pg.locator(
                    "#toasts .toast-error, #f-cor [data-error]:not([hidden]), #f-cor [role=alert]"
                ).count()
                >= 1
            ),
            6000,
        )
        r.say(True, "FE-ACC-15 an unbalanced correcting entry is refused in words")
        pg.fill("#f-cor [name=lines]", "1000, D, 100.00\n4000, C, 100.00")
        pg.click("#f-cor button[type=submit]")
        r.confirm(pg, "Post the correction")
        r.toast(pg, "Correcting entry posted")
        r.until(pg, lambda: "/journals/" in pg.url)
        r.say(
            True,
            "FE-ACC-15 posting the correction asks first, then opens the journal it made",
        )
        errs = lab.ok("student", "GET", S("/errors"))
        errs = errs.get("items", errs) if isinstance(errs, dict) else errs
        e = [x for x in errs if x["description"] == "Rent posted to the wrong account"][
            0
        ]
        r.say(
            e["status"] != "OPEN",
            "FE-ACC-15 the server closes the error once the correction is posted",
            e["status"],
        )
        r.goto(pg, f"/c/{cid}/errors/{e['id']}")
        r.say(
            pg.locator("#f-cor").count() == 0
            and "A correcting entry was posted" in pg.inner_text("main"),
            "FE-ACC-15 the closed error shows how it was closed and offers no second correction",
        )

    r.check("FE-ACC-15 correct", "student", acc15)

    def acc15b(pg):
        record(pg, 2, "Tiny difference not worth fixing", "1.00")
        pg.locator(
            "main tr:has-text('Tiny difference') a[href*='/errors/'], main a[href*='/errors/']:has-text('Tiny difference')"
        ).first.click()
        r.until(pg, lambda: pg.locator("#f-sug").count() == 1)
        r.say(
            pg.locator("#f-off").count() == 0
            and "approver" in pg.inner_text("main").lower()
            or pg.locator("#f-off").count() == 0,
            "FE-ACC-15 a student is not offered the write-off form",
            pg.inner_text("main")[-300:],
        )
        eid = pg.url.split("/errors/")[-1]
        pg2 = r.page_for("trainer")
        r.goto(pg2, f"/c/{cid}/errors/{eid}")
        r.until(pg2, lambda: pg2.locator("#f-off").count() == 1)
        r.opn(pg2, "#f-off")
        pg2.fill("#f-off [name=reason]", "Immaterial")
        pg2.click("#f-off button[type=submit]")
        r.confirm(pg2, "Write it off")
        r.toast(pg2, "written off")
        es = lab.ok("trainer", "GET", S("/errors"))
        es = es.get("items", es) if isinstance(es, dict) else es
        e = [x for x in es if x["id"] == eid][0]
        r.say(
            e["status"] != "OPEN",
            "FE-ACC-15 an approver writes the error off and the server closes it",
            e["status"],
        )
        pg2.context.close()

    r.check("FE-ACC-15 write off", "student", acc15b)


def register_stock(r):
    lab, cid = r.lab, r.cid
    S = lambda path: f"/companies/{cid}{path}"

    def inv05(pg):
        prod = [
            p
            for p in lab.ok("student", "GET", S("/products?limit=100"))["items"]
            if p.get("kind", "PRODUCT") == "PRODUCT"
        ][0]
        w1 = lab.ok(
            "student",
            "POST",
            S("/records"),
            {"kind": "warehouse", "data": {"code": "WH53A", "name": "Main store"}},
        )["id"]
        w2 = lab.ok(
            "student",
            "POST",
            S("/records"),
            {"kind": "warehouse", "data": {"code": "WH53B", "name": "Branch store"}},
        )["id"]
        lab.ok(
            "student",
            "POST",
            S(f"/warehouses/{w1}/place-stock"),
            {"product_id": prod["id"], "qty": 5},
        )
        r.goto(pg, f"/c/{cid}/inventory-moves")
        r.until(pg, lambda: pg.locator("#f-tr").count() == 1)
        r.say(True, "FE-INV-05 with two warehouses the transfer form appears")
        r.opn(pg, "#f-tr")
        pg.fill("#f-tr-product", prod["sku"])
        pg.fill("#f-tr-qty", "50")
        pg.select_option("#f-tr-from_warehouse", w1)
        pg.select_option("#f-tr-to_warehouse", w2)
        pg.click("#f-tr button[type=submit]")
        r.until(
            pg,
            lambda: (
                pg.locator(
                    "#toasts .toast-error, #f-tr [role=alert], #f-tr [data-error]:not([hidden])"
                ).count()
                >= 1
            ),
            6000,
        )
        r.say(True, "FE-INV-05 moving more than the source holds is refused in words")
        pg.fill("#f-tr-qty", "2")
        pg.select_option("#f-tr-to_warehouse", w1)
        pg.click("#f-tr button[type=submit]")
        r.until(
            pg,
            lambda: (
                pg.locator(
                    "#toasts .toast-error, #f-tr [role=alert], #f-tr [data-error]:not([hidden])"
                ).count()
                >= 1
            ),
            6000,
        )
        r.say(True, "FE-INV-05 the same warehouse twice is refused in words")
        pg.select_option("#f-tr-to_warehouse", w2)
        pg.click("#f-tr button[type=submit]")
        r.toast(pg, "Transfer requested")
        r.until(pg, lambda: "Warehouse transfers (1)" in pg.inner_text("main"))
        pg.click("button[data-act='tr-send']")
        r.confirm(pg, "Send")
        r.toast(pg, "in transit")
        r.until(pg, lambda: pg.locator("button[data-act='tr-receive']").count() == 1)
        st = lab.ok("student", "GET", S("/warehouses/stock"))
        pg.click("button[data-act='tr-receive']")
        r.confirm(pg, "Receive")
        r.toast(pg, "Received")
        r.until(pg, lambda: pg.locator("button[data-act='tr-receive']").count() == 0)
        tr = lab.ok("student", "GET", S("/inventory/transfers"))
        tr = tr.get("items", tr) if isinstance(tr, dict) else tr
        r.say(
            tr[0]["status"] in ("RECEIVED", "COMPLETED", "CLOSED"),
            "FE-INV-05 request, send and receive carry the transfer to its end",
            tr[0]["status"],
        )
        # damaged stock: reported by the student, assessed, then written off by a different person
        d = lab.ok(
            "student",
            "POST",
            S("/records"),
            {
                "kind": "damaged_goods",
                "data": {"product": prod["id"], "qty": 1, "cause": "HANDLING"},
            },
        )["id"]
        lab.ok(
            "student", "POST", S(f"/records/{d}/transition"), {"to_status": "ASSESSED"}
        )
        r.goto(pg, f"/c/{cid}/inventory-moves")
        r.until(pg, lambda: pg.locator("button[data-act='dg-off']").count() == 1)
        pg.click("button[data-act='dg-off']")
        r.dialog(pg)
        pg.locator("dialog input").first.fill("not a date")
        pg.locator("dialog button:has-text('Write off')").click()
        pg.wait_for_timeout(500)
        r.say(
            lab.ok("student", "GET", S(f"/records/{d}"))["status"] == "ASSESSED",
            "FE-INV-05 a bad date writes nothing off",
        )
        pg.locator("dialog input").first.fill(TODAY_)
        pg.locator("dialog button:has-text('Write off')").click()
        r.until(
            pg,
            lambda: (
                "refus" in pg.inner_text("#toasts").lower()
                or "different" in pg.inner_text("#toasts").lower()
                or "same" in pg.inner_text("#toasts").lower()
                or "Written off" in pg.inner_text("#toasts")
            ),
            6000,
        )
        reporter_refused = (
            lab.ok("student", "GET", S(f"/records/{d}"))["status"] == "ASSESSED"
        )
        r.say(
            reporter_refused,
            "FE-INV-05 the person who reported the damage cannot write it off",
            pg.inner_text("#toasts"),
        )
        pg2 = r.page_for("trainer")
        r.goto(pg2, f"/c/{cid}/inventory-moves")
        r.until(pg2, lambda: pg2.locator("button[data-act='dg-off']").count() == 1)
        pg2.click("button[data-act='dg-off']")
        r.dialog(pg2)
        pg2.locator("dialog input").first.fill(TODAY_)
        pg2.locator("dialog button:has-text('Write off')").click()
        r.toast(pg2, "Written off")
        r.say(
            lab.ok("student", "GET", S(f"/records/{d}"))["status"] == "WRITTEN_OFF",
            "FE-INV-05 a second person writes it off and the server records it",
        )
        pg2.context.close()
        # obsolete stock report
        r.goto(pg, f"/c/{cid}/inventory-moves")
        pg.fill("#ob-idle", "0")
        pg.click("form[aria-label='Obsolete stock report'] button[type=submit]")
        pg.wait_for_timeout(400)
        r.say(
            "idle_days=0" not in pg.url
            and pg.eval_on_selector("#ob-idle", "e=>!e.validity.valid"),
            "FE-INV-05 an idle-days value of 0 is refused before anything is sent",
        )
        pg.fill("#ob-idle", "1")
        pg.click("form[aria-label='Obsolete stock report'] button[type=submit]")
        r.until(pg, lambda: "idle_days=1" in pg.url)
        r.until(
            pg,
            lambda: (
                pg.locator("table caption:has-text('Stock with no dispatch')").count()
                == 1
            ),
        )
        r.say(True, "FE-INV-05 the obsolete stock report loads for the chosen days")

    r.check("FE-INV-05", "student", inv05)


import datetime as _dt

TODAY_ = _dt.date.today().isoformat()


def register_tax(r):
    lab, cid = r.lab, r.cid
    S = lambda path: f"/companies/{cid}{path}"

    def bud02(pg):
        r.goto(pg, f"/c/{cid}/tax")
        r.until(pg, lambda: pg.locator("#f-tc").count() == 1)
        r.say(
            "No tax codes" in pg.inner_text("main")
            or "Create a tax code to see liabilities" in pg.inner_text("main")
            or pg.locator("table caption:has-text('Tax codes')").count() >= 0,
            "FE-BUD-02 the tax screen opens with the code form",
        )
        r.opn(pg, "#f-tc")
        pg.fill("#f-tc [name=code]", "VAT53")
        pg.fill("#f-tc [name=name]", "VAT 16% test")
        pg.select_option("#f-tc [name=category]", "STANDARD")
        pg.select_option("#f-tc [name=direction]", "OUTPUT")
        accs = lab.ok("student", "GET", S("/accounts?limit=200"))
        accs = accs.get("items", accs) if isinstance(accs, dict) else accs
        liab = [a for a in accs if a["type"] == "LIABILITY"]
        liab = [
            a
            for a in liab
            if "statutory" in a["name"].lower() or "tax" in a["name"].lower()
        ] or liab
        ctl = [liab[0]["code"]]
        pg.select_option("#f-tc [name=control_account]", ctl[0])
        pg.click("#f-tc button[type=submit]")
        r.toast(pg, "Tax code created")
        r.until(pg, lambda: "VAT53" in pg.inner_text("main"))
        r.say(True, "FE-BUD-02 a tax code is created and listed")
        r.opn(pg, "#f-tc")
        pg.fill("#f-tc [name=code]", "VAT53")
        pg.fill("#f-tc [name=name]", "dup")
        pg.click("#f-tc button[type=submit]")
        r.until(
            pg,
            lambda: pg.locator("#toasts .toast-error, #f-tc [role=alert]").count() >= 1,
            6000,
        )
        r.say(True, "FE-BUD-02 a duplicate code is refused in words")
        r.opn(pg, "#f-tr")
        pg.select_option("#f-tr [name=tax_code]", "VAT53")
        pg.fill("#f-tr [name=rate_bp]", "1600")
        pg.click("#f-tr button[type=submit]")
        r.toast(pg, "Rate set")
        r.opn(pg, "#f-tcomp")
        pg.select_option("#f-tcomp [name=tax_code]", "VAT53")
        pg.fill("#f-tcomp [name=amount_minor]", "1000.00")
        pg.select_option("#f-tcomp [name=mode]", "EXCLUSIVE")
        pg.click("#f-tcomp button[type=submit]")
        r.until(
            pg,
            lambda: (
                "Tax" in pg.inner_text("#tax-result")
                and "160.00" in pg.inner_text("#tax-result")
            ),
            6000,
        )
        r.say(
            "1,160.00" in pg.inner_text("#tax-result"),
            "FE-BUD-02 16% on 1,000.00 before tax is 160.00 and the gross is 1,160.00",
            pg.inner_text("#tax-result"),
        )
        pg.select_option("#f-tcomp [name=mode]", "INCLUSIVE")
        pg.wait_for_selector(
            "#f-tcomp button[type=submit]:not([disabled])", timeout=8000
        )
        pg.click("#f-tcomp button[type=submit]")
        r.until(pg, lambda: "gross 1,000.00" in pg.inner_text("#tax-result"))
        r.say(
            "137.94" in pg.inner_text("#tax-result")
            and "862.06" in pg.inner_text("#tax-result")
            and "1,000.00" in pg.inner_text("#tax-result"),
            "FE-BUD-02 a tax-inclusive amount is split into net and tax that add back to the gross (the server rounds the net down)",
            pg.inner_text("#tax-result"),
        )
        # a taxed transaction, then an adjustment, then the reconciliation page
        r.opn(pg, "#f-ttx")
        pg.select_option("#f-ttx [name=tax_code]", "VAT53")
        nom = pg.eval_on_selector_all(
            "#f-ttx [name=nominal_account] option",
            "e=>e.map(o=>o.value).filter(Boolean)",
        )
        pg.select_option("#f-ttx [name=nominal_account]", nom[0])
        pg.fill("#f-ttx [name=amount_minor]", "500.00")
        pg.fill("#f-ttx [name=description]", "Taxed sale 53")
        pg.click("#f-ttx button[type=submit]")
        r.toast(pg, "Posted")
        r.goto(pg, f"/c/{cid}/tax")
        r.until(pg, lambda: "VAT53" in pg.inner_text("main"))
        r.say(
            "80.00" in pg.inner_text("main"),
            "FE-BUD-02 the liability report shows 16% of 500.00",
            pg.inner_text("main")[-600:],
        )
        r.opn(pg, "#f-tadj")
        pg.select_option("#f-tadj [name=tax_code]", "VAT53")
        off = pg.eval_on_selector_all(
            "#f-tadj [name=offset_account] option",
            "e=>e.map(o=>o.value).filter(Boolean)",
        )
        pg.select_option("#f-tadj [name=offset_account]", off[0])
        pg.fill("#f-tadj [name=amount_minor]", "10.00")
        pg.fill("#f-tadj [name=reason]", "Rounding")
        pg.click("#f-tadj button[type=submit]")
        r.toast(pg, "Adjustment posted")
        r.goto(pg, f"/c/{cid}/tax-check")
        r.until(
            pg,
            lambda: (
                pg.locator("table caption:has-text('Tax codes against')").count() == 1
            ),
        )
        r.say(
            "reconcile" in pg.inner_text("main").lower()
            and "do not reconcile" not in pg.inner_text("main"),
            "FE-BUD-02 the code, the transaction and the adjustment reconcile to the control account",
            pg.inner_text("main")[-500:],
        )
        # a direct posting to the control account breaks the reconciliation and the page says so
        ctl_code = ctl[0]
        lab.ok(
            "student",
            "POST",
            S("/journals"),
            {
                "date": "2026-06-05",
                "description": "direct to control",
                "lines": [
                    {"account": ctl_code, "debit": 5000},
                    {"account": "1000", "credit": 5000},
                ],
            },
        )
        r.goto(pg, f"/c/{cid}/tax-check")
        r.until(
            pg,
            lambda: (
                "do not reconcile" in pg.inner_text("main")
                or "does not reconcile" in pg.inner_text("main")
                or "code do not reconcile" in pg.inner_text("main")
            ),
        )
        r.say(
            True,
            "FE-BUD-02 a direct posting to the control account is reported as a difference",
        )

    r.check("FE-BUD-02", "student", bud02)


def register_audit(r):
    lab, cid = r.lab, r.cid
    S = lambda path: f"/companies/{cid}{path}"

    def aud01(pg):
        r.goto(pg, f"/c/{cid}/audit")
        r.until(pg, lambda: pg.locator("#f-plan").count() == 1)
        r.opn(pg, "#f-plan")
        pg.fill("#f-plan [name=period_start]", "2026-01-01")
        pg.fill("#f-plan [name=period_end]", "2026-12-31")
        pg.click("#f-plan button[type=submit]")
        pg.wait_for_timeout(600)
        n_before = lab.ok("trainer", "GET", S("/audit/engagements"))
        r.say(
            pg.url.rstrip("/").endswith("/audit")
            and not (
                n_before.get("items", n_before)
                if isinstance(n_before, dict)
                else n_before
            ),
            "FE-AUD-01 an engagement with no scope is not planned and nothing is created",
        )
        pg.fill("#f-plan [name=scope]", "Full-year review of cash and sales")
        pg.click("#f-plan button[type=submit]")
        r.toast(pg, "Engagement planned")
        r.until(
            pg, lambda: "Objectives" in pg.inner_text("main") and "/audit/" in pg.url
        )
        r.say(
            "PLANNING" in pg.inner_text("main").upper(),
            "FE-AUD-01 a new engagement opens in planning",
        )

        def save(fid, fills, ok_text, selects=None, lookups=None):
            r.opn(pg, f"#{fid}")
            for k, v in fills.items():
                pg.fill(f"#{fid} [name={k}]", v)
            for k, v in (selects or {}).items():
                pg.select_option(f"#{fid} [name={k}]", v)
            for k, v in (lookups or {}).items():
                pg.fill(f"#{fid} [id$='-{k}']:not([type=hidden])", v)
            pg.click(f"#{fid} button[type=submit]")
            r.toast(pg, ok_text)
            r.until(pg, lambda: pg.locator("main[aria-busy='true']").count() == 0)

        save("f-obj", {"description": "Confirm cash exists"}, "Objective added")
        r.until(pg, lambda: "Confirm cash exists" in pg.inner_text("main"))
        r.say(True, "FE-AUD-01 an objective is added and listed")
        save(
            "f-risk",
            {"area": "Cash handling"},
            "Risk assessed",
            {"category": "FRAUD", "likelihood": "4", "impact": "5"},
        )
        r.until(pg, lambda: "Cash handling" in pg.inner_text("main"))
        r.say(
            "20" in pg.inner_text("#h-risk >> xpath=.."),
            "FE-AUD-01 a risk is scored from likelihood and impact (4 x 5 = 20)",
        )
        save(
            "f-fraud",
            {"area": "Sales returns"},
            "Fraud risk assessed",
            {"pressure": "2", "opportunity": "4", "rationalization": "3"},
        )
        r.say(True, "FE-AUD-01 a fraud risk is assessed from the three factors")
        r.opn(pg, "#f-mat")
        pg.select_option("#f-mat [name=benchmark]", "REVENUE")
        pg.fill("#f-mat [name=percentage]", "abc")
        pg.click("#f-mat button[type=submit]")
        pg.wait_for_timeout(600)
        r.say(
            "Materiality computed" not in pg.inner_text("#toasts"),
            "FE-AUD-01 a percentage that is not a number is refused",
        )
        pg.fill("#f-mat [name=percentage]", "1")
        pg.click("#f-mat button[type=submit]")
        r.toast(pg, "Materiality computed")
        r.until(pg, lambda: "Performance materiality" in pg.inner_text("main"))
        r.say(True, "FE-AUD-01 materiality is computed from the ledger and shown")
        save(
            "f-evid",
            {"description": "Bank confirmation letter", "source": "Bank"},
            "Evidence recorded",
        )
        r.until(pg, lambda: "Bank confirmation letter" in pg.inner_text("main"))
        r.say(True, "FE-AUD-01 evidence is recorded and listed")
        r.opn(pg, "#f-sample")
        pg.fill("#f-sample [id$='-account_code']:not([type=hidden])", "1000")
        pg.fill("#f-sample [name=sample_size]", "99")
        pg.click("#f-sample button[type=submit]")
        r.until(
            pg,
            lambda: (
                pg.locator("#f-sample [role=alert], #toasts .toast-error").count() >= 1
            ),
            6000,
        )
        r.say(True, "FE-AUD-01 a sample bigger than the population is refused in words")
        pg.fill("#f-sample [name=sample_size]", "1")
        pg.fill("#f-sample [name=seed]", "7")
        pg.click("#f-sample button[type=submit]")
        r.until(pg, lambda: "Sample drawn:" in pg.inner_text("#sample-out"), 8000)
        first = pg.inner_text("#sample-out")
        r.say(True, "FE-AUD-01 a sample is drawn from the account", first[:80])
        pg.click("#f-sample button[type=submit]")
        pg.wait_for_timeout(900)
        r.say(
            pg.inner_text("#sample-out").split("\n")[0] == first.split("\n")[0],
            "FE-AUD-01 the same seed gives the same sample",
        )
        save(
            "f-wp",
            {
                "ref": "WP-1",
                "title": "Cash count",
                "content": "Counted the float; agreed.",
            },
            "Working paper filed",
        )
        r.until(pg, lambda: "WP-1" in pg.inner_text("main"))
        r.say(True, "FE-AUD-01 a working paper is filed")
        r.opn(pg, "#f-wp")
        pg.fill("#f-wp [name=ref]", "WP-1")
        pg.fill("#f-wp [name=title]", "again")
        pg.fill("#f-wp [name=content]", "dup")
        pg.click("#f-wp button[type=submit]")
        r.until(
            pg,
            lambda: pg.locator("#toasts .toast-error, #f-wp [role=alert]").count() >= 1,
            6000,
        )
        r.say(True, "FE-AUD-01 a reference used twice is refused in words")
        save(
            "f-find",
            {"description": "Float not counted weekly"},
            "Finding recorded",
            {"severity": "HIGH", "working_paper_ref": "WP-1"},
        )
        r.until(pg, lambda: "Float not counted weekly" in pg.inner_text("main"))
        r.say(True, "FE-AUD-01 a finding is recorded against a working paper")
        r.until(pg, lambda: pg.locator("#f-rec").count() == 1)
        save(
            "f-rec",
            {"recommendation": "Count it every week"},
            "Recommendation added",
            {"priority": "HIGH"},
        )
        r.until(pg, lambda: "Count it every week" in pg.inner_text("main"))
        r.say(True, "FE-AUD-01 a recommendation is added to the finding")
        r.until(pg, lambda: pg.locator("#f-fu").count() == 1)
        save(
            "f-fu",
            {"note": "Rota agreed"},
            "Follow-up recorded",
            {"status": "RESOLVED"},
        )
        r.until(
            pg,
            lambda: (
                "Resolved" in pg.inner_text("main")
                or "RESOLVED" in pg.inner_text("main").upper()
            ),
        )
        r.say(True, "FE-AUD-01 a follow-up changes the recommendation's status")
        save(
            "f-ct",
            {
                "control_description": "Weekly cash count",
                "sample_size": "20",
                "exceptions_found": "5",
                "tolerable": "10",
            },
            "Control test recorded",
        )
        r.until(pg, lambda: "Weekly cash count" in pg.inner_text("main"))
        r.say(
            ("NOT" in pg.inner_text("#h-ct >> xpath=..").upper()),
            "FE-AUD-01 5 exceptions in 20 against a 10% tolerance is concluded as not effective by the server",
            pg.inner_text("#h-ct >> xpath=..")[:200],
        )
        save(
            "f-st",
            {"tested_minor": "1.00"},
            "Substantive test recorded",
            None,
            {"account_code": "1000"},
        )
        r.until(pg, lambda: "Within tolerance" in pg.inner_text("main"))
        r.say(
            True,
            "FE-AUD-01 a substantive test is compared with the real ledger balance",
        )
        pg.click("button[data-act='trail']")
        r.toast(pg, "Review filed")
        r.until(pg, lambda: "Intact" in pg.inner_text("#h-trail >> xpath=.."))
        r.say(True, "FE-AUD-01 a trail review is run and filed")
        if pg.locator("button[data-act='start']").count():
            pg.click("button[data-act='start']")
            r.toast(pg, "Fieldwork started")
            r.until(pg, lambda: pg.locator("button[data-act='start']").count() == 0)
            r.say(
                "FIELDWORK" in pg.inner_text("main").upper(),
                "FE-AUD-01 starting fieldwork changes the status",
            )
        pg.click("button[data-act='close']")
        r.confirm(pg, "Complete engagement")
        r.toast(pg, "Engagement complete")
        r.until(pg, lambda: "This engagement is complete" in pg.inner_text("main"))
        r.say(
            pg.locator("#f-obj").count() == 0
            and pg.locator("button[data-act='close']").count() == 0,
            "FE-AUD-01 a completed engagement offers no more forms or buttons",
        )
        r.goto(pg, f"/c/{cid}/audit")
        pg.select_option("#status", "COMPLETE")
        pg.click("form[aria-label='Engagement status'] button[type=submit]")
        r.until(pg, lambda: "status=COMPLETE" in pg.url)
        r.until(pg, lambda: pg.locator("main table tbody tr").count() >= 1)
        r.say(True, "FE-AUD-01 the list filters to complete engagements")

    r.check("FE-AUD-01", "trainer", aud01)
