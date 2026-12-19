#!/usr/bin/env python3
"""IN002 - scheduled roster sync. Reads `$VBL_SIS_DROP_DIR/<institution id>/roster.csv` for every institution whose schedule is switched on
(PUT /sis/schedule) and applies it exactly like a manual import. An unchanged file is skipped; a file with errors is rejected whole; a file that
would withdraw many entries is held for an administrator.

    VBL_DB=vbl.db VBL_SECRET=... VBL_SIS_DROP_DIR=/srv/vbl/sis python3 tools/sis_worker.py --once
    python3 tools/sis_worker.py --interval 900
"""

import argparse, json, os, sys, time

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from vbl.container import VBL  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--once", action="store_true")
    ap.add_argument("--interval", type=int, default=900)
    a = ap.parse_args()
    v = VBL(os.environ.get("VBL_DB", "vbl.db"))
    while True:
        for r in v.sis_schedule.run_due():
            print(
                "sis_worker:",
                json.dumps(
                    {k: r.get(k) for k in ("institution_id", "status", "detail")}
                ),
            )
        if a.once:
            return
        time.sleep(max(60, a.interval))


if __name__ == "__main__":
    main()
