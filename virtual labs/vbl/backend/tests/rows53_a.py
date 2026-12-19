"""Batch 53 group A: dashboard rows, portal launch."""

import base64, hashlib, hmac, json, os, time
from harness53 import learning_world, submit_attempt


def mint_assertion(portal_student_id="ps-53", nonce=None, reg="REG/53/001"):
    claims = {
        "iss": "kvbdtc-portal",
        "aud": "virtual-business-lab",
        "expiresAt": time.time() + 300,
        "nonce": nonce or f"n-{time.time_ns()}",
        "portalStudentId": portal_student_id,
        "registrationNumber": reg,
    }
    enc = base64.urlsafe_b64encode(json.dumps(claims).encode()).decode().rstrip("=")
    return (
        enc
        + "."
        + hmac.new(
            os.environ["PORTAL_SSO_SECRET"].encode(), enc.encode(), hashlib.sha256
        ).hexdigest()
    )


def register(r):
    lab, v = r.lab, r.lab.w["v"]

    # ---------------------------------------------------------------------------------- FE-AUTH-17 the Launch button lands in the app
    def auth17(pg):
        ctx = pg.context
        ctx.clear_cookies()
        pg.goto(f"{lab.base}/lab?assertion={mint_assertion()}")
        r.until(pg, lambda: "/app" in pg.url, 8000)
        r.say(True, "FE-AUTH-17 the bridge page redirects into /app")
        pg.wait_for_selector("#page-title", timeout=8000)
        r.until(pg, lambda: pg.locator("main[aria-busy='true']").count() == 0)
        r.say(
            pg.evaluate("sessionStorage.getItem('vbl.token')") not in (None, ""),
            "FE-AUTH-17 the token was handed to the app's own storage key",
        )
        r.say(
            "Dashboard" in pg.inner_text("#page-title")
            and "Sign in" not in pg.inner_text("main"),
            "FE-AUTH-17 the app opens signed in, no second sign-in",
        )
        pg.goto(f"{lab.base}/lab?assertion={mint_assertion(nonce='dup')}")
        r.until(pg, lambda: "/app" in pg.url, 8000)
        pg.goto(f"{lab.base}/lab?assertion={mint_assertion(nonce='dup')}")
        r.until(
            pg,
            lambda: (
                "already used" in pg.inner_text("#status").lower()
                or "used" in pg.inner_text("#status").lower()
            ),
            6000,
        )
        r.say(
            "/app" not in pg.url,
            "FE-AUTH-17 a replayed assertion is refused and stays on the bridge page",
        )
        pg.goto(f"{lab.base}/lab")
        r.until(pg, lambda: "No SSO assertion" in pg.inner_text("#status"))
        r.say(True, "FE-AUTH-17 no assertion gives a plain explanation")

    r.check("FE-AUTH-17", None, auth17)

    def auth17b(pg):
        pg.context.add_init_script(
            "Storage.prototype.setItem = function(){ throw new Error('blocked') }"
        )
        pg.goto(
            f"{lab.base}/lab?assertion={mint_assertion(portal_student_id='ps-54', reg='REG/53/002')}"
        )
        r.until(
            pg,
            lambda: (
                pg.locator("#content .card").count() >= 1
                or "Signed in" in pg.inner_text("#status")
            ),
            8000,
        )
        r.say(
            "/app" not in pg.url and "Signed in" in pg.inner_text("#status"),
            "FE-AUTH-17 with storage blocked the summary shows instead of redirecting",
            pg.inner_text("body")[:200],
        )

    r.check("FE-AUTH-17b", None, auth17b)

    # ---------------------------------------------------------------------------------- FE-DASH-04 assessor queue ageing
    def dash04(pg):
        lw = learning_world(r)
        ids = []
        for i, who in enumerate(("student", "student", "student2")):
            ids.append(
                submit_attempt(
                    r,
                    who,
                    lw["comps"][i % 2],
                    f"Work {i}",
                    f"Matched the cashbook {i} {time.time_ns()}",
                )[1]
            )
        old = (
            __import__("datetime").datetime.utcnow()
            - __import__("datetime").timedelta(days=9)
        ).isoformat() + "Z"
        v.db.run(
            "UPDATE assessment_attempts SET submitted_at=? WHERE id=?", (old, ids[0])
        )
        r.goto(pg, "/")
        r.until(pg, lambda: "How long they have waited" in pg.inner_text("main"))
        r.say(
            "Oldest" in pg.inner_text("main") and "9 days" in pg.inner_text("main"),
            "FE-DASH-04 the oldest wait is shown in days",
            pg.inner_text("main")[:300],
        )
        r.say(
            "waited more than a week" in pg.inner_text("main"),
            "FE-DASH-04 a submission older than a week is called out in words",
        )
        r.say(
            pg.locator(".age-bar").get_attribute("aria-label") not in (None, ""),
            "FE-DASH-04 the bar has a text equivalent",
        )
        band_total = sum(
            int(x.split()[0])
            for x in pg.locator(".age-bar").get_attribute("aria-label").split(", ")
        )
        r.say(
            band_total == 3,
            "FE-DASH-04 the bands add up to the queue count",
            pg.locator(".age-bar").get_attribute("aria-label"),
        )
        pg.locator("a:has-text('Review submissions')").click()
        r.until(pg, lambda: pg.url.endswith("#/assessments"))
        r.say(True, "FE-DASH-04 the queue link opens the queue")
        r.until(pg, lambda: pg.locator("main table tbody tr").count() >= 3)
        r.say(True, "FE-DASH-04 the queue lists all three waiting submissions")

    r.check("FE-DASH-04", "assessor", dash04)

    # ---------------------------------------------------------------------------------- FE-DASH-08 quality assurance dashboard
    def dash08(pg):
        lw = learning_world(r)
        comp = lw["comps"][0]
        # two assessors judge the same competency differently, so the consistency table has something to flag
        a1 = submit_attempt(
            r, "student", comp, "Cash A", f"Cash book A {time.time_ns()}"
        )[1]
        a2 = submit_attempt(
            r, "student2", comp, "Cash B", f"Cash book B {time.time_ns()}"
        )[1]
        lab.ok(
            "assessor",
            "POST",
            f"/assessments/{a1}/decision",
            {"criteria_results": {"d": True, "a": True}, "feedback": "ok"},
        )
        lab.ok(
            "assessor2",
            "POST",
            f"/assessments/{a2}/decision",
            {"criteria_results": {"d": False, "a": False}, "feedback": "not yet"},
        )
        r.goto(pg, "/analytics/quality?spread=30")
        r.until(pg, lambda: "Consistency between assessors" in pg.inner_text("main"))
        txt = pg.inner_text("main")
        r.say(
            "Audit readiness" in txt
            and "Assessor workload" in txt
            and "Coverage gaps" in txt,
            "FE-DASH-08 consistency, workload and audit readiness are all on the page",
        )
        r.say(
            "Inconsistent" in txt,
            "FE-DASH-08 two assessors who disagree are flagged in words",
            txt[:400],
        )
        pg.fill("#f-spread", "95")
        pg.locator("form[aria-label='Spread'] button[type=submit]").click()
        r.until(pg, lambda: "spread=95" in pg.url)
        r.until(
            pg,
            lambda: (
                "95" in pg.inner_text("main").split("Consistency between assessors")[0]
            ),
        )
        r.say(
            "Inconsistent" in pg.inner_text("main"),
            "FE-DASH-08 the threshold is changed from the page and the figures are worked out again (a 100-point gap is still over 95)",
        )
        r.say(
            "their routes do not exist yet" not in pg.inner_text("main")
            and pg.locator("a[href='#/quality']").count() >= 1,
            "FE-DASH-08 the page links to sampling instead of saying it does not exist",
        )
        pg.locator("a[href='#/quality']").first.click()
        r.until(pg, lambda: pg.locator("#sample-form").count() == 1)
        pg.select_option("#sample-form [name=sample_kind]", index=0)
        pg.fill("#sample-form [name=pct]", "100")
        pg.fill("#sample-form [name=seed]", "5")
        pg.fill("#sample-form [name=batch]", "B53-1")
        pg.click("#sample-form button[type=submit]")
        r.until(pg, lambda: "drawn for batch B53-1" in pg.inner_text("main"), 8000)
        first = int(pg.inner_text("main").split("drawn for batch B53-1")[0].split()[-1])
        r.say(
            first >= 1,
            "FE-DASH-08 drawing a sample says how many were drawn",
            pg.inner_text("main")[-200:],
        )
        pg.fill("#sample-form [name=batch]", "B53-2")
        pg.click("#sample-form button[type=submit]")
        r.until(
            pg,
            lambda: (
                "drawn for batch B53-2" in pg.inner_text("main")
                or "Nothing left to sample" in pg.inner_text("main")
            ),
            8000,
        )
        r.say(
            first >= 2
            and "Nothing left to sample" in pg.inner_text("main")
            or first < 2,
            "FE-DASH-08 a second draw never repeats work already sampled",
            pg.inner_text("main")[-250:],
        )
        pg.goto(pg.url)
        pg.wait_for_selector("#sample-form")
        pg.fill("#sample-form [name=batch]", "B53-3")
        pg.fill("#sample-form [name=seed]", "9")
        pg.click("#sample-form button[type=submit]")
        r.until(
            pg,
            lambda: (
                "Open sample record" in pg.inner_text("main")
                or "Nothing left" in pg.inner_text("main")
            ),
            8000,
        )
        if pg.locator("a:has-text('Open sample record')").count():
            pg.locator("a:has-text('Open sample record')").first.click()
            r.until(pg, lambda: "/registers/" in pg.url, 6000)
            r.say(True, "FE-DASH-08 a sample record opens")

    r.check("FE-DASH-08", "assessor", dash08)
