#!/usr/bin/env python3
"""VBI050 — Integration Disaster Recovery.

The scenario this exists for: the portal (or the network to it) was down long enough that a
batch of outbound events exhausted their automatic retries and piled up as DEAD_LETTER
(VBI016). Nothing was lost — record_outbound_event() writes happen in the same transaction as
the business change that caused them (see services/integration.py), so every one of those
events is still sitting in integration_events, in full, with its original payload. This script
is the recovery step: once whatever was actually broken is fixed, bulk-reset every DEAD_LETTER
outbound event back to PENDING so the next tools/sync_worker.py pass picks them all back up.

This does NOT invent any new logic — it calls the exact same
IntegrationService.requeue_dead_letter_event() used by the single-event admin API endpoint
(POST /integration/v1/outbox/{event_id}/requeue), just for every dead-lettered event instead
of one. See docs/VBL_MAIN_PORTAL_DISASTER_RECOVERY.md for the full runbook this script is one
step of (confirm the root cause is fixed BEFORE running this, or the batch will just fail its
way back to DEAD_LETTER again).

Usage:
    VBL_DB=vbl.db python3 tools/dr_replay_failed_events.py --actor-user-id <admin-user-id> [--dry-run]
"""

import argparse
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from vbl.container import VBL  # noqa: E402
from vbl.security import Actor  # noqa: E402


def replay(vbl: VBL, actor: Actor, dry_run: bool = False):
    events = vbl.integration.dead_letter_events(actor)
    print(f"Found {len(events)} DEAD_LETTER outbound event(s).")
    requeued = []
    for row in events:
        if dry_run:
            print(
                f"  [dry-run] would requeue {row['event_id']} ({row['event_type']}, {row['attempts']} attempts, last_error={row['last_error']!r})"
            )
            continue
        vbl.integration.requeue_dead_letter_event(actor, row["event_id"])
        requeued.append(row["event_id"])
        print(f"  requeued {row['event_id']} ({row['event_type']})")
    if not dry_run:
        print(
            f"Requeued {len(requeued)} event(s). Run tools/sync_worker.py to deliver them."
        )
    return requeued


def main():
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument(
        "--actor-user-id",
        required=True,
        help="a Lab user id with user.manage permission (e.g. an institution_admin)",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="list what would be requeued without changing anything",
    )
    args = parser.parse_args()

    db_path = os.environ.get("VBL_DB", "vbl.db")
    vbl = VBL(db_path)
    user = vbl.db.one("SELECT * FROM users WHERE id=?", (args.actor_user_id,))
    if not user:
        sys.exit(f"No user found with id {args.actor_user_id}")
    actor = Actor(user["id"], user["institution_id"], user["role"])
    replay(vbl, actor, dry_run=args.dry_run)


if __name__ == "__main__":
    main()
