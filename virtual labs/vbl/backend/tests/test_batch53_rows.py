"""Batch 53: click-through for every checklist row that was still PARTIAL or NOT_STARTED after batch 52.
Run everything:  cd backend && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers python3 tests/test_batch53_rows.py
One row or several (comma separated):  ... test_batch53_rows.py FE-ROW-ID[,FE-OTHER-ID]
Each group (a to g) runs in its own process against its own fresh demo institution: one long run makes the browser and the server (which share a process)
slow enough for clicks to race re-renders, and the layout baselines in visual_baselines/ are only stable when each group starts from the same data.
Exit 1 on any failure; skipped (exit 0) without Chromium. VBL_UPDATE_BASELINES=1 rewrites the layout baselines."""

import os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
NAMES = ["a", "b", "c", "d", "e", "f", "g"]

if __name__ == "__main__":
    only = sys.argv[1] if len(sys.argv) > 1 else None
    group = os.environ.get("VBL_GROUP")
    if group:  # child: one group, one world
        from harness53 import Runner

        r = Runner(only).build()
        __import__(f"rows53_{group}").register(r)
        sys.exit(r.run())
    total_pass = total_fail = 0
    code = 0
    for g in NAMES:
        p = subprocess.run(
            [sys.executable, __file__] + sys.argv[1:],
            env={**os.environ, "VBL_GROUP": g},
            capture_output=True,
            text=True,
        )
        out = p.stdout + p.stderr
        sys.stdout.write(
            "".join(l + "\n" for l in out.splitlines() if not l.startswith(" "))
        )
        for l in out.splitlines():
            if " passed, " in l and l.strip().endswith("failure(s)"):
                a, b = l.split(" passed, ")
                total_pass += int(a)
                total_fail += int(b.split()[0])
        code = code or p.returncode
    print(f"\nALL GROUPS: {total_pass} passed, {total_fail} failure(s)")
    sys.exit(1 if total_fail or code else 0)
