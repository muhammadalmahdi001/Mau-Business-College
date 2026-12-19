"""Batch 53: shared scaffolding for the row click-tests (a real Chromium against the demo institution).
A Runner holds the Lab, the browser and the helpers every check uses; group files (rows53_*.py) register their checks on it.
Run everything:  cd backend && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers python3 tests/test_batch53_rows.py [filter]"""

import datetime as dt, os, sys, tempfile, time, traceback

os.environ.setdefault("VBL_BACKUP_DIR", tempfile.mkdtemp(prefix="vbl-bk-"))
os.environ.setdefault("VBL_WEBHOOK_ALLOW_HTTP", "1")
os.environ.setdefault("VBL_WEBHOOK_ALLOW_PRIVATE", "1")
os.environ.setdefault(
    "VBL_USER_RATE", "100000"
)  # the per-user limit (300 a minute) is a real safeguard; one test user making a whole suite of clicks would trip it
os.environ.setdefault("VBL_DEFAULT_INSTITUTION_CODE", "DEMO")
os.environ.setdefault("PORTAL_SSO_SECRET", "batch53-sso-secret")
os.environ.setdefault("PORTAL_WEBHOOK_SECRET", "batch53-hook")
os.environ.setdefault("VBL_WEBHOOK_SECRET", "batch53-vblhook")
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, ".."))
from test_batch46_browser import Lab, sync_playwright, seed as seed46, PW  # noqa: E402

TODAY = dt.date.today().isoformat()


class Runner:
    def __init__(self, only=None):
        self.only, self.failures, self.passes, self.lab = only, [], 0, Lab()
        self.checks = []  # (name, who, fn)

    # ---- world -------------------------------------------------------------------------------------------------------------------------
    def build(self):
        lab = self.lab
        for who in ("admin", "trainer", "assessor", "student", "root"):
            lab.login(
                who,
                f"{who}@demo.test",
                device="Test laptop" if who == "student" else None,
            )
        self.ids = seed46(lab)
        self.cid = lab.w["cid"]
        return self

    # ---- registering and running ---------------------------------------------------------------------------------------------------------
    def check(self, name, who, fn):
        self.checks.append((name, who, fn))

    def run(self):
        with sync_playwright() as p:
            self.pw = p
            try:
                self.browser = p.chromium.launch()
            except Exception as e:
                print("SKIP: no Chromium build:", str(e).splitlines()[0])
                return 0
            for name, who, fn in self.checks:
                if self.only and not any(x in name for x in self.only.split(",")):
                    continue
                pg = self.page_for(who)
                try:
                    fn(pg)
                except Exception as e:
                    try:
                        seen = (
                            " | toasts: "
                            + pg.inner_text("#toasts")[:120].replace("\n", " ")
                            + " | url: "
                            + pg.url[-60:]
                        )
                    except Exception:
                        seen = ""
                    self.say(
                        False,
                        name,
                        str(e).splitlines()[0][:160]
                        + seen
                        + " @"
                        + str(
                            [
                                f"{os.path.basename(t.filename)}:{t.lineno}"
                                for t in traceback.extract_tb(e.__traceback__)
                                if "rows53" in t.filename
                            ][-2:]
                        ),
                    )
                finally:
                    try:
                        pg.context.close()
                    except Exception:
                        pass
            self.browser.close()
        print(f"\n{self.passes} passed, {len(self.failures)} failure(s)")
        return 1 if self.failures else 0

    # ---- helpers -------------------------------------------------------------------------------------------------------------------------
    def page_for(self, who, **kw):
        ctx = self.browser.new_context(viewport={"width": 1100, "height": 900}, **kw)
        if who:
            ctx.add_init_script(
                f"try{{sessionStorage.setItem('vbl.token','{self.lab.tok[who]}')}}catch(e){{}}"
            )
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: self.failures.append(f"page error: {e}"))
        return pg

    def until(self, pg, cond, timeout=6000):
        timeout = max(
            timeout, 15000
        )  # a whole suite of clicks makes the server and the browser slower than a single check
        end = time.time() + timeout / 1000
        while time.time() < end:
            try:
                if cond():
                    return True
            except Exception:
                pass
            pg.wait_for_timeout(100)
        raise AssertionError("condition not met in time")

    def goto(self, pg, h):
        url = f"{self.lab.base}/app#{h}"
        if pg.url == url:
            pg.reload()
        else:
            pg.goto(url)
        pg.wait_for_selector("#page-title", timeout=8000)
        self.until(pg, lambda: pg.locator("main[aria-busy='true']").count() == 0)

    def toast(self, pg, text=None, timeout=6000):
        timeout = max(timeout, 15000)
        if text:
            self.until(
                pg, lambda: text.lower() in pg.inner_text("#toasts").lower(), timeout
            )
            return pg.inner_text("#toasts")
        pg.wait_for_selector("#toasts .toast", timeout=timeout)
        return pg.inner_text("#toasts .toast:last-child")

    def say(self, ok, name, extra=""):
        print(
            ("PASS " if ok else "FAIL ")
            + name
            + (f"  {extra}" if extra and not ok else "")
        )
        if ok:
            self.passes += 1
        else:
            self.failures.append(name)

    def opn(self, pg, sel):
        pg.evaluate(
            "s=>{let e=document.querySelector(s);while(e){if(e.tagName==='DETAILS')e.open=true;e=e.parentElement}}",
            sel,
        )

    def dialog(self, pg):
        pg.wait_for_selector("dialog[open]", timeout=4000)

    def confirm(self, pg, button=None):
        self.dialog(pg)
        (
            pg.locator(f"dialog button:has-text('{button}')")
            if button
            else pg.locator("dialog button.btn-danger, dialog button.btn-primary").last
        ).first.click()

    def text(self, pg, sel="main"):
        return pg.inner_text(sel)


def learning_world(r):
    """A programme, a unit, two competencies with rubrics, a cohort holding the student, and a second assessor and student. Cached on the runner."""
    if getattr(r, "lw", None):
        return r.lw
    lab = r.lab
    v, w = lab.w["v"], lab.w
    prog = lab.ok(
        "admin", "POST", "/programmes", {"code": "P53", "name": "Accounting 53"}
    )["id"]
    unit = lab.ok(
        "admin",
        "POST",
        f"/programmes/{prog}/units",
        {"code": "U53", "name": "Bookkeeping 53"},
    )["id"]
    comps = []
    for i, t in enumerate(
        ("Record cash transactions", "Prepare a bank reconciliation")
    ):
        c = lab.ok(
            "admin",
            "POST",
            f"/units/{unit}/competencies",
            {"code": f"C53-{i + 1}", "title": t},
        )["id"]
        v.assessment.create_rubric(
            w["admin"],
            c,
            "R",
            [
                {"id": "d", "description": "Differences"},
                {"id": "a", "description": "Adjustments"},
            ],
            max_attempts=3,
        )
        comps.append(c)
    cohort = lab.ok(
        "admin", "POST", f"/programmes/{prog}/cohorts", {"name": "Cohort 53"}
    )["id"]
    lab.ok(
        "admin", "POST", f"/cohorts/{cohort}/members", {"user_id": w["student"].user_id}
    )
    a2 = lab.ok(
        "admin",
        "POST",
        "/users",
        {
            "name": "Second Assessor",
            "email": "assessor2@demo.test",
            "role": "assessor",
            "password": PW,
        },
    )["id"]
    lab.login("assessor2", "assessor2@demo.test")
    u2 = lab.ok(
        "admin",
        "POST",
        "/users",
        {
            "name": "Student Two",
            "email": "student2@demo.test",
            "role": "student",
            "password": PW,
        },
    )
    lab.login("student2", "student2@demo.test")
    lab.ok(
        "admin",
        "POST",
        f"/cohorts/{cohort}/members",
        {"user_id": u2["id"] if isinstance(u2, dict) and "id" in u2 else u2},
    )
    r.lw = dict(a2=a2, prog=prog, unit=unit, comps=comps, cohort=cohort, u2=u2)
    return r.lw


def submit_attempt(
    r, who, comp, title="Work", content="Matched the cashbook to the statement."
):
    ev = r.lab.ok(
        who,
        "POST",
        "/evidence",
        {
            "competency_id": comp,
            "title": title,
            "content": content,
            "source_type": "SUBMISSION",
            "source_ref": "t53",
        },
    )
    return ev["id"], r.lab.ok(who, "POST", f"/assessments/submit/{ev['id']}", {})[
        "attempt_id"
    ]
