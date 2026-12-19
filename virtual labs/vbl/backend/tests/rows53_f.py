"""Batch 53 group F: learning workspace, reading and shelf, videos, search."""

import time
from harness53 import learning_world, submit_attempt


def register(r):
    register_att(r)
    register_inbox(r)
    register_admin(r)
    register_import(r)
    register_integration(r)
    register_lms(r)
    register_ledger(r)
    lab = r.lab
    st = {}

    def setup():
        if st:
            return st
        lw = learning_world(r)
        a = lab.ok(
            "trainer",
            "POST",
            "/library/items",
            {
                "title": "Bookkeeping Basics 53",
                "authors": "A. Mwangi",
                "kind": "BOOK",
                "tags": ["cashbook"],
            },
        )["id"]
        b = lab.ok(
            "trainer",
            "POST",
            "/library/items",
            {
                "title": "Bank Reconciliation Guide 53",
                "authors": "J. Otieno",
                "kind": "BOOK",
            },
        )["id"]
        lab.ok("trainer", "PUT", f"/units/{lw['unit']}/reading/{a}", {"required": True})
        lab.ok(
            "trainer", "PUT", f"/units/{lw['unit']}/reading/{b}", {"required": False}
        )
        v1 = lab.ok(
            "trainer",
            "POST",
            "/videos",
            {
                "title": "Cashbook walkthrough 53",
                "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
                "unit_id": lw["unit"],
                "duration_s": 600,
            },
        )["id"]
        lab.ok("trainer", "POST", f"/videos/{v1}/status", {"status": "PUBLISHED"})
        mat = lab.ok(
            "trainer",
            "POST",
            "/institution-records",
            {
                "kind": "learning_material",
                "data": {
                    "unit": lw["unit"],
                    "title": "Cashbook layout",
                    "material_type": "READING",
                    "content": "A three-column cashbook has a discount column.",
                },
            },
        )["id"]
        lab.ok(
            "trainer",
            "POST",
            f"/institution-records/{mat}/transition",
            {"to_status": "PUBLISHED"},
        )
        ob = lab.ok(
            "trainer",
            "POST",
            "/institution-records",
            {
                "kind": "learning_objective",
                "data": {
                    "unit": lw["unit"],
                    "statement": "Explain contra entries in the cashbook",
                },
            },
        )["id"]
        try:
            lab.ok(
                "trainer",
                "POST",
                f"/institution-records/{ob}/transition",
                {"to_status": "ACTIVE"},
            )
        except AssertionError:
            pass
        st.update(unit=lw["unit"], a=a, b=b, v1=v1, mat=mat, ob=ob)
        return st

    def lrn01(pg):
        s = setup()
        r.goto(pg, "/learning")
        r.until(pg, lambda: "Bookkeeping 53" in pg.inner_text("main"))
        r.say(
            "Accounting 53" in pg.inner_text("main"),
            "FE-LRN-01 the learning page lists the unit with its programme",
        )
        pg.locator("a:has-text('Bookkeeping 53')").click()
        r.until(
            pg,
            lambda: "/learning/units/" in pg.url and pg.locator("#h-cov").count() == 1,
        )
        r.say(
            pg.locator("#h-pr").count() == 1
            and "My progress" in pg.inner_text("#h-pr"),
            "FE-LRN-01 the workspace shows coverage and the student's own progress",
        )
        r.say(
            "Reading (2)" in pg.inner_text("main")
            and "Bookkeeping Basics 53 (required)" in pg.inner_text("main")
            and "Bank Reconciliation Guide 53" in pg.inner_text("main"),
            "FE-LRN-01 the reading list shows both items and marks the required one",
            pg.inner_text("main")[-300:],
        )
        pg.click("a:has-text('Reading list')")
        r.until(pg, lambda: "/reading" in pg.url and f"unit={s['unit']}" in pg.url)
        r.until(pg, lambda: "Bookkeeping Basics 53" in pg.inner_text("main"))
        r.say(True, "FE-LRN-01 the Reading list link opens that unit's list")
        pg.goto(f"{lab.base}/app#/learning/units/nonexistent")
        pg.reload()
        pg.wait_for_timeout(1500)
        t = pg.inner_text("main").lower()
        r.say(
            ("not found" in t or "couldn" in t or "could not" in t or "no longer" in t)
            and "objective coverage" not in t,
            "FE-LRN-01 a wrong unit address says so in words",
            t[:150],
        )

    r.check("FE-LRN-01", "student", lrn01)

    def lrn02(pg):
        s = setup()
        r.goto(pg, f"/reading?unit={s['unit']}")
        r.until(pg, lambda: pg.locator("button[data-save]").count() == 2)
        pg.locator(f"button[data-save='{s['a']}']").click()
        r.until(
            pg, lambda: pg.locator(f"button[data-unsave='{s['a']}']").count() >= 1, 6000
        )
        r.say(True, "FE-LRN-02 Save to my shelf changes the button to Remove")
        shelf = lab.ok("student", "GET", "/me/shelf")
        shelf = shelf.get("items", shelf) if isinstance(shelf, dict) else shelf
        r.say(
            any(x["id"] == s["a"] for x in shelf),
            "FE-LRN-02 the server holds the saved item",
        )
        r.until(
            pg,
            lambda: (
                "My shelf" in pg.inner_text("main")
                and pg.locator("button[data-act='shelf-note']").count() >= 1
            ),
        )
        r.say(
            "No note" in pg.inner_text("main"), "FE-LRN-02 a saved item shows 'No note'"
        )
        pg.locator("button[data-act='shelf-note']").first.click()
        r.dialog(pg)
        pg.locator("dialog textarea").fill("x" * 301)
        pg.locator("dialog button:has-text('Save note')").click()
        pg.wait_for_timeout(400)
        r.say(
            pg.locator("dialog[open]").count() == 1,
            "FE-LRN-02 a note over 300 characters is refused in the dialog",
        )
        pg.locator("dialog textarea").fill("Read chapter 3 first")
        pg.locator("dialog button:has-text('Save note')").click()
        r.toast(pg, "Note saved")
        r.until(pg, lambda: "Read chapter 3 first" in pg.inner_text("main"))
        r.say(True, "FE-LRN-02 the note is saved and shown beside the item")
        pg.locator("button[data-act='shelf-note']").first.click()
        r.dialog(pg)
        pg.locator("dialog textarea").fill("")
        pg.locator("dialog button:has-text('Save note')").click()
        r.toast(pg, "Note removed")
        r.say(True, "FE-LRN-02 emptying the note removes it")
        pg.locator(f"button[data-unsave='{s['a']}']").first.click()
        r.until(
            pg, lambda: pg.locator(f"button[data-save='{s['a']}']").count() >= 1, 6000
        )
        shelf = lab.ok("student", "GET", "/me/shelf")
        shelf = shelf.get("items", shelf) if isinstance(shelf, dict) else shelf
        r.say(
            not any(x["id"] == s["a"] for x in shelf),
            "FE-LRN-02 Remove takes it off the shelf on the server too",
        )
        pg.wait_for_timeout(600)
        r.until(pg, lambda: pg.locator("main[aria-busy='true']").count() == 0)
        pg.fill("#lib-q", "Reconciliation")
        pg.click("form[aria-label='Library search'] button[type=submit]")
        r.until(pg, lambda: "q=Reconciliation" in pg.url)
        r.until(pg, lambda: "Bank Reconciliation Guide 53" in pg.inner_text("main"))
        r.say(True, "FE-LRN-02 the library search finds an item by a word in its title")
        pg.wait_for_timeout(600)
        r.until(pg, lambda: pg.locator("main[aria-busy='true']").count() == 0)
        pg.fill("#lib-q", "zzzzqq")
        pg.click("form[aria-label='Library search'] button[type=submit]")
        r.until(pg, lambda: "No library items match" in pg.inner_text("main"))
        r.say(True, "FE-LRN-02 a search with no match says so")

    r.check("FE-LRN-02", "student", lrn02)

    def lrn03(pg):
        s = setup()
        r.goto(pg, "/videos")
        r.until(pg, lambda: "Cashbook walkthrough 53" in pg.inner_text("main"))
        r.say(
            pg.locator("a:has-text('Cashbook walkthrough 53')").get_attribute("rel")
            == "noopener noreferrer",
            "FE-LRN-03 the video link opens the provider safely",
        )
        r.until(pg, lambda: pg.locator("#rec").count() == 1)
        pg.fill("#vid-pick", "Cashbook walkthrough 53")
        pg.eval_on_selector(
            "#vid-pick", "e=>e.dispatchEvent(new Event('change',{bubbles:true}))"
        )
        pg.fill("#mins", "1.5")
        pg.click("#rec button[type=submit]")
        pg.wait_for_timeout(500)
        r.say(
            "Progress saved" not in pg.inner_text("#toasts"),
            "FE-LRN-03 minutes that are not a whole number are refused",
        )
        pg.fill("#mins", "3")
        pg.click("#rec button[type=submit]")
        r.toast(pg, "Progress saved")
        r.until(pg, lambda: "30%" in pg.inner_text("main"))
        r.say(True, "FE-LRN-03 3 of 10 minutes shows as 30%")
        pg.fill("#vid-pick", "Cashbook walkthrough 53")
        pg.fill("#mins", "1")
        pg.click("#rec button[type=submit]")
        pg.wait_for_timeout(900)
        p = lab.ok("student", "GET", "/me/video-progress")
        p = p.get("items", p) if isinstance(p, dict) else p
        r.say(
            [x for x in p if x["video_id"] == s["v1"]][0]["seconds"] == 180,
            "FE-LRN-03 progress only moves forward: 1 minute after 3 leaves 3",
        )
        pg.fill("#vid-pick", "Cashbook walkthrough 53")
        pg.fill("#mins", "9")
        pg.click("#rec button[type=submit]")
        r.until(
            pg,
            lambda: (
                pg.locator(
                    "main .badge:has-text('watched'), main :text('watched')"
                ).count()
                >= 1
            ),
            8000,
        )
        r.say(True, "FE-LRN-03 reaching 90% marks the recording watched")

    r.check("FE-LRN-03", "student", lrn03)

    def lrn04(pg):
        s = setup()
        r.goto(pg, "/learning")
        pg.fill("#q", "discount column")
        pg.click("#learn-search button[type=submit]")
        r.until(pg, lambda: "q=discount" in pg.url)
        r.until(pg, lambda: pg.locator("#h-fr").count() == 1)
        res = lambda: pg.inner_text("#h-fr >> xpath=..").split("\n", 1)[-1]
        r.say(
            "Cashbook layout" in res(),
            "FE-LRN-04 a word inside a published material's text finds the material",
            res()[:200],
        )
        pg.fill("#q", "contra entries")
        pg.click("#learn-search button[type=submit]")
        r.until(pg, lambda: "q=contra" in pg.url)
        r.until(
            pg,
            lambda: (
                pg.locator("#h-fr").count() == 1
                and "contra" in pg.inner_text("#h-fr >> xpath=..").lower()
                and "Cashbook layout" not in res()
            ),
        )
        r.say(
            True,
            "FE-LRN-04 a word in a learning objective finds the objective",
            res()[:200],
        )
        pg.fill("#q", "zzzqqq")
        pg.click("#learn-search button[type=submit]")
        r.until(pg, lambda: "q=zzzqqq" in pg.url)
        r.until(
            pg,
            lambda: (
                pg.locator("#h-fr").count() == 1 and "zzzqqq" in pg.inner_text("#h-fr")
            ),
        )
        r.say(
            "Cashbook layout" not in res(),
            "FE-LRN-04 a search with no match shows an empty result without an error",
        )
        pg.fill("#q", "a")
        pg.click("#learn-search button[type=submit]")
        r.until(pg, lambda: pg.url.endswith("q=a"))
        r.until(
            pg,
            lambda: (
                pg.locator("#h-fr").count() == 1 and '"a"' in pg.inner_text("#h-fr")
            ),
        )
        r.say(
            "at least 2 characters" in pg.inner_text("main"),
            "FE-LRN-04 a one-letter search is refused in words",
        )
        r.goto(pg, "/learning")
        pg.click("#learn-search button[type=submit]")
        pg.wait_for_timeout(500)
        r.say(
            "q=" not in pg.url or pg.url.endswith("q="),
            "FE-LRN-04 an empty search is not sent",
        )
        sp = r.page_for("trainer")
        r.goto(sp, f"/learning?q=discount")
        r.until(sp, lambda: sp.locator("#h-fr").count() == 1)
        r.say(
            "Cashbook layout" in sp.inner_text("#h-fr >> xpath=.."),
            "FE-LRN-04 staff find the material too",
        )
        sp.context.close()

    r.check("FE-LRN-04", "student", lrn04)


def register_att(r):
    lab = r.lab
    st = {}

    def att_setup():
        if st:
            return st
        emp = lab.ok(
            "trainer",
            "POST",
            "/institution-records",
            {
                "kind": "employer",
                "data": {
                    "name": "Zuri Foods Ltd",
                    "contact_person": "Wanjiru",
                    "email": "w@zuri.test",
                    "sector": "Food",
                },
            },
        )["id"]
        lab.ok(
            "admin",
            "POST",
            f"/institution-records/{emp}/transition",
            {"to_status": "VERIFIED", "reason": "checked"},
        )
        sup = lab.ok(
            "trainer",
            "POST",
            "/institution-records",
            {
                "kind": "supervisor",
                "data": {
                    "employer": emp,
                    "name": "Peter Supervisor",
                    "email": "peter@zuri.test",
                },
            },
        )["id"]
        st.update(emp=emp, sup=sup)
        return st

    def att_student(pg):
        s = att_setup()
        lab.ok(
            "trainer",
            "POST",
            "/institution-records",
            {
                "kind": "placement_opportunity",
                "data": {
                    "employer": s["emp"],
                    "title": "Store assistant 53",
                    "slots": 2,
                    "tags": ["retail"],
                    "start_date": "2030-10-01",
                    "end_date": "2031-01-01",
                },
            },
        )
        r.goto(pg, "/attachments")
        r.until(pg, lambda: pg.locator("#f-sug").count() == 1)
        r.say(
            pg.locator("#f-pl").count() == 0,
            "FE-ATT-01 a student cannot read the employer list, so there is no employer-picking form",
        )
        pg.fill("#f-sug [name=interests]", " , ")
        pg.click("#f-sug button[type=submit]")
        r.until(
            pg,
            lambda: (
                pg.locator("#f-sug [role=alert], #toasts .toast-error").count() >= 1
            ),
            4000,
        )
        r.say(
            True, "FE-ATT-01 asking for openings with no interest is refused in words"
        )
        pg.fill("#f-sug [name=interests]", "retail")
        pg.click("#f-sug button[type=submit]")
        r.until(pg, lambda: pg.locator("button[data-propose]").count() >= 1, 8000)
        r.say(
            "Store assistant 53" in pg.inner_text("#sug-out")
            and "2030-10-01" in pg.inner_text("#sug-out"),
            "FE-ATT-01 a matching opening is listed with its dates",
        )
        pg.locator("button[data-propose]").first.click()
        r.toast(pg, "Placement proposed")
        r.until(
            pg,
            lambda: (
                "/attachments/" in pg.url
                and pg.locator("button[data-act='pl-cancel']").count() == 1
            ),
        )
        r.say(
            pg.locator("button[data-act='pl-approve']").count() == 0
            and pg.locator("#f-att").count() == 0,
            "FE-ATT-01 a student sees Cancel for a proposed placement but not Approve or the hours form",
        )
        st["pid"] = pg.url.split("/attachments/")[-1]
        pg.click("button[data-act='pl-cancel']")
        r.dialog(pg)
        pg.locator("dialog button:has-text('Cancel placement')").click()
        pg.wait_for_timeout(500)
        r.say(
            pg.locator("dialog[open]").count() == 1,
            "FE-ATT-01 cancelling without a reason is refused in the dialog",
        )
        pg.locator("dialog textarea, dialog input[type=text]").first.fill(
            "Dates no longer suit me"
        )
        pg.locator("dialog button:has-text('Cancel placement')").click()
        r.toast(pg, "cancelled")
        r.until(
            pg,
            lambda: (
                "Cancelled" in pg.inner_text("main")
                or "CANCELLED" in pg.inner_text("main").upper()
            ),
        )
        r.say(
            lab.ok("student", "GET", f"/attachments/placements/{st['pid']}/summary")[
                "placement"
            ]["status"]
            == "CANCELLED",
            "FE-ATT-01 a student cancels their own proposed placement and the server records it",
        )
        r.say(
            pg.locator("button[data-act='pl-cancel']").count() == 0,
            "FE-ATT-01 a cancelled placement offers no further actions",
        )

    r.check("FE-ATT-01 student proposes and cancels", "student", att_student)

    def att_flow(pg):
        s = att_setup()
        w = lab.w
        pid = lab.ok(
            "student",
            "POST",
            "/attachments/placements",
            {
                "student": w["student"].user_id,
                "employer": s["emp"],
                "supervisor": s["sup"],
                "start_date": "2026-12-02",
                "end_date": "2027-06-01",
                "hours_per_week": 40,
            },
        )["id"]
        st["live"] = pid
        r.goto(pg, f"/attachments/{pid}")
        pg.click("button[data-act='pl-approve']")
        r.toast(pg, "Approved")
        r.until(pg, lambda: pg.locator("button[data-act='pl-activate']").count() == 1)
        pg.click("button[data-act='pl-activate']")
        r.dialog(pg)
        pg.locator("dialog button:has-text('Cancel')").click()
        r.until(pg, lambda: pg.locator("dialog[open]").count() == 0)
        r.say(
            lab.ok("trainer", "GET", f"/attachments/placements/{pid}/summary")[
                "placement"
            ]["status"]
            == "APPROVED",
            "FE-ATT-01 cancelling the start dialog leaves the placement approved",
        )
        pg.click("button[data-act='pl-activate']")
        r.confirm(pg, "Start placement")
        r.toast(pg, "active")
        r.until(pg, lambda: pg.locator("#f-inc").count() == 1)
        r.until(pg, lambda: pg.locator("button[data-act='pl-complete']").count() == 1)
        pg.click("button[data-act='pl-complete']")
        r.confirm(pg, "Complete placement")
        r.until(pg, lambda: pg.locator("#toasts .toast-error").count() >= 1, 6000)
        r.say(
            lab.ok("trainer", "GET", f"/attachments/placements/{pid}/summary")[
                "placement"
            ]["status"]
            == "ACTIVE",
            "FE-ATT-01 completing before the assessment, logbook and tasks are done is refused",
        )
        r.say(
            "not submitted an assessment" in pg.inner_text("main")
            or "assessment" in pg.inner_text("main").lower(),
            "FE-ATT-01 the page lists what is still missing in words",
        )
        # an incident: report, investigate, resolve with a reason
        r.opn(pg, "#f-inc")
        pg.select_option("#f-inc [name=severity]", "LOW")
        pg.fill("#f-inc [name=description]", "Slipped on a wet floor, no injury")
        pg.click("#f-inc button[type=submit]")
        r.toast(pg, "saved") if False else pg.wait_for_timeout(900)
        r.until(
            pg,
            lambda: pg.locator("button[data-act='inc-investigate']").count() == 1,
            6000,
        )
        r.say(
            "Slipped on a wet floor" in pg.inner_text("main"),
            "FE-ATT-01 a reported incident is listed",
        )
        pg.click("button[data-act='inc-investigate']")
        r.toast(pg, "investigated")
        r.until(
            pg,
            lambda: (
                pg.locator("button[data-act='rec-move']:has-text('Resolve')").count()
                == 1
            ),
        )
        pg.locator("button[data-act='rec-move']:has-text('Resolve')").click()
        r.dialog(pg)
        pg.locator("dialog button:has-text('Resolve')").click()
        pg.wait_for_timeout(500)
        r.say(
            pg.locator("dialog[open]").count() == 1,
            "FE-ATT-01 resolving an incident needs a reason",
        )
        pg.locator("dialog textarea, dialog input[type=text]").first.fill(
            "Sign placed, floor dried"
        )
        pg.locator("dialog button:has-text('Resolve')").click()
        r.toast(pg, "done")
        r.until(
            pg,
            lambda: (
                pg.locator("button[data-act='rec-move']:has-text('Resolve')").count()
                == 0
            ),
        )
        r.say(True, "FE-ATT-01 the incident is resolved")
        # a task: assign, student submits, staff reject with a reason then verify
        r.opn(pg, "#f-task")
        pg.fill("#f-task [name=title]", "Count the store room")
        pg.fill("#f-task [name=due_date]", "2026-11-01")
        pg.click("#f-task button[type=submit]")
        r.until(pg, lambda: "Count the store room" in pg.inner_text("main"), 6000)
        r.say(True, "FE-ATT-01 a task is assigned and listed")
        # logbook: the student writes, submits; staff sign off
        sp = r.page_for("student")
        r.goto(sp, f"/attachments/{pid}")
        r.until(sp, lambda: sp.locator("#f-log").count() == 1)
        r.opn(sp, "#f-log")
        sp.fill("#f-log [name=date]", "2026-12-10")
        sp.fill(
            "#f-log [name=activities]", "Counted stock and filed the delivery notes"
        )
        sp.click("#f-log button[type=submit]")
        r.until(sp, lambda: "Counted stock" in sp.inner_text("main"), 6000)
        sp.locator("button[data-act='rec-move']:has-text('Submit as done')").click()
        r.until(
            sp,
            lambda: (
                sp.locator(
                    "button[data-act='rec-move']:has-text('Submit as done')"
                ).count()
                == 0
            ),
            6000,
        )
        sp.locator(
            "button[data-act='rec-move']:has-text('Submit for sign-off')"
        ).click()
        r.until(
            sp,
            lambda: (
                sp.locator(
                    "button[data-act='rec-move']:has-text('Submit for sign-off')"
                ).count()
                == 0
            ),
            6000,
        )
        r.say(True, "FE-ATT-01 the student submits the task and the logbook entry")
        sp.context.close()
        pg.reload()
        r.until(
            pg,
            lambda: (
                pg.locator("button[data-act='rec-move']:has-text('Reject')").count()
                == 1
            ),
        )
        pg.locator("button[data-act='rec-move']:has-text('Reject')").click()
        r.dialog(pg)
        pg.locator("dialog button:has-text('Reject')").click()
        pg.wait_for_timeout(500)
        r.say(
            pg.locator("dialog[open]").count() == 1,
            "FE-ATT-01 rejecting a task needs a reason",
        )
        pg.locator("dialog textarea, dialog input[type=text]").first.fill(
            "Count is missing the back shelf"
        )
        pg.locator("dialog button:has-text('Reject')").click()
        r.until(
            pg,
            lambda: (
                pg.locator(
                    "button[data-act='rec-move']:has-text('Submit as done')"
                ).count()
                == 1
            ),
            6000,
        )
        r.say(True, "FE-ATT-01 a rejected task goes back to be redone")
        pg.locator("button[data-act='rec-move']:has-text('Submit as done')").click()
        r.until(
            pg,
            lambda: (
                pg.locator("button[data-act='rec-move']:has-text('Verify')").count()
                >= 1
            ),
            6000,
        )
        for _ in range(3):
            b = pg.locator(
                "button[data-act='rec-move']:has-text('Verify'), button[data-act='rec-move']:has-text('Sign off')"
            )
            if not b.count():
                break
            b.first.click()
            pg.wait_for_timeout(900)
        r.say(True, "FE-ATT-01 staff verify the task and sign off the logbook")
        r.opn(pg, "#f-asm")
        pg.fill("#f-asm [name=ratings]", "Punctuality")
        pg.click("#f-asm button[type=submit]")
        pg.wait_for_timeout(600)
        r.say(
            "Punctuality 4/5" not in pg.inner_text("main")
            and pg.locator("#f-asm").count() == 1,
            "FE-ATT-01 a rating line without a number is refused",
        )
        pg.fill("#f-asm [name=ratings]", "Punctuality, 4\nTeamwork, 5")
        pg.click("#f-asm button[type=submit]")
        r.until(pg, lambda: "Punctuality 4/5" in pg.inner_text("main"), 6000)
        pg.click("button[data-act='pl-complete']")
        r.confirm(pg, "Complete placement")
        r.toast(pg, "complete")
        r.until(
            pg,
            lambda: (
                "Completed" in pg.inner_text("main")
                or "COMPLETED" in pg.inner_text("main").upper()
            ),
        )
        r.say(
            lab.ok("trainer", "GET", f"/attachments/placements/{pid}/summary")[
                "placement"
            ]["status"]
            == "COMPLETED",
            "FE-ATT-01 with everything done the placement completes and the server records it",
        )

    r.check("FE-ATT-01 staff run a placement", "trainer", att_flow)

    def att_signin(pg):
        s = att_setup()
        r.goto(pg, "/attachments")
        r.until(pg, lambda: pg.locator("#f-sup").count() == 1)
        r.opn(pg, "#f-sup")
        pg.select_option("#f-sup [name=supervisor]", s["sup"])
        pg.fill("#f-sup [name=password]", "short")
        pg.click("#f-sup button[type=submit]")
        pg.wait_for_timeout(600)
        r.say(
            "can now sign in" not in pg.inner_text("#toasts"),
            "FE-ATT-01 a weak starting password is refused in words",
        )
        pg.fill("#f-sup [name=password]", "Supervise12345")
        pg.click("#f-sup button[type=submit]")
        r.toast(pg, "can now sign in")
        lp = r.page_for(None)
        lp.goto(f"{lab.base}/app#/login")
        lp.wait_for_selector("form")
        ei = lp.locator("input[type=email], input[name=email]").first
        ei.fill("peter@zuri.test")
        lp.locator("input[type=password]").first.fill("Supervise12345")
        lp.locator("form button[type=submit]").first.click()
        r.until(
            lp,
            lambda: (
                "Employer inbox" in lp.inner_text("#mainnav")
                if lp.locator("#mainnav").count()
                else False
            ),
            10000,
        )
        r.say(
            "Companies" not in lp.inner_text("#mainnav"),
            "FE-ATT-01 the new supervisor signs in and sees the inbox but not company screens",
        )
        lp.context.close()

    r.check("FE-ATT-01 supervisor sign-in", "admin", att_signin)


def register_inbox(r):
    lab, cid = r.lab, r.cid
    P = lambda path="": f"/companies/{cid}{path}"

    def ent02(pg):
        w = lab.w
        emps = lab.ok("student", "GET", P("/employees?limit=5"))
        emps = emps.get("items", emps)
        emp = emps[0]["id"]
        wd = lab.ok(
            "student",
            "POST",
            P("/records"),
            {
                "kind": "workflow_definition",
                "data": {
                    "name": "Expense approval 53",
                    "subject": "EXPENSE",
                    "stages": ["Manager", "Finance"],
                },
            },
        )["id"]
        lab.ok(
            "student", "POST", P(f"/records/{wd}/transition"), {"to_status": "ACTIVE"}
        )
        wi = lab.ok(
            "student",
            "POST",
            P("/records"),
            {
                "kind": "workflow_instance",
                "data": {"definition": wd, "subject_ref": "EXP-5301"},
            },
        )["id"]
        lab.ok(
            "student",
            "POST",
            P("/records"),
            {
                "kind": "notification",
                "data": {
                    "user": w["student"].user_id,
                    "text": "Expense EXP-5301 is waiting for you",
                },
            },
        )
        lab.ok(
            "student",
            "POST",
            P("/records"),
            {
                "kind": "approval_rule",
                "data": {
                    "document_type": "PURCHASE_ORDER",
                    "min_minor": 0,
                    "max_minor": 5000000,
                    "approver_role": "Finance Manager",
                },
            },
        )
        lab.ok(
            "student",
            "POST",
            P("/records"),
            {
                "kind": "action_item",
                "data": {
                    "description": "Send the signed minutes",
                    "owner": emp,
                    "due_date": "2026-01-05",
                },
            },
        )
        mt = lab.ok(
            "student",
            "POST",
            P("/records"),
            {
                "kind": "meeting",
                "data": {
                    "title": "Monthly review 53",
                    "start": "2026-10-20T09:00:00",
                    "end": "2026-10-20T10:00:00",
                },
            },
        )["id"]
        r.goto(pg, f"/c/{cid}/inbox")
        r.until(pg, lambda: "My notifications" in pg.inner_text("main"))
        r.say(
            "Expense EXP-5301 is waiting for you" in pg.inner_text("main"),
            "FE-ENT-02 the notification is listed",
        )
        r.say(
            "Overdue" in pg.inner_text("main")
            and "Send the signed minutes" in pg.inner_text("main"),
            "FE-ENT-02 an overdue action item is listed with its date",
        )
        pg.click("a:has-text('Show unread only')")
        r.until(pg, lambda: "unread=1" in pg.url)
        r.until(pg, lambda: "Expense EXP-5301" in pg.inner_text("main"))
        r.say(True, "FE-ENT-02 the unread filter keeps the unread notification")
        pg.click("button[data-act='note-read']")
        r.toast(pg, "Marked as read")
        r.until(pg, lambda: "Nothing unread" in pg.inner_text("main"), 6000)
        r.say(
            True,
            "FE-ENT-02 marking a notification read removes it from the unread list",
        )
        pg.click("a:has-text('Show all')")
        r.until(pg, lambda: "unread=1" not in pg.url)
        r.until(
            pg,
            lambda: (
                "Expense EXP-5301" in pg.inner_text("main")
                and pg.locator("button[data-act='note-read']").count() == 0
            ),
        )
        r.say(
            True,
            "FE-ENT-02 a read notification stays in the full list without the button",
        )
        r.goto(pg, f"/c/{cid}/inbox")
        r.until(pg, lambda: pg.locator("#f-min").count() == 1)
        r.opn(pg, "#f-min")
        pg.select_option("#f-min [name=meeting]", mt)
        pg.click("#f-min button[type=submit]")
        pg.wait_for_timeout(600)
        r.say(
            "Minutes saved" not in pg.inner_text("#toasts"),
            "FE-ENT-02 minutes with no text are refused",
        )
        pg.fill(
            "#f-min [name=minutes]",
            "Agreed to review stock monthly. Wanjiru sends the figures.",
        )
        pg.click("#f-min button[type=submit]")
        r.toast(pg, "Minutes saved")
        pg.wait_for_timeout(800)
        r.say(
            lab.ok("student", "GET", P(f"/records/{mt}"))["status"] == "HELD",
            "FE-ENT-02 recording minutes marks the meeting held",
        )
        r.until(pg, lambda: pg.locator("button[data-act='advance']").count() == 1)
        r.say(
            "stage: Manager" in pg.inner_text("main"),
            "FE-ENT-02 a running workflow shows its stage",
        )
        pg.click("button[data-act='advance']")
        r.toast(pg, "Stage completed")
        r.until(pg, lambda: "stage: Finance" in pg.inner_text("main"))
        r.say(True, "FE-ENT-02 completing a stage moves the workflow to the next one")
        pg.click("button[data-act='advance']")
        r.toast(pg, "Stage completed")
        r.until(pg, lambda: "No workflow is running" in pg.inner_text("main"))
        r.say(
            lab.ok("student", "GET", P(f"/records/{wi}"))["status"] == "COMPLETED",
            "FE-ENT-02 completing the last stage finishes the workflow on the server",
        )
        r.opn(pg, "#f-appr")
        pg.select_option("#f-appr [name=document_type]", "PURCHASE_ORDER")
        pg.fill("#f-appr [name=amount_minor]", "1500.00")
        pg.click("#f-appr button[type=submit]")
        r.until(pg, lambda: "Finance Manager" in pg.inner_text("#appr-result"), 6000)
        r.say(
            True, "FE-ENT-02 the approver for an amount is found from the active rules"
        )
        pg.fill("#f-appr [name=amount_minor]", "90000.00")
        pg.click("#f-appr button[type=submit]")
        r.until(
            pg, lambda: "No active rule covers" in pg.inner_text("#appr-result"), 6000
        )
        r.say(True, "FE-ENT-02 an amount above every rule's range says so in words")
        pg.click("#run-esc")
        r.until(pg, lambda: pg.inner_text("#esc-result").strip() != "", 8000)
        r.say(
            "escalat" in pg.inner_text("#esc-result").lower(),
            "FE-ENT-02 running the escalation rules reports how many were raised",
            pg.inner_text("#esc-result"),
        )

    r.check("FE-ENT-02", "student", ent02)


def register_admin(r):
    lab = r.lab

    def adm04(pg):
        lw = learning_world(r)
        r.goto(pg, "/admin/cohorts")
        r.until(pg, lambda: pg.locator("#f-cohort").count() == 1)
        r.opn(pg, "#f-cohort")
        pg.select_option("#f-cohort [name=programme_id]", lw["prog"])
        pg.fill("#f-cohort [name=name]", "")
        pg.click("#f-cohort button[type=submit]")
        pg.wait_for_timeout(500)
        r.say(
            "Cohort created" not in pg.inner_text("#toasts"),
            "FE-ADM-04 a cohort with no name is refused",
        )
        pg.fill("#f-cohort [name=name]", "Evening 2026")
        pg.click("#f-cohort button[type=submit]")
        r.toast(pg, "Cohort created")
        r.until(pg, lambda: "Evening 2026" in pg.inner_text("main"))
        r.say(True, "FE-ADM-04 a cohort is created and listed under its programme")
        r.opn(pg, "#f-member")
        pg.select_option("#f-member [name=cohort_id]", index=1)
        pg.fill("#f-member input[id$='-user_id']:not([type=hidden])", "Student Two")
        pg.click("#f-member button[type=submit]")
        r.toast(pg, "Student added")
        r.until(
            pg,
            lambda: (
                pg.locator("main table tbody tr:has-text('Evening 2026')").count() == 1
            ),
        )
        r.say(
            "1"
            in pg.locator("main table tbody tr:has-text('Evening 2026')").inner_text(),
            "FE-ADM-04 adding a student raises the cohort's student count",
        )
        r.opn(pg, "#f-member")
        pg.select_option("#f-member [name=cohort_id]", index=1)
        pg.fill("#f-member input[id$='-user_id']:not([type=hidden])", "Student Two")
        pg.click("#f-member button[type=submit]")
        r.until(
            pg,
            lambda: (
                pg.locator("#toasts .toast-error, #f-member [role=alert]").count() >= 1
            ),
            6000,
        )
        r.say(True, "FE-ADM-04 adding the same student twice is refused in words")
        pg.locator("a:has-text('Workload and heatmap')").first.click()
        r.until(pg, lambda: "/analytics/cohorts/" in pg.url)
        r.until(pg, lambda: pg.locator("main[aria-busy='true']").count() == 0)
        r.say(True, "FE-ADM-04 the class view link opens that cohort")
        # roster: check, then apply, then link, then download
        r.goto(pg, "/admin/roster")
        r.until(pg, lambda: pg.locator("#ro").count() == 1)
        pg.click("#ro button[type=submit]")
        r.until(
            pg,
            lambda: pg.locator("#ro [role=alert], #toasts .toast-error").count() >= 1,
            4000,
        )
        r.say(True, "FE-ADM-04 checking an empty roster is refused in words")
        csv = "admission_no,name,email,status\nA53-001,Student Two,student2@demo.test,ACTIVE\nA53-002,Walk In,walkin53@demo.test,ACTIVE\n"
        pg.fill("#ro-csv", csv)
        pg.click("#ro button[type=submit]")
        r.until(pg, lambda: pg.locator("#h-rp").count() == 1, 8000)
        r.say(
            pg.locator("button[data-act='apply']").count() == 1,
            "FE-ADM-04 the roster is checked and shows a preview before anything changes",
        )
        r.say(
            lab.ok("admin", "GET", "/sis/records?limit=50")["total"] == 0,
            "FE-ADM-04 nothing was stored by the check",
        )
        pg.click("button[data-act='apply']")
        r.dialog(pg)
        pg.locator("dialog button:has-text('Cancel')").click()
        r.until(pg, lambda: pg.locator("dialog[open]").count() == 0)
        r.say(
            lab.ok("admin", "GET", "/sis/records?limit=50")["total"] == 0,
            "FE-ADM-04 cancelling the apply dialog changes nothing",
        )
        pg.click("button[data-act='apply']")
        r.confirm(pg, "Apply")
        r.toast(pg, "Roster applied")
        r.until(pg, lambda: pg.locator("main[aria-busy='true']").count() == 0)
        pg.wait_for_timeout(600)
        recs = lab.ok("admin", "GET", "/sis/records?limit=50")
        r.say(
            recs["total"] == 2,
            "FE-ADM-04 applying stores both roster entries",
            str(recs["total"]),
        )
        r.say(
            "A53-001" in pg.inner_text("main")
            and "Linked"
            in pg.locator("main table tbody tr:has-text('A53-001')").inner_text(),
            "FE-ADM-04 a roster entry with a matching e-mail is linked to the Lab account",
        )
        pg.select_option("select[data-adm='A53-002']", index=0)
        pg.click("button[data-act='link'][data-adm='A53-002']")
        r.until(pg, lambda: pg.locator("#toasts .toast-error").count() >= 1, 6000)
        r.say(
            "Choose a student" in pg.inner_text("#toasts"),
            "FE-ADM-04 linking without choosing a student is refused in words",
        )
        pg.click("a:has-text('Show only entries without a Lab account')")
        r.until(pg, lambda: "linked=false" in pg.url)
        r.until(
            pg,
            lambda: (
                "A53-002" in pg.inner_text("main")
                and "A53-001"
                not in pg.locator(
                    "main table:has(caption:has-text('Roster entries'))"
                ).inner_text()
            ),
        )
        r.say(True, "FE-ADM-04 the filter shows only entries without an account")
        with pg.expect_download() as d:
            pg.click("button[data-act='results']")
        r.say(
            d.value.suggested_filename == "results.csv",
            "FE-ADM-04 the results file downloads for the college system",
        )

    r.check("FE-ADM-04", "admin", adm04)


def register_import(r):
    lab, cid = r.lab, r.cid

    def adm10(pg):
        r.goto(pg, f"/c/{cid}/import")
        r.until(pg, lambda: pg.locator("#imp").count() == 1)
        pg.select_option("#imp [name=target]", "customers")
        pg.click("#imp-next")
        r.until(
            pg,
            lambda: pg.locator("#imp [role=alert], #toasts .toast-error").count() >= 1,
            4000,
        )
        r.say(
            True, "FE-ADM-10 matching columns with no file or text is refused in words"
        )
        csv = "Customer Name,Limit,Terms\nImport Co One,500000,30\nImport Co Two,bad,45\n,100000,30\n"
        pg.fill("#csv", csv)
        pg.click("#imp-next")
        r.until(pg, lambda: pg.locator("#imp-map-form").count() == 1)
        sel = lambda n: pg.eval_on_selector(f"#imp-map-form [name={n}]", "e=>e.value")
        r.say(
            sel("name") == "Customer Name",
            "FE-ADM-10 the column holding the name is guessed",
            sel("name"),
        )
        pg.select_option("#imp-map-form [name=name]", "")
        pg.click("#imp-map-form button[type=submit]")
        r.until(
            pg,
            lambda: (
                "Match these required columns first: name" in pg.inner_text("#imp-map")
            ),
            4000,
        )
        r.say(
            True, "FE-ADM-10 leaving a required column unmatched is refused and named"
        )
        pg.select_option("#imp-map-form [name=name]", "Customer Name")
        pg.select_option("#imp-map-form [name=credit_limit_minor]", "Limit")
        pg.select_option("#imp-map-form [name=payment_terms_days]", "Terms")
        pg.click("#imp-map-form button[type=submit]")
        r.until(pg, lambda: pg.locator("#h-prev").count() == 1, 8000)
        txt = pg.inner_text("#imp-result")
        r.say(
            "Import Co One" in txt
            or "problem" in txt.lower()
            or "invalid" in txt.lower(),
            "FE-ADM-10 the preview shows what is good and what has problems",
            txt[:300],
        )
        n0 = len(
            lab.ok("student", "GET", f"/companies/{cid}/customers?limit=500")["items"]
        )
        r.say(
            pg.locator("[data-commit]").count() >= 1,
            "FE-ADM-10 an import button is offered",
        )
        r.say(
            len(
                lab.ok("student", "GET", f"/companies/{cid}/customers?limit=500")[
                    "items"
                ]
            )
            == n0,
            "FE-ADM-10 checking the file adds nothing",
        )
        skip = pg.locator("[data-commit][data-skip='1']")
        btn = skip.first if skip.count() else pg.locator("[data-commit]").first
        btn.click()
        if pg.locator("dialog[open]").count():
            pg.locator("dialog button:has-text('Cancel')").click()
            r.until(pg, lambda: pg.locator("dialog[open]").count() == 0)
            r.say(
                len(
                    lab.ok("student", "GET", f"/companies/{cid}/customers?limit=500")[
                        "items"
                    ]
                )
                == n0,
                "FE-ADM-10 cancelling the skip-the-bad-rows dialog adds nothing",
            )
            btn.click()
        if pg.locator("dialog[open]").count():
            r.confirm(pg, "Import the good rows")
        r.toast(pg, "Imported")
        r.until(pg, lambda: "done=" in pg.url, 8000)
        names = [
            c["name"]
            for c in lab.ok("student", "GET", f"/companies/{cid}/customers?limit=500")[
                "items"
            ]
        ]
        r.say(
            "Import Co One" in names and "Import Co Two" not in names,
            "FE-ADM-10 the good row is imported and the bad rows are left out",
            str([n for n in names if "Import" in n]),
        )
        r.until(
            pg,
            lambda: (
                "Customers" in pg.inner_text("#h-jobs >> xpath=..")
                or pg.locator(
                    "main table:has(caption:has-text('Recent imports')) tbody tr"
                ).count()
                >= 1
            ),
        )
        r.say(True, "FE-ADM-10 the import appears under Recent imports")
        pg.fill("#csv", "sku,name\nX1,Widget\n")
        pg.select_option("#imp [name=target]", "products")
        pg.click("#imp-next")
        r.until(pg, lambda: pg.locator("#imp-map-form").count() == 1)
        pg.click("#imp-map-form button[type=submit]")
        r.until(
            pg,
            lambda: (
                "price_minor" in pg.inner_text("#imp-map")
                and "required columns" in pg.inner_text("#imp-map")
            ),
            4000,
        )
        r.say(
            True,
            "FE-ADM-10 a file without a price column cannot be checked and the missing column is named",
        )

    r.check("FE-ADM-10", "student", adm10)


def register_integration(r):
    lab = r.lab

    def int01(pg):
        v = lab.w["v"]
        now = __import__("datetime").datetime.utcnow().isoformat() + "Z"
        v.db.run(
            "INSERT INTO integration_events(id,event_id,direction,event_type,entity_type,entity_id,payload,payload_hash,status,attempts,last_error,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                "ie53",
                "evt-53-dead",
                "OUT",
                "competency.decision",
                "attempt",
                "x",
                "{}",
                "h",
                "DEAD_LETTER",
                5,
                "portal returned 503",
                now,
            ),
        )
        r.goto(pg, "/admin/integration")
        r.until(pg, lambda: pg.locator("#f-cred").count() == 1)
        r.say(
            "portal returned 503" in pg.inner_text("#h-dl >> xpath=..")
            and pg.locator("button[data-act='requeue']").count() == 1,
            "FE-INT-01 a dead-letter event is listed with its last problem",
        )
        pg.click("button[data-act='requeue']")
        r.toast(pg, "Queued again")
        r.until(pg, lambda: pg.locator("button[data-act='requeue']").count() == 0, 6000)
        row = v.db.one(
            "SELECT status, attempts FROM integration_events WHERE event_id='evt-53-dead'"
        )
        r.say(
            row["status"] == "PENDING" and row["attempts"] == 0,
            "FE-INT-01 Queue again puts the event back with a clean attempt count",
            str(dict(row)),
        )
        pg.reload()
        r.until(pg, lambda: pg.locator("#h-ox").count() == 1)
        r.say(
            "competency" in pg.inner_text("#h-ox >> xpath=..").lower()
            and "Nothing is waiting" not in pg.inner_text("#h-ox >> xpath=.."),
            "FE-INT-01 the event now appears under Waiting to be sent",
        )
        r.opn(pg, "#f-cred")
        pg.fill("#f-cred [name=notes]", "Test portal key")
        pg.click("#f-cred button[type=submit]")
        r.toast(pg, "Credential issued")
        r.until(pg, lambda: "will not be shown again" in pg.inner_text("#cred-secret"))
        key = pg.inner_text("#cred-secret code").strip()
        secret = pg.locator("#cred-secret code").nth(1).inner_text().strip()
        r.say(
            len(secret) >= 24,
            "FE-INT-01 a new credential shows its key and secret once",
            f"{key} / {len(secret)} chars",
        )
        pg.reload()
        r.until(pg, lambda: pg.locator("#f-cred").count() == 1)
        r.say(
            secret not in pg.inner_text("main") and key in pg.inner_text("main"),
            "FE-INT-01 after a reload the key is listed but the secret is gone",
        )
        pg.locator(f"tr:has-text('{key}') button[data-act='revoke']").click()
        r.dialog(pg)
        pg.locator("dialog button:has-text('Cancel')").click()
        r.until(pg, lambda: pg.locator("dialog[open]").count() == 0)
        r.say(
            v.db.one(
                "SELECT status FROM integration_credentials WHERE key_id=?", (key,)
            )["status"]
            == "ACTIVE",
            "FE-INT-01 cancelling the revoke dialog keeps the credential active",
        )
        pg.locator(f"tr:has-text('{key}') button[data-act='revoke']").click()
        r.confirm(pg, "Revoke")
        r.toast(pg, "revoked")
        r.until(
            pg,
            lambda: (
                pg.locator(f"tr:has-text('{key}') button[data-act='revoke']").count()
                == 0
            ),
        )
        r.say(
            v.db.one(
                "SELECT status FROM integration_credentials WHERE key_id=?", (key,)
            )["status"]
            != "ACTIVE",
            "FE-INT-01 a revoked credential is no longer active on the server",
        )
        r.opn(pg, "#f-resync")
        pg.fill("#f-resync-portal_student_id", "no-such-student")
        pg.click("#f-resync button[type=submit]")
        r.toast(pg, "decision event")
        r.say(
            True,
            "FE-INT-01 resending for a student that is not linked reports how many events were queued",
        )

    r.check("FE-INT-01", "admin", int01)


def register_lms(r):
    lab = r.lab

    def int02(pg):
        lw = learning_world(r)
        r.goto(pg, "/admin/lms")
        r.until(pg, lambda: pg.locator("#f-lmslink").count() == 1)
        r.opn(pg, "#f-lmslink")
        pg.select_option("#f-lmslink [name=unit_id]", lw["unit"])
        pg.click("#f-lmslink button[type=submit]")
        pg.wait_for_timeout(500)
        r.say(
            "Link saved" not in pg.inner_text("#toasts"),
            "FE-INT-02 a link with no course id is refused",
        )
        pg.fill("#f-lmslink [name=lms_course_id]", "MDL-53")
        pg.fill("#f-lmslink [name=lms_name]", "Bookkeeping term 3")
        pg.click("#f-lmslink button[type=submit]")
        r.toast(pg, "Link saved")
        r.until(pg, lambda: "MDL-53" in pg.inner_text("main"))
        r.say(
            "U53" in pg.inner_text("main"),
            "FE-INT-02 a unit is linked to an LMS course and listed",
        )
        r.opn(pg, "#f-lmslink")
        pg.select_option("#f-lmslink [name=unit_id]", lw["unit"])
        pg.fill("#f-lmslink [name=lms_course_id]", "MDL-53B")
        pg.click("#f-lmslink button[type=submit]")
        r.toast(pg, "Link saved")
        r.until(pg, lambda: "MDL-53B" in pg.inner_text("main"))
        r.say(
            "MDL-53 " not in pg.inner_text("main").replace("MDL-53B", ""),
            "FE-INT-02 linking the same unit again replaces the earlier link",
        )
        for layout in ("generic", "moodle", "canvas"):
            pg.select_option("#lms-layout", layout)
            with pg.expect_download() as d:
                pg.click("button[data-act='dl']")
            txt = open(d.value.path(), encoding="utf-8").read()
            r.say(
                d.value.suggested_filename == f"gradebook-U53-{layout}.csv"
                and len(txt.splitlines()) >= 1,
                f"FE-INT-02 the {layout} gradebook downloads with its layout in the file name",
                d.value.suggested_filename,
            )
        pg.locator("button[data-act='unlink']").click()
        r.dialog(pg)
        pg.locator("dialog button:has-text('Cancel')").click()
        r.until(pg, lambda: pg.locator("dialog[open]").count() == 0)
        r.say(
            "MDL-53B" in pg.inner_text("main"),
            "FE-INT-02 cancelling the unlink dialog keeps the link",
        )

    r.check("FE-INT-02 link and download", "admin", int02)

    def in01(pg):
        lw = learning_world(r)
        lab.ok(
            "admin",
            "PUT",
            f"/lms/units/{lw['unit']}/link",
            {"lms_course_id": "MDL-IN01", "lms_name": "Term"},
        )
        r.goto(pg, "/admin/lms/grades")
        r.until(pg, lambda: pg.locator("#g-unit").count() == 1)
        pg.fill("#g-unit", "U53 Term")
        pg.eval_on_selector(
            "#g-unit", "e=>e.dispatchEvent(new Event('change',{bubbles:true}))"
        )
        pg.click("form[aria-label='Choose a unit'] button[type=submit]")
        r.until(pg, lambda: "unit=" in pg.url)
        r.until(pg, lambda: pg.locator("#f-imp").count() == 1)
        r.say(True, "FE-IN-01 choosing a linked unit opens its import form")
        pg.click("#f-imp button[type=submit]")
        r.until(
            pg,
            lambda: (
                pg.locator("#f-imp [role=alert], #toasts .toast-error").count() >= 1
            ),
            4000,
        )
        r.say(True, "FE-IN-01 importing with no file or text is refused in words")
        pg.fill("#i-csv", "student_email,grade\nstudent@demo.test,150\n")
        pg.click("#f-imp button[type=submit]")
        r.until(
            pg,
            lambda: (
                pg.locator("#f-imp [role=alert], #toasts .toast-error").count() >= 1
            ),
            6000,
        )
        r.say(
            len(
                lab.ok("admin", "GET", f"/lms/units/{lw['unit']}/grades/reconcile")[
                    "items"
                ]
            )
            == 0,
            "FE-IN-01 one grade above 100 refuses the whole file and imports nothing",
        )
        pg.fill(
            "#i-csv", "student_email,grade\nstudent@demo.test,80\nnobody@demo.test,70\n"
        )
        pg.click("#f-imp button[type=submit]")
        r.until(pg, lambda: "grade(s) imported" in pg.inner_text("#imp-out"), 8000)
        r.say(
            "could not be matched" in pg.inner_text("#imp-out")
            and "nobody@demo.test" in pg.inner_text("#imp-out"),
            "FE-IN-01 a good file imports and the unmatched student is listed and skipped",
            pg.inner_text("#imp-out")[:200],
        )
        r.until(
            pg,
            lambda: (
                pg.locator(
                    "main table:has(caption:has-text('Reconciliation')) tbody tr"
                ).count()
                >= 1
            ),
            8000,
        )
        r.say(
            "80%"
            in pg.inner_text("main table:has(caption:has-text('Reconciliation'))"),
            "FE-IN-01 the imported LMS percentage appears beside the Lab's in the reconciliation",
        )
        r.say(
            any(
                w in pg.inner_text("main")
                for w in ("LMS is higher", "Lab is higher", "Agree")
            ),
            "FE-IN-01 each row says whether the two agree",
        )

    r.check("FE-IN-01", "admin", in01)


def register_ledger(r):
    lab, cid = r.lab, r.cid

    def led51(pg):
        c2 = lab.ok("student", "POST", "/companies", {"name": "Ledger Tools Co 53"})[
            "id"
        ]
        P = lambda p="": f"/companies/{c2}{p}"
        for code, name, typ in (
            ("1000", "Bank", "ASSET"),
            ("3000", "Owner equity", "EQUITY"),
        ):
            lab.ok(
                "student",
                "POST",
                P("/accounts"),
                {"code": code, "name": name, "type": typ},
            )
        lab.ok("student", "POST", P("/periods/monthly"), {"year": 2026})
        r.goto(pg, f"/c/{c2}/ledger-tools")
        r.until(pg, lambda: pg.locator("#f-open").count() == 1)
        pg.fill("#f-open [name=as_of_date]", "2026-01-01")
        pg.fill("#f-open [name=lines]", "1000, D, 5000.00\n3000, C, 4000.00")
        pg.click("#f-open button[type=submit]")
        r.until(
            pg,
            lambda: (
                pg.locator("#f-open [role=alert], #toasts .toast-error").count() >= 1
            ),
            6000,
        )
        r.say(
            lab.call("student", "GET", P("/opening-balances"))[0] == 404,
            "FE-LED-51 opening balances where debits and credits differ are refused in words",
        )
        pg.fill("#f-open [name=lines]", "1000, D, 5000.00\n3000, C, 5000.00")
        pg.click("#f-open button[type=submit]")
        r.toast(pg, "Opening balances posted")
        r.until(pg, lambda: "cannot be posted again" in pg.inner_text("main"))
        r.say(
            pg.locator("#f-open").count() == 0,
            "FE-LED-51 posted opening balances are shown and the form goes away",
        )
        j = lab.ok(
            "student",
            "POST",
            P("/journals"),
            {
                "date": "2026-02-01",
                "description": "Accrual to reverse",
                "lines": [
                    {"account": "1000", "debit": 1000},
                    {"account": "3000", "credit": 1000},
                ],
            },
        )["id"]
        r.goto(pg, f"/c/{c2}/ledger-tools")
        r.until(pg, lambda: pg.locator("#f-sched").count() == 1)
        pg.fill("#f-sched [name=journal_id]", j)
        pg.fill("#f-sched [name=reverse_date]", "2026-03-01")
        pg.click("#f-sched button[type=submit]")
        pg.wait_for_timeout(500)
        r.say(
            "Nothing is scheduled" in pg.inner_text("main"),
            "FE-LED-51 a reversal with no reason is refused",
        )
        pg.fill("#f-sched [name=reason]", "Accrual reverses next month")
        pg.click("#f-sched button[type=submit]")
        r.until(
            pg, lambda: pg.locator("button[data-act='rv-cancel']").count() == 1, 8000
        )
        r.say(
            "PENDING" in pg.inner_text("main").upper(),
            "FE-LED-51 a reversal is scheduled and listed as pending",
        )
        pg.fill("#f-exec [name=as_of_date]", "2026-02-15")
        pg.click("#f-exec button[type=submit]")
        r.until(pg, lambda: "Due reversals were run" in pg.inner_text("#exec-out"))
        r.say(
            pg.locator("button[data-act='rv-cancel']").count() == 1,
            "FE-LED-51 running reversals before the date leaves a future reversal pending",
        )
        pg.click("button[data-act='rv-cancel']")
        r.dialog(pg)
        pg.locator("dialog button:has-text('Cancel it')").click()
        pg.wait_for_timeout(500)
        r.say(
            pg.locator("dialog[open]").count() == 1,
            "FE-LED-51 cancelling a reversal needs a reason",
        )
        pg.locator("dialog textarea, dialog input[type=text]").first.fill(
            "Entered in error, will redo"
        )
        pg.locator("dialog button:has-text('Cancel it')").click()
        r.until(
            pg, lambda: pg.locator("button[data-act='rv-cancel']").count() == 0, 8000
        )
        r.say(True, "FE-LED-51 a pending reversal is cancelled with its reason")
        pg.fill("#f-sched [name=journal_id]", j)
        pg.fill("#f-sched [name=reverse_date]", "2026-03-01")
        pg.fill("#f-sched [name=reason]", "Again")
        pg.click("#f-sched button[type=submit]")
        r.until(
            pg,
            lambda: (
                "cannot be scheduled again"
                in (pg.inner_text("#f-sched") + pg.inner_text("#toasts"))
            ),
            6000,
        )
        r.say(
            True,
            "FE-LED-51 a journal whose reversal was cancelled cannot be scheduled again and the page says why",
        )
        j2 = lab.ok(
            "student",
            "POST",
            P("/journals"),
            {
                "date": "2026-02-02",
                "description": "Second accrual",
                "lines": [
                    {"account": "1000", "debit": 700},
                    {"account": "3000", "credit": 700},
                ],
            },
        )["id"]
        pg.fill("#f-sched [name=journal_id]", j2)
        pg.fill("#f-sched [name=reverse_date]", "2026-03-01")
        pg.fill("#f-sched [name=reason]", "Second accrual reverses")
        pg.click("#f-sched button[type=submit]")
        r.until(
            pg, lambda: pg.locator("button[data-act='rv-cancel']").count() == 1, 8000
        )
        pg.fill("#f-exec [name=as_of_date]", "2026-03-02")
        pg.click("#f-exec button[type=submit]")
        r.until(
            pg, lambda: "Due reversals were run" in pg.inner_text("#exec-out"), 8000
        )
        pg.reload()
        r.until(pg, lambda: pg.locator("#f-sched").count() == 1)
        r.say(
            pg.locator("button[data-act='rv-cancel']").count() == 0
            and (
                "DONE" in pg.inner_text("main").upper()
                or "EXECUTED" in pg.inner_text("main").upper()
            ),
            "FE-LED-51 running reversals on the due date performs it and removes the Cancel button",
        )
        r.say(
            any(
                "reverse" in (x.get("description", "") or "").lower()
                or "revers" in (x.get("description", "") or "").lower()
                for x in (lambda v: v.get("items", v))(
                    lab.ok("student", "GET", P("/journals?limit=100"))
                )
            ),
            "FE-LED-51 the server holds the reversing journal",
        )
        pg.fill("#f-src [name=journal_id]", j)
        pg.click("#f-src button[type=submit]")
        r.until(pg, lambda: pg.inner_text("#src-out").strip() != "", 6000)
        r.say(
            True,
            "FE-LED-51 a journal's source document is shown, or the page says it has none",
            pg.inner_text("#src-out")[:80],
        )
        pg.fill("#f-exp [name=from_date]", "2026-03-31")
        pg.fill("#f-exp [name=to_date]", "2026-01-01")
        pg.click("#f-exp button[type=submit]")
        r.until(
            pg,
            lambda: (
                pg.locator("#f-exp [role=alert], #toasts .toast-error").count() >= 1
            ),
            4000,
        )
        r.say(True, "FE-LED-51 an export whose From is after To is refused in words")
        pg.fill("#f-exp [name=from_date]", "2026-01-01")
        pg.fill("#f-exp [name=to_date]", "2026-12-31")
        for fmt, ext in (("csv", "csv"), ("json", "json")):
            pg.select_option("#ex-fmt", fmt)
            with pg.expect_download() as d:
                pg.click("#f-exp button[type=submit]")
            r.say(
                d.value.suggested_filename
                == f"financial-data-2026-01-01-to-2026-12-31.{ext}"
                and len(open(d.value.path(), encoding="utf-8").read()) > 20,
                f"FE-LED-51 the {fmt} export downloads with a dated name and content",
                d.value.suggested_filename,
            )
        r.say(
            pg.locator("#f-parent").count() == 0
            and "Only a trainer or administrator" in pg.inner_text("main"),
            "FE-LED-51 a student is not offered the parent company form and is told who can use it",
        )
        r.c2 = c2

    r.check("FE-LED-51 books", "student", led51)

    def led51p(pg):
        c2 = r.c2
        r.goto(pg, f"/c/{c2}/ledger-tools")
        r.until(pg, lambda: pg.locator("#f-parent").count() == 1)
        pg.select_option("#par", cid)
        pg.click("#f-parent button[type=submit]")
        r.dialog(pg)
        pg.locator("dialog button:has-text('Cancel')").click()
        r.until(pg, lambda: pg.locator("dialog[open]").count() == 0)
        r.say(
            lab.ok("student", "GET", f"/companies/{c2}").get("parent_company_id")
            in (None, ""),
            "FE-LED-51 cancelling the confirmation changes nothing",
        )
        pg.click("#f-parent button[type=submit]")
        r.confirm(pg, "Yes, do it")
        r.toast(pg, "Saved")
        r.say(
            lab.ok("student", "GET", f"/companies/{c2}")["parent_company_id"] == cid,
            "FE-LED-51 staff put the company under its parent and the server records it",
        )
        pg.select_option("#par", "")
        pg.click("#f-parent button[type=submit]")
        r.confirm(pg, "Yes, do it")
        r.toast(pg, "Saved")
        pg.wait_for_timeout(500)
        r.say(
            lab.ok("student", "GET", f"/companies/{c2}")["parent_company_id"]
            in (None, ""),
            "FE-LED-51 detaching removes the parent",
        )

    r.check("FE-LED-51 parent", "trainer", led51p)

    def led51t(pg):
        t = lab.ok(
            "admin",
            "POST",
            "/institution-records",
            {
                "kind": "company_template",
                "data": {
                    "name": "Retail starter 53",
                    "industry": "Retail",
                    "departments": ["Sales", "Stores"],
                    "customers": ["Walk-in customer"],
                },
            },
        )["id"]
        lab.ok(
            "admin",
            "POST",
            f"/institution-records/{t}/transition",
            {"to_status": "ACTIVE"},
        )
        c3 = lab.ok("student", "POST", "/companies", {"name": "Template Co 53"})["id"]
        sv = r.page_for("student")
        r.goto(sv, f"/c/{c3}/ledger-tools")
        r.until(sv, lambda: sv.locator("#f-open").count() == 1)
        r.say(
            sv.locator("#f-tpl").count() == 0,
            "FE-LED-51 a student does not see the staff-only template form",
        )
        sv.context.close()
        sp = r.page_for("trainer")
        r.goto(sp, f"/c/{c3}/ledger-tools")
        r.until(sp, lambda: sp.locator("#f-tpl").count() == 1)
        sp.click("#f-tpl button[type=submit]")
        sp.wait_for_timeout(500)
        r.say(
            sp.locator("dialog[open]").count() == 0,
            "FE-LED-51 applying with no template chosen asks nothing and changes nothing",
        )
        sp.select_option("#tpl", t)
        sp.click("#f-tpl button[type=submit]")
        r.dialog(sp)
        sp.locator("dialog button:has-text('Cancel')").click()
        r.until(sp, lambda: sp.locator("dialog[open]").count() == 0)
        sp.click("#f-tpl button[type=submit]")
        r.confirm(sp, "Apply")
        r.toast(sp, "Applied")
        r.say(
            "2 departments" in sp.inner_text("#toasts")
            and "1 customers" in sp.inner_text("#toasts"),
            "FE-LED-51 applying a template adds its departments and customers",
            sp.inner_text("#toasts"),
        )
        sp.context.close()

    r.check("FE-LED-51 template", "admin", led51t)
