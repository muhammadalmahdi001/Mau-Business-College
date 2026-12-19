"""Batch 55: drives the new "More tools" screens in a real browser (Chromium): opens the page, fills a form, presses the button and
checks the screen shows the server's answer. Run: python3 tests/browser_more_tools.py   (needs playwright + chromium; exits 1 on any failure)."""

import os, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
os.environ.setdefault("VBL_USER_RATE", "100000")
from harness53 import Runner
import crawl_screens as cs
from playwright.sync_api import sync_playwright

# (action id, fields to type {name: value}, text that must appear in the answer)
CASES = [
    (
        "cashbook",
        {"account_code": "1000", "from_date": "2026-01-01", "to_date": "2026-12-31"},
        "Bank",
    ),
    ("taxcal", {"year": "2026"}, ""),
    ("mgmt", {"from_date": "2026-01-01", "to_date": "2026-12-31"}, ""),
    ("skufind", {"code": "NO-SUCH-SKU"}, "sku"),
    ("fycur", {}, "fiscal"),
    ("subrun", {"as_of": "2026-10-20"}, ""),
    ("fraud", {"from_date": "2026-01-01", "to_date": "2026-12-31"}, ""),
    ("taxactive", {"tax_code": "NOPE"}, "tax code"),
    ("docdispose", {"doc_id": "nope"}, ""),
    (
        "approvals",
        {
            "document_type": "PURCHASE_ORDER",
            "amount_minor": "1000",
            "approver_role": "trainer",
        },
        "",
    ),
]


def main():
    r = Runner(None).build()
    r.made = cs.seed(r)
    lab, c = r.lab, r.cid
    bad = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        for who, path, cases in (
            ("admin", f"/c/{c}/more-tools", CASES),
            (
                "admin",
                "/admin/more-tools",
                [("flag", {"name": "no-such-flag"}, "enabled")],
            ),
        ):
            ctx = b.new_context(viewport={"width": 1100, "height": 900})
            ctx.add_init_script(
                f"try{{sessionStorage.setItem('vbl.token','{lab.tok[who]}')}}catch(e){{}}"
            )
            pg = ctx.new_page()
            errs = []
            pg.on("pageerror", lambda e: errs.append(str(e)[:150]))
            pg.goto(f"{lab.base}/app#{path}")
            pg.wait_for_selector("#page-title, main h1", timeout=10000)
            for _ in range(60):
                if not pg.locator("main[aria-busy='true']").count():
                    break
                pg.wait_for_timeout(100)
            for aid, vals, want in cases:
                form = pg.locator(f"#f-{aid}")
                if not form.count():
                    bad.append((aid, "form not on screen"))
                    continue
                form.evaluate(
                    "f => f.closest('details').open = true"
                )  # panels start collapsed
                for k, v in vals.items():
                    el = form.locator(f"[name='{k}']")
                    if el.count():
                        el.first.fill(v)
                form.locator("button[type=submit]").first.click()
                t0 = time.time()
                while (
                    time.time() - t0 < 6
                    and not pg.locator(f"#r-{aid}").inner_text().strip()
                ):
                    pg.wait_for_timeout(100)
                got = pg.locator(f"#r-{aid}").inner_text().strip()
                if not got:
                    bad.append((aid, "no answer shown within 6 s"))
                elif want and want.lower() not in got.lower():
                    bad.append((aid, "answer lacks %r: %s" % (want, got[:100])))
                print("%-9s %s" % (aid, got[:90].replace("\n", " ")))
            if errs:
                bad.append((path, "page errors: %s" % errs))
            ctx.close()
        b.close()
    print("FAILED" if bad else "all screens answered", bad or "")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
