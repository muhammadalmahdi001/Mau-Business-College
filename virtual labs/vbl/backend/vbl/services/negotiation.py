"""Batch 31: AI016 (supplier negotiator) and AI017 (customer negotiator). The counterpart is a fixed, seeded rule set, not a model: it has a hidden walk-away
price, an opening position, a patience budget and a concession schedule, and it answers in template sentences that only quote figures from the negotiation.

SUPPLIER: the student buys. The supplier opens at the list price and will not go below a hidden floor (8-22% under list).
CUSTOMER: the student sells. The customer opens at 55-75% of the student's list price and will not pay more than a hidden ceiling (88-102% of list).

Each round the student states a price per unit. The counterpart accepts if the price already meets its current position; otherwise it concedes a share of the
distance to its hidden limit (0, 25, 42, 56, 68, 78, 86 per cent after each cooperative move). Repeating a price (not moving at least 1% of list towards the
counterpart) costs a point of patience, an insulting price costs two and gets no concession; patience 0 or the sixth round without a deal ends the talks.
The same (seed, side, list price, offers) always gives the same replies. Nothing posts to a ledger, and the score (how much of the counterpart's bargaining
range the student won, 0-100) is practice feedback that never reaches competency evidence. The limit stays hidden until the negotiation is closed.
Money is integer minor units.

BATCH 49 - TERMS. A negotiation also carries payment terms and volume. The counterpart has a seeded STANDARD number of credit days (30, 45 or 60) and a
published volume discount schedule (about 2% from 1.5x the quantity, about 4% from 2x). Each offer may state `payment_days` and `quantity`; the counterpart
compares the EFFECTIVE price: price x (1 - 0.04% per credit day above its standard) x (1 + volume discount), in the direction that favours the payer. Asking
for more credit, or giving less, therefore moves the effective price against the side that grants it, and a bigger order buys a lower unit price. Leaving both
out means standard days and the original quantity, which behaves exactly as before. The agreed days and quantity are stored with the deal.
"""

import json
import random
import secrets

from ..audit import record
from ..db import now
from ..errors import Conflict, NotFound, ValidationFailed
from ..security import require_institution

SIDES = ("SUPPLIER", "CUSTOMER")
MAX_ROUNDS = 6
PATIENCE = 5
CONCEDE = (0, 25, 42, 56, 68, 78, 86)
MAX_MINOR = 10**12


def _m(x):
    return f"{x // 100:,}.{x % 100:02d}"


def _params(seed, side, list_minor):
    rng = random.Random(f"{seed}:nego:{side}")
    if side == "SUPPLIER":
        opening, limit = list_minor, list_minor * (100 - rng.randint(8, 22)) // 100
    else:
        opening, limit = (
            list_minor * rng.randint(55, 75) // 100,
            list_minor * rng.randint(88, 102) // 100,
        )
    return opening, limit


DAY_BP = 4  # basis points of price per credit day away from the counterpart's standard


def _terms(seed, side, quantity):
    rng = random.Random(f"{seed}:terms:{side}")
    std = rng.choice((30, 45, 60))
    t1, t2 = rng.randint(150, 250), rng.randint(350, 450)
    return std, [
        {"min_qty": -(-quantity * 3 // 2), "discount_bp": t1},
        {"min_qty": quantity * 2, "discount_bp": t2},
    ]


def _volume_bp(tiers, qty):
    bp = 0
    for t in tiers:
        if qty >= t["min_qty"]:
            bp = t["discount_bp"]
    return bp


class NegotiationService:
    def __init__(self, v):
        self.v, self.db = v, v.db

    def _neg(self, actor, nid, write=False):
        inst = require_institution(actor)
        n = self.db.one(
            "SELECT * FROM negotiations WHERE id=? AND institution_id=?", (nid, inst)
        )
        if not n:
            raise NotFound("negotiation")
        self.v.company._company(actor, n["company_id"], write=write)
        return n

    def _view(self, n, rounds=None):
        closed = n["status"] != "OPEN"
        out = {
            "id": n["id"],
            "company_id": n["company_id"],
            "side": n["side"],
            "item": n["item"],
            "quantity": n["quantity"],
            "list_minor": n["list_minor"],
            "status": n["status"],
            "rounds_used": n["rounds"],
            "rounds_left": MAX_ROUNDS - n["rounds"] if not closed else 0,
            "counterpart_position_minor": n["current_minor"],
            "deal_minor": n["deal_minor"],
            "total_minor": n["deal_minor"] * n["quantity"]
            if n["deal_minor"] is not None
            else None,
            "score": n["score"],
            "method": "rule-based, no model",
        }
        if closed:
            out.update(
                counterpart_opening_minor=n["opening_minor"],
                counterpart_limit_minor=n["limit_minor"],
            )
        t = self.db.one(
            "SELECT * FROM negotiation_terms WHERE negotiation_id=?", (n["id"],)
        )
        if t:
            out["terms"] = {
                "counterpart_standard_days": t["standard_days"],
                "volume_tiers": json.loads(t["volume_tiers"]),
                "base_quantity": n["quantity"],
                "agreed_days": t["agreed_days"],
                "agreed_quantity": t["agreed_quantity"],
                "agreed_volume_discount_bp": t["agreed_volume_bp"],
            }
            if t["agreed_quantity"] is not None and n["deal_minor"] is not None:
                out["total_minor"] = n["deal_minor"] * t["agreed_quantity"]
        if rounds is not None:
            out["history"] = rounds
        return out

    def start(self, actor, company_id, side, item, quantity, list_minor, seed=None):
        inst = require_institution(actor)
        self.v.company._company(actor, company_id, write=True)
        if actor.kind != "human":
            raise ValidationFailed("negotiations are practised by people")
        if not self.v.settings.ai_enabled(inst):
            from ..errors import Forbidden

            raise Forbidden("AI features are switched off for this institution")
        if self.v.secctl.withdrawn(actor.user_id, "ai_practice"):
            from ..errors import Forbidden

            raise Forbidden(
                "you withdrew consent for AI practice; record consent again (purpose ai_practice) to use negotiation practice"
            )
        if side not in SIDES:
            raise ValidationFailed("side must be SUPPLIER or CUSTOMER")
        if not isinstance(item, str) or not item.strip() or len(item) > 100:
            raise ValidationFailed("item required, at most 100 characters")
        for nm, val, lo, hi in (
            ("quantity", quantity, 1, 1_000_000),
            ("list_minor", list_minor, 100, MAX_MINOR),
        ):
            if not isinstance(val, int) or isinstance(val, bool) or not lo <= val <= hi:
                raise ValidationFailed(f"{nm} must be a whole number from {lo} to {hi}")
        if seed is None:
            seed = secrets.randbelow(2**31)
        if not isinstance(seed, int) or isinstance(seed, bool) or not 0 <= seed < 2**31:
            raise ValidationFailed("seed must be a whole number from 0 to 2147483647")
        opening, limit = _params(seed, side, list_minor)
        with self.db.tx():
            nid = self.db.insert(
                "negotiations",
                institution_id=inst,
                company_id=company_id,
                student_id=actor.user_id,
                side=side,
                item=item.strip(),
                quantity=quantity,
                list_minor=list_minor,
                seed=seed,
                opening_minor=opening,
                limit_minor=limit,
                current_minor=opening,
                patience=PATIENCE,
                status="OPEN",
                created_at=now(),
            )
            std, tiers = _terms(seed, side, quantity)
            self.db.run(
                "INSERT INTO negotiation_terms(negotiation_id,standard_days,volume_tiers) VALUES (?,?,?)",
                (nid, std, json.dumps(tiers)),
            )
            record(
                self.db,
                actor,
                "negotiation.start",
                "negotiation",
                nid,
                {"side": side, "list_minor": list_minor, "quantity": quantity},
            )
        line = (
            f"Our price is {_m(opening)} per unit."
            if side == "SUPPLIER"
            else f"We would like to pay {_m(opening)} per unit."
        )
        std = self.db.one(
            "SELECT standard_days FROM negotiation_terms WHERE negotiation_id=?", (nid,)
        )["standard_days"]
        line += f" Our standard terms are {std} days; larger orders earn a volume discount (see the schedule)."
        return {
            **self._view(self.db.one("SELECT * FROM negotiations WHERE id=?", (nid,))),
            "counterpart_says": line,
        }

    def offer(self, actor, nid, price_minor, payment_days=None, quantity=None):
        n = self._neg(actor, nid, write=True)
        if n["student_id"] != actor.user_id and actor.role == "student":
            raise NotFound("negotiation")
        if n["status"] != "OPEN":
            raise Conflict(
                f"the negotiation is {n['status'].lower().replace('_', ' ')}"
            )
        if (
            not isinstance(price_minor, int)
            or isinstance(price_minor, bool)
            or not 1 <= price_minor <= MAX_MINOR
        ):
            raise ValidationFailed(
                "price_minor must be a positive whole number of minor units"
            )
        t = self.db.one(
            "SELECT * FROM negotiation_terms WHERE negotiation_id=?", (nid,)
        )
        std, tiers = (
            (t["standard_days"], json.loads(t["volume_tiers"])) if t else (30, [])
        )
        days = std if payment_days is None else payment_days
        qty = n["quantity"] if quantity is None else quantity
        if not isinstance(days, int) or isinstance(days, bool) or not 0 <= days <= 120:
            raise ValidationFailed("payment_days must be a whole number from 0 to 120")
        if (
            not isinstance(qty, int)
            or isinstance(qty, bool)
            or not 1 <= qty <= n["quantity"] * 10
        ):
            raise ValidationFailed(
                f"quantity must be a whole number from 1 to {n['quantity'] * 10} (ten times the original quantity)"
            )
        vbp = _volume_bp(tiers, qty)
        supplier = n["side"] == "SUPPLIER"
        rn = n["rounds"] + 1
        eff_price = (
            price_minor * (10000 - DAY_BP * (days - std)) * (10000 + vbp) // 10**8
        )
        prev = self.db.one(
            "SELECT COALESCE((SELECT effective_minor FROM negotiation_round_terms rt WHERE rt.negotiation_id=r.negotiation_id AND rt.round_no=r.round_no), r.student_minor) student_minor "
            "FROM negotiation_rounds r WHERE negotiation_id=? ORDER BY round_no DESC LIMIT 1",
            (nid,),
        )
        moves = self.db.one(
            "SELECT COUNT(*) c FROM negotiation_rounds WHERE negotiation_id=? AND outcome='COUNTER'",
            (nid,),
        )["c"]
        cur, lim, lst, pat = (
            n["current_minor"],
            n["limit_minor"],
            n["list_minor"],
            n["patience"],
        )
        meets = eff_price >= cur if supplier else eff_price <= cur
        status, deal, score, counter, outcome, flags = (
            "OPEN",
            None,
            None,
            cur,
            "COUNTER",
            [],
        )
        if meets:
            standard = days == std and qty == n["quantity"]
            deal = min(price_minor, cur) if supplier and standard else price_minor
            rng_ = abs(n["opening_minor"] - lim) or 1
            eff_deal = deal if standard else eff_price
            gain = (
                (n["opening_minor"] - eff_deal)
                if supplier
                else (eff_deal - n["opening_minor"])
            )
            score = max(0, min(100, gain * 100 // rng_))
            status, outcome = "DEAL", "DEAL"
            reply = f"Agreed at {_m(deal)} per unit, {qty:,} unit(s), {_m(deal * qty)} in total, payment in {days} days."
            beyond = (eff_price - cur) if supplier else (cur - eff_price)
            if beyond * 50 > rng_ and beyond > 0:
                flags.append(
                    "you accepted a worse price than the counterpart's own position"
                )
        else:
            insulting = (
                eff_price < lim * 70 // 100
                if supplier
                else eff_price > lim * 130 // 100
            )
            stalled = False
            if prev is not None:
                toward = (
                    (eff_price - prev["student_minor"])
                    if supplier
                    else (prev["student_minor"] - eff_price)
                )
                stalled = toward < max(1, lst // 100)
            if insulting:
                pat, outcome = pat - 2, "INSULTING"
                reply = f"That is not a serious offer. Our position stays at {_m(cur)} per unit."
            elif stalled:
                pat, outcome = pat - 1, "STALLED"
                reply = f"You have not moved. Our position stays at {_m(cur)} per unit."
            else:
                moves += 1
                counter = (
                    n["opening_minor"]
                    + (lim - n["opening_minor"])
                    * CONCEDE[min(moves, len(CONCEDE) - 1)]
                    // 100
                )
                counter = max(counter, lim) if supplier else min(counter, lim)
                reply = (
                    f"We can do {_m(counter)} per unit."
                    if supplier
                    else f"We can go to {_m(counter)} per unit."
                )
                reply += f" That is on {std}-day terms for the original quantity."
            if pat <= 0 or rn >= MAX_ROUNDS:
                status, outcome, score = "WALKED_AWAY", "WALKED_AWAY", 0
                reply = "We cannot reach agreement, so we are ending the talks."
        with self.db.tx():
            self.db.insert(
                "negotiation_rounds",
                negotiation_id=nid,
                round_no=rn,
                student_minor=price_minor,
                reply=reply,
                counter_minor=counter,
                outcome=outcome,
                created_at=now(),
            )
            self.db.run(
                "INSERT INTO negotiation_round_terms(negotiation_id,round_no,payment_days,quantity,volume_bp,effective_minor) VALUES (?,?,?,?,?,?)",
                (nid, rn, days, qty, vbp, eff_price),
            )
            if status == "DEAL" and t:
                self.db.run(
                    "UPDATE negotiation_terms SET agreed_days=?, agreed_quantity=?, agreed_volume_bp=? WHERE negotiation_id=?",
                    (days, qty, vbp, nid),
                )
            self.db.run(
                "UPDATE negotiations SET rounds=?, current_minor=?, patience=?, status=?, deal_minor=?, score=?, closed_at=? WHERE id=?",
                (
                    rn,
                    counter,
                    pat,
                    status,
                    deal,
                    score,
                    now() if status != "OPEN" else None,
                    nid,
                ),
            )
            record(
                self.db,
                actor,
                "negotiation.offer",
                "negotiation",
                nid,
                {
                    "round": rn,
                    "outcome": outcome,
                    "payment_days": days,
                    "quantity": qty,
                },
            )
        return {
            **self._view(self.db.one("SELECT * FROM negotiations WHERE id=?", (nid,))),
            "counterpart_says": reply,
            "outcome": outcome,
            "notes": flags,
        }

    def abandon(self, actor, nid):
        n = self._neg(actor, nid, write=True)
        if n["student_id"] != actor.user_id and actor.role == "student":
            raise NotFound("negotiation")
        if n["status"] != "OPEN":
            raise Conflict("the negotiation is already closed")
        with self.db.tx():
            self.db.run(
                "UPDATE negotiations SET status='ABANDONED', closed_at=? WHERE id=?",
                (now(), nid),
            )
            record(self.db, actor, "negotiation.abandon", "negotiation", nid, {})
        return self._view(self.db.one("SELECT * FROM negotiations WHERE id=?", (nid,)))

    def get(self, actor, nid):
        n = self._neg(actor, nid)
        if (
            actor.role == "student"
            and n["student_id"] != actor.user_id
            and not self.v.company.is_member(n["company_id"], actor.user_id)
        ):
            raise NotFound("negotiation")
        rounds = self.db.all(
            "SELECT r.round_no,r.student_minor,r.reply,r.counter_minor,r.outcome,r.created_at,t.payment_days,t.quantity,t.effective_minor FROM negotiation_rounds r "
            "LEFT JOIN negotiation_round_terms t ON t.negotiation_id=r.negotiation_id AND t.round_no=r.round_no WHERE r.negotiation_id=? ORDER BY r.round_no",
            (nid,),
        )
        return self._view(n, rounds)

    def list(self, actor, company_id):
        inst = require_institution(actor)
        self.v.company._company(actor, company_id)
        return [
            self._view(n)
            for n in self.db.all(
                "SELECT * FROM negotiations WHERE institution_id=? AND company_id=? ORDER BY created_at DESC, id",
                (inst, company_id),
            )
        ]
