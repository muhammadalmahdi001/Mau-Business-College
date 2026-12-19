"""Batch 52: click-through of the screens over the batch 52 routes, in a real Chromium, against local fakes of the outside services.
Run:  cd backend && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers python3 tests/test_batch52_browser.py
Skipped (exit 0) when playwright or Chromium is missing. Each check prints one line; any failure exits 1.
Nothing here talks to a live outside service: the fakes (tests/fakes52.py) speak the wire formats the connectors expect."""

import datetime as dt, os, sys, tempfile, time, urllib.parse, json

os.environ.setdefault("VBL_BACKUP_DIR", tempfile.mkdtemp(prefix="vbl-bk-"))
os.environ.setdefault("VBL_WEBHOOK_ALLOW_HTTP", "1")
os.environ.setdefault("VBL_WEBHOOK_ALLOW_PRIVATE", "1")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from test_batch46_browser import Lab, sync_playwright  # noqa: E402
from fakes52 import Fake  # noqa: E402
from vbl.db import new_id, now  # noqa: E402
from vbl.services import idp  # noqa: E402
from test_batch52_connectors import make_rsa  # noqa: E402

ZOOM_CSV = (
    "Name (Original Name),User Email,Join Time,Leave Time,Duration (Minutes),Guest\n"
    "Demo Student,student@demo.test,11/02/2026 09:01:00 AM,11/02/2026 09:40:00 AM,39,No\n"
    "Visitor,visitor@else.org,11/02/2026 09:00:00 AM,11/02/2026 10:00:00 AM,60,Yes\n"
)


def run():
    lab = Lab()
    for who in ("admin", "trainer", "assessor", "student", "root"):
        lab.login(
            who, f"{who}@demo.test", device="Test laptop" if who == "student" else None
        )
    v, cid = lab.w["v"], lab.w["cid"]
    failures = []

    # ---- outside-service fakes -------------------------------------------------------------------------------------
    model = Fake(
        lambda m, p, h, b: (
            200,
            {
                "content": [{"type": "text", "text": "OK"}],
                "usage": {"input_tokens": 3, "output_tokens": 1},
            },
        )
    )
    isbn_svc = Fake(
        lambda m, p, h, b: (
            200,
            {
                "ISBN:9780306406157": {
                    "title": "Looked Up",
                    "authors": [{"name": "A. Author"}],
                    "publishers": [{"name": "Pub House"}],
                    "publish_date": "March 2011",
                }
            },
        )
    )
    users = [
        {
            "sourcedId": f"u{i}",
            "identifier": f"A{i:03d}",
            "givenName": "Stu",
            "familyName": str(i),
            "email": f"or{i}@school.test",
            "status": "active",
            "enabledUser": True,
            "role": "student",
        }
        for i in range(4)
    ]

    def oneroster(m, path, hdr, body):
        if path == "/token":
            return 200, {"access_token": "AT"}
        if path.startswith("/ims/oneroster/v1p1/users"):
            q = urllib.parse.parse_qs(urllib.parse.urlparse(path).query)
            off, lim = int(q["offset"][0]), int(q["limit"][0])
            return 200, {"users": users[off : off + lim]}
        return 404, {}

    ors = Fake(oneroster)

    def zoom(m, path, hdr, body):
        if path.startswith("/oauth/token"):
            return 200, {"access_token": "Z"}
        if "/report/meetings/" in path:
            return 200, {
                "participants": [
                    {
                        "name": "Demo Student",
                        "user_email": "student@demo.test",
                        "join_time": "2026-11-02T09:00:00Z",
                        "duration": 3600,
                    }
                ],
                "next_page_token": "",
            }
        return 404, {}

    zs = Fake(zoom)
    pem, jwk = make_rsa()
    st = {}

    def provider(m, path, hdr, body):
        if path.endswith("/.well-known/openid-configuration"):
            return 200, {
                "issuer": st["iss"],
                "authorization_endpoint": st["iss"] + "/auth",
                "token_endpoint": st["iss"] + "/token",
                "jwks_uri": st["iss"] + "/jwks",
            }
        if path == "/jwks":
            return 200, {"keys": [jwk]}
        if path == "/token":
            t = int(time.time())
            return 200, {
                "id_token": idp.sign_rs256(
                    pem,
                    {
                        "iss": st["iss"],
                        "aud": "cid",
                        "sub": "u-1",
                        "iat": t,
                        "exp": t + 300,
                        "nonce": st["nonce"],
                        "email": "student@demo.test",
                        "email_verified": True,
                    },
                    "k1",
                )
            }
        if path.startswith("/auth"):
            return 200, "<html><body>provider sign-in page</body></html>"
        return 404, {}

    prov = Fake(provider)
    st["iss"] = prov.base

    # ---- seed ------------------------------------------------------------------------------------------------------
    now_ = dt.datetime.now(dt.timezone.utc)
    vid = lab.ok(
        "trainer",
        "POST",
        "/videos",
        {
            "title": "Live revision",
            "url": "https://zoom.us/j/123456789",
            "starts_at": (now_ - dt.timedelta(minutes=5)).isoformat(),
        },
    )["id"]
    book = lab.ok(
        "trainer",
        "POST",
        "/library/items",
        {"title": "Fines Book", "kind": "BOOK", "isbn": "9780306406157"},
    )["id"]
    lab.ok("trainer", "POST", f"/library/items/{book}/copies", {"count": 2})
    tr, stu = lab.w["trainer"], lab.w["student"]
    fine_ids = []
    book2 = lab.ok(
        "trainer",
        "POST",
        "/library/items",
        {"title": "Second Fines Book", "kind": "BOOK"},
    )["id"]
    lab.ok("trainer", "POST", f"/library/items/{book2}/copies", {"count": 1})
    for days, bk in ((3, book), (5, book2)):
        ln = v.lending.checkout(tr, bk, stu.user_id, 14)
        with v.db.tx():
            fine_ids.append(
                v.db.insert(
                    "library_fines",
                    id=new_id(),
                    institution_id=tr.institution_id,
                    loan_id=ln["loan_id"],
                    student_id=stu.user_id,
                    item_id=bk,
                    days_late=days,
                    amount_minor=days * 100,
                    status="OPEN",
                    assessed_at=now(),
                )
            )
    prog = lab.ok(
        "admin", "POST", "/programmes", {"code": "T52", "name": "Test programme"}
    )["id"]
    unit = lab.ok(
        "admin",
        "POST",
        f"/programmes/{prog}/units",
        {"code": "U52", "name": "Test unit"},
    )["id"]
    comp = lab.ok(
        "admin",
        "POST",
        f"/units/{unit}/competencies",
        {"code": "C-52", "title": "Reconcile accounts"},
    )["id"]
    v.assessment.create_rubric(
        lab.w["admin"],
        comp,
        "R",
        [
            {"id": "d", "description": "Differences found"},
            {"id": "a", "description": "Adjustments posted"},
        ],
        max_attempts=3,
    )
    lab.ok(
        "admin",
        "POST",
        f"/competencies/{comp}/mappings",
        {"occupational_task": "Reconcile accounts", "evidence_type": "DOCUMENT"},
    )

    with sync_playwright() as p:
        try:
            browser = p.chromium.launch()
        except Exception as e:
            print("SKIP: no Chromium build:", str(e).splitlines()[0])
            return 0

        def page_for(who):
            ctx = browser.new_context(viewport={"width": 1100, "height": 900})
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

        def dialog_ok(pg):
            pg.wait_for_selector("dialog", timeout=4000)
            pg.locator("dialog button").first.click()

        def check(name, fn, who):
            pg = page_for(who)
            try:
                fn(pg)
            except Exception as e:
                import traceback

                say(
                    False,
                    name,
                    str(e)[:300]
                    + " @"
                    + str(
                        [t.lineno for t in traceback.extract_tb(e.__traceback__)][-3:]
                    ),
                )
            finally:
                pg.context.close()

        # ---- every new screen opens for the right person -------------------------------------------------------------
        opens = [
            ("admin", "/admin/connections"),
            ("admin", "/admin/oneroster"),
            ("admin", "/admin/lti"),
            ("admin", "/library/fines"),
            ("admin", "/library/isbn"),
            ("admin", "/admin/curriculum/references"),
            ("admin", f"/admin/curriculum/rubric-map?competency={comp}"),
            ("trainer", "/library/fines"),
            ("trainer", "/library/isbn"),
            ("trainer", f"/videos/{vid}/attendance-import"),
            ("student", "/library/fines"),
            ("student", f"/c/{cid}/payments"),
            ("student", "/security/identities"),
            ("student", "/security"),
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
        pg = page_for("student")
        try:
            pg.goto(f"{lab.base}/app#/admin/connections")
            pg.wait_for_selector("main .content, main")
            until(
                pg,
                lambda: (
                    "cannot open" in pg.inner_text("main").lower()
                    or pg.title().startswith("Problem")
                ),
            )
            say(True, "a student is refused the connections page")
        except Exception as e:
            say(False, "a student is refused the connections page", str(e)[:200])
        pg.context.close()

        # ---- connections: model ---------------------------------------------------------------------------------------
        def conn_model(pg):
            goto(pg, "/admin/connections?kind=MODEL")
            pg.select_option("#MODEL-provider", "anthropic")
            pg.fill("#MODEL-base_url", model.base)
            pg.fill("#MODEL-model", "test-model")
            pg.fill("#MODEL-api_key", "sk-secret-123")
            pg.click("#f-conn-MODEL button[type=submit]")
            toast(pg, "saved")
            until(pg, lambda: "On" in pg.inner_text("#h-MODEL"))
            say(True, "save the model connection")
            say("sk-secret-123" not in pg.content(), "the secret is not in the page")
            say(
                "Saved. Leave empty to keep it" in pg.inner_text("#c-MODEL"),
                "a saved secret is shown as saved, not as a value",
            )
            pg.click("button[data-act='model-test']")
            until(pg, lambda: "model answered" in pg.inner_text("#out-MODEL").lower())
            say(True, "test the model")
            pg.fill("#MODEL-max_tokens", "abc")
            pg.click("#f-conn-MODEL button[type=submit]")
            until(pg, lambda: "whole number" in pg.inner_text("#f-conn-MODEL"))
            say(True, "a bad number is refused in words")
            pg.fill("#MODEL-max_tokens", "300")
            pg.click("#f-conn-MODEL button[type=submit]")
            toast(pg, "saved")
            until(
                pg,
                lambda: (
                    lab.ok("admin", "GET", "/connectors/MODEL")["config"].get(
                        "max_tokens"
                    )
                    == 300
                ),
            )
            say(True, "a changed setting is stored as a number")

        check("model connection", conn_model, "admin")

        def conn_remove(pg):
            goto(pg, "/admin/connections")
            pg.locator("#c-MODEL button[data-act='conn-del']").click()
            dialog_ok(pg)
            toast(pg, "removed")
            until(pg, lambda: "Not set up" in pg.inner_text("#h-MODEL"))
            say(True, "remove a connection")

        check("remove a connection", conn_remove, "admin")

        def conn_oidc_json(pg):
            goto(pg, "/admin/connections?kind=OIDC")
            pg.fill("#OIDC-issuer", prov.base)
            pg.fill("#OIDC-client_id", "cid")
            pg.fill("#OIDC-redirect_uri", "https://app.example/app/")
            pg.fill("#OIDC-role_map", "{not json")
            pg.click("#f-conn-OIDC button[type=submit]")
            until(pg, lambda: "not valid json" in pg.inner_text("#f-conn-OIDC").lower())
            say(True, "invalid JSON in a setting is refused in words")
            pg.fill("#OIDC-role_map", '{"staff": "trainer"}')
            pg.fill("#OIDC-client_secret", "S")
            pg.fill("#OIDC-allowed_domains", "demo.test, school.test")
            pg.click("#f-conn-OIDC button[type=submit]")
            toast(pg, "saved")
            cfg = lab.ok("admin", "GET", "/connectors/OIDC")
            say(
                cfg["config"]["allowed_domains"] == ["demo.test", "school.test"]
                and cfg["config"]["role_map"] == {"staff": "trainer"},
                "list and JSON settings are stored as lists and objects",
                str(cfg),
            )

        check("OIDC connection", conn_oidc_json, "admin")

        # ---- sign in with the institution's account: start, then come back with a code -------------------------------------
        pg = page_for(None)
        try:
            pg.goto(f"{lab.base}/app#/login")
            pg.wait_for_selector("#login-form")
            pg.click("#oidc-box summary")
            pg.fill("#inst", "")
            pg.click("#oidc-form button[type=submit]")
            until(pg, lambda: "institution code" in pg.inner_text("#oidc-form").lower())
            say(True, "the institution sign-in asks for the code")
            pg.fill("#inst", "DEMO")
            pg.click("#oidc-form button[type=submit]")
            try:
                pg.wait_for_url(prov.base + "/auth*", timeout=8000)
            except Exception:
                raise AssertionError(
                    "did not leave for the provider: "
                    + pg.inner_text("#oidc-form")[:200]
                )
            u = urllib.parse.urlparse(pg.url)
            q = urllib.parse.parse_qs(u.query)
            say(
                u.path.startswith("/auth")
                and q.get("code_challenge_method") == ["S256"]
                and q.get("state"),
                "it goes to the provider with PKCE and a state",
                pg.url,
            )
            state = q["state"][0]
            st["nonce"] = v.db.one(
                "SELECT nonce FROM oidc_states WHERE state=?", (state,)
            )["nonce"]
            pg.goto(f"{lab.base}/app/?code=the-code&state={state}")
            try:
                until(pg, lambda: pg.locator("#top-signout").count() == 1, 9000)
            except AssertionError:
                raise AssertionError(
                    "not signed in: " + pg.url + " | " + pg.inner_text("body")[:300]
                )
            say(
                "?code=" not in pg.url,
                "coming back with a code signs the person in and cleans the address",
                pg.url,
            )
            say(
                pg.locator("main").inner_text().strip() != "",
                "the dashboard opens after provider sign-in",
            )
            pg.goto(f"{lab.base}/app/?code=again&state={state}")
            try:
                until(pg, lambda: "Back to sign-in" in pg.inner_text("body"), 9000)
            except AssertionError:
                raise AssertionError(pg.url + " | " + pg.inner_text("body")[:300])
            say(True, "a used state cannot sign anyone in a second time")
        except Exception as e:
            import traceback

            say(
                False,
                "sign in with the institution account",
                str(e)[:300]
                + " @"
                + str([t.lineno for t in traceback.extract_tb(e.__traceback__)][-2:]),
            )
        pg.context.close()
        pg = page_for(None)
        try:
            pg.goto(f"{lab.base}/app/?code=stolen&state=not-a-state")
            pg.wait_for_selector("#page-title")
            until(pg, lambda: "Back to sign-in" in pg.inner_text("body"), 9000)
            say(
                "signed in" not in pg.inner_text("body").lower().replace("sign-in", ""),
                "a made-up state is refused and nobody is signed in",
            )
        except Exception as e:
            say(False, "a made-up state is refused", str(e)[:300])
        pg.context.close()

        # ---- LTI key and address -----------------------------------------------------------------------------------------
        def lti_key(pg):
            lab.ok(
                "admin",
                "PUT",
                "/connectors/LTI",
                {
                    "config": {
                        "issuer": "https://lms.example",
                        "client_id": "lti",
                        "auth_url": "https://lms.example/auth",
                        "token_url": "https://lms.example/token",
                        "jwks_uri": "https://lms.example/jwks",
                        "kid": "x",
                    }
                },
            )
            goto(pg, "/admin/connections?kind=LTI")
            pg.locator("#c-LTI button[data-act='lti-key']").click()
            until(
                pg,
                lambda: (
                    "made" in pg.inner_text("#out-LTI").lower()
                    or "package" in pg.inner_text("#out-LTI").lower()
                ),
                12000,
            )
            say("made" in pg.inner_text("#out-LTI").lower(), "make the LTI signing key")
            goto(pg, "/admin/lti")
            say(
                "/api/v1/lti/DEMO/jwks" in pg.inner_text("#lti-key-url"),
                "the Lab's key address is shown",
            )
            pg.fill("#sc-l", "no-such-launch")
            pg.fill("#sc-s", "80")
            pg.click("#f-sc button[type=submit]")
            until(
                pg, lambda: pg.locator("#f-sc [data-error]:not([hidden])").count() == 1
            )
            say(True, "a score for an unknown launch is refused in words")
            pg.fill("#sc-s", "180")
            pg.click("#f-sc button[type=submit]")
            until(pg, lambda: "cannot be more" in pg.inner_text("#f-sc"))
            say(True, "a score above the top mark is refused before sending")

        check("LTI", lti_key, "admin")

        # ---- OneRoster ---------------------------------------------------------------------------------------------------
        def or_pull(pg):
            lab.ok(
                "admin",
                "PUT",
                "/connectors/ONEROSTER",
                {
                    "config": {
                        "base_url": ors.base,
                        "token_url": ors.base + "/token",
                        "client_id": "C",
                        "page_size": 10,
                    },
                    "secrets": {"client_secret": "SEC"},
                },
            )
            goto(pg, "/admin/oneroster")
            pg.click("#f-os button[type=submit]")
            until(pg, lambda: pg.inner_text("#os-out").strip() != "", 10000)
            say(
                any(
                    w in pg.inner_text("#os-out")
                    for w in ("Applied", "Held", "Unchanged")
                ),
                "pull students from OneRoster",
                pg.inner_text("#os-out")[:200],
            )
            goto(pg, "/admin/oneroster")
            say(
                pg.locator("table tbody tr").count() >= 1,
                "the pull shows in the history",
                pg.inner_text("main")[-300:]
                + str(lab.ok("admin", "GET", "/oneroster/runs")),
            )

        check("OneRoster", or_pull, "admin")

        # ---- payments ------------------------------------------------------------------------------------------------------
        def pay(pg):
            goto(pg, f"/c/{cid}/payments")
            pg.select_option("#pay-inv", index=1)
            pg.fill("#pay-ph", "12345")
            pg.click("#f-pay button[type=submit]")
            until(pg, lambda: "Kenyan mobile" in pg.inner_text("#f-pay"))
            say(True, "a bad phone number is refused in words")
            pg.fill("#pay-ph", "0712 345 678")
            pg.fill("#pay-am", "1.50")
            pg.click("#f-pay button[type=submit]")
            toast(pg, "asked")
            until(pg, lambda: pg.locator("table tbody tr").count() >= 1)
            say(
                "Pending" in pg.inner_text("table"),
                "the request is waiting for the customer",
            )
            pg.locator("button[data-act='pay-show']").first.click()
            until(pg, lambda: "Requested" in pg.inner_text("#pay-detail"))
            say(True, "show the events of a request")
            pg.locator("button[data-act='pay-answer']").first.click()
            toast(pg, "answered")
            until(
                pg,
                lambda: (
                    "Paid" in pg.inner_text("table")
                    or "Success" in pg.inner_text("table")
                ),
            )
            say(True, "the simulated customer pays")
            reqs = lab.ok("student", "GET", f"/payments?company_id={cid}")["items"]
            say(
                len(reqs) == 1
                and reqs[0]["amount_minor"] == 150
                and reqs[0]["phone"] == "254712345678",
                "the amount and number reached the server in the right form",
                str(reqs),
            )

        check("payments", pay, "student")

        # ---- fines ---------------------------------------------------------------------------------------------------------
        def fines_admin(pg):
            goto(pg, "/library/fines")
            pg.fill("#fp-d", "abc")
            pg.click("#f-fp button[type=submit]")
            until(pg, lambda: "late day" in pg.inner_text("#f-fp"))
            say(True, "a bad fine amount is refused in words")
            pg.fill("#fp-d", "0.50")
            pg.fill("#fp-c", "5.00")
            pg.fill("#fp-g", "1")
            pg.fill("#fp-b", "2.00")
            pg.click("#f-fp button[type=submit]")
            toast(pg, "saved")
            pol = lab.ok("admin", "GET", "/library/fine-policy")
            say(
                (
                    pol["per_day_minor"],
                    pol["cap_minor"],
                    pol["grace_days"],
                    pol["block_at_minor"],
                )
                == (50, 500, 1, 200),
                "the policy is stored in minor units",
                str(pol),
            )

        check("fine policy", fines_admin, "admin")

        def fines_staff(pg):
            goto(pg, "/library/fines")
            say(
                pg.locator("button[data-act='fine-paid']").count() == 2,
                "staff see both open fines",
            )
            pg.locator("button[data-act='fine-paid']").first.click()
            dialog_ok(pg)
            toast(pg, "paid")
            until(pg, lambda: pg.locator("button[data-act='fine-paid']").count() == 1)
            say(True, "mark a fine paid")
            pg.locator("button[data-act='fine-waive']").first.click()
            pg.wait_for_selector("#ask-input")
            pg.locator("dialog button").first.click()
            until(pg, lambda: "reason" in pg.inner_text("dialog").lower())
            say(True, "a waiver without a reason is refused")
            pg.fill("#ask-input", "Hospital stay")
            pg.locator("dialog button").first.click()
            toast(pg, "waived")
            until(pg, lambda: pg.locator("button[data-act='fine-paid']").count() == 0)
            say(True, "waive a fine with a reason")
            states = sorted(
                r["status"] for r in lab.ok("admin", "GET", "/library/fines")["items"]
            )
            say(
                states == ["PAID", "WAIVED"],
                "the server holds one paid and one waived",
                str(states),
            )

        check("fines staff", fines_staff, "trainer")

        def fines_student(pg):
            goto(pg, "/library/fines")
            say(
                pg.locator("button[data-act='fine-paid']").count() == 0
                and pg.locator("#f-fp").count() == 0,
                "a student sees fines without settle or policy controls",
            )
            say(
                "Fines Book" in pg.inner_text("table"), "a student sees their own fines"
            )

        check("fines student", fines_student, "student")

        # ---- ISBN ---------------------------------------------------------------------------------------------------------
        def isbn_pg(pg):
            lab.ok(
                "admin",
                "PUT",
                "/connectors/ISBN",
                {
                    "config": {
                        "url_template": isbn_svc.base
                        + "/api/books?bibkeys=ISBN:{isbn}&jscmd=data&format=json",
                        "format": "openlibrary",
                    }
                },
            )
            goto(pg, "/library/isbn")
            pg.fill("#lk-n", "9780306406158")
            pg.click("#f-lk button[type=submit]")
            until(pg, lambda: "not a valid ISBN" in pg.inner_text("#f-lk"))
            say(True, "an ISBN with a bad check digit is refused before any request")
            pg.fill("#lk-n", "0-306-40615-2")
            pg.click("#f-lk button[type=submit]")
            until(pg, lambda: "Pub House" in pg.inner_text("#lk-out"))
            say(True, "look an ISBN up")
            pg.select_option("#en-i", book)
            pg.click("#f-en button[type=submit]")
            until(pg, lambda: "updated" in pg.inner_text("#en-out").lower())
            say(True, "fill an item's blank fields from the catalogue")

        check("ISBN", isbn_pg, "trainer")

        # ---- references: a second person verifies -------------------------------------------------------------------------
        def refs_admin(pg):
            goto(pg, "/admin/curriculum/references")
            pg.select_option("#rf-m", index=1)
            pg.fill("#rf-c", "TVET-ACC-12")
            pg.fill("#rf-t", "Accounting standard")
            pg.fill("#rf-e", "2024")
            pg.fill("#rf-u", "http://insecure.example/doc")
            pg.click("#f-ref button[type=submit]")
            until(pg, lambda: "https://" in pg.inner_text("#f-ref"))
            say(True, "an address that is not https is refused")
            pg.fill("#rf-u", "https://www.tveta.go.ke/standards/acc-12")
            pg.click("#f-ref button[type=submit]")
            toast(pg, "proposed")
            until(pg, lambda: "Proposed" in pg.inner_text("main"))
            say(True, "propose a reference")
            say(
                pg.locator("button[data-act='ref-verify']").count() == 0
                and "different person" in pg.inner_text("main"),
                "the proposer is not offered Verify",
            )

        check("references proposer", refs_admin, "admin")
        # a second person with competency.manage: another administrator
        v.platform.create_user(
            lab.w["root"],
            "admin2@demo.test",
            "Second Admin",
            "Str0ngPassw0rd",
            "institution_admin",
            institution_id=lab.w["inst"]["id"]
            if isinstance(lab.w["inst"], dict)
            else lab.w["inst"],
        )
        lab.login("admin2", "admin2@demo.test")

        def refs_second(pg):
            goto(pg, "/admin/curriculum/references")
            pg.locator("button[data-act='ref-verify']").first.click()
            pg.wait_for_selector("#ask-input")
            pg.locator("dialog button").first.click()
            until(pg, lambda: "note" in pg.inner_text("dialog").lower())
            say(True, "verifying without a note is refused")
            pg.fill("#ask-input", "Opened the source and compared the code")
            pg.locator("dialog button").first.click()
            pg.wait_for_selector("dialog button:has-text('Skip the check')")
            pg.locator("dialog button:has-text('Skip the check')").click()
            try:
                toast(pg, "verified")
            except AssertionError:
                raise AssertionError(
                    "no toast: "
                    + pg.inner_text("#toasts")
                    + " | "
                    + pg.inner_text("main")[-400:]
                )
            until(pg, lambda: "Verified" in pg.inner_text("table"))
            say(True, "a second person verifies")
            say(
                "Verified" in pg.inner_text("main")
                and lab.ok("admin", "GET", "/curriculum/references/coverage")[
                    "verified"
                ]
                == 1,
                "coverage counts the verified reference",
            )

        check("references second", refs_second, "admin2")

        # ---- rubric map ---------------------------------------------------------------------------------------------------
        def rubric(pg):
            goto(pg, f"/admin/curriculum/rubric-map?competency={comp}")
            pg.fill("#pid-d", "crit-1")
            pg.fill("#pts-d", "40")
            pg.fill("#pid-a", "crit-1")
            pg.fill("#pts-a", "60")
            pg.click("#f-rm button[type=submit]")
            until(pg, lambda: "used twice" in pg.inner_text("#f-rm"))
            say(True, "the same portal criterion twice is refused")
            pg.fill("#pid-a", "crit-2")
            pg.fill("#pts-a", "0")
            pg.click("#f-rm button[type=submit]")
            until(pg, lambda: "whole number from 1 to 1000" in pg.inner_text("#f-rm"))
            say(True, "zero points are refused")
            pg.fill("#pts-a", "60")
            pg.click("#f-rm button[type=submit]")
            toast(pg, "saved")
            goto(pg, f"/admin/curriculum/rubric-map?competency={comp}")
            say(
                pg.input_value("#pid-d") == "crit-1"
                and pg.input_value("#pts-a") == "60"
                and "Every criterion is mapped" in pg.inner_text("main"),
                "the saved map reads back",
            )

        check("rubric map", rubric, "admin")

        # ---- attendance import ---------------------------------------------------------------------------------------------
        def att(pg):
            goto(pg, f"/videos/{vid}/attendance-import")
            pg.click("#f-im button[type=submit]")
            until(pg, lambda: "Choose the attendance report" in pg.inner_text("#f-im"))
            say(True, "no file chosen is refused in words")
            pg.set_input_files(
                "#im-f",
                files=[
                    {
                        "name": "zoom.csv",
                        "mimeType": "text/csv",
                        "buffer": ZOOM_CSV.encode(),
                    }
                ],
            )
            pg.click("#f-im button[type=submit]")
            until(pg, lambda: "matched" in pg.inner_text("#im-out").lower())
            say(
                "1 of 2 rows matched" in pg.inner_text("#im-out"),
                "import a Zoom report",
                pg.inner_text("#im-out")[:200],
            )
            say(
                "visitor@else.org" in pg.inner_text("#im-out"),
                "the unmatched person is named",
            )
            lab.ok(
                "admin",
                "PUT",
                "/connectors/ZOOM",
                {
                    "config": {
                        "api_base": zs.base,
                        "token_url": zs.base + "/oauth/token",
                        "account_id": "acc",
                        "client_id": "cid",
                    },
                    "secrets": {"client_secret": "cs"},
                },
            )
            pg.fill("#zm-i", "81234567890")
            pg.click("#f-zm button[type=submit]")
            until(pg, lambda: "matched" in pg.inner_text("#zm-out").lower(), 9000)
            say(True, "read attendance from Zoom")
            goto(pg, f"/videos/{vid}/attendance-import")
            say(pg.locator("table tbody tr").count() >= 2, "earlier imports are listed")

        check("attendance import", att, "trainer")

        # ---- linked identity ----------------------------------------------------------------------------------------------
        def ident(pg):
            goto(pg, "/security/identities")
            say(
                "institution" in pg.inner_text("table").lower()
                or "127.0.0.1" in pg.inner_text("table"),
                "the account that signed in through the provider is listed as linked",
                pg.inner_text("main")[:300],
            )
            pg.click("button[data-act='id-unlink']")
            dialog_ok(pg)
            toast(pg, "unlinked")
            until(pg, lambda: "No provider account is linked" in pg.inner_text("main"))
            say(True, "unlink the provider account")
            with pg.expect_navigation(timeout=8000):
                pg.click("button[data-act='id-link']")
            say(
                pg.url.startswith(prov.base + "/auth"),
                "linking goes to the provider",
                pg.url,
            )

        check("identities", ident, "student")
        browser.close()
    for f in (model, isbn_svc, ors, zs, prov):
        f.close()
    print(f"\n{len(failures)} failure(s)")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(run())
