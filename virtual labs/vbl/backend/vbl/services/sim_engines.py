"""Batch 30: AI036-AI040, the simulated outside world a company trades in. Seeded and rule-based: NO model is involved, nothing here is real data.

A *world* belongs to one company. Staff create it (a seed, a severity CALM/NORMAL/HARSH, up to six sectors) and advance it month by month.
Every month is a pure function of (seed, month, previous month), so the same seed always produces the same world and `verify` replays it from month 0.

AI039 economic scenario engine  - regime (STABLE/BOOM/SLOWDOWN/SHOCK), GDP growth, inflation, policy rate, exchange rate, fuel index
AI037 market simulation         - demand and price index per sector (growth, inflation and a seasonal wave)
AI038 competitor simulation     - rivals with strategies (price cutter / premium / follower / aggressive), exits and entrants, market shares
AI036 business news simulator   - headlines written from the month's changes; every figure in a headline is in its `data`
AI040 crisis simulation         - scheduled company crises with response options; the student's choice is scored 0-5 (formative, NOT an assessment decision)

Nothing here posts to a ledger, decides an assessment or changes a competency. Money is not simulated, only indices and rates (integers: basis points, cents, index points)."""

import random, re, zlib
from ..audit import record
from ..db import dumps, loads, now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from ..security import require, require_institution

SEVERITIES = ("CALM", "NORMAL", "HARSH")
VOL = {"CALM": 1, "NORMAL": 2, "HARSH": 4}
MAX_MONTH, MAX_ADVANCE, MAX_WORLDS = 120, 12, 5
DEFAULT_SECTORS = ["FOOD", "RETAIL", "SERVICES", "MANUFACTURING"]
STRATEGIES = ("PRICE_CUTTER", "PREMIUM", "FOLLOWER", "AGGRESSIVE")
DEFAULT_STANCE = {"price_index": 100, "quality": 3, "marketing": 1}
CRISIS_WINDOW = 2  # a crisis can be answered for this many months, then it expires unanswered (score 0)
CRISIS_COOLDOWN = 3  # at least two clear months between crises
CRISIS_P = {
    "CALM": 3,
    "NORMAL": 8,
    "HARSH": 18,
}  # percent chance of a crisis in an eligible month (doubled in a SHOCK regime)

REGIMES = {  # what the economy drifts toward: gdp/inflation/rate in basis points, fx drift in bp per month, fuel in index points per month
    "STABLE": dict(gdp=450, infl=520, fx=5, fuel=0, text="stable"),
    "BOOM": dict(gdp=700, infl=640, fx=-5, fuel=1, text="expanding"),
    "SLOWDOWN": dict(gdp=150, infl=450, fx=20, fuel=-1, text="slowing"),
    "SHOCK": dict(gdp=-100, infl=900, fx=120, fuel=6, text="under stress"),
}
TRANSITIONS = {  # percent weights, scaled by severity for the bad regimes
    "STABLE": {"STABLE": 82, "BOOM": 8, "SLOWDOWN": 8, "SHOCK": 2},
    "BOOM": {"STABLE": 20, "BOOM": 70, "SLOWDOWN": 8, "SHOCK": 2},
    "SLOWDOWN": {"STABLE": 25, "BOOM": 3, "SLOWDOWN": 66, "SHOCK": 6},
    "SHOCK": {"STABLE": 10, "BOOM": 0, "SLOWDOWN": 45, "SHOCK": 45},
}
BAD_SCALE = {
    "CALM": 3,
    "NORMAL": 10,
    "HARSH": 25,
}  # tenths: CALM x0.3, NORMAL x1, HARSH x2.5 on SLOWDOWN and SHOCK weights

CRISES = [
    dict(
        key="SUPPLIER_FAILURE",
        title="A key supplier cannot deliver",
        weights={"SLOWDOWN": 3, "SHOCK": 3},
        description="Your main supplier has told you it cannot deliver this month's order. Customers are expecting stock.",
        options=[
            (
                "alt",
                "Buy from an alternative supplier at a higher price and tell customers about any delay",
                5,
                "Orders are filled; margin drops this month but the customer relationships hold.",
            ),
            (
                "delay",
                "Delay customer orders and keep customers informed while the supplier recovers",
                3,
                "No extra cost, but some customers go elsewhere.",
            ),
            (
                "substitute",
                "Substitute unapproved goods without a quality check",
                1,
                "Stock arrives, but unchecked goods bring complaints and returns.",
            ),
            (
                "wait",
                "Do nothing and hope delivery resumes",
                0,
                "Orders go unfilled and customers are not told.",
            ),
        ],
    ),
    dict(
        key="CASH_SQUEEZE",
        title="Customers are paying late and cash is tight",
        weights={"SLOWDOWN": 4, "SHOCK": 3},
        description="Several large customers have stretched their payments. Cash will not cover payroll and supplier invoices at month end.",
        options=[
            (
                "chase",
                "Chase overdue debtors, agree a payment plan with suppliers and arrange a short overdraft",
                5,
                "Cash recovers and supplier trust is kept.",
            ),
            (
                "factor",
                "Sell the overdue invoices at a discount for immediate cash",
                3,
                "Cash arrives now at a known cost.",
            ),
            (
                "stretch",
                "Quietly stop paying every supplier",
                1,
                "Suppliers tighten terms and some stop supplying.",
            ),
            (
                "cut",
                "Dismiss staff without following the process",
                0,
                "A legal and morale problem on top of the cash problem.",
            ),
        ],
    ),
    dict(
        key="DATA_BREACH",
        title="A staff mailbox has been compromised",
        weights={"STABLE": 2, "BOOM": 2, "SLOWDOWN": 2, "SHOCK": 2},
        description="A phishing email led to a staff mailbox being used to send messages to customers.",
        options=[
            (
                "contain",
                "Contain it, reset credentials, tell affected customers and follow your data-protection duties",
                5,
                "Damage is limited and obligations are met.",
            ),
            (
                "quiet",
                "Fix it quietly and tell nobody",
                1,
                "The problem is fixed but the duty to inform was not met.",
            ),
            (
                "blame",
                "Blame the employee publicly",
                0,
                "Morale and trust collapse and the root cause is untouched.",
            ),
        ],
    ),
    dict(
        key="PRODUCT_RECALL",
        title="A product batch has a quality defect",
        weights={"BOOM": 3, "STABLE": 2, "SLOWDOWN": 1, "SHOCK": 1},
        description="Customers report that one batch of your product is defective.",
        options=[
            (
                "recall",
                "Recall the batch, refund customers and find the cause",
                5,
                "A costly month, but the brand is protected.",
            ),
            (
                "replace",
                "Replace the product only for customers who complain",
                2,
                "Cheaper now, but silent customers stay at risk.",
            ),
            ("deny", "Deny the problem", 0, "The complaints spread."),
        ],
    ),
    dict(
        key="KEY_STAFF_EXIT",
        title="A key manager resigns",
        weights={"BOOM": 4, "STABLE": 2},
        description="Your operations manager has resigned with one month's notice. They hold knowledge nobody else has.",
        options=[
            (
                "handover",
                "Agree a handover plan, document key processes and start recruiting",
                5,
                "The business keeps running through the change.",
            ),
            (
                "counter",
                "Make a counter-offer you cannot afford",
                2,
                "The problem is postponed and a budget hole appears.",
            ),
            (
                "ignore",
                "Carry on and deal with it when they have left",
                0,
                "Work stops when the manager leaves.",
            ),
        ],
    ),
    dict(
        key="WAREHOUSE_LOSS",
        title="Fire damages the stock room",
        weights={"STABLE": 1, "BOOM": 1, "SLOWDOWN": 1, "SHOCK": 1},
        description="A fire has damaged part of the stock room. Nobody was hurt. Part of the stock is lost.",
        options=[
            (
                "claim",
                "Report it, count and record what was lost, and make an insurance claim",
                5,
                "Losses are documented and recoverable.",
            ),
            (
                "reorder",
                "Re-order immediately without counting what is left",
                2,
                "Stock is replaced, but over-ordering and a weak claim follow.",
            ),
            (
                "conceal",
                "Conceal the loss in the stock records",
                0,
                "The records are now false.",
            ),
        ],
    ),
    dict(
        key="STAFF_DISPUTE",
        title="Staff threaten to stop work over pay",
        weights={"SHOCK": 4, "SLOWDOWN": 3, "BOOM": 1},
        description="Staff say rising living costs have outpaced their pay and warn they will stop work next week.",
        options=[
            (
                "engage",
                "Meet their representatives under your HR process and agree a review date",
                5,
                "Work continues and the dispute is managed.",
            ),
            (
                "concede",
                "Agree to every demand at once without checking affordability",
                2,
                "Peace now, a budget problem later.",
            ),
            (
                "dismiss",
                "Dismiss the leaders of the protest",
                0,
                "An unfair dismissal claim and a bigger dispute.",
            ),
        ],
    ),
    dict(
        key="REGULATOR_INSPECTION",
        title="A tax and labour inspection notice arrives",
        weights={"STABLE": 2, "BOOM": 2, "SLOWDOWN": 2, "SHOCK": 2},
        description="An inspector will visit in ten days and has asked for payroll, VAT and supplier records.",
        options=[
            (
                "prepare",
                "Gather and check the records, fix genuine errors openly and brief your team",
                5,
                "The inspection is routine.",
            ),
            (
                "extend",
                "Ask for a short extension while you assemble the records",
                3,
                "Time is gained; the same work is still needed.",
            ),
            (
                "backdate",
                "Backdate missing documents",
                0,
                "Falsified records turn an error into an offence.",
            ),
        ],
    ),
    dict(
        key="CURRENCY_SHOCK",
        title="The shilling weakens sharply",
        weights={"SHOCK": 6, "SLOWDOWN": 2},
        description="The exchange rate has moved against you and your imported costs have risen.",
        options=[
            (
                "reprice",
                "Review costs, reprice where the market allows and renegotiate with importers",
                5,
                "Margins are protected without losing the customer base.",
            ),
            (
                "absorb",
                "Absorb the cost and change nothing",
                2,
                "Margins shrink every month.",
            ),
            ("stop", "Stop importing without analysis", 1, "Stock-outs follow."),
        ],
    ),
]
CRISIS_BY_KEY = {c["key"]: c for c in CRISES}


def _pick(rng, weights):
    total = sum(w for _, w in weights)
    r = rng.randrange(total)
    for k, w in weights:
        if r < w:
            return k
        r -= w
    return weights[-1][0]


def _clamp(x, lo, hi):
    return max(lo, min(hi, x))


def _tri(month, phase):
    return abs((month + phase) % 12 - 6) - 3  # triangular wave, -3..3, period 12


def _attract(c):
    return (c["quality"] * 2 + c["marketing"] * 3 + 10) * 10000 // max(1, c["price"])


def shares(entities):
    """Integer market shares summing to 100 (largest remainder). entities: [(id, attractiveness)]."""
    total = sum(a for _, a in entities) or 1
    base = {i: a * 100 // total for i, a in entities}
    rest = 100 - sum(base.values())
    order = sorted(entities, key=lambda e: (-((e[1] * 100) % total), e[0]))
    for i, _ in order[:rest]:
        base[i] += 1
    return base


def initial_core(seed, sectors):
    market = {}
    for s in sectors:
        r = random.Random(f"{seed}:sector:{s}")
        market[s] = {
            "demand": 100,
            "price_milli": 100000,
            "sens": r.randint(1, 3),
            "amp": r.randint(4, 12),
            "phase": r.randint(0, 11),
        }
    rng = random.Random(f"{seed}:rivals")
    strat = rng.sample(STRATEGIES, 3)
    rivals = [
        {
            "id": f"R{i + 1}",
            "name": f"Rival Co {i + 1}",
            "strategy": s,
            "price": 100 + rng.randint(-4, 4),
            "quality": rng.randint(2, 4),
            "marketing": rng.randint(0, 2),
            "active": True,
        }
        for i, s in enumerate(strat)
    ]
    return {
        "month": 0,
        "econ": {
            "regime": "STABLE",
            "gdp_bp": 450,
            "inflation_bp": 520,
            "policy_rate_bp": 900,
            "fx_cents": 12900,
            "fuel_index": 100,
        },
        "market": market,
        "rivals": rivals,
        "next_rival": 4,
        "last_crisis_month": None,
    }


def econ_step(prev, month, seed, severity):
    rng, v = random.Random(f"{seed}:{month}:econ"), VOL[severity]
    w = []
    for k, base in TRANSITIONS[prev["regime"]].items():
        w.append(
            (k, base * BAD_SCALE[severity] if k in ("SLOWDOWN", "SHOCK") else base * 10)
        )
    regime = _pick(rng, [(k, x) for k, x in w if x > 0])
    t = REGIMES[regime]
    gdp = (
        prev["gdp_bp"]
        + (t["gdp"] - prev["gdp_bp"]) * 3 // 10
        + rng.randint(-25 * v, 25 * v)
    )
    infl = _clamp(
        prev["inflation_bp"]
        + (t["infl"] - prev["inflation_bp"]) * 3 // 10
        + rng.randint(-15 * v, 15 * v),
        0,
        3000,
    )
    target = _clamp(
        infl * 8 // 10 + 450, 300, 2500
    )  # the central bank leans against inflation in 25 bp steps and sometimes holds
    rate, hold = prev["policy_rate_bp"], rng.randrange(100) < 35
    if not hold and abs(target - rate) >= 50:
        rate += 25 if target > rate else -25
    fx = _clamp(
        prev["fx_cents"] * (10000 + t["fx"] + rng.randint(-30 * v, 30 * v)) // 10000,
        5000,
        40000,
    )
    fuel = _clamp(prev["fuel_index"] + t["fuel"] + rng.randint(-2 * v, 2 * v), 50, 300)
    return {
        "regime": regime,
        "gdp_bp": _clamp(gdp, -1500, 2000),
        "inflation_bp": infl,
        "policy_rate_bp": rate,
        "fx_cents": fx,
        "fuel_index": fuel,
    }


def market_step(prev_market, econ, month, seed, severity):
    rng, v, out = random.Random(f"{seed}:{month}:market"), VOL[severity], {}
    for s in sorted(prev_market):
        p = prev_market[s]
        demand = (
            100
            + p["sens"] * (econ["gdp_bp"] - 450) // 50
            + _tri(month, p["phase"]) * p["amp"] // 3
            - max(0, econ["inflation_bp"] - 800) // 25
            + rng.randint(-3 * v, 3 * v)
        )
        price = (
            p["price_milli"]
            * (10000 + econ["inflation_bp"] // 12 + rng.randint(-10 * v, 10 * v))
            // 10000
        )  # kept in thousandths so slow inflation is not rounded away
        out[s] = {
            **p,
            "demand": _clamp(demand, 40, 180),
            "price_milli": max(50000, price),
        }
    return out


def rivals_step(rivals, next_rival, market, econ, month, seed):
    rivals = [dict(r) for r in rivals]
    events = []
    avg_demand = sum(m["demand"] for m in market.values()) // max(1, len(market))
    active = [r for r in rivals if r["active"]]
    avg_price = sum(r["price"] for r in active) // max(1, len(active))
    for r in active:
        rng = random.Random(f"{seed}:{month}:rival:{r['id']}")
        roll, old = rng.randrange(100), dict(r)
        if r["strategy"] == "PRICE_CUTTER":
            r["price"] = max(
                70,
                r["price"]
                - (rng.randint(2, 5) if avg_demand < 95 else rng.randint(0, 2)),
            )
        elif r["strategy"] == "PREMIUM":
            if roll < 25 and r["quality"] < 5:
                r["quality"] += 1
            r["price"] = max(
                105, r["price"] * (10000 + econ["inflation_bp"] // 12) // 10000
            )
        elif r["strategy"] == "FOLLOWER":
            r["price"] = max(70, r["price"] + (avg_price - r["price"]) // 2)
        else:
            if roll < 40 and r["marketing"] < 3:
                r["marketing"] += 1
            r["price"] = max(75, r["price"] - rng.randint(0, 3))
        if old["price"] - r["price"] >= 4:
            events.append(
                {
                    "type": "PRICE_CUT",
                    "rival": r["id"],
                    "name": r["name"],
                    "from": old["price"],
                    "to": r["price"],
                }
            )
        if r["marketing"] > old["marketing"]:
            events.append(
                {
                    "type": "MARKETING",
                    "rival": r["id"],
                    "name": r["name"],
                    "level": r["marketing"],
                }
            )
        if r["quality"] > old["quality"]:
            events.append(
                {
                    "type": "QUALITY",
                    "rival": r["id"],
                    "name": r["name"],
                    "level": r["quality"],
                }
            )
    rng = random.Random(f"{seed}:{month}:rivals")
    if (
        econ["regime"] in ("SLOWDOWN", "SHOCK")
        and len(active) > 2
        and rng.randrange(100) < 8
    ):
        weakest = min(active, key=lambda r: (_attract(r), r["id"]))
        weakest["active"] = False
        events.append({"type": "EXIT", "rival": weakest["id"], "name": weakest["name"]})
    elif (
        econ["regime"] in ("BOOM", "STABLE")
        and len([r for r in rivals if r["active"]]) < 5
        and rng.randrange(100) < 5
    ):
        n = next_rival
        new = {
            "id": f"R{n}",
            "name": f"Rival Co {n}",
            "strategy": rng.choice(STRATEGIES),
            "price": 100 + rng.randint(-4, 4),
            "quality": rng.randint(2, 4),
            "marketing": rng.randint(0, 2),
            "active": True,
        }
        rivals.append(new)
        next_rival += 1
        events.append({"type": "ENTRY", "rival": new["id"], "name": new["name"]})
    return rivals, next_rival, events


def crisis_for(seed, month, regime, severity, last):
    if month < 2 or (last is not None and month - last < CRISIS_COOLDOWN):
        return None
    rng = random.Random(f"{seed}:{month}:crisis")
    if rng.randrange(100) >= CRISIS_P[severity] * (2 if regime == "SHOCK" else 1):
        return None
    return _pick(rng, [(c["key"], c["weights"].get(regime, 1)) for c in CRISES])


def step(core, seed, severity):
    """One month forward. Pure: returns (new core, [headline dicts], crisis key or None)."""
    month = core["month"] + 1
    econ = econ_step(core["econ"], month, seed, severity)
    market = market_step(core["market"], econ, month, seed, severity)
    rivals, nxt, revents = rivals_step(
        core["rivals"], core["next_rival"], market, econ, month, seed
    )
    crisis = crisis_for(
        seed, month, econ["regime"], severity, core["last_crisis_month"]
    )
    new = {
        "month": month,
        "econ": econ,
        "market": market,
        "rivals": rivals,
        "next_rival": nxt,
        "last_crisis_month": month if crisis else core["last_crisis_month"],
    }
    return new, news_for(core, new, revents, crisis, seed), crisis


def _pct(bp):
    return f"{bp / 100:.2f}%"


def news_for(old, new, revents, crisis, seed):
    """Headlines for the month, each with the numbers it quotes in `data`. At most six, most important first."""
    rng, items = random.Random(f"{seed}:{new['month']}:news"), []
    pick = lambda *opts: opts[rng.randrange(len(opts))]
    add = lambda imp, text, **data: items.append(
        {"importance": imp, "headline": text, "data": data}
    )
    o, n = old["econ"], new["econ"]
    if n["regime"] != o["regime"]:
        add(
            80,
            f"Analysts now describe the economy as {REGIMES[n['regime']]['text']}; last month they called it {REGIMES[o['regime']]['text']}.",
            regime=n["regime"],
            previous=o["regime"],
        )
    d = n["inflation_bp"] - o["inflation_bp"]
    if abs(d) >= 40:
        add(
            60 + min(20, abs(d) // 10),
            f"Inflation {pick('rises', 'climbs') if d > 0 else pick('eases', 'falls')} to {_pct(n['inflation_bp'])}, from {_pct(o['inflation_bp'])}.",
            inflation_bp=n["inflation_bp"],
            previous_bp=o["inflation_bp"],
        )
    if n["policy_rate_bp"] != o["policy_rate_bp"]:
        add(
            70,
            f"The central bank {'raises' if n['policy_rate_bp'] > o['policy_rate_bp'] else 'cuts'} its policy rate to {_pct(n['policy_rate_bp'])}.",
            policy_rate_bp=n["policy_rate_bp"],
            previous_bp=o["policy_rate_bp"],
        )
    fx_move = (n["fx_cents"] - o["fx_cents"]) * 10000 // o["fx_cents"]
    if abs(fx_move) >= 150:
        add(
            65,
            f"The shilling {'weakens' if fx_move > 0 else 'strengthens'} to {n['fx_cents'] / 100:.2f} per US dollar.",
            fx_cents=n["fx_cents"],
            previous_cents=o["fx_cents"],
        )
    if abs(n["fuel_index"] - o["fuel_index"]) >= 5:
        add(
            55,
            f"Fuel prices {'climb' if n['fuel_index'] > o['fuel_index'] else 'fall'}: the fuel index is now {n['fuel_index']}.",
            fuel_index=n["fuel_index"],
            previous=o["fuel_index"],
        )
    for s in sorted(new["market"]):
        a, b = new["market"][s]["demand"], old["market"][s]["demand"]
        if abs(a - b) >= 8:
            add(
                40 + abs(a - b),
                f"Demand for {s.title()} {pick('jumps', 'climbs') if a > b else pick('slips', 'softens')}: the demand index is {a} (was {b}).",
                sector=s,
                demand=a,
                previous=b,
            )
    for e in revents:
        if e["type"] == "PRICE_CUT":
            add(
                50,
                f"{e['name']} cuts its prices, now at index {e['to']} (was {e['from']}).",
                rival=e["rival"],
                price=e["to"],
                previous=e["from"],
            )
        elif e["type"] == "MARKETING":
            add(
                35,
                f"{e['name']} steps up its marketing (level {e['level']}).",
                rival=e["rival"],
                level=e["level"],
            )
        elif e["type"] == "QUALITY":
            add(
                35,
                f"{e['name']} announces an upgrade to its product (quality {e['level']} of 5).",
                rival=e["rival"],
                level=e["level"],
            )
        elif e["type"] == "EXIT":
            add(75, f"{e['name']} withdraws from the market.", rival=e["rival"])
        elif e["type"] == "ENTRY":
            add(
                75,
                f"A new competitor, {e['name']}, enters the market.",
                rival=e["rival"],
            )
    if crisis:
        add(
            90,
            f"Incident at your company: {CRISIS_BY_KEY[crisis]['title']}.",
            crisis=crisis,
        )
    if not items:
        add(
            1,
            "A quiet month: nothing in the economy, the market or among your rivals moved by more than usual.",
        )
    items.sort(key=lambda i: -i["importance"])
    return items[:6]


def _name(v, label, n=80):
    if (
        not isinstance(v, str)
        or not v.strip()
        or len(v) > n
        or re.search(r"[\x00-\x1f]", v)
    ):
        raise ValidationFailed(
            f"{label} required, at most {n} characters, no control characters"
        )
    return v.strip()


class SimEngineService:
    def __init__(self, v):
        self.v, self.db = v, v.db

    # ---- access -------------------------------------------------------------------------------------------------
    def _world_row(self, actor, world_id, write=False):
        inst = require_institution(actor)
        w = self.db.one(
            "SELECT * FROM sim_worlds WHERE id=? AND institution_id=?", (world_id, inst)
        )
        if not w:
            raise NotFound("world")
        self.v.company._company(
            actor, w["company_id"], write=write
        )  # same visibility as the company itself
        return w

    def _staff(self, actor):
        if actor is None or actor.kind != "human":
            raise Forbidden("worlds are run by signed-in staff")
        require(actor, "company.manage")

    def _core(self, world_id, month):
        r = self.db.one(
            "SELECT core,player FROM sim_months WHERE world_id=? AND month=?",
            (world_id, month),
        )
        if not r:
            raise NotFound("month")
        return loads(r["core"]), loads(r["player"])

    def _put_month(self, world_id, month, core, stance):
        self.db.run(
            "INSERT INTO sim_months(world_id,month,core,player,created_at) VALUES (?,?,?,?,?)",
            (
                world_id,
                month,
                dumps(core),
                dumps({"stance": stance, "shares": self._shares(core, stance)}),
                now(),
            ),
        )

    def _shares(self, core, stance):
        ents = [
            (
                r["id"],
                _attract(
                    {
                        "price": r["price"],
                        "quality": r["quality"],
                        "marketing": r["marketing"],
                    }
                ),
            )
            for r in core["rivals"]
            if r["active"]
        ]
        ents.append(
            (
                "PLAYER",
                _attract(
                    {
                        "price": stance["price_index"],
                        "quality": stance["quality"],
                        "marketing": stance["marketing"],
                    }
                ),
            )
        )
        return shares(ents)

    # ---- lifecycle ----------------------------------------------------------------------------------------------
    def create_world(
        self, actor, company_id, name, seed=None, severity="NORMAL", sectors=None
    ):
        self._staff(actor)
        inst = require_institution(actor)
        self.v.company._company(actor, company_id)
        name = _name(name, "name")
        if severity not in SEVERITIES:
            raise ValidationFailed("severity must be one of " + ", ".join(SEVERITIES))
        sectors = sectors if sectors is not None else DEFAULT_SECTORS
        if (
            not isinstance(sectors, list)
            or not 1 <= len(sectors) <= 6
            or len(set(sectors)) != len(sectors)
            or not all(
                isinstance(s, str) and re.match(r"^[A-Z][A-Z0-9_]{1,19}$", s)
                for s in sectors
            )
        ):
            raise ValidationFailed(
                "sectors: 1 to 6 distinct names in capitals (letters, digits, underscore)"
            )
        if seed is None:
            seed = zlib.crc32(f"{company_id}:{name}".encode())
        if not isinstance(seed, int) or isinstance(seed, bool) or not 0 <= seed < 2**31:
            raise ValidationFailed("seed must be an integer between 0 and 2147483647")
        if (
            self.db.one(
                "SELECT COUNT(*) n FROM sim_worlds WHERE company_id=? AND status='ACTIVE'",
                (company_id,),
            )["n"]
            >= MAX_WORLDS
        ):
            raise Conflict(f"a company can have at most {MAX_WORLDS} active worlds")
        core = initial_core(seed, sorted(sectors))
        with self.db.tx():
            wid = self.db.insert(
                "sim_worlds",
                institution_id=inst,
                company_id=company_id,
                name=name,
                seed=seed,
                severity=severity,
                sectors=dumps(sorted(sectors)),
                month=0,
                status="ACTIVE",
                stance=dumps(DEFAULT_STANCE),
                created_by=actor.user_id,
                created_at=now(),
            )
            self._put_month(wid, 0, core, DEFAULT_STANCE)
            record(
                self.db,
                actor,
                "sim.create",
                "sim_world",
                wid,
                {
                    "company": company_id,
                    "seed": seed,
                    "severity": severity,
                    "sectors": sorted(sectors),
                },
            )
        return self.get_world(actor, wid)

    def get_world(self, actor, world_id):
        w = self._world_row(actor, world_id)
        return {
            "id": w["id"],
            "company_id": w["company_id"],
            "name": w["name"],
            "seed": w["seed"] if actor.can("company.manage") else None,
            "severity": w["severity"],
            "sectors": loads(w["sectors"]),
            "month": w["month"],
            "status": w["status"],
            "stance": loads(w["stance"]),
        }

    def list_worlds(self, actor, company_id):
        self.v.company._company(actor, company_id)
        return [
            self.get_world(actor, r["id"])
            for r in self.db.all(
                "SELECT id FROM sim_worlds WHERE company_id=? ORDER BY created_at,id",
                (company_id,),
            )
        ]

    def close_world(self, actor, world_id):
        self._staff(actor)
        w = self._world_row(actor, world_id)
        with self.db.tx():
            self.db.run("UPDATE sim_worlds SET status='CLOSED' WHERE id=?", (world_id,))
            record(
                self.db,
                actor,
                "sim.close",
                "sim_world",
                world_id,
                {"month": w["month"]},
            )
        return {"id": world_id, "status": "CLOSED"}

    def advance(self, actor, world_id, months=1):
        self._staff(actor)
        w = self._world_row(actor, world_id)
        if w["status"] != "ACTIVE":
            raise Conflict("this world is closed")
        if (
            not isinstance(months, int)
            or isinstance(months, bool)
            or not 1 <= months <= MAX_ADVANCE
        ):
            raise ValidationFailed(f"months must be between 1 and {MAX_ADVANCE}")
        if w["month"] + months > MAX_MONTH:
            raise Conflict(f"a world runs for at most {MAX_MONTH} months")
        core, _ = self._core(world_id, w["month"])
        stance, opened = loads(w["stance"]), []
        with self.db.tx():
            for _i in range(months):
                core, items, crisis = step(core, w["seed"], w["severity"])
                m = core["month"]
                self.db.run(
                    "UPDATE sim_crises SET status='EXPIRED', score=0 WHERE world_id=? AND status='OPEN' AND expires_month<=?",
                    (world_id, m),
                )
                self._put_month(world_id, m, core, stance)
                for it in items:
                    self.db.insert(
                        "sim_feed",
                        world_id=world_id,
                        institution_id=w["institution_id"],
                        month=m,
                        kind="NEWS",
                        headline=it["headline"],
                        data=dumps(it["data"]),
                        importance=it["importance"],
                        created_at=now(),
                    )
                if crisis:
                    c = CRISIS_BY_KEY[crisis]
                    opened.append(
                        self.db.insert(
                            "sim_crises",
                            world_id=world_id,
                            institution_id=w["institution_id"],
                            company_id=w["company_id"],
                            month=m,
                            key=crisis,
                            title=c["title"],
                            description=c["description"],
                            options=dumps(
                                [
                                    {"id": i, "text": t, "score": s, "outcome": o}
                                    for i, t, s, o in c["options"]
                                ]
                            ),
                            status="OPEN",
                            expires_month=m + CRISIS_WINDOW,
                            created_at=now(),
                        )
                    )
            self.db.run(
                "UPDATE sim_worlds SET month=? WHERE id=?", (core["month"], world_id)
            )
            record(
                self.db,
                actor,
                "sim.advance",
                "sim_world",
                world_id,
                {"from": w["month"], "to": core["month"], "crises": len(opened)},
            )
        return {
            "month": core["month"],
            "regime": core["econ"]["regime"],
            "crises_opened": opened,
        }

    def set_stance(self, actor, world_id, price_index, quality, marketing):
        """The company's own position in the market; it moves the company's share, never the rivals or the economy."""
        w = self._world_row(actor, world_id, write=True)
        if actor.kind != "human":
            raise Forbidden("decisions are taken by people")
        ok = lambda x, lo, hi: (
            isinstance(x, int) and not isinstance(x, bool) and lo <= x <= hi
        )
        if not (ok(price_index, 50, 200) and ok(quality, 1, 5) and ok(marketing, 0, 3)):
            raise ValidationFailed(
                "price_index 50-200, quality 1-5, marketing 0-3 (whole numbers)"
            )
        if w["status"] != "ACTIVE":
            raise Conflict("this world is closed")
        stance = {
            "price_index": price_index,
            "quality": quality,
            "marketing": marketing,
        }
        core, _ = self._core(world_id, w["month"])
        with self.db.tx():
            self.db.run(
                "UPDATE sim_worlds SET stance=? WHERE id=?", (dumps(stance), world_id)
            )
            self.db.run(
                "UPDATE sim_months SET player=? WHERE world_id=? AND month=?",
                (
                    dumps({"stance": stance, "shares": self._shares(core, stance)}),
                    world_id,
                    w["month"],
                ),
            )
            record(self.db, actor, "sim.stance", "sim_world", world_id, stance)
        return {"stance": stance, "shares": self._shares(core, stance)}

    # ---- the five engines, read side -----------------------------------------------------------------------------
    def _series(self, actor, world_id, upto=None):
        w = self._world_row(actor, world_id)
        return w, [
            (r["month"], loads(r["core"]), loads(r["player"]))
            for r in self.db.all(
                "SELECT * FROM sim_months WHERE world_id=? AND month<=? ORDER BY month",
                (world_id, w["month"] if upto is None else min(upto, w["month"])),
            )
        ]

    def economy(self, actor, world_id, upto=None):
        """AI039."""
        _, rows = self._series(actor, world_id, upto)
        return [{"month": m, **c["econ"]} for m, c, _ in rows]

    def market(self, actor, world_id, upto=None):
        """AI037."""
        _, rows = self._series(actor, world_id, upto)
        return [
            {
                "month": m,
                "sectors": {
                    s: {
                        "demand": x["demand"],
                        "price_index": x["price_milli"] // 100 / 10,
                    }
                    for s, x in c["market"].items()
                },
            }
            for m, c, _ in rows
        ]

    def competitors(self, actor, world_id, upto=None):
        """AI038. Strategies are shown to staff only: a student infers a rival's strategy from what it does."""
        w, rows = self._series(actor, world_id, upto)
        staff = actor.can("company.manage")
        out = []
        for m, c, p in rows:
            rv = [
                {
                    k: r[k]
                    for k in ("id", "name", "price", "quality", "marketing", "active")
                }
                | ({"strategy": r["strategy"]} if staff else {})
                | {"share_pct": p["shares"].get(r["id"], 0)}
                for r in c["rivals"]
            ]
            out.append(
                {
                    "month": m,
                    "rivals": rv,
                    "player_share_pct": p["shares"]["PLAYER"],
                    "stance": p["stance"],
                }
            )
        return out

    def news(self, actor, world_id, month=None):
        """AI036."""
        w = self._world_row(actor, world_id)
        q, a = (
            "SELECT month,headline,data,importance FROM sim_feed WHERE world_id=?",
            [world_id],
        )
        if month is not None:
            if not isinstance(month, int) or isinstance(month, bool):
                raise ValidationFailed("month must be a whole number")
            q, a = q + " AND month=?", a + [month]
        return [
            {
                "month": r["month"],
                "headline": r["headline"],
                "data": loads(r["data"]),
                "importance": r["importance"],
                "simulated": True,
            }
            for r in self.db.all(
                q + " ORDER BY month DESC, importance DESC, id", tuple(a)
            )
        ]

    # ---- AI040 crises ---------------------------------------------------------------------------------------------
    def _crisis_view(self, c, staff):
        reveal = staff or c["status"] != "OPEN"
        opts = [
            {"id": o["id"], "text": o["text"]}
            | ({"score": o["score"], "outcome": o["outcome"]} if reveal else {})
            for o in loads(c["options"])
        ]
        return {
            "id": c["id"],
            "world_id": c["world_id"],
            "month": c["month"],
            "key": c["key"],
            "title": c["title"],
            "description": c["description"],
            "status": c["status"],
            "answer_by_month": c["expires_month"],
            "options": opts,
            "choice": c["choice"],
            "score": c["score"],
            "rationale": c["rationale"],
        }

    def crises(self, actor, world_id, status=None):
        self._world_row(actor, world_id)
        if status is not None and status not in ("OPEN", "RESOLVED", "EXPIRED"):
            raise ValidationFailed("status must be OPEN, RESOLVED or EXPIRED")
        staff = actor.can("company.manage")
        return [
            self._crisis_view(c, staff)
            for c in self.db.all(
                "SELECT * FROM sim_crises WHERE world_id=?"
                + (" AND status=?" if status else "")
                + " ORDER BY month,id",
                (world_id,) + ((status,) if status else ()),
            )
        ]

    def trigger_crisis(self, actor, world_id, key):
        """Staff can set a crisis off now (a lesson on the day). It follows the same rules: one open crisis at a time."""
        self._staff(actor)
        w = self._world_row(actor, world_id)
        if key not in CRISIS_BY_KEY:
            raise ValidationFailed(
                "key must be one of: " + ", ".join(sorted(CRISIS_BY_KEY))
            )
        if w["status"] != "ACTIVE" or w["month"] < 1:
            raise Conflict("the world must be active and past month 0")
        if self.db.one(
            "SELECT 1 x FROM sim_crises WHERE world_id=? AND status='OPEN'", (world_id,)
        ):
            raise Conflict("a crisis is already open in this world")
        c = CRISIS_BY_KEY[key]
        with self.db.tx():
            cid = self.db.insert(
                "sim_crises",
                world_id=world_id,
                institution_id=w["institution_id"],
                company_id=w["company_id"],
                month=w["month"],
                key=key,
                title=c["title"],
                description=c["description"],
                options=dumps(
                    [
                        {"id": i, "text": t, "score": s, "outcome": o}
                        for i, t, s, o in c["options"]
                    ]
                ),
                status="OPEN",
                expires_month=w["month"] + CRISIS_WINDOW,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "sim.crisis_triggered",
                "sim_crisis",
                cid,
                {"key": key, "month": w["month"]},
            )
        return self._crisis_view(
            self.db.one("SELECT * FROM sim_crises WHERE id=?", (cid,)), True
        )

    def respond(self, actor, crisis_id, option_id, rationale=""):
        inst = require_institution(actor)
        c = self.db.one(
            "SELECT * FROM sim_crises WHERE id=? AND institution_id=?",
            (crisis_id, inst),
        )
        if not c:
            raise NotFound("crisis")
        w = self._world_row(actor, c["world_id"], write=True)
        if actor.kind != "human":
            raise Forbidden("a person answers a crisis")
        if c["status"] != "OPEN" or w["month"] >= c["expires_month"]:
            raise Conflict("this crisis is closed")
        if (
            not isinstance(rationale, str)
            or len(rationale) > 1000
            or re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", rationale)
        ):
            raise ValidationFailed("rationale: plain text, at most 1000 characters")
        opt = next((o for o in loads(c["options"]) if o["id"] == option_id), None)
        if not opt:
            raise ValidationFailed(
                "option_id must be one of: "
                + ", ".join(o["id"] for o in loads(c["options"]))
            )
        with self.db.tx():
            self.db.run(
                "UPDATE sim_crises SET status='RESOLVED', choice=?, score=?, rationale=?, responded_by=?, responded_at=? WHERE id=? AND status='OPEN'",
                (
                    option_id,
                    opt["score"],
                    rationale.strip() or None,
                    actor.user_id,
                    now(),
                    crisis_id,
                ),
            )
            record(
                self.db,
                actor,
                "sim.crisis_response",
                "sim_crisis",
                crisis_id,
                {"choice": option_id, "score": opt["score"]},
            )
        return self._crisis_view(
            self.db.one("SELECT * FROM sim_crises WHERE id=?", (crisis_id,)), False
        )

    def report(self, actor, world_id):
        w = self._world_row(actor, world_id)
        cr = self.db.all(
            "SELECT status,score FROM sim_crises WHERE world_id=?", (world_id,)
        )
        done = [c["score"] for c in cr if c["status"] == "RESOLVED"]
        _, rows = self._series(actor, world_id)
        shares_ = [p["shares"]["PLAYER"] for _, _, p in rows]
        return {
            "month": w["month"],
            "regime": rows[-1][1]["econ"]["regime"],
            "player_share_pct": {
                "first": shares_[0],
                "latest": shares_[-1],
                "best": max(shares_),
                "worst": min(shares_),
            },
            "crises": {
                "opened": len(cr),
                "resolved": len(done),
                "expired": sum(1 for c in cr if c["status"] == "EXPIRED"),
                "open": sum(1 for c in cr if c["status"] == "OPEN"),
                "average_score": round(sum(done) / len(done), 2) if done else None,
            },
            "note": "Simulated figures. Crisis scores are formative practice, not assessment decisions.",
        }

    def verify(self, actor, world_id):
        """Replays the world from its seed and compares it with what is stored (economy, market, rivals, crisis schedule). Share and stance are the student's and are not compared."""
        self._staff(actor)
        w = self._world_row(actor, world_id)
        core, bad = initial_core(w["seed"], loads(w["sectors"])), None
        for m in range(0, w["month"] + 1):
            if m:
                core, _, _ = step(core, w["seed"], w["severity"])
            stored, _ = self._core(world_id, m)
            if stored != core:
                bad = m
                break
        scheduled = [
            (r["month"], r["key"])
            for r in self.db.all(
                "SELECT month,key FROM sim_crises WHERE world_id=? ORDER BY month,id",
                (world_id,),
            )
        ]
        return {
            "ok": bad is None,
            "first_difference_month": bad,
            "months": w["month"],
            "stored_crises": len(scheduled),
        }
