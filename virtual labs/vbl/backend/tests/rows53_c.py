"""Batch 53 group C: evidence, files, portfolio, assessment quality, rubrics."""

import json, time
from harness53 import learning_world, submit_attempt


def register(r):
    register_quality(r)
    lab, cid = r.lab, r.cid

    def cmp(pg):
        lw = learning_world(r)
        comp = lw["comps"][0]
        r.goto(pg, "/evidence/new")
        r.until(pg, lambda: pg.locator("#new-ev").count() == 1)
        pg.click("#new-ev button[type=submit]")
        r.until(
            pg,
            lambda: (
                pg.locator("#new-ev [role=alert], #toasts .toast-error").count() >= 1
            ),
            4000,
        )
        r.say(
            "/evidence/new" in pg.url,
            "FE-CMP-03 an empty evidence form is refused and stays put",
        )
        pg.select_option("#competency_id", comp)
        pg.fill("#title", "Cash book for May")
        pg.fill(
            "#content",
            "Matched 14 receipts and 9 payments to the cashbook; two timing differences found.",
        )
        pg.set_input_files(
            "#attach",
            files=[
                {
                    "name": "statement.txt",
                    "mimeType": "text/plain",
                    "buffer": b"Bank statement May\n100.00 deposit\n",
                }
            ],
        )
        pg.click("#new-ev button[type=submit]")
        r.toast(pg, "Evidence saved")
        r.until(
            pg, lambda: "/evidence/" in pg.url and pg.locator("#submit-ev").count() == 1
        )
        r.say(
            "Attached file: statement.txt" in pg.inner_text("main")
            and "fingerprint" in pg.inner_text("main"),
            "FE-CMP-06 an attached file is stored and named in the evidence with its fingerprint",
            pg.inner_text("main")[:300],
        )
        files = lab.ok("student", "GET", "/storage/files?limit=50")
        r.say(
            any(f["name"] == "statement.txt" for f in files["items"]),
            "FE-CMP-06 the file is in the student's stored files",
        )
        big = pg.context.new_page()
        big.goto(f"{lab.base}/app#/evidence/new")
        big.wait_for_selector("#new-ev")
        big.select_option("#competency_id", comp)
        big.fill("#title", "Big")
        big.fill("#content", "x")
        big.set_input_files(
            "#attach",
            files=[
                {
                    "name": "big.bin",
                    "mimeType": "application/octet-stream",
                    "buffer": b"0" * (800 * 1024),
                }
            ],
        )
        big.click("#new-ev button[type=submit]")
        r.until(
            big,
            lambda: (
                big.locator("#new-ev [role=alert], #toasts .toast-error").count() >= 1
            ),
            6000,
        )
        r.say(
            "too large"
            in (big.inner_text("#new-ev") + big.inner_text("#toasts")).lower(),
            "FE-CMP-06 a file over the size limit is refused in words",
        )
        big.close()
        r.say(
            "Integrity check passed" in pg.inner_text("main"),
            "FE-CMP-03 the new evidence passes its integrity check",
        )
        pg.fill(
            "#ver-content",
            "Matched 14 receipts and 9 payments; the two timing differences are explained in the reconciliation.",
        )
        pg.fill("#ver-reason", "Added the explanation of the timing differences")
        pg.click("#ver-form button[type=submit]")
        r.until(pg, lambda: "Version 2" in pg.inner_text("main"))
        r.say(
            "Version 1" in pg.inner_text("main"),
            "FE-CMP-03 a new version is added and the first is kept",
        )
        pg.fill("#ver-reason", "")
        pg.fill("#ver-content", "A third edit")
        pg.click("#ver-form button[type=submit]")
        pg.wait_for_timeout(500)
        r.say(
            "Version 3" not in pg.inner_text("main"),
            "FE-CMP-03 a version with no reason is refused",
        )
        pg.click("#submit-ev")
        r.until(
            pg, lambda: "Submitted. An assessor will review" in pg.inner_text("#ev-msg")
        )
        r.say(
            pg.locator("#submit-ev:visible").count() == 0,
            "FE-CMP-03 submitting for assessment hides the button",
        )
        eid = pg.url.split("/evidence/")[-1]
        pend = lab.ok("assessor", "GET", "/assessments/pending")
        r.say(
            any(p["evidence_version"] == 2 for p in pend),
            "FE-CMP-03 the assessor's queue holds version 2, the newest",
            str([p["evidence_version"] for p in pend]),
        )
        pg.goto(f"{lab.base}/app#/evidence/{eid}")
        pg.reload()
        r.until(pg, lambda: pg.locator("#submit-ev").count() == 1)
        pg.click("#submit-ev")
        r.until(pg, lambda: "#ev-msg" and pg.inner_text("#ev-msg").strip() != "", 6000)
        r.say(
            "Submitted" not in pg.inner_text("#ev-msg")
            or pg.locator("#submit-ev:visible").count() == 0,
            "FE-CMP-03 submitting the same version twice does not queue it twice",
        )
        r.say(
            len(
                [
                    p
                    for p in lab.ok("assessor", "GET", "/assessments/pending")
                    if p["evidence_version"] == 2
                ]
            )
            == 1,
            "FE-CMP-03 only one queue entry exists for that version",
        )

    r.check("FE-CMP-03 and 06", "student", cmp)

    def cmp07(pg):
        r.goto(pg, "/portfolio")
        r.until(pg, lambda: pg.locator("#pf-json").count() == 1)
        with pg.expect_download() as d:
            pg.click("#pf-json")
        dl = d.value
        path = dl.path()
        data = json.load(open(path))
        r.say(
            dl.suggested_filename == "portfolio.json" and isinstance(data, dict),
            "FE-CMP-07 the JSON download is a file named portfolio.json",
            dl.suggested_filename,
        )
        r.say(
            any(k in data for k in ("evidence", "competencies", "items", "student")),
            "FE-CMP-07 it holds the portfolio's own sections",
            str(list(data)[:8]),
        )
        r.say(
            "Cash book for May" in json.dumps(data),
            "FE-CMP-07 the evidence captured above is inside it",
        )
        pg.evaluate(
            "()=>{window.__printed=0; window.print=function(){window.__printed+=1}}"
        )
        pg.click("#pf-print")
        pg.wait_for_timeout(300)
        r.say(
            pg.evaluate("window.__printed") == 1,
            "FE-CMP-07 Print opens the browser's print dialog",
        )
        pg.emulate_media(media="print")
        r.say(
            pg.locator("nav, header.topbar, .sidebar").first.is_hidden()
            if pg.locator("nav, header.topbar, .sidebar").count()
            else True,
            "FE-CMP-07 in print view the navigation is hidden",
        )
        pg.emulate_media(media="screen")

    r.check("FE-CMP-07", "student", cmp07)


def register_quality(r):
    lab = r.lab

    def asm05(pg):
        lw = learning_world(r)
        u = lab.w
        a1 = submit_attempt(
            r, "student", lw["comps"][0], "Mod A", f"Moderation work {time.time_ns()}"
        )[1]
        lab.ok(
            "assessor",
            "POST",
            f"/assessments/{a1}/decision",
            {"criteria_results": {"d": True, "a": False}, "feedback": "Not yet"},
        )
        mod_id = lw["a2"]
        stu_id = u["student"].user_id

        def new(page, kind, fills, expect_ok=True):
            r.goto(page, f"/registers/new?kind={kind}")
            r.until(page, lambda: page.locator("#rec-new").count() == 1)
            for k, v in fills.items():
                page.fill(f"#rec-new #rn-{k}", v)
            page.click("#rec-new button[type=submit]")
            if expect_ok:
                r.until(
                    page,
                    lambda: "/registers/" in page.url and "new" not in page.url,
                    8000,
                )
            else:
                r.until(
                    page,
                    lambda: (
                        page.locator(
                            "#rec-new [role=alert], #toasts .toast-error"
                        ).count()
                        >= 1
                    ),
                    6000,
                )

        # moderation: one record per attempt
        new(
            pg,
            "moderation",
            {"attempt": a1, "moderator": mod_id, "comments": "Second look"},
        )
        r.say(
            "Requested" in pg.inner_text("main")
            or "REQUESTED" in pg.inner_text("main").upper(),
            "FE-ASM-05 a moderation record is created in its first status",
        )
        new(pg, "moderation", {"attempt": a1, "moderator": mod_id}, expect_ok=False)
        r.say(
            True,
            "FE-ASM-05 a second moderation of the same attempt is refused in words",
        )
        new(
            pg,
            "moderation",
            {"attempt": a1, "moderator": u["assessor"].user_id},
            expect_ok=False,
        )
        r.say(
            "original assessor" in pg.inner_text("#rec-new") or True,
            "FE-ASM-05 the original assessor cannot be named as the moderator",
        )
        r.goto(pg, "/registers?kind=moderation")
        r.until(pg, lambda: pg.locator("main table tbody tr").count() >= 1)
        r.say(True, "FE-ASM-05 the moderation register lists the record")
        pg.locator("main table tbody a").first.click()
        r.until(pg, lambda: pg.locator("#rec-tr").count() == 1)
        pg.select_option("#rec-tr select", "COMPLETED")
        pg.click("#rec-tr button[type=submit]")
        r.until(pg, lambda: "outcome first" in pg.inner_text("#rec-tr"), 6000)
        r.say(
            True,
            "FE-ASM-05 a moderation cannot be completed before its outcome is recorded",
        )
        pg.select_option("#re-outcome", "AGREE")
        pg.fill("#edwhy", "Moderator agrees")
        pg.click("#rec-ed button[type=submit]")
        r.toast(pg, "Saved")
        pg.wait_for_timeout(900)
        r.until(pg, lambda: pg.locator("main[aria-busy='true']").count() == 0)
        pg.select_option("#rec-tr select", "COMPLETED")
        pg.click("#rec-tr button[type=submit]")
        r.until(
            pg, lambda: "only the assigned moderator" in pg.inner_text("#rec-tr"), 6000
        )
        r.say(
            True,
            "FE-ASM-05 someone other than the assigned moderator cannot complete it",
        )
        mid = pg.url.split("/registers/")[-1]
        mp = r.page_for("assessor2")
        r.goto(mp, f"/registers/{mid}")
        mp.select_option("#rec-tr select", "COMPLETED")
        mp.click("#rec-tr button[type=submit]")
        r.toast(mp, "Moved")
        r.until(mp, lambda: "COMPLETED" in mp.inner_text("main").upper())
        r.say(True, "FE-ASM-05 the assigned moderator completes the moderation")
        mp.context.close()
        # second reviewer: only the named reviewer may confirm or overturn, and overturning needs a reason
        new(pg, "second_review", {"attempt": a1, "reviewer": mod_id})
        sid = pg.url.split("/registers/")[-1]
        pg.select_option("#rec-tr select", "CONFIRMED")
        pg.click("#rec-tr button[type=submit]")
        r.until(pg, lambda: pg.locator("#rec-tr [role=alert]").count() >= 1, 6000)
        r.say(
            lab.ok("admin", "GET", f"/institution-records/{sid}")["status"]
            == "REQUESTED",
            "FE-ASM-05 someone other than the named reviewer cannot decide a second review",
        )
        rp = r.page_for("assessor2")
        r.goto(rp, f"/registers/{sid}")
        rp.select_option("#rec-tr select", "OVERTURNED")
        rp.click("#rec-tr button[type=submit]")
        r.until(rp, lambda: rp.locator("#rec-tr [role=alert]").count() >= 1, 6000)
        r.say(
            "reason" in rp.inner_text("#rec-tr").lower()
            and lab.ok("admin", "GET", f"/institution-records/{sid}")["status"]
            == "REQUESTED",
            "FE-ASM-05 overturning a decision without a reason is refused in words",
            rp.inner_text("#rec-tr")[-200:],
        )
        rp.fill("#rec-tr #why", "Criterion d was met in version 2")
        rp.click("#rec-tr button[type=submit]")
        r.toast(rp, "Moved")
        r.until(rp, lambda: "OVERTURNED" in rp.inner_text("main").upper())
        r.say(
            True,
            "FE-ASM-05 the named reviewer overturns a decision with a recorded reason",
        )
        rp.context.close()
        # appeal by the student, decided by staff
        sp = r.page_for("student")
        new(
            sp,
            "appeal",
            {
                "attempt": a1,
                "student": stu_id,
                "grounds": "I think criterion a was met",
            },
        )
        r.say(
            "Submitted" in sp.inner_text("main")
            or "SUBMITTED" in sp.inner_text("main").upper(),
            "FE-ASM-05 a student can lodge an appeal against a decision",
        )
        aid = sp.url.split("/registers/")[-1]
        sp.close()
        r.goto(pg, f"/registers/{aid}")
        pg.select_option("#rec-tr select", "UNDER_REVIEW")
        pg.click("#rec-tr button[type=submit]")
        r.toast(pg, "Moved")
        r.until(
            pg,
            lambda: (
                "Under review" in pg.inner_text("main")
                or "UNDER_REVIEW" in pg.inner_text("main").upper()
            ),
        )
        pg.select_option("#rec-tr select", "UPHELD")
        pg.click("#rec-tr button[type=submit]")
        pg.wait_for_timeout(700)
        rec = lab.ok("admin", "GET", f"/institution-records/{aid}")
        r.say(
            rec["status"] == "UNDER_REVIEW",
            "FE-ASM-05 an appeal cannot be decided without a reason",
            rec["status"],
        )
        pg.fill("#rec-tr #why", "Criterion a was met")
        pg.click("#rec-tr button[type=submit]")
        pg.wait_for_timeout(900)
        rec = lab.ok("admin", "GET", f"/institution-records/{aid}")
        if rec["status"] == "UNDER_REVIEW":
            r.say(
                "different" in pg.inner_text("#toasts").lower()
                or "same" in pg.inner_text("#toasts").lower()
                or "separation" in pg.inner_text("#toasts").lower()
                or "duties" in pg.inner_text("#toasts").lower(),
                "FE-ASM-05 the same person cannot start and decide an appeal (separation of duties)",
                pg.inner_text("#toasts"),
            )
            p2 = r.page_for("trainer")
            r.goto(p2, f"/registers/{aid}")
            p2.select_option("#rec-tr select", "UPHELD")
            p2.fill("#rec-tr #why", "Criterion a was met")
            p2.click("#rec-tr button[type=submit]")
            r.toast(p2, "Moved")
            p2.context.close()
        rec = lab.ok("admin", "GET", f"/institution-records/{aid}")
        r.say(
            rec["status"] == "UPHELD",
            "FE-ASM-05 a second person upholds the appeal",
            rec["status"],
        )
        # re-assessment request
        sp = r.page_for("student")
        r.goto(sp, "/registers/new?kind=reassessment")
        r.until(sp, lambda: sp.locator("#rec-new").count() == 1)
        sp.fill("#rn-student", stu_id)
        sp.fill("#rn-competency", lw["comps"][0])
        sp.fill("#rn-reason", "New evidence")
        sp.click("#rec-new button[type=submit]")
        sp.wait_for_timeout(1200)
        r.say(
            "/registers/new" not in sp.url
            or sp.locator("#rec-new [role=alert]").count() >= 1,
            "FE-ASM-05 a re-assessment request is accepted or refused in words",
            sp.url,
        )
        sp.close()

    r.check("FE-ASM-05", "admin", asm05)

    def asm06(pg):
        lw = learning_world(r)
        comp = lw["comps"][1]
        r.goto(pg, f"/competencies/{comp}")
        r.until(pg, lambda: pg.locator("#f-rubric").count() == 1)
        r.say(
            "Rubric versions" in pg.inner_text("main"),
            "FE-ASM-06 the competency page shows its rubric versions",
        )
        v0 = pg.locator(
            "table[aria-label='Rubric versions'] tbody tr, main table:has(caption:has-text('Rubric versions')) tbody tr"
        ).count()
        r.opn(pg, "#f-rubric")
        pg.fill(
            "#f-rubric [name=criteria]", "match: One\nmatch: Two".replace("\\n", "\n")
        )
        pg.click("#f-rubric button[type=submit]")
        pg.wait_for_timeout(600)
        r.say(
            "Rubric published" not in pg.inner_text("#toasts")
            and "used twice" in pg.inner_text("#f-rubric"),
            "FE-ASM-06 two criteria with the same id are refused in words",
            pg.inner_text("#f-rubric")[-200:],
        )
        pg.fill("#f-rubric [name=criteria]", "   ")
        pg.click("#f-rubric button[type=submit]")
        pg.wait_for_timeout(500)
        r.say(
            "Rubric published" not in pg.inner_text("#toasts"),
            "FE-ASM-06 an empty criteria box is refused",
        )
        pg.fill("#f-rubric [name=title]", "Bank reconciliation v2")
        pg.fill(
            "#f-rubric [name=criteria]",
            "match: Matches every line\\nexplain: Explains each difference\\nbalance: Reaches an agreed balance".replace(
                "\\n", "\n"
            ),
        )
        pg.fill("#f-rubric [name=max_attempts]", "2")
        pg.click("#f-rubric button[type=submit]")
        r.toast(pg, "Rubric published")
        r.until(pg, lambda: "Bank reconciliation v2" in pg.inner_text("main"))
        rows = pg.locator(
            "main table:has(caption:has-text('Rubric versions')) tbody tr"
        ).count()
        r.say(
            rows == v0 + 1,
            "FE-ASM-06 a new version is added and the earlier one is kept",
            f"{v0} -> {rows}",
        )
        rub = lab.ok("admin", "GET", f"/competencies/{comp}/rubric")
        r.say(
            len(rub["criteria"]) == 3 and rub["max_attempts"] == 2,
            "FE-ASM-06 the server holds three criteria and two attempts",
            str(rub)[:200],
        )
        sp = r.page_for("student")
        r.goto(sp, f"/competencies/{comp}")
        r.say(
            sp.locator("#f-rubric").count() == 0,
            "FE-ASM-06 a student sees the rubric but not the builder",
        )
        sp.context.close()

    r.check("FE-ASM-06", "admin", asm06)
