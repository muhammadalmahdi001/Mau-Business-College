#!/usr/bin/env python3
"""Checks frontend_checklist.csv against the code so the checklist cannot drift from reality.

  python3 tools/check_frontend_checklist.py            # from the project root; exit 1 on any problem
  python3 tools/check_frontend_checklist.py --summary  # also print the counts

Rules: ids unique; every feature code exists in feature_registry.csv; every api route named is in the live route table; BUILT/PARTIAL rows
name an implementing file (and, for .js files, an exported function that exists); READY rows name routes, MISSING rows name none; a row whose
API is missing is BLOCKED_API, never NOT_STARTED; BUILT rows need a READY API or none needed; planned batch is a number.
"""

import csv, os, re, sys, collections

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, "backend", "vbl", "static", "app")
STATUS = {"BUILT", "PARTIAL", "NOT_STARTED", "BLOCKED_API"}
API = {"READY", "READ_ONLY", "MISSING", "NONE"}
PRIO = {"P0", "P1", "P2", "P3", "P4"}
WARNINGS = []  # rows that name test files this copy no longer holds
KEPT_TESTS = {"tests/js/unit44.test.mjs"}


def load(path=None):
    with open(
        path or os.path.join(ROOT, "frontend_checklist.csv"),
        encoding="utf-8",
        newline="",
    ) as fh:
        return list(csv.DictReader(fh))


def route_keys():
    sys.path.insert(0, os.path.join(ROOT, "backend"))
    os.environ.setdefault("VBL_SECRET", "check")
    from vbl.api.routes import ROUTES

    return {(r["method"], re.sub(r"\{[^}]+\}", "{}", r["path"])) for r in ROUTES}


def codes():
    with open(
        os.path.join(ROOT, "feature_registry.csv"), encoding="utf-8", newline=""
    ) as fh:
        return {r["code"] for r in csv.DictReader(fh)}


def check(rows):
    problems, seen = [], set()
    known, have = codes(), route_keys()
    for r in rows:
        i = r["id"]
        if i in seen:
            problems.append(f"{i}: duplicate id")
        seen.add(i)
        if r["status"] not in STATUS:
            problems.append(f"{i}: bad status {r['status']}")
        if r["api_status"] not in API:
            problems.append(f"{i}: bad api_status {r['api_status']}")
        if r["priority"] not in PRIO:
            problems.append(f"{i}: bad priority")
        if not r["planned_batch"].isdigit():
            problems.append(f"{i}: planned_batch must be a number")
        for c in filter(None, r["feature_codes"].split(";")):
            if c not in known:
                problems.append(f"{i}: unknown feature code {c}")
        rts = [x for x in r["api_routes"].split(";") if x]
        for x in rts:
            m, _, p = x.partition(" ")
            if (m, re.sub(r"\{[^}]+\}", "{}", p)) not in have:
                problems.append(f"{i}: route not in the route table: {x}")
        if r["api_status"] in ("READY", "READ_ONLY") and not rts:
            problems.append(f"{i}: {r['api_status']} but names no route")
        if r["api_status"] in ("MISSING", "NONE") and rts:
            problems.append(f"{i}: {r['api_status']} but names routes")
        if r["api_status"] == "MISSING" and r["status"] == "NOT_STARTED":
            problems.append(f"{i}: API missing, so the status is BLOCKED_API")
        if r["status"] == "BLOCKED_API" and r["api_status"] not in (
            "MISSING",
            "READ_ONLY",
        ):
            problems.append(f"{i}: BLOCKED_API needs a missing or read-only API")
        if r["status"] in ("BUILT", "PARTIAL"):
            impl = r["implemented_in"]
            if not impl:
                problems.append(f"{i}: {r['status']} but implemented_in is empty")
                continue
            f, _, sym = impl.partition(":")
            path = (
                os.path.join(ROOT, "backend", f)
                if f.startswith("tests/")
                else (
                    os.path.join(ROOT, "backend", "vbl", "api", f)
                    if f == "routes.py"
                    else os.path.join(APP, f)
                )
            )
            if f == "routes.py" and not os.path.isfile(path):
                path = os.path.join(ROOT, "backend", "vbl", "api", "routes.py")
            if not os.path.isfile(path):
                # Test files were removed from the batch 44 copy (see README). Say so as a warning, never silently, and still fail for any other missing file.
                if f.startswith("tests/") and f not in KEPT_TESTS:
                    WARNINGS.append(f"{i}: test file not in this copy: {f}")
                    continue
                problems.append(f"{i}: implementing file not found: {f}")
                continue
            body = open(path, encoding="utf-8").read()
            e = re.escape(sym)
            if sym and not re.search(
                rf"(function\s+{e}\b|\bdef\s+{e}\b|\b(const|let)\s+{e}\b|\b{e}\s*\([^)]*\)\s*\{{|\b{e}\s*:)",
                body,
            ):
                problems.append(f"{i}: {sym} not found in {f}")
        if r["status"] == "BUILT" and r["api_status"] in ("MISSING", "READ_ONLY"):
            problems.append(f"{i}: BUILT but the API is {r['api_status']}")
        if r["status"] in ("NOT_STARTED", "BLOCKED_API") and r["implemented_in"]:
            problems.append(f"{i}: not built but names an implementation")
    return problems


if __name__ == "__main__":
    rows = load()
    bad = check(rows)
    if "--summary" in sys.argv:
        c = collections.Counter(r["status"] for r in rows)
        print(f"{len(rows)} rows:", dict(c))
        print("API:", dict(collections.Counter(r["api_status"] for r in rows)))
    for w in WARNINGS:
        print("WARNING", w)
    for p in bad:
        print("PROBLEM", p)
    sys.exit(1 if bad else 0)
