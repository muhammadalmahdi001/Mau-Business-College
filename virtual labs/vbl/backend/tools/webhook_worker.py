#!/usr/bin/env python3
"""Webhook delivery worker (API017). Turns new audit events into deliveries and sends what is due, in a loop.
    VBL_SECRET=... VBL_DATA_KEY=... VBL_DB=vbl.db python3 tools/webhook_worker.py [--interval 5] [--once]
Safe to run more than one copy: a delivery is claimed before it is sent, so each event goes out once. Stop with Ctrl-C / SIGTERM (finishes the current pass)."""

import argparse, os, signal, sys, time

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from vbl.container import VBL

stop = False


def main():
    global stop
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--interval", type=float, default=5.0)
    ap.add_argument("--once", action="store_true")
    a = ap.parse_args()
    signal.signal(signal.SIGTERM, lambda *_: globals().__setitem__("stop", True))
    v = VBL(os.environ.get("VBL_DB", "vbl.db"))
    while not stop:
        r = v.webhooks.run_once()
        if any(r.values()):
            print(time.strftime("%H:%M:%S"), r, flush=True)
        if a.once:
            break
        try:
            time.sleep(a.interval)
        except KeyboardInterrupt:
            break


if __name__ == "__main__":
    main()
