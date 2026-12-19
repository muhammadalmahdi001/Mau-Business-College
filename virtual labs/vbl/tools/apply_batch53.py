#!/usr/bin/env python3
"""Batch 53: record the result of the click-through (backend/tests/test_batch53_rows.py) in frontend_checklist.csv.
Only rows whose click-test passed are set to BUILT; FE-FND-25 stays PARTIAL on purpose (see its note). Idempotent: running it twice changes nothing more.
Run from the repository root:  python3 tools/apply_batch53.py"""

import csv, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CSV = os.path.join(ROOT, "frontend_checklist.csv")
sys.path.insert(0, os.path.join(ROOT, "backend"))
os.environ.setdefault("VBL_SECRET", "x")
os.environ.setdefault("PORTAL_SSO_SECRET", "x")

T = "Batch 53: click-tested in a real Chromium ({f}, {n} checks)."
ROWS = {  # id: (test file, checks, extra note)
    "FE-AUTH-17": (
        "rows53_a.py",
        6,
        "The bridge page signs in, refuses a replayed assertion and shows a summary when storage is blocked.",
    ),
    "FE-DASH-04": (
        "rows53_a.py",
        6,
        "Oldest wait, over-a-week warning, bar text equivalent and queue link.",
    ),
    "FE-DASH-08": (
        "rows53_a.py",
        6,
        "Fixed: the page said sampling routes 'do not exist yet'; it now links to /quality. Two assessors who disagree are flagged; sampling never repeats work.",
    ),
    "FE-ACC-15": (
        "rows53_b.py",
        8,
        "Suggest, post (with confirmation) and write off; an unbalanced correction and a student write-off are refused.",
    ),
    "FE-SAL-06": (
        "rows53_b.py",
        7,
        "Allocation and refund submits clicked. A credit note is applied to open invoices first, so a refund needs credit still on account.",
    ),
    "FE-PRO-02": (
        "rows53_b.py",
        10,
        "Supplier invoice listed beside the exceptions banner; ageing shown.",
    ),
    "FE-PRO-03": (
        "rows53_b.py",
        10,
        "Added: a Resolve button (reason required) for people who may approve purchases; students are told who can. Emergency order exception resolved end to end.",
    ),
    "FE-INV-05": (
        "rows53_b.py",
        9,
        "Transfer request, send, receive; damaged stock written off by a second person; obsolete stock report.",
    ),
    "FE-BUD-02": (
        "rows53_b.py",
        8,
        "Tax code, rate, calculation, taxed posting, adjustment and reconciliation; a direct posting to the control account is reported. Tax-inclusive amounts round the net down (137.94 on 1,000.00 at 16%).",
    ),
    "FE-AUD-01": (
        "rows53_b.py",
        22,
        "Engagement from plan to complete: objective, risk, fraud risk, materiality, evidence, sample (same seed, same sample), working paper, finding, recommendation, follow-up, control and substantive tests, trail review.",
    ),
    "FE-CMP-03": (
        "rows53_c.py",
        16,
        "Capture, versions (reason required), submit; the queue holds the newest version once.",
    ),
    "FE-CMP-06": (
        "rows53_c.py",
        16,
        "File attach stored with its fingerprint; oversize refused in words.",
    ),
    "FE-CMP-07": (
        "rows53_c.py",
        16,
        "JSON download and print clicked; navigation hidden in print view.",
    ),
    "FE-ASM-05": (
        "rows53_c.py",
        14,
        "Moderation (assigned moderator only; outcome first), second review (named reviewer; reason to overturn), appeal (student lodges, second person decides) and re-assessment request.",
    ),
    "FE-ASM-06": (
        "rows53_c.py",
        6,
        "Rubric builder: duplicate criterion ids and empty criteria refused; new version added, earlier kept; students do not see the builder.",
    ),
    "FE-SCN-02": (
        "rows53_d.py",
        24,
        "Student starts a run from a seed, chooses, score and history kept after reload.",
    ),
    "FE-SCN-06": (
        "rows53_d.py",
        24,
        "Fixed: platform administrator's Analyse returned 403 with nothing shown. Library draft, publish, new version; import and review by one person, publish by another. Empty-state text now says an institution administrator imports.",
    ),
    "FE-AI-02": (
        "rows53_d.py",
        12,
        "Chat, Why this answer, flag (reason required, joins the trainer's queue), practice score.",
    ),
    "FE-AI-GOV": (
        "rows53_d.py",
        11,
        "Fixed: screens compared against me.id but /auth/me returns user_id, so a drafter was offered Approve on their own prompt (also requests and erasure). Prompt versions, evaluation set and memory guard clicked.",
    ),
    "FE-TEAM-02": (
        "rows53_e.py",
        19,
        "Send as a department, unread filter, reply in thread; reading marks it read.",
    ),
    "FE-TEAM-03": (
        "rows53_e.py",
        19,
        "Raise, overdue call-out, reject needs a reason, the team lead may act for either department. Hint text corrected to say so.",
    ),
    "FE-TEAM-04": (
        "rows53_e.py",
        19,
        "Calendar file download lists open requests with due dates and omits finished ones.",
    ),
    "FE-LRN-01": (
        "rows53_f.py",
        25,
        "Workspace with coverage, progress and reading list.",
    ),
    "FE-LRN-02": (
        "rows53_f.py",
        25,
        "Shelf save/remove, notes (300 character limit) and library search.",
    ),
    "FE-LRN-03": (
        "rows53_f.py",
        25,
        "Recording progress moves only forward; 90% marks it watched.",
    ),
    "FE-LRN-04": (
        "rows53_f.py",
        25,
        "Search covers learning materials and objectives (not shelf notes); screen text corrected. Short and empty searches handled.",
    ),
    "FE-ATT-01": (
        "rows53_f.py",
        22,
        "Fixed: a student was offered Cancel on a proposed placement but the server refused it (now allowed while PROPOSED only). Students could not propose because employers are staff-only: openings now carry employer and dates and offer Propose this placement. Incidents, tasks, logbook, completion gates, supervisor sign-in.",
    ),
    "FE-ENT-02": (
        "rows53_f.py",
        13,
        "Fixed: notifications showed an id fragment instead of their text; added Mark as read; the approver lookup now says no rule covers an amount. Minutes, workflow advance, escalations clicked.",
    ),
    "FE-ADM-04": (
        "rows53_f.py",
        14,
        "Cohorts, adding students, roster check then apply, linking and results download.",
    ),
    "FE-ADM-10": (
        "rows53_f.py",
        10,
        "Column matching, preview, skip-the-bad-rows import and recent imports.",
    ),
    "FE-INT-01": (
        "rows53_f.py",
        8,
        "Credential issue (secret shown once) and revoke, dead-letter requeue, resend decisions.",
    ),
    "FE-INT-02": (
        "rows53_f.py",
        7,
        "Fixed: after a successful action the button stayed disabled unless the page refreshed (a second gradebook download needed a reload). Link, relink, three gradebook layouts, unlink.",
    ),
    "FE-IN-01": (
        "rows53_f.py",
        6,
        "Grades import (a grade above 100 refuses the whole file), unmatched students listed, reconciliation.",
    ),
    "FE-LED-51": (
        "rows53_f.py",
        21,
        "Fixed: scheduling a reversal again after cancelling one returned a server error (now a clear message); the parent-company form is shown only to staff. Opening balances, reversals, source document, exports, parent, template.",
    ),
    "FE-FND-26": (
        "rows53_g.py",
        9,
        "Checked over a real TLS handshake with a self-signed local certificate (Chromium started with --ignore-certificate-errors): secure context, HSTS, service worker, app-only cache, offline notice, plain HTTP redirected when HTTPS is required. Not yet checked against a public domain with a CA-signed certificate.",
    ),
    "FE-QA-05": (
        "rows53_g.py",
        0,
        "Browser suites: batch 46, 49 (contrast and keyboard), 51, 52 and 53 (328 checks in 7 groups).",
    ),
    "FE-QA-07": (
        "rows53_g.py",
        1,
        "Twelve screens at 390, 768 and 1280 px: no sideways scrolling and layout within 3% of stored baselines (backend/tests/visual_baselines, text masked). Fixed: at phone width the top bar pushed every screen to 462 px.",
    ),
    "FE-QA-08": (
        "rows53_g.py",
        4,
        "Ceilings measured on a throttled phone (4x CPU, 1.6 Mbit/s, 150 ms): first screen 7.1 to 7.6 s (ceiling 10 s), about 1,038 KB (ceiling 1,300 KB), 69 to 101 requests (ceiling 125); every later screen under 1 s (ceiling 2.5 s). These are regression guards set from today's measurement, not targets met.",
    ),
}

B52 = [  # (id, area, screen, feature, roles, view function, priority, extra)
    (
        "FE-INT-03",
        "INT",
        "Connections",
        "Outside connections to other services (secrets sealed when saved)",
        "institution_admin",
        "connections",
        "P1",
        "Tested against fake services only; no connection has run against a live service yet.",
    ),
    (
        "FE-INT-04",
        "INT",
        "OneRoster",
        "Read students from the college's OneRoster service and apply them all-or-nothing",
        "institution_admin",
        "oneroster",
        "P2",
        "Tested against a fake; not yet run against a live OneRoster service.",
    ),
    (
        "FE-INT-05",
        "INT",
        "LTI",
        "LMS launch (LTI 1.3) and grade return",
        "institution_admin",
        "lti",
        "P2",
        "Tested against a fake; not yet run against a live LMS. institution_code is now returned by /auth/me for the key address and provider sign-in.",
    ),
    (
        "FE-INT-06",
        "INT",
        "Linked sign-ins",
        "Link the institution account to this one so provider sign-in works",
        "institution_admin",
        "identities",
        "P2",
        "Tested against a fake provider only.",
    ),
    (
        "FE-INT-07",
        "INT",
        "Sign-in callback",
        "Provider sign-in callback: exchange the code and sign in",
        "all",
        "oidcCallback",
        "P2",
        "Tested against a fake provider only.",
    ),
    (
        "FE-LIB-01",
        "LIB",
        "Library fines",
        "Library fines: list by status and the fine policy; a student sees their own",
        "trainer",
        "fines",
        "P2",
        "",
    ),
    (
        "FE-LIB-02",
        "LIB",
        "ISBN lookup",
        "ISBN lookup: look a book up or fill the blank fields of a catalogue item",
        "trainer",
        "isbn",
        "P3",
        "Lookup runs against a fake catalogue in the tests.",
    ),
    (
        "FE-CUR-01",
        "CUR",
        "Curriculum references",
        "Verified official references (TVETA, CDACC): propose, verify, reject, retire",
        "institution_admin",
        "references",
        "P2",
        "",
    ),
    (
        "FE-CUR-02",
        "CUR",
        "Rubric mapping",
        "Portal rubric map: map each Lab criterion to a portal criterion",
        "institution_admin",
        "rubricMap",
        "P2",
        "",
    ),
    (
        "FE-LRN-05",
        "LRN",
        "Attendance import",
        "Import an attendance report from Zoom, Teams or Meet, matched by e-mail",
        "trainer",
        "attendanceImport",
        "P3",
        "",
    ),
    (
        "FE-SAL-10",
        "SAL",
        "Payments",
        "Ask a customer to pay an invoice from their phone (simulated provider when none is set up)",
        "student;trainer",
        "payments",
        "P1",
        "Payment provider is a fake in the tests; not yet run against a live provider.",
    ),
    (
        "FE-SAL-11",
        "SAL",
        "Write-offs",
        "Bad-debt write-offs: ask to write off, a different person approves",
        "student;trainer",
        "writeOffs",
        "P2",
        "",
    ),
]


def add_batch52_rows(rows, fields):
    import re

    os.environ.setdefault("VBL_SECRET", "x")
    from vbl.api.routes import ROUTES

    src = open(
        os.path.join(ROOT, "backend/vbl/static/app/view-batch52.js"), encoding="utf-8"
    ).read()
    funcs = {
        re.match(r"(\w+)", f).group(1): f
        for f in re.split(r"\nexport (?:async )?function ", src)[1:]
    }

    def match(m, p):
        for r in ROUTES:
            if r["method"] == m and re.match(
                "^"
                + re.sub(
                    r"\\\{[^}]+\\\}",
                    "[^/]+",
                    re.escape(r["path"].replace("/api/v1", "")),
                )
                + "$",
                p,
            ):
                return f"{m} {r['path'].replace('/api/v1', '/api/v1')}"

    ids = {b[0] for b in B52}
    rows[:] = [
        r for r in rows if not (r["id"] in ids and "row added" in r["notes"])
    ]  # regenerate so a corrected description replaces an earlier one
    have = {r["id"] for r in rows}
    added = 0
    for rid, area, screen, feature, roles, fn, prio, extra in B52:
        if rid in have:
            continue
        calls = set()
        for m in re.finditer(
            r"api\.(get|post|put|del|delete|patch|blob|listAll)\(\s*[`\"']([^`\"']+)[`\"']",
            funcs[fn],
        ):
            meth = {
                "get": "GET",
                "post": "POST",
                "put": "PUT",
                "del": "DELETE",
                "delete": "DELETE",
                "patch": "PATCH",
                "blob": "GET",
                "listAll": "GET",
            }[m.group(1)]
            pth = re.sub(r"\$\{[^}]*\}", "X", m.group(2)).split("?")[0]
            hit = match(meth, pth) or (match("GET", pth) if meth == "GET" else None)
            if hit:
                calls.add(hit)
            elif "/curriculum/references/X/X" in pth:
                calls.update(
                    f"POST /api/v1/curriculum/references/{{ref_id}}/{v}"
                    for v in ("verify", "reject", "retire")
                )
        if fn == "oidcCallback":
            calls.add(
                "POST /api/v1/auth/oidc/callback"
            )  # called with api.request, not api.post
        r = dict.fromkeys(fields, "")
        r.update(
            id=rid,
            area=area,
            screen=screen,
            feature=feature,
            roles=roles,
            api_routes=";".join(sorted(calls)),
            api_status="READY" if calls else "NONE",
            priority=prio,
            status="BUILT",
            planned_batch="52",
            implemented_in=f"view-batch52.js:{fn}",
            notes=(
                "Batch 53: row added; the screen was built in batch 52 and had no row of its own. Click-tested in a real Chromium by tests/test_batch52_browser.py and test_batch52_rows.py (re-run in batch 53, 0 failures). "
                + extra
            ).strip(),
        )
        rows.append(r)
        added += 1
    return added


def main():
    with open(CSV, encoding="utf-8", newline="") as fh:
        rd = csv.DictReader(fh)
        fields = rd.fieldnames
        rows = list(rd)
    by = {r["id"]: r for r in rows}
    changed = 0
    for rid, (f, n, extra) in ROWS.items():
        r = by[rid]
        note = (T.format(f="tests/" + f, n=n) if n else "Batch 53:") + " " + extra
        if "Batch 53" in r["notes"]:
            continue
        r["status"] = "BUILT"
        r["notes"] = (r["notes"].rstrip() + " " + note).strip()
        changed += 1
        if rid.startswith("FE-QA-") and not r["implemented_in"]:
            r["implemented_in"] = f"tests/{f}:register"
    r = by["FE-FND-25"]
    if "Batch 53" not in r["notes"]:
        r["notes"] = (
            r["notes"].rstrip()
            + " Batch 53 measured it in a browser: choosing Kiswahili changes the navigation and the dashboard, remembered across reloads, but only 1 of 12 other screen titles changes and about 40% of words are identical in both languages (the i18n scan only sees text passed through t(), so its 447 of 447 does not mean screens are translated). Stays PARTIAL: most screens are still English and the Kiswahili needs a native review."
        )
        changed += 1
    # FE-QA-06: contrast and keyboard are automated; the screen reader pass is manual and cannot be done here
    q6 = by["FE-QA-06"]
    if "Batch 53" not in q6["notes"]:
        q6["feature"] = "Colour contrast and keyboard check in a browser"
        q6["status"] = "BUILT"
        q6["implemented_in"] = (
            q6["implemented_in"] or "tests/test_batch49_a11y_browser.py:run"
        )
        q6["notes"] = (
            q6["notes"].rstrip()
            + " Batch 53: re-run, 0 findings over 64 page views. The screen reader pass (NVDA, TalkBack) is its own row, FE-QA-09."
        )
        changed += 1
        new = dict(q6)
        new.update(
            id="FE-QA-09",
            feature="Screen reader pass (NVDA on Windows, TalkBack on Android)",
            status="NOT_STARTED",
            implemented_in="",
            notes="Manual: needs a person with the screen readers. Cannot be done by an automated browser test. Split from FE-QA-06 in batch 53.",
        )
        rows.insert(rows.index(q6) + 1, new)
    changed += add_batch52_rows(rows, fields)
    with open(CSV, "w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=fields, lineterminator="\n")
        w.writeheader()
        w.writerows(rows)
    print(f"{changed} rows updated; {len(rows)} rows")


if __name__ == "__main__":
    main()
