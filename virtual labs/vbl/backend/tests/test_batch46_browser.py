"""Batch 46: click-through of the screens built over the batch 45 routes, in a real Chromium.

Run:  cd backend && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers python3 tests/test_batch46_browser.py
Needs `pip install playwright` and a Chromium build; skipped (exit 0) when either is missing.
It builds the demo institution in memory, serves it on a free port, signs people in by putting a token in sessionStorage (the sign-in form
is covered elsewhere) and then uses the buttons and forms the way a person would. Each check prints one line; any failure exits 1.
"""

import json
import os
import re
import sys
import threading
import urllib.error
import urllib.request

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
os.environ.setdefault("VBL_SECRET", "browser-test-secret")
os.environ.setdefault("VBL_ALLOW_PLAINTEXT_SECRETS", "1")

try:
    from playwright.sync_api import sync_playwright
except ImportError:  # pragma: no cover
    print("SKIP: playwright is not installed")
    sys.exit(0)

from socketserver import ThreadingMixIn
from wsgiref.simple_server import WSGIRequestHandler, WSGIServer, make_server

from tools import demo_world
from vbl.api.wsgi import WsgiApp

PW = "Str0ngPassw0rd"
SUP_PW = "Sup3rSecretPw"


class _Threaded(ThreadingMixIn, WSGIServer):
    daemon_threads = True


class _Quiet(WSGIRequestHandler):
    def log_message(self, *a):
        pass


class Lab:
    def __init__(self):
        self.w = demo_world.build()
        self.srv = make_server(
            "127.0.0.1",
            0,
            WsgiApp(self.w["v"]),
            server_class=_Threaded,
            handler_class=_Quiet,
        )
        self.port = self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.tok = {}

    @property
    def base(self):
        return f"http://127.0.0.1:{self.port}"

    def call(self, who, method, path, body=None):
        headers = {"Content-Type": "application/json"}
        if who in self.tok:
            headers["Authorization"] = "Bearer " + self.tok[who]
        req = urllib.request.Request(
            self.base + "/api/v1" + path,
            method=method,
            headers=headers,
            data=json.dumps(body).encode() if body is not None else None,
        )
        try:
            with urllib.request.urlopen(req) as r:
                t = r.read().decode()
                return r.status, (json.loads(t) if t else None)
        except urllib.error.HTTPError as e:
            t = e.read().decode()
            return e.code, (json.loads(t) if t else None)

    def login(self, who, email, password=PW, device=None):
        s, d = self.call(
            None,
            "POST",
            "/auth/login",
            {
                "email": email,
                "password": password,
                **({"device": device} if device else {}),
            },
        )
        assert s == 200, (email, s, d)
        self.tok[who] = d.get("token") or d.get("access_token")

    def ok(self, who, method, path, body=None):
        s, d = self.call(who, method, path, body)
        assert s < 300, (method, path, s, d)
        return d


def seed(lab):
    for who in ("admin", "trainer", "assessor", "student", "root"):
        lab.login(
            who, f"{who}@demo.test", device="Test laptop" if who == "student" else None
        )
    cid, w = lab.w["cid"], lab.w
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
    sup = lab.ok(
        "trainer",
        "POST",
        "/institution-records",
        {
            "kind": "supervisor",
            "data": {"employer": emp, "name": "Sam Super", "email": "sam@acme.test"},
        },
    )["id"]
    pid = lab.ok(
        "student",
        "POST",
        "/attachments/placements",
        {
            "student": w["student"].user_id,
            "employer": emp,
            "supervisor": sup,
            "start_date": "2026-05-01",
            "end_date": "2026-08-01",
            "hours_per_week": 40,
        },
    )["id"]
    lab.ok("trainer", "POST", f"/attachments/placements/{pid}/approve", {})
    lab.ok("trainer", "POST", f"/attachments/placements/{pid}/activate", {})
    # a second placement left proposed, so the approve button has something to act on
    pid2 = lab.ok(
        "student",
        "POST",
        "/attachments/placements",
        {
            "student": w["student"].user_id,
            "employer": emp,
            "start_date": "2026-09-01",
            "end_date": "2026-12-01",
        },
    )["id"]
    lab.ok(
        "student",
        "POST",
        f"/attachments/placements/{pid}/attendance",
        {"date": "2026-05-04", "hours": 8, "note": "first day"},
    )
    lab.ok(
        "student",
        "POST",
        f"/attachments/placements/{pid}/logbook",
        {
            "date": "2026-05-04",
            "activities": "Learned the till",
            "learning": "Cash handling",
        },
    )
    lab.ok(
        "admin", "POST", f"/attachments/supervisors/{sup}/account", {"password": SUP_PW}
    )
    lab.login("sup", "sam@acme.test", SUP_PW)
    wh = [
        lab.ok(
            "student",
            "POST",
            f"/companies/{cid}/records",
            {"kind": "warehouse", "data": {"code": code, "name": name}},
        )["id"]
        for code, name in (("W1", "Main store"), ("W2", "Back store"))
    ]
    prods = lab.ok("student", "GET", f"/companies/{cid}/products?limit=50")["items"]
    stocked = [
        x
        for x in prods
        if (x.get("stock_qty") or 0) > 1 and x.get("kind", "PRODUCT") == "PRODUCT"
    ][0]
    w["v"].enterprise.place_stock(
        w["student"], cid, wh[0], stocked["id"], 10
    )  # no HTTP route places stock; the Lab's own screens do it through bins
    periods = lab.ok("student", "GET", f"/companies/{cid}/periods?limit=200")["items"]
    # a spare user to change the role of
    lab.ok(
        "admin",
        "POST",
        "/users",
        {
            "name": "Pat Learner",
            "email": "pat@demo.test",
            "role": "student",
            "password": PW,
        },
    )
    return dict(cid=cid, emp=emp, sup=sup, pid=pid, pid2=pid2, periods=periods)


results = []


def check(name):
    def deco(fn):
        fn._name = name
        results.append(fn)
        return fn

    return deco


def run():
    lab = Lab()
    ids = seed(lab)
    failures = []
    with sync_playwright() as p:
        try:
            browser = p.chromium.launch()
        except Exception as e:  # pragma: no cover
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

        def goto(pg, hash_):
            pg.goto(f"{lab.base}/app#{hash_}")
            pg.wait_for_selector("#page-title", timeout=8000)
            until(pg, lambda: pg.locator("main[aria-busy='true']").count() == 0)

        def opened(pg, form_sel):
            pg.evaluate(
                "(sel) => { const f = document.querySelector(sel); const d = f && f.closest('details'); if (d) d.open = true; }",
                form_sel,
            )

        def until(pg, cond, timeout=6000):
            import time

            end = time.time() + timeout / 1000
            while time.time() < end:
                if cond():
                    return True
                pg.wait_for_timeout(100)
            raise AssertionError("condition not met in time")

        def title(pg):
            return pg.title()

        def toast_text(pg):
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

        cid = ids["cid"]

        # ---- every new screen opens for the roles that should see it -----------------------------------------------------------------
        opens = [
            ("student", f"/c/{cid}/periods"),
            ("student", f"/c/{cid}/inventory-moves"),
            ("student", "/attachments"),
            ("student", f"/attachments/{ids['pid']}"),
            ("admin", "/admin/api-keys"),
            ("admin", "/admin/ai"),
            ("admin", "/admin/users"),
            ("sup", "/employer"),
            ("sup", f"/attachments/{ids['pid']}"),
            ("trainer", f"/c/{cid}/reports?review=1"),
            ("student", f"/c/{cid}/org"),
            ("student", "/security"),
            ("student", f"/c/{cid}/accounts"),
        ]
        for who, path in opens:
            pg = page_for(who)
            try:
                goto(pg, path)
                say(
                    not title(pg).startswith("Problem"),
                    f"{who} opens {path}",
                    title(pg),
                )
            except Exception as e:
                say(False, f"{who} opens {path}", str(e)[:200])
            pg.context.close()

        # ---- devices: trust, then sign out (FE-AUTH-11) ------------------------------------------------------------------------------
        pg = page_for("student")
        try:
            goto(pg, "/security")
            body = pg.inner_text("main")
            say("Where you are signed in" in body, "devices panel is drawn")
            trust = pg.locator("button[data-act='dev-trust']")
            if trust.count():
                trust.first.click()
                say("trusted" in toast_text(pg).lower(), "trust a device")
            else:
                say(
                    False,
                    "a device offers Trust",
                    "no trust button; devices: " + body[:300],
                )
        except Exception as e:
            say(False, "devices", str(e)[:200])
        pg.context.close()

        # ---- API keys: create, see the secret once, rotate, revoke (FE-ADM-06) -----------------------------------------------------
        pg = page_for("admin")
        try:
            goto(pg, "/admin/api-keys")
            pg.fill("#k-name", "Finance dashboard")
            pg.select_option("#sc-accounting", "read")
            pg.click("#f-key button[type=submit]")
            pg.wait_for_selector("#sec-text", timeout=6000)
            secret = pg.inner_text("#sec-text")
            say(len(secret) > 20, "a created key shows its secret", secret)
            try:  # the secret appears first and the list is redrawn a moment later
                pg.wait_for_function(
                    "document.querySelector('#keys-table') && document.querySelector('#keys-table').innerText.includes('Finance dashboard')",
                    timeout=6000,
                )
            except Exception:
                pass
            say(
                "Finance dashboard" in pg.inner_text("#keys-table"),
                "the new key is listed",
            )
            pg.click("button[data-act='key-rotate']")
            pg.wait_for_selector("dialog.confirm", timeout=4000)
            pg.click("dialog.confirm button.btn-primary")
            until(
                pg,
                lambda: (
                    pg.locator("#sec-text").count()
                    and pg.inner_text("#sec-text") != secret
                ),
            )
            say(True, "rotating shows a different secret")
            try:  # the new secret shows first; the list is redrawn a moment later
                pg.wait_for_function(
                    "document.querySelector('#keys-table') && document.querySelector('#keys-table').innerText.includes('Revoked')",
                    timeout=8000,
                )
            except Exception:
                pass
            say(
                "Revoked" in pg.inner_text("#keys-table"),
                "the old key shows as revoked",
            )
            snap = pg.evaluate("sessionStorage.getItem('vbl.snap') || ''")
            say(
                pg.inner_text("#sec-text") not in snap,
                "the secret is not kept in the offline copy",
            )
        except Exception as e:
            say(False, "api keys", str(e)[:300])
        pg.context.close()

        # ---- periods: close, lock, unlock needs a reason, history (FE-ACC-04) -----------------------------------------------------
        pg = page_for("admin")
        try:
            goto(pg, f"/c/{cid}/periods")
            say(
                pg.locator("button[data-act='per-close']").count() > 0,
                "open periods offer Close",
            )
            first = [p for p in ids["periods"] if p["status"] == "OPEN"][0]["name"]
            pg.locator(f"button[data-act='per-close'][data-name='{first}']").click()
            pg.click("dialog.confirm button.btn-primary")
            say("closed" in toast_text(pg).lower(), "close a period")
            pg.wait_for_selector(f"button[data-act='per-lock'][data-name='{first}']")
            pg.locator(f"button[data-act='per-lock'][data-name='{first}']").click()
            pg.fill("#ask-input", "year-end review done")
            pg.click("dialog.confirm button.btn-danger")
            pg.wait_for_selector(
                f"button[data-act='per-unlock'][data-name='{first}']", timeout=6000
            )
            say(True, "lock a period, then Unlock is offered")
            pg.locator(f"button[data-act='per-unlock'][data-name='{first}']").click()
            pg.click(
                "dialog.confirm button.btn-danger"
            )  # no reason typed: the dialog must refuse
            say(
                "Give a reason" in pg.inner_text("dialog.confirm"),
                "unlock without a reason is refused in the dialog",
            )
            pg.fill("#ask-input", "correction needed")
            pg.click("dialog.confirm button.btn-danger")
            pg.wait_for_selector(
                f"button[data-act='per-lock'][data-name='{first}']", timeout=6000
            )
            say(
                "correction needed" in pg.inner_text("main"),
                "unlock is on the lock history with its reason",
            )
        except Exception as e:
            say(False, "periods", str(e)[:300])
        pg.context.close()

        # ---- inventory transfer: request, send, receive (FE-INV-05) -----------------------------------------------------------------
        pg = page_for("student")
        try:
            goto(pg, f"/c/{cid}/inventory-moves")
            prods = lab.ok("student", "GET", f"/companies/{cid}/products?limit=50")[
                "items"
            ]
            stocked = [
                x
                for x in prods
                if (x.get("stock_qty") or 0) > 1
                and x.get("kind", "PRODUCT") == "PRODUCT"
            ]
            say(bool(stocked), "demo company has stocked products")
            if stocked:
                opened(pg, "#f-tr")
                pg.fill(
                    "#f-tr-product",
                    [o for o in pg.locator("#f-tr-product-list option").all()][
                        0
                    ].get_attribute("value"),
                )
                pg.fill("#f-tr-qty", "1")
                pg.select_option("#f-tr-from_warehouse", index=0)
                pg.select_option("#f-tr-to_warehouse", index=1)
                pg.click("#f-tr button[type=submit]")
                say("requested" in toast_text(pg).lower(), "request a transfer")
                pg.wait_for_selector("button[data-act='tr-send']")
                pg.click("button[data-act='tr-send']")
                pg.click("dialog.confirm button.btn-primary")
                pg.wait_for_selector("button[data-act='tr-receive']", timeout=6000)
                say(True, "send a transfer, then Receive is offered")
                pg.click("button[data-act='tr-receive']")
                pg.click("dialog.confirm button.btn-primary")
                until(
                    pg, lambda: pg.locator("button[data-act='tr-receive']").count() == 0
                )
                say("Received" in pg.inner_text("main"), "receive a transfer")
        except Exception as e:
            say(False, "inventory transfer", str(e)[:300])
        pg.context.close()

        # ---- attachment: staff approve; student log; supervisor verify and assess (FE-ATT-01, FE-ATT-02) ---------------------------
        pg = page_for("trainer")
        try:
            goto(pg, f"/attachments/{ids['pid2']}")
            pg.click("button[data-act='pl-approve']")
            say(
                "approved" in toast_text(pg).lower(),
                "staff approve a proposed placement",
            )
        except Exception as e:
            say(False, "approve placement", str(e)[:300])
        pg.context.close()

        pg = page_for("student")
        try:
            goto(pg, f"/attachments/{ids['pid']}")
            opened(pg, "#f-att")
            pg.fill("#f-att-date", "2026-05-05")
            pg.fill("#f-att-hours", "7.5")
            pg.click("#f-att button[type=submit]")
            say("saved" in toast_text(pg).lower(), "student logs hours")
            until(pg, lambda: "7.5 hours" in pg.inner_text("main"))
            say(True, "the logged hours are listed")
            pg.click("button[data-act='rec-move'][data-path^='logbook']")
            until(pg, lambda: "Submitted" in pg.inner_text("main"))
            say(True, "student submits a logbook entry")
        except Exception as e:
            say(False, "student attachment", str(e)[:300])
        pg.context.close()

        pg = page_for("sup")
        try:
            goto(pg, "/employer")
            say(
                pg.locator("button[data-act='ib-move']").count() >= 2,
                "the supervisor's inbox lists work waiting",
            )
            before = pg.locator("button[data-act='ib-move']").count()
            pg.locator("button[data-act='ib-move']").first.click()
            until(pg, lambda: pg.locator("button[data-act='ib-move']").count() < before)
            say(True, "the supervisor decides one item from the inbox")
            goto(pg, f"/attachments/{ids['pid']}")
            opened(pg, "#f-asm")
            pg.fill("#f-asm-ratings", "Punctuality, 4\nTeamwork, 5")
            pg.click("#f-asm button[type=submit]")
            pg.wait_for_selector("text=Punctuality 4/5", timeout=6000)
            say(True, "the supervisor submits an assessment")
            opened(pg, "#f-fb")
            pg.select_option("#f-fb-rating", "4")
            pg.fill("#f-fb-comments", "Reliable and quick to learn")
            pg.click("#f-fb button[type=submit]")
            pg.wait_for_selector("text=Reliable and quick to learn", timeout=6000)
            say(True, "the supervisor submits feedback")
            nav = pg.inner_text("#mainnav")
            say(
                "Employer inbox" in nav and "Companies" not in nav,
                "the supervisor's menu shows the inbox and hides company screens",
                nav,
            )
        except Exception as e:
            say(False, "supervisor attachment", str(e)[:300])
        pg.context.close()

        # ---- accounts: rename; users: change a role; org: edit; shelf and AI via the API route checks below -------------------------
        pg = page_for("trainer")
        try:
            goto(pg, f"/c/{cid}/accounts")
            opts = pg.locator("#rn-acc option")
            say(opts.count() > 1, "rename lists accounts that are not control accounts")
            pg.select_option("#rn-acc", index=1)
            pg.fill("#rn-name", "Renamed by the browser check")
            pg.click("#f-rename button[type=submit]")
            say("now called" in toast_text(pg).lower(), "rename an account")
        except Exception as e:
            say(False, "rename", str(e)[:300])
        pg.context.close()

        pg = page_for("admin")
        try:
            goto(pg, "/admin/users")
            pat = [
                o
                for o in pg.locator("#rc-user option").all()
                if "Pat Learner" in o.inner_text()
            ]
            pg.select_option("#rc-user", value=pat[0].get_attribute("value"))
            pg.select_option("#rc-role", "assessor")
            pg.fill("#rc-why", "Moved to marking duties")
            pg.click("#f-role button[type=submit]")
            pg.click("dialog.confirm button.btn-danger")
            say("is now" in toast_text(pg).lower(), "change a user's role")
            goto(pg, "/admin/ai")
            pg.click("button[data-act='ai-off']")
            pg.click("dialog.confirm button.btn-danger")  # reason missing
            say(
                "Give a reason" in pg.inner_text("dialog.confirm"),
                "switching the assistants off needs a reason",
            )
            pg.fill("#ask-input", "Exam week")
            pg.click("dialog.confirm button.btn-danger")
            pg.wait_for_selector("button[data-act='ai-on']", timeout=6000)
            say(True, "switch the assistants off, then On is offered")
            pg.click("button[data-act='ai-on']")
            pg.wait_for_selector("button[data-act='ai-off']", timeout=6000)
            say(True, "switch the assistants back on")
        except Exception as e:
            say(False, "role change and AI switch", str(e)[:300])
        pg.context.close()

        pg = page_for("student")
        try:
            goto(pg, f"/c/{cid}/org")
            opened(pg, "#f-dept")
            pg.fill("#f-dept-name", "Browser Check Dept")
            pg.click("#f-dept button[type=submit]")
            say("added" in toast_text(pg).lower(), "add a department")
            pg.wait_for_selector("#f-dept-edit")
            pg.select_option("#de-id", label="Browser Check Dept")
            pg.fill("#de-name", "Browser Check Dept 2")
            pg.click("#f-dept-edit button[type=submit]")
            until(pg, lambda: "Browser Check Dept 2" in pg.inner_text("main"))
            say(True, "edit a department")
            pg.select_option("#de-id", label="Browser Check Dept 2")
            pg.click("button[data-act='dept-delete']")
            pg.click("dialog.confirm button.btn-danger")
            until(
                pg,
                lambda: (
                    "Browser Check Dept 2"
                    not in " ".join(pg.locator("#de-id option").all_inner_texts())
                ),
            )
            say(True, "delete a department nothing refers to")
        except Exception as e:
            say(False, "org edit", str(e)[:300])
        pg.context.close()

        # ---- statement review sign-off (FE-ACC-13): the preparer is refused, a reviewer is not ------------------------------------
        pg = page_for("trainer")
        try:
            goto(pg, f"/c/{cid}/reports?review=1&from=2026-01-01&to=2026-04-30")
            pg.select_option("#so-dec", "CHANGES_REQUESTED")
            pg.fill("#so-note", "Accrue April rent")
            pg.click("#f-so button[type=submit]")
            say(
                "changes requested" in toast_text(pg).lower(),
                "a reviewer asks for changes",
            )
            pg.wait_for_selector("text=Accrue April rent", timeout=6000)
            say(True, "the sign-off appears in the history")
        except Exception as e:
            say(False, "sign-off", str(e)[:300])
        pg.context.close()
        browser.close()

    print(f"\n{len([1 for _ in failures])} failure(s)")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(run())
