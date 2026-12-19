#!/usr/bin/env python3
"""Email delivery worker (IN004). Sends what is queued in the outbox over SMTP, in a loop.
    VBL_SECRET=... VBL_DB=vbl.db SMTP_HOST=mail.example.org [SMTP_PORT=587 SMTP_USER=... SMTP_PASSWORD=... SMTP_STARTTLS=1] python3 tools/email_worker.py [--interval 10] [--once]
Safe to run more than one copy (each message is claimed before it is sent). Credentials come from the environment only; they are never stored in the database."""

import argparse, os, signal, sys, time

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from vbl.container import VBL
from vbl.services.email_outbox import smtp_transport

stop = False


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--interval", type=float, default=10.0)
    ap.add_argument("--once", action="store_true")
    a = ap.parse_args()
    host = os.environ.get("SMTP_HOST")
    if not host:
        sys.exit("SMTP_HOST is not set")
    signal.signal(signal.SIGTERM, lambda *_: globals().__setitem__("stop", True))
    transport = smtp_transport(
        host,
        int(os.environ.get("SMTP_PORT", "587")),
        os.environ.get("SMTP_USER"),
        os.environ.get("SMTP_PASSWORD"),
        starttls=os.environ.get("SMTP_STARTTLS", "1") != "0",
    )
    v = VBL(os.environ.get("VBL_DB", "vbl.db"))
    while not stop:
        r = v.email.deliver_due(transport)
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
