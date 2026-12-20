#!/usr/bin/env python3
"""Feature-by-feature audit: fails if the register is inconsistent with the code base (Directive 6 / final audit)."""
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from silas.register.generate import STATUSES, build
from silas.register.catalogue import EXPECTED_COUNTS


def audit() -> list[str]:
    reg = build(ROOT)
    problems = []
    rows = reg["features"]
    if len(rows) != sum(EXPECTED_COUNTS.values()):
        problems.append(f"catalogue has {len(rows)} codes, expected {sum(EXPECTED_COUNTS.values())}")
    if len({r["code"] for r in rows}) != len(rows):
        problems.append("duplicate feature codes")
    blk_ids = {b["id"] for b in reg["black_register"]}
    for r in rows:
        c, st = r["code"], r["implementation_status"]
        if st not in STATUSES:
            problems.append(f"{c}: invalid status {st}")
        if r["delivered_in_batch"] is None:
            continue
        for f in r["files"]:
            if not os.path.exists(os.path.join(ROOT, f)):
                problems.append(f"{c}: file missing: {f}")
        if st in ("GREEN", "YELLOW") and not r["tests"]:
            problems.append(f"{c}: {st} feature has no referenced automated test")
        if st == "BLACK":
            if not r["missing_dependencies"] or not r["remaining_limitations"]:
                problems.append(f"{c}: BLACK feature must name missing dependencies and limitation")
            if not any(b in r["remaining_limitations"] for b in blk_ids) and not any(c in b["features"] for b in reg["black_register"]):
                problems.append(f"{c}: BLACK feature absent from black_register")
        if st == "YELLOW" and not r["remaining_limitations"]:
            problems.append(f"{c}: YELLOW feature must document its limitation")
        if st == "GREEN" and r["remaining_limitations"] and any(w in r["remaining_limitations"].lower() for w in ("unverified", "pending", "untested")):
            problems.append(f"{c}: GREEN feature has an unverified limitation - should be YELLOW")
    for b in reg["black_register"]:
        for c in b["features"]:
            row = next((r for r in rows if r["code"] == c), None)
            if row is None or row["implementation_status"] == "RED":
                problems.append(f"{b['id']}: references {c} which is not implemented")
    return problems


if __name__ == "__main__":
    p = audit()
    for x in p:
        print("AUDIT FAIL:", x)
    print("register audit:", "FAILED" if p else "OK", f"({len(p)} problems)")
    sys.exit(1 if p else 0)
