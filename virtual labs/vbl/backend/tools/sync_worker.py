#!/usr/bin/env python3
"""VBI015/016 — the actual "queue" for VBL -> portal delivery.

record_outbound_event() (see services/integration.py) only ever writes a
PENDING row in the same transaction as the business change it came from —
it never touches the network, so a slow/unreachable portal can't block an
assessor's decide() call. This script is what turns those PENDING rows into
real HTTP deliveries, with exponential backoff and a dead-letter cutoff.

Deliberately stdlib-only (urllib, not requests) to match the rest of this
backend's Termux-friendly, no-third-party-dependency discipline.

Usage:
    VBL_DB=vbl.db PORTAL_WEBHOOK_URL=https://portal.example/api/integration/v1/webhooks/vbl \\
    VBL_WEBHOOK_SECRET=... python3 tools/sync_worker.py --once
    # or, left running: python3 tools/sync_worker.py --interval 15
"""

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from vbl.container import VBL  # noqa: E402

BACKOFF_SECONDS = [5, 15, 60, 300, 900, 1800, 3600, 3600]  # index by attempts-so-far


def due(row, now_ts):
    """Simple exponential backoff gate: an already-failed row waits
    BACKOFF_SECONDS[attempts] since its last attempt before being retried
    again, so a persistently-down portal doesn't get hammered every tick."""
    if row["status"] == "PENDING" and row["attempts"] == 0:
        return True
    if not row["processed_at"] and not row["created_at"]:
        return True
    import datetime

    last = row["processed_at"] or row["created_at"]
    try:
        last_ts = datetime.datetime.fromisoformat(last).timestamp()
    except ValueError:
        return True
    wait = BACKOFF_SECONDS[min(row["attempts"], len(BACKOFF_SECONDS) - 1)]
    return now_ts - last_ts >= wait


def run_once(vbl, portal_url):
    sent, failed = 0, 0
    for row in vbl.integration.pending_outbound(limit=25):
        if not due(row, time.time()):
            continue
        raw_body = row["payload"]
        timestamp = str(int(time.time()))
        key_id, signature = vbl.integration.sign_outbound(timestamp, raw_body)
        req = urllib.request.Request(
            portal_url,
            data=raw_body.encode("utf-8"),
            method="POST",
            headers={
                "content-type": "application/json",
                "x-vbl-timestamp": timestamp,
                "x-vbl-signature": signature,
                "x-vbl-key-id": key_id,
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                if 200 <= resp.status < 300:
                    vbl.integration.mark_outbound_sent(row["id"])
                    sent += 1
                else:
                    vbl.integration.mark_outbound_failed(
                        row["id"], row["attempts"] + 1, f"HTTP {resp.status}"
                    )
                    failed += 1
        except urllib.error.URLError as exc:
            vbl.integration.mark_outbound_failed(
                row["id"], row["attempts"] + 1, str(exc)
            )
            failed += 1
    return sent, failed


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--once", action="store_true", help="run a single pass and exit"
    )
    parser.add_argument(
        "--interval",
        type=int,
        default=30,
        help="seconds between passes when not --once",
    )
    args = parser.parse_args()

    db_path = os.environ.get("VBL_DB", "vbl.db")
    portal_url = os.environ.get("PORTAL_WEBHOOK_URL")
    if not portal_url:
        sys.exit(
            "PORTAL_WEBHOOK_URL must be set (e.g. https://portal.example/api/integration/v1/webhooks/vbl)"
        )
    vbl = VBL(db_path)

    while True:
        sent, failed = run_once(vbl, portal_url)
        print(f"sync_worker: sent={sent} failed={failed}")
        if args.once:
            break
        time.sleep(args.interval)


if __name__ == "__main__":
    main()
