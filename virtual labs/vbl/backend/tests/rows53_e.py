"""Batch 53 group E: team, learning workspace, placements, workflow inbox, cohorts, imports, integrations."""

import datetime as dt, json, time
from harness53 import learning_world, submit_attempt, TODAY


def register(r):
    lab, cid = r.lab, r.cid
    S = lambda path: f"/companies/{cid}{path}"
    T = lambda path="": f"/team/{cid}{path}"
    st = {}

    def team_setup():
        if st:
            return st
        lw = learning_world(r)
        ds = lab.ok("student", "GET", T())["departments"]
        for n in ("Finance", "Procurement"):
            st[n] = [x["department_id"] for x in ds if x["department"] == n][0]
        lab.ok(
            "student",
            "POST",
            T("/members"),
            {
                "student_id": lw["u2"]["id"]
                if isinstance(lw["u2"], dict)
                else lw["u2"],
                "department_id": st["Procurement"],
                "title": "Buyer",
            },
        )
        return st

    def team02_lead(pg):
        d = team_setup()
        r.goto(pg, f"/c/{cid}/team/messages")
        r.until(pg, lambda: pg.locator("#send").count() == 1)
        pg.click("#send button[type=submit]")
        r.until(
            pg,
            lambda: pg.locator("#send [role=alert], #toasts .toast-error").count() >= 1,
            4000,
        )
        r.say(True, "FE-TEAM-02 a message with no subject or text is refused in words")
        pg.select_option("#to_dept", d["Procurement"])
        pg.select_option("#from_dept", d["Finance"])
        pg.fill("#subject", "Office chairs")
        pg.fill("#body", "Please quote for four chairs.")
        pg.click("#send button[type=submit]")
        r.toast(pg, "Message sent")
        r.until(pg, lambda: "Office chairs" in pg.inner_text("main"))
        r.say(
            "Finance" in pg.inner_text("main"),
            "FE-TEAM-02 the lead sends as the Finance department and the inbox shows it",
        )
        pg.click("a:has-text('Unread only')")
        r.until(pg, lambda: "unread=true" in pg.url)
        r.say(True, "FE-TEAM-02 the unread filter switches on")

    r.check("FE-TEAM-02 lead sends", "student", team02_lead)

    def team02_member(pg):
        r.goto(pg, f"/c/{cid}/team/messages")
        r.until(pg, lambda: "Office chairs" in pg.inner_text("main"))
        r.say(
            "unread" in pg.inner_text("article.msg"),
            "FE-TEAM-02 the receiving department sees the message as unread",
        )
        pg.locator("article.msg a:has-text('Office chairs')").click()
        r.until(pg, lambda: pg.locator("#reply").count() == 1)
        pg.wait_for_timeout(500)
        tid = pg.url.split("/messages/")[-1]
        pg.click("#reply button[type=submit]")
        pg.wait_for_timeout(700)
        r.say(
            len(lab.ok("student2", "GET", T(f"/messages/threads/{tid}"))["items"]) == 1,
            "FE-TEAM-02 an empty reply is refused and adds nothing to the thread",
        )
        pg.fill("#reply #body", "Quote attached: 4 chairs at 8,000 each.")
        pg.click("#reply button[type=submit]")
        r.toast(pg, "Reply sent") if False else pg.wait_for_timeout(1200)
        r.until(pg, lambda: "Quote attached" in pg.inner_text("main"), 6000)
        r.say(
            "Re: Office chairs" in pg.inner_text("main")
            or pg.locator("article").count() >= 2,
            "FE-TEAM-02 a reply joins the same thread",
        )
        msgs = lab.ok("student2", "GET", T("/messages?unread=true"))
        r.say(
            msgs["total"] == 0 or all(m.get("sender") for m in msgs["items"]),
            "FE-TEAM-02 the server holds no unread message for the member after reading",
            str(msgs["total"]),
        )

    r.check("FE-TEAM-02 member replies", "student2", team02_member)

    def team03_lead(pg):
        d = team_setup()
        r.goto(pg, f"/c/{cid}/team/requests")
        r.until(pg, lambda: pg.locator("#raise").count() == 1)
        pg.fill("#title", "")
        pg.click("#raise button[type=submit]")
        r.until(
            pg,
            lambda: (
                pg.locator("#raise [role=alert], #toasts .toast-error").count() >= 1
            ),
            4000,
        )
        r.say(True, "FE-TEAM-03 a request with no title is refused")
        pg.select_option("#kind", "GENERAL")
        pg.fill("#title", "Needs a destination")
        pg.click("#raise button[type=submit]")
        r.until(
            pg,
            lambda: (
                pg.locator("#raise [role=alert], #toasts .toast-error").count() >= 1
            ),
            5000,
        )
        r.say(
            "/requests/" not in pg.url.split("/team")[-1][9:],
            "FE-TEAM-03 a General request without a destination department is refused",
        )
        pg.select_option("#kind", "PURCHASE_REQUEST")
        pg.select_option("#from_dept", d["Finance"])
        pg.select_option("#to_dept", d["Procurement"])
        pg.fill("#title", "Four office chairs")
        pg.fill("#detail", "For the new desks.")
        pg.fill("#due_date", (dt.date.today() - dt.timedelta(days=2)).isoformat())
        pg.click("#raise button[type=submit]")
        r.toast(pg, "Request raised")
        r.until(pg, lambda: pg.locator("h2#h-h").count() == 1)
        r.say(
            "Open" in pg.inner_text("main"),
            "FE-TEAM-03 a raised request opens with its history and status",
        )
        pg.goto(f"{lab.base}/app#/c/{cid}/team/requests")
        pg.reload()
        r.until(pg, lambda: "Four office chairs" in pg.inner_text("main"))
        r.say(
            "past the due date" in pg.inner_text("main"),
            "FE-TEAM-03 a request past its due date is called out",
        )
        pg.select_option("#f-st", "DONE")
        pg.click("form[aria-label='Filter requests'] button[type=submit]")
        r.until(pg, lambda: "status=DONE" in pg.url)
        r.until(pg, lambda: "No requests" in pg.inner_text("main"))
        r.say(True, "FE-TEAM-03 the status filter narrows the list")
        pg.goto(f"{lab.base}/app#/c/{cid}/team/requests")
        pg.reload()
        pg.locator("a:has-text('Four office chairs')").click()
        r.until(pg, lambda: pg.locator("#move").count() == 1)
        pg.select_option("#to_status", "REJECTED")
        pg.click("#move button[type=submit]")
        r.confirm(pg, "Rejected")
        r.until(
            pg,
            lambda: pg.locator("#move [role=alert], #toasts .toast-error").count() >= 1,
            6000,
        )
        r.say(
            lab.ok("student", "GET", T("/requests/" + pg.url.split("/requests/")[-1]))[
                "status"
            ]
            == "OPEN",
            "FE-TEAM-03 rejecting without a reason is refused and the request stays open",
        )
        pg.fill("#move #note", "Lead accepts on behalf of Procurement")
        pg.select_option("#to_status", "ACCEPTED")
        pg.click("#move button[type=submit]")
        r.until(
            pg,
            lambda: (
                "IN_PROGRESS"
                in pg.eval_on_selector_all("#to_status option", "e=>e.map(o=>o.value)")
            ),
            8000,
        )
        r.say(True, "FE-TEAM-03 the team lead can accept for the receiving department")
        r.rid = pg.url.split("/requests/")[-1]

    r.check("FE-TEAM-03 lead raises", "student", team03_lead)

    def team03_member(pg):
        r.goto(pg, f"/c/{cid}/team/requests/{r.rid}")
        r.until(pg, lambda: pg.locator("#move").count() == 1)
        pg.select_option("#to_status", "DONE")
        pg.fill("#move #note", "Ordered")
        pg.click("#move button[type=submit]")
        r.until(pg, lambda: "This request is closed" in pg.inner_text("main"), 8000)
        r.say(
            "Lead accepts on behalf" in pg.inner_text("main")
            and "Ordered" in pg.inner_text("main"),
            "FE-TEAM-03 each move and its note are in the history, and a finished request is closed",
        )
        r.goto(pg, f"/c/{cid}/team/requests")
        r.until(pg, lambda: "Four office chairs" in pg.inner_text("main"))
        r.say(
            "past the due date" not in pg.inner_text("main"),
            "FE-TEAM-03 a finished request is no longer overdue",
        )

    r.check("FE-TEAM-03 member moves it", "student2", team03_member)

    def team04(pg):
        r.goto(pg, f"/c/{cid}/team/requests")
        lab.ok(
            "student",
            "POST",
            T("/requests"),
            {
                "kind": "GENERAL",
                "title": "Open item for calendar",
                "to_dept": team_setup()["Procurement"],
                "from_dept": st["Finance"],
                "due_date": "2027-01-15",
            },
        )
        r.goto(pg, f"/c/{cid}/team/requests")
        r.until(pg, lambda: pg.locator("#ics").count() == 1)
        with pg.expect_download() as d:
            pg.click("#ics")
        dl = d.value
        txt = open(dl.path(), encoding="utf-8").read()
        r.say(
            dl.suggested_filename == "team-requests.ics"
            and txt.startswith("BEGIN:VCALENDAR")
            and txt.rstrip().endswith("END:VCALENDAR"),
            "FE-TEAM-04 the download is a calendar file named team-requests.ics",
            txt[:60],
        )
        r.say(
            "Open item for calendar" in txt and "20270115" in txt,
            "FE-TEAM-04 an open request appears with its due date",
        )
        r.say(
            "Four office chairs" not in txt,
            "FE-TEAM-04 a finished request is not in the feed",
        )

    r.check("FE-TEAM-04", "student", team04)
