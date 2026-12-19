"""Batch 51: click-through of the screens built over the batch 48-50 routes, in a real Chromium.
Run:  cd backend && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers python3 tests/test_batch51_browser.py
Skipped (exit 0) when playwright or Chromium is missing. Each check prints one line; any failure exits 1."""

import datetime as dt, os, sys, tempfile, time

os.environ.setdefault("VBL_BACKUP_DIR", tempfile.mkdtemp(prefix="vbl-bk-"))
os.environ.setdefault("VBL_WEBHOOK_ALLOW_HTTP", "1")
os.environ.setdefault("VBL_WEBHOOK_ALLOW_PRIVATE", "1")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from test_batch46_browser import Lab, sync_playwright  # noqa: E402


def run():
    lab = Lab()
    for who in ("admin", "trainer", "assessor", "student", "root"):
        lab.login(
            who, f"{who}@demo.test", device="Test laptop" if who == "student" else None
        )
    cid = lab.w["cid"]
    now = dt.datetime.now(dt.timezone.utc)
    vid = lab.ok(
        "trainer",
        "POST",
        "/videos",
        {
            "title": "Live revision",
            "url": "https://meet.google.com/abc-defg-hij",
            "starts_at": (now - dt.timedelta(minutes=5)).isoformat(),
        },
    )["id"]
    item = lab.ok(
        "trainer",
        "POST",
        "/library/items",
        {"title": "Cost Accounting", "authors": "A. Author", "kind": "BOOK"},
    )["id"]
    lab.ok("trainer", "POST", f"/library/items/{item}/copies", {"count": 1})
    failures = []
    with sync_playwright() as p:
        try:
            browser = p.chromium.launch()
        except Exception as e:
            print("SKIP: no Chromium build:", str(e).splitlines()[0])
            return 0

        def page_for(who):
            ctx = browser.new_context(viewport={"width": 1100, "height": 900})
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
            pg.goto(f"{lab.base}/app#{h}")
            pg.wait_for_selector("#page-title", timeout=8000)
            until(pg, lambda: pg.locator("main[aria-busy='true']").count() == 0)

        def toast(pg):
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

        opens = [
            ("student", "/privacy"),
            ("admin", "/privacy"),
            ("student", f"/c/{cid}/roleplay"),
            ("trainer", "/scenarios/director"),
            ("trainer", f"/videos/{vid}/attendance"),
            ("trainer", "/library/lending"),
            ("student", "/library/mine"),
            ("student", "/videos"),
            ("student", "/reading"),
            ("admin", "/admin/roster-sync"),
            ("admin", "/admin/lms/grades"),
            ("root", "/admin/backups"),
            ("admin", "/admin/security-ops"),
            ("admin", "/admin/ai-governance"),
            ("admin", "/admin/system"),
        ]
        for who, path in opens:
            pg = page_for(who)
            try:
                goto(pg, path)
                say(
                    not pg.title().startswith("Problem"),
                    f"{who} opens {path}",
                    pg.title() + " | " + pg.inner_text("main")[:160],
                )
            except Exception as e:
                say(False, f"{who} opens {path}", str(e)[:200])
            pg.context.close()

        # consent withdraw then give again
        pg = page_for("student")
        try:
            goto(pg, "/privacy")
            pg.locator("button[data-act='consent-no']").first.click()
            pg.wait_for_selector(".modal button, dialog button", timeout=4000)
            pg.locator(
                "dialog button.btn-primary, .modal button.btn-primary, dialog button:has-text('Withdraw')"
            ).last.click()
            say("withdrawn" in toast(pg).lower(), "withdraw a consent")
            lab.ok(
                "student",
                "POST",
                "/privacy/consents",
                {"purpose": "ai_practice", "granted": True},
            )  # the role-play check below needs it back
        except Exception as e:
            say(False, "withdraw a consent", str(e)[:250])
        pg.context.close()

        # export: student asks, admin approves, student downloads once
        pg = page_for("student")
        try:
            goto(pg, "/privacy")
            pg.fill("#exp-reason", "my copy")
            pg.click("#f-exp button[type=submit]")
            say("sent" in toast(pg).lower(), "ask for a data export")
        except Exception as e:
            say(False, "ask for a data export", str(e)[:250])
        pg.context.close()
        pg = page_for("admin")
        try:
            goto(pg, "/privacy")
            say(
                pg.locator("button[data-act='exp-approve']").count() == 1,
                "admin sees the export request to approve",
            )
            pg.locator("button[data-act='exp-approve']").first.click()
            say("approved" in toast(pg).lower(), "approve the export")
            goto(pg, "/privacy")
            say(
                "How long records are kept" in pg.inner_text("main"),
                "admin sees retention rules",
            )
        except Exception as e:
            say(False, "export approval", str(e)[:250])
        pg.context.close()

        # role-play: start, say, finish
        pg = page_for("student")
        try:
            goto(pg, f"/c/{cid}/roleplay")
            pg.select_option("#p-persona", index=1)
            pg.click("#f-start button[type=submit]")
            pg.wait_for_selector("#f-say", timeout=8000)
            pg.fill("#say-text", "I am sorry. I can offer a refund today.")
            pg.click("#f-say button[type=submit]")
            until(pg, lambda: pg.locator(".turn-me").count() >= 1)
            say(pg.locator(".turn-them").count() >= 1, "role-play: they answer")
        except Exception as e:
            say(False, "role-play", str(e)[:250])
        pg.context.close()

        # attendance: student checks in, staff sees them
        pg = page_for("student")
        try:
            goto(pg, "/videos")
            b = pg.locator("button[data-checkin]")
            say(b.count() == 1, "check-in offered for a live session")
            b.first.click()
            say("checked in" in toast(pg).lower(), "student checks in")
        except Exception as e:
            say(False, "check in", str(e)[:250])
        pg.context.close()
        pg = page_for("trainer")
        try:
            goto(pg, f"/videos/{vid}/attendance")
            say(
                "present" in pg.inner_text("main").lower(),
                "trainer sees the student present",
            )
        except Exception as e:
            say(False, "attendance list", str(e)[:250])
        pg.context.close()

        # lending: lend, student renews, trainer takes back
        pg = page_for("trainer")
        try:
            goto(pg, "/library/lending")
            pg.fill("#o-item", "Cost Accounting")
            pg.evaluate(
                "() => document.querySelector('#o-item').dispatchEvent(new Event('change',{bubbles:true}))"
            )
            pg.select_option("#o-stu", index=1)
            pg.click("#f-out button[type=submit]")
            say("lent" in toast(pg).lower(), "lend a copy")
        except Exception as e:
            say(False, "lend a copy", str(e)[:250])
        pg.context.close()
        pg = page_for("student")
        try:
            goto(pg, "/library/mine")
            say("Cost Accounting" in pg.inner_text("main"), "student sees the loan")
            pg.locator("button[data-act='my-renew']").first.click()
            say("renewed" in toast(pg).lower(), "student renews")
        except Exception as e:
            say(False, "student loan", str(e)[:250])
        pg.context.close()
        pg = page_for("trainer")
        try:
            goto(pg, "/library/lending")
            pg.locator("button[data-act='ln-return']").first.click()
            pg.locator(
                "dialog button.btn-primary, .modal button.btn-primary"
            ).last.click() if pg.locator("dialog, .modal").count() else None
            say("back" in toast(pg).lower(), "take a copy back")
        except Exception as e:
            say(False, "take back", str(e)[:250])
        pg.context.close()

        # admin pages that act
        pg = page_for("admin")
        try:
            goto(pg, "/admin/security-ops")
            pg.click("#f-scan button[type=submit]")
            until(pg, lambda: pg.inner_text("#scan-out").strip() != "")
            say(True, "suspicious-login scan runs")
            goto(pg, "/admin/ai-governance")
            pg.locator("details:has(#f-pr) summary").click()
            pg.fill("#pr-key", "tutor_feedback")
            pg.fill("#pr-body", "Be kind and exact.")
            pg.click("#f-pr button[type=submit]")
            say("draft saved" in toast(pg).lower(), "draft a prompt")
            goto(pg, "/admin/roster-sync")
            pg.fill(
                "#r-csv",
                "admission_no,name,email,status\nA100,Test Learner,tl@school.test,ACTIVE\n",
            )
            pg.click("#f-run button[type=submit]")
            until(pg, lambda: pg.inner_text("#run-out").strip() != "")
            say(
                "applied" in pg.inner_text("#run-out").lower(),
                "roster run reports",
                pg.inner_text("#run-out")[:200],
            )
        except Exception as e:
            say(False, "admin pages", str(e)[:250])
        pg.context.close()
        pg = page_for("root")
        try:
            goto(pg, "/admin/backups")
            pg.click("#f-bk button[type=submit]")
            say("backup taken" in toast(pg).lower(), "take a backup")
        except Exception as e:
            say(False, "backup", str(e)[:250])
        pg.context.close()

        # ---- part 3 screens -------------------------------------------------------------------------------------------------------------
        accts = lab.ok("student", "GET", f"/companies/{cid}/accounts?limit=300")[
            "items"
        ]
        free = [a for a in accts if not a.get("control") and a.get("active", 1)]
        a1, a2 = free[0]["code"], free[1]["code"]
        for who, path in [
            ("student", f"/c/{cid}/ledger-tools"),
            ("trainer", "/scenarios/tools"),
            ("trainer", "/trainer-dashboard"),
            ("trainer", "/library/catalogue"),
            ("root", "/admin/platform-tools"),
        ]:
            pg = page_for(who)
            try:
                goto(pg, path)
                say(
                    not pg.title().startswith("Problem"),
                    f"{who} opens {path}",
                    pg.title() + " | " + pg.inner_text("main")[:160],
                )
            except Exception as e:
                say(False, f"{who} opens {path}", str(e)[:200])
            pg.context.close()
        pg = page_for("student")
        try:
            goto(pg, f"/c/{cid}/ledger-tools")
            pg.fill("#sim-lines", f"{a1}, D, 100.00\n{a2}, C, 100.00")
            pg.click("#f-sim button[type=submit]")
            until(pg, lambda: "Nothing has been posted" in pg.inner_text("#sim-out"))
            say(True, "adjustment preview shows the effect")
            pg.fill("#ex-from", "2026-01-01")
            with pg.expect_download(timeout=6000) as dl:
                pg.click("#f-exp button[type=submit]")
            say(
                dl.value.suggested_filename.endswith(".json"),
                "financial data downloads",
                dl.value.suggested_filename,
            )
            pg.fill("#sim-lines", f"{a1}, D, 100.00\n{a2}, C, 90.00")
            pg.click("#f-sim button[type=submit]")
            until(pg, lambda: "equal" in pg.inner_text("#f-sim").lower())
            say(True, "an unbalanced preview is refused in plain words")
        except Exception as e:
            say(False, "ledger tools", str(e)[:250])
        pg.context.close()
        pg = page_for("trainer")
        try:
            goto(pg, "/scenarios/tools")
            pg.fill("#rr-seed", "5")
            pg.click("#f-rand button[type=submit]")
            until(pg, lambda: "published" in pg.inner_text("#f-rand").lower())
            say(True, "random run explains when nothing is published")
            goto(pg, "/library/catalogue")
            pg.fill(
                "#im-csv", "title,authors,kind\nManagerial Accounting,B. Author,BOOK\n"
            )
            pg.click("#f-imp button[type=submit]")
            until(pg, lambda: pg.inner_text("#imp-out").strip() != "")
            say(
                "imported" in pg.inner_text("#imp-out").lower(),
                "catalogue import",
                pg.inner_text("#imp-out")[:150],
            )
        except Exception as e:
            say(False, "trainer tools", str(e)[:250])
        pg.context.close()
        pg = page_for("student")
        try:
            goto(pg, "/privacy")
            with pg.expect_download(timeout=6000) as dl:
                pg.click("#f-ics button[type=submit]")
            say(dl.value.suggested_filename.endswith(".ics"), "calendar downloads")
        except Exception as e:
            say(False, "calendar download", str(e)[:250])
        pg.context.close()
        pg = page_for("trainer")
        try:
            goto(pg, f"/videos/{vid}/attendance")
            with pg.expect_download(timeout=6000) as dl:
                pg.locator("button[data-act='att-csv']").click()
            say(
                dl.value.suggested_filename.endswith(".csv"), "attendance CSV downloads"
            )
        except Exception as e:
            say(False, "attendance csv", str(e)[:250])
        pg.context.close()
        pg = page_for("root")
        try:
            goto(pg, "/admin/platform-tools")
            pg.locator("button[data-act='wh-run']").click()
            until(pg, lambda: pg.inner_text("#wh-out").strip() != "")
            say(True, "webhooks deliver now")
        except Exception as e:
            say(False, "platform tools", str(e)[:250])
        pg.context.close()

        # ---- assessor notes on an attempt, and editing/removing a task mapping ---------------------------------------------------------
        prog = lab.ok(
            "admin", "POST", "/programmes", {"code": "T51", "name": "Test programme"}
        )["id"]
        unit = lab.ok(
            "admin",
            "POST",
            f"/programmes/{prog}/units",
            {"code": "U51", "name": "Test unit"},
        )["id"]
        comp = lab.ok(
            "admin",
            "POST",
            f"/units/{unit}/competencies",
            {"code": "C-51", "title": "Prepare bank reconciliation"},
        )
        comp = {"id": comp["id"]}
        lab.w["v"].assessment.create_rubric(
            lab.w["admin"],
            comp["id"],
            "R",
            [
                {"id": "d", "description": "Differences"},
                {"id": "a", "description": "Adjustments"},
            ],
            max_attempts=3,
        )
        ev = lab.ok(
            "student",
            "POST",
            "/evidence",
            {
                "competency_id": comp["id"],
                "title": "Bank rec",
                "content": "I reconciled the bank statement.",
                "source_type": "SUBMISSION",
                "source_ref": "test",
            },
        )
        lab.ok("student", "POST", f"/assessments/submit/{ev['id']}", {})
        pend = lab.ok("assessor", "GET", "/assessments/pending")
        pg = page_for("assessor")
        try:
            goto(pg, f"/assessments/{pend[0]['id']}")
            pg.fill("#n-text", "Check the closing balance.")
            pg.click("#f-note button[type=submit]")
            say("note added" in toast(pg).lower(), "assessor adds a note")
            until(pg, lambda: "Check the closing balance" in pg.inner_text("main"))
            say(True, "the note is listed")
            pg.reload()
            pg.wait_for_selector("#f-note", timeout=6000)
            if pg.locator("button[data-act='n-review']").count():
                pg.locator("button[data-act='n-review']").click()
                say("review" in toast(pg).lower(), "take an attempt into review")
            else:
                say(
                    "This attempt is" in pg.inner_text("#f-note"),
                    "the review button is hidden once the attempt is past SUBMITTED",
                    pg.inner_text("#f-note")[-120:],
                )
            lab.ok(
                "assessor",
                "POST",
                f"/assessments/{pend[0]['id']}/decision",
                {"criteria_results": {"d": True, "a": True}, "feedback": ""},
            )
            goto(pg, f"/assessments/decided?attempt={pend[0]['id']}")
            say(
                "Write feedback" in pg.inner_text("main"),
                "decided attempt is listed for the assessor",
            )
            pg.locator("button[data-act='fb-draft']").click()
            until(pg, lambda: pg.input_value("#fb-text").strip() != "")
            say(
                True, "a rule-based draft is chosen and fills the feedback box in place"
            )
            pg.click("#f-fb button[type=submit]")
            until(
                pg,
                lambda: (
                    "read the draft" in pg.inner_text("#f-fb").lower()
                    or "reviewed" in pg.inner_text("#f-fb").lower()
                    or "confirm" in pg.inner_text("#f-fb").lower()
                ),
            )
            say(True, "releasing an unchanged draft unread is refused in words")
            pg.fill(
                "#fb-text",
                "Good work. Check the closing balance against the statement next time.",
            )
            pg.evaluate("document.querySelector('#fb-rev').click()")
            pg.click("#f-fb button[type=submit]")
            until(pg, lambda: "Feedback released" in pg.inner_text("#toasts"))
            say(True, "release feedback after the decision")
            until(
                pg, lambda: "Check the closing balance" in pg.inner_text("main"), 8000
            )
            say(True, "the released text is shown")
            pg2 = page_for("student")
            goto(pg2, f"/assessments/decided?attempt={pend[0]['id']}")
            until(
                pg2, lambda: "Check the closing balance" in pg2.inner_text("main"), 8000
            )
            say(
                "Competent" in pg2.inner_text("main"),
                "the student reads the released feedback",
            )
            pg2.context.close()
        except Exception as e:
            say(False, "attempt notes", str(e)[:900])
        pg.context.close()
        lab.ok(
            "admin",
            "POST",
            f"/competencies/{comp['id']}/mappings",
            {"occupational_task": "Reconcile accounts", "evidence_type": "DOCUMENT"},
        )
        pg = page_for("admin")
        try:
            goto(pg, f"/admin/curriculum/mappings?competency={comp['id']}")
            say("Reconcile accounts" in pg.inner_text("main"), "mapping is listed")
            pg.locator("a[href*='edit=']").first.click()
            pg.wait_for_selector("#f-editmap", timeout=6000)
            pg.fill("#em-task", "Reconcile bank accounts")
            pg.click("#f-editmap button[type=submit]")
            until(
                pg,
                lambda: (
                    "Reconcile bank accounts" in pg.inner_text("main")
                    and pg.locator("#f-editmap").count() == 0
                ),
            )
            say(True, "edit a mapping")
            pg.locator("button[data-act='mp-del']").first.click()
            pg.wait_for_selector(
                "dialog textarea, dialog input, .modal input, .modal textarea",
                timeout=4000,
            )
            pg.locator(
                "dialog textarea, dialog input[type=text], .modal textarea, .modal input[type=text]"
            ).first.fill("entered in error")
            pg.locator(
                "dialog button.btn-danger, .modal button.btn-danger, dialog button.btn-primary, .modal button.btn-primary"
            ).last.click()
            until(pg, lambda: "No tasks mapped yet" in pg.inner_text("main"))
            say(True, "remove a mapping with a reason")
        except Exception as e:
            say(False, "mapping edit/remove", str(e)[:250])
        pg.context.close()

        # ---- placement: workplace evidence and extension --------------------------------------------------------------------------------
        emp = lab.ok(
            "trainer",
            "POST",
            "/institution-records",
            {
                "kind": "employer",
                "data": {
                    "name": "Acme Ltd",
                    "contact_person": "Jo",
                    "email": "jo@acme.test",
                    "sector": "Retail",
                },
            },
        )["id"]
        lab.ok(
            "admin",
            "POST",
            f"/institution-records/{emp}/transition",
            {"to_status": "VERIFIED", "reason": "checked"},
        )
        pid = lab.ok(
            "student",
            "POST",
            "/attachments/placements",
            {
                "student": lab.w["student"].user_id,
                "employer": emp,
                "start_date": "2026-05-01",
                "end_date": "2026-08-01",
                "hours_per_week": 40,
            },
        )["id"]
        lab.ok("trainer", "POST", f"/attachments/placements/{pid}/approve", {})
        lab.ok("trainer", "POST", f"/attachments/placements/{pid}/activate", {})
        lab.ok(
            "trainer",
            "POST",
            f"/attachments/placements/{pid}/records/placement_competency",
            {"data": {"competency": comp["id"]}},
        )
        pg = page_for("student")
        try:
            goto(pg, f"/attachments/{pid}")
            pg.fill("#we-desc", "Balanced the till at close.")
            pg.click("#f-wev button[type=submit]")
            say("added" in toast(pg).lower(), "student adds workplace evidence")
        except Exception as e:
            say(False, "add workplace evidence", str(e)[:250])
        pg.context.close()
        pg = page_for("trainer")
        try:
            goto(pg, f"/attachments/{pid}")
            pg.locator("button[data-act='we-verify']").first.click()
            until(pg, lambda: "Verified." in pg.inner_text("#toasts"))
            say(True, "staff verify workplace evidence")
            pg.wait_for_selector("#f-extend", timeout=6000)
            pg.wait_for_timeout(600)
            pg.fill("#ex-end", "2026-09-30")
            pg.fill("#ex-why", "Employer asked for more time")
            pg.click("#f-extend button[type=submit]")
            until(pg, lambda: "extended" in pg.inner_text("#toasts").lower())
            say(True, "staff extend a placement")
        except Exception as e:
            say(False, "verify/extend", str(e)[:250])
        pg.context.close()
        pg = page_for("student")
        try:
            goto(pg, f"/attachments/{pid}")
            pg.select_option("form[data-promote] select", index=1)
            pg.click("form[data-promote] button[type=submit]")
            say(
                "submitted" in toast(pg).lower(),
                "student submits verified evidence for assessment",
            )
        except Exception as e:
            say(False, "promote", str(e)[:250])
        pg.context.close()

        pg = page_for("student")
        try:
            goto(pg, "/")
            say(
                "What to do next" in pg.inner_text("main"),
                "dashboard shows what to do next",
            )
            goto(pg, "/attachments")
            pg.fill("#sg-int", "retail, accounting")
            pg.click("#f-sug button[type=submit]")
            until(pg, lambda: pg.inner_text("#sug-out").strip() != "")
            say(True, "placement suggestions answer")
        except Exception as e:
            say(False, "next steps / suggestions", str(e)[:250])
        pg.context.close()

        lab.ok(
            "admin",
            "POST",
            "/webhooks",
            {"url": "http://127.0.0.1:9/hook", "events": ["assessment.decided"]},
        )
        pg = page_for("admin")
        try:
            goto(pg, "/admin/webhooks")
            pg.locator("button[data-act='test']").first.click()
            until(pg, lambda: "test event" in pg.inner_text("#toasts").lower())
            say(True, "webhook test event queued")
        except Exception as e:
            say(False, "webhook test", str(e)[:250])
        pg.context.close()
        pg = page_for("student")
        try:
            goto(pg, f"/c/{cid}/team")
            say(
                "Members" in pg.inner_text("main"),
                "team page renders with member controls",
            )
        except Exception as e:
            say(False, "team page", str(e)[:250])
        pg.context.close()

        pg = page_for("trainer")
        try:
            goto(pg, "/assessments/events")
            pg.select_option("#ne-comp", index=1)
            pg.fill("#ne-title", "Bank rec practical")
            pg.select_option("#ne-type", "PRACTICAL")
            pg.click("#f-event button[type=submit]")
            until(pg, lambda: "Bank rec practical" in pg.inner_text("main"))
            say(True, "plan an assessment event")
            pg.locator("form[data-allocate] button[type=submit]").first.click()
            until(pg, lambda: "allocated" in pg.inner_text("#toasts").lower())
            say(True, "allocate an assessor to the event")
            pg.select_option("#ne-type", "ORAL")
            pg.select_option("#ne-comp", index=1)
            pg.fill("#ne-title", "Viva")
            pg.click("#f-event button[type=submit]")
            until(pg, lambda: "at least one question" in pg.inner_text("#f-event"))
            say(True, "an oral event without questions is refused in words")
        except Exception as e:
            say(False, "assessment events", str(e)[:250])
        pg.context.close()
        browser.close()
    print(f"\n{len(failures)} failure(s)")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(run())
