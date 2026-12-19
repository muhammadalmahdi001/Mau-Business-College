"""SEC002 / PA020 — tamper-evident, hash-chained, append-only audit log."""

import hashlib
from .db import now, new_id, dumps
from .errors import Forbidden
from .security import Actor, require

GENESIS = "0" * 64


def _hash(prev, payload):
    return hashlib.sha256((prev + payload).encode()).hexdigest()


def record(
    db, actor, action, entity=None, entity_id=None, detail=None, institution_id=None
):
    """Append an event inside the caller's transaction so business change and audit commit together."""
    with db.tx():
        last = db.one("SELECT hash FROM audit_events ORDER BY seq DESC LIMIT 1")
        prev = last["hash"] if last else GENESIS
        eid, ts = new_id(), now()
        inst = institution_id or (actor.institution_id if actor else None)
        actor_id = actor.user_id if actor else None
        kind = actor.kind if actor else "system"
        det = dumps(detail or {})
        h = _hash(
            prev, dumps([eid, inst, actor_id, kind, action, entity, entity_id, det, ts])
        )
        db.run(
            "INSERT INTO audit_events(id,institution_id,actor_id,actor_kind,action,entity,entity_id,detail,ts,prev_hash,hash)"
            " VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (eid, inst, actor_id, kind, action, entity, entity_id, det, ts, prev, h),
        )
    for fn in tuple(
        getattr(db, "audit_listeners", ())
    ):  # batch 49: event-driven services (e-mail notices) hear about every recorded action
        try:
            fn(actor, action, entity, entity_id, detail or {}, inst)
        except Exception:  # a listener can never undo or block the business change
            pass
    return eid


def verify_chain(db):
    """Returns (ok, first_bad_seq). Recomputes every hash from genesis."""
    prev = GENESIS
    for r in db.all("SELECT * FROM audit_events ORDER BY seq"):
        expect = _hash(
            prev,
            dumps(
                [
                    r["id"],
                    r["institution_id"],
                    r["actor_id"],
                    r["actor_kind"],
                    r["action"],
                    r["entity"],
                    r["entity_id"],
                    r["detail"],
                    r["ts"],
                ]
            ),
        )
        if r["prev_hash"] != prev or r["hash"] != expect:
            return False, r["seq"]
        prev = r["hash"]
    return True, None


def list_events(
    db, actor: Actor, action=None, entity=None, entity_id=None, limit=100, offset=0
):
    require(actor, "audit.read")
    if actor.institution_id is None:
        raise Forbidden("institution context required")
    q, args = (
        "SELECT * FROM audit_events WHERE institution_id=?",
        [actor.institution_id],
    )
    for col, val in (("action", action), ("entity", entity), ("entity_id", entity_id)):
        if val:
            q += f" AND {col}=?"
            args.append(val)
    q += " ORDER BY seq DESC LIMIT ? OFFSET ?"
    return db.all(q, (*args, min(int(limit), 500), int(offset)))
