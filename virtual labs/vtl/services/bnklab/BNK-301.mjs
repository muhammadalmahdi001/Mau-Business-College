import { svc, f } from "../../core/define.mjs";
import { need, forbid, sha, round } from "../../core/util.mjs";
export const DENOMS = [1000, 500, 200, 100, 50, 40, 20, 10, 5, 1];
export const total = (counts) => DENOMS.reduce((s, d) => s + d * (counts[d] || 0), 0);
export const breakdown = (amount) => {
  // fewest pieces: 1000s greedily, the remainder (<1000) by dynamic programming (the 40 coin makes plain greedy non-optimal, e.g. 80 = 40+40)
  const out = {},
    k = Math.floor(amount / 1000),
    r = amount % 1000;
  if (k) out[1000] = k;
  if (!r) return out;
  const best = Array(r + 1).fill(Infinity),
    pick = Array(r + 1).fill(0);
  best[0] = 0;
  const small = DENOMS.filter((d) => d < 1000);
  for (let v = 1; v <= r; v++)
    for (const d of small)
      if (d <= v && best[v - d] + 1 < best[v]) {
        best[v] = best[v - d] + 1;
        pick[v] = d;
      }
  for (let v = r; v > 0; v -= pick[v]) out[pick[v]] = (out[pick[v]] || 0) + 1;
  return out;
};
const cleanCounts = (c, what) => {
  need(
    c && typeof c === "object" && !Array.isArray(c),
    `${what}: counts must be an object like {"1000":2,"500":3}`,
  );
  const out = {};
  for (const [k, v] of Object.entries(c)) {
    need(
      DENOMS.includes(+k),
      `${what}: ${k} is not a Kenyan shilling denomination (${DENOMS.join(", ")})`,
    );
    need(
      Number.isInteger(v) && v >= 0 && v <= 100000,
      `${what}: count for ${k} must be a whole number 0-100000`,
    );
    if (v) out[+k] = v;
  }
  return out;
};
const link = (t, ev) => {
  const prev = t.chain.at(-1)?.hash || "GENESIS",
    rec = { ...ev, seq: t.chain.length + 1, prev };
  rec.hash = sha(prev + JSON.stringify(ev));
  t.chain.push(rec);
  return rec;
};
export const verifyChain = (t) => {
  let prev = "GENESIS";
  for (const [k, r] of t.chain.entries()) {
    const { seq, prev: p, hash, ...ev } = r;
    if (p !== prev || hash !== sha(prev + JSON.stringify(ev)) || seq !== k + 1)
      return { intact: false, brokenAtSeq: k + 1 };
    prev = hash;
  }
  return { intact: true, events: t.chain.length };
};
const cash = (t) => {
  const o = t.chain.find((e) => e.type === "open");
  let c = o ? o.total : 0,
    rin = 0,
    rout = 0,
    drops = 0;
  for (const e of t.chain) {
    if (e.type === "sale" && e.tender === "cash") rin += e.amount;
    if ((e.type === "payout" || e.type === "refund") && e.tender === "cash") rout += e.amount;
    if (e.type === "drop") drops += e.total;
  }
  return { opening: c, cashIn: rin, cashOut: rout, drops, expected: c + rin - rout - drops };
};
const POLICY = { tolerance: 50, review: 500, dropThreshold: 50000, supervisorPayout: 20000 };
export default svc({
  id: "BNK-301",
  lab: "BNKLAB",
  title: "Cash handling: till float, drops, dual-count close, variance policy and deposit slip",
  summary:
    "A cashier's till from open to deposit in Kenyan shillings (notes 1000-50, coins 40-1): opening float counted by denomination, cash/M-Pesa/card sales, payouts and refunds, cash drops witnessed by a second person, closing counted twice independently (the close is refused until both counts agree), expected-versus-counted variance classified by policy (within tolerance, supervisor review, escalation), non-cash totals for settlement matching, a deposit slip with the denomination breakdown and bag reference, and a hash-chained event log that proves nothing was altered after the fact.",
  stateful: true,
  untested:
    "no real banknotes, coins, counting machine or physical till were available: the arithmetic and controls are verified with scripted counts; real-world checks (counterfeit detection, bag seals, safe handling) are procedures a trainer must supervise.",
  fields: [
    f(
      "action",
      "text",
      "demo",
      "demo | open | sale | payout | refund | drop | close | report | verify | change",
      ["demo", "open", "sale", "payout", "refund", "drop", "close", "report", "verify", "change"],
    ),
    f("till", "text", "TILL-1"),
    f("cashier", "text", ""),
    f("counts", "json", {}, 'denomination counts {"1000":2,...}'),
    f("counts2", "json", {}, "close: second counter's independent count"),
    f("counter2", "text", "", "close: who counted second"),
    f("witness", "text", "", "drop: witness id (not the cashier)"),
    f("supervisor", "text", "", "supervisor id for review / large payout"),
    f("tender", "text", "cash", "cash | mpesa | card", ["cash", "mpesa", "card"]),
    f("amount", "number", 0),
    f("ref", "text", ""),
    f("floatKeep", "number", 5000, "close: float left in the till"),
    f("mpesaStatement", "number", -1, "close: M-Pesa settlement total to compare (-1 = skip)"),
  ],
  run(i, ctx) {
    const S = ctx.store.scope("tills"),
      key = (id) => `till:${id}`;
    need(/^[\w-]{1,30}$/.test(i.till), "till id: 1-30 letters, digits, - _");
    const load = () => {
        const t = S.get(key(i.till));
        need(t, `no such till "${i.till}": open it first`);
        return t;
      },
      save = (t) => S.put(key(i.till), t);
    const me = i.cashier || ctx.user.id,
      now = ctx.now().toISOString();
    if (i.action === "change") {
      need(
        Number.isInteger(i.amount) && i.amount > 0 && i.amount <= 10000000,
        "amount: whole shillings 1-10,000,000",
      );
      const b = breakdown(i.amount);
      return {
        amount: i.amount,
        breakdown: b,
        pieces: Object.values(b).reduce((a, c) => a + c, 0),
      };
    }
    if (i.action === "demo") {
      S.del(key("DEMO"));
      const T = { id: "DEMO", cashier: "cashier1", status: "OPEN", chain: [] },
        open = { 1000: 2, 500: 4, 200: 5, 100: 10, 50: 10, 20: 20, 10: 20, 5: 20, 1: 100 };
      link(T, { type: "open", by: "cashier1", at: now, counts: open, total: total(open) });
      for (const [tender, amount, ref] of [
        ["cash", 12400, "RCP-1"],
        ["mpesa", 8000, "RCP-2"],
        ["cash", 31250, "RCP-3"],
        ["card", 5600, "RCP-4"],
        ["cash", 18900, "RCP-5"],
      ])
        link(T, { type: "sale", tender, amount, ref, by: "cashier1", at: now });
      link(T, {
        type: "payout",
        tender: "cash",
        amount: 1500,
        ref: "PETTY-1",
        by: "cashier1",
        at: now,
      });
      const dc = { 1000: 30, 500: 4 };
      link(T, {
        type: "drop",
        by: "cashier1",
        witness: "supervisor1",
        at: now,
        counts: dc,
        total: total(dc),
      });
      const c = cash(T),
        counted = { ...breakdown(c.expected - 30) },
        first = total(counted),
        recount = { ...counted, 1: (counted[1] || 0) + 1 };
      T.closeTry = {
        firstCount: first,
        secondCount: total(recount),
        agree: first === total(recount),
      };
      const final = total(counted);
      const var_ = final - c.expected,
        cls =
          Math.abs(var_) <= POLICY.tolerance
            ? "within tolerance: note it in the till log"
            : "needs supervisor review";
      return {
        demoDay: {
          opening: c.opening,
          cashSales: c.cashIn,
          cashPayouts: c.cashOut,
          drops: c.drops,
          expectedCash: c.expected,
          nonCash: { mpesa: 8000, card: 5600 },
        },
        firstRecountMismatch: T.closeTry,
        countedAfterRecount: final,
        variance: var_,
        classification: cls,
        chain: verifyChain(T),
        policy: POLICY,
        note: "This is a scripted day on a scratch till (not saved). Use the open / sale / drop / close actions for a real exercise.",
      };
    }
    if (i.action === "open") {
      const ex = S.get(key(i.till));
      forbid(!ex || ex.status === "CLOSED", `till ${i.till} is already open`);
      const c = cleanCounts(i.counts, "opening float");
      need(total(c) > 0, "count the opening float");
      const t = { id: i.till, cashier: me, status: "OPEN", chain: [], openedAt: now };
      link(t, { type: "open", by: me, at: now, counts: c, total: total(c) });
      save(t);
      ctx.audit("till.open", i.till, { float: total(c) });
      return { till: i.till, openingFloat: total(c), counts: c };
    }
    const t = load();
    if (i.action === "verify") return { till: i.till, ...verifyChain(t) };
    if (i.action === "report")
      return {
        till: t.id,
        status: t.status,
        cashier: t.cashier,
        ...cash(t),
        nonCash: {
          mpesa: t.chain
            .filter((e) => e.type === "sale" && e.tender === "mpesa")
            .reduce((s, e) => s + e.amount, 0),
          card: t.chain
            .filter((e) => e.type === "sale" && e.tender === "card")
            .reduce((s, e) => s + e.amount, 0),
        },
        events: t.chain.length,
        chain: verifyChain(t),
        closing: t.closing || null,
      };
    forbid(t.status === "OPEN", `till ${i.till} is closed`);
    if (["sale", "payout", "refund"].includes(i.action)) {
      need(
        Number.isInteger(i.amount) && i.amount > 0 && i.amount <= 5000000,
        "amount: whole shillings 1-5,000,000",
      );
      need(i.ref && i.ref.length <= 40, "a receipt/voucher reference is required");
      const out = i.action !== "sale";
      if (out && i.tender === "cash") {
        need(
          cash(t).expected >= i.amount,
          `till holds only KES ${cash(t).expected} cash: cannot pay out ${i.amount}`,
        );
        if (i.amount > POLICY.supervisorPayout) {
          forbid(
            i.supervisor && i.supervisor !== me,
            `payouts over KES ${POLICY.supervisorPayout} need a different supervisor`,
          );
        }
      }
      if (t.chain.some((e) => e.ref === i.ref && e.type === i.action))
        need(false, `reference ${i.ref} was already used for a ${i.action}`);
      link(t, {
        type: i.action,
        tender: i.tender,
        amount: i.amount,
        ref: i.ref,
        by: me,
        at: now,
        ...(i.supervisor ? { supervisor: i.supervisor } : {}),
      });
      save(t);
      const c = cash(t);
      return {
        recorded: i.action,
        amount: i.amount,
        cashExpected: c.expected,
        warning:
          c.expected > POLICY.dropThreshold
            ? `cash on hand KES ${c.expected} exceeds ${POLICY.dropThreshold}: make a cash drop`
            : null,
      };
    }
    if (i.action === "drop") {
      const c = cleanCounts(i.counts, "drop");
      const tot = total(c);
      need(tot > 0, "count the notes being dropped");
      forbid(i.witness && i.witness !== me, "a cash drop needs a witness who is not the cashier");
      need(
        tot <= cash(t).expected,
        `drop of ${tot} exceeds the ${cash(t).expected} cash expected in the till`,
      );
      link(t, { type: "drop", by: me, witness: i.witness, at: now, counts: c, total: tot });
      save(t);
      return {
        dropped: tot,
        cashExpected: cash(t).expected,
        bagRef: `DROP-${t.id}-${t.chain.length}`,
      };
    }
    if (i.action === "close") {
      const c1 = cleanCounts(i.counts, "first count"),
        c2 = cleanCounts(i.counts2, "second count");
      forbid(i.counter2 && i.counter2 !== me, "the second count must be by a different person");
      const a = total(c1),
        b = total(c2),
        exp = cash(t);
      if (a !== b)
        return {
          closed: false,
          status: "RECOUNT REQUIRED",
          firstCount: a,
          secondCount: b,
          difference: a - b,
          note: "The two independent counts disagree: recount both before the till can close. Nothing was recorded.",
        };
      const v = a - exp.expected,
        abs = Math.abs(v),
        cls =
          v === 0
            ? "balanced"
            : abs <= POLICY.tolerance
              ? "within tolerance"
              : abs <= POLICY.review
                ? "supervisor review"
                : "escalate to manager",
        needsSup = abs > POLICY.tolerance;
      if (needsSup)
        forbid(
          i.supervisor && i.supervisor !== me,
          `variance of KES ${v} is over the KES ${POLICY.tolerance} tolerance: a different supervisor must sign off (supervisor field)`,
        );
      need(
        i.floatKeep >= 0 && i.floatKeep <= a,
        "floatKeep must be between 0 and the counted cash",
      );
      const keep = breakdown(i.floatKeep),
        deposit = a - i.floatKeep;
      const sales = t.chain.filter((e) => e.type === "sale"),
        nc = (x) => sales.filter((e) => e.tender === x).reduce((s, e) => s + e.amount, 0),
        mp = nc("mpesa");
      const depCounts = {};
      for (const d of DENOMS) {
        const n = (c1[d] || 0) - (keep[d] || 0);
        if (n > 0) depCounts[d] = n;
      }
      const depTotal = total(depCounts);
      t.closing = {
        at: now,
        by: me,
        counter2: i.counter2 || null,
        supervisor: i.supervisor || null,
        counted: a,
        expected: exp.expected,
        variance: v,
        classification: cls,
        deposit: depTotal,
      };
      link(t, { type: "close", by: me, at: now, counted: a, expected: exp.expected, variance: v });
      t.status = "CLOSED";
      save(t);
      ctx.audit("till.close", i.till, { variance: v, class: cls });
      return {
        closed: true,
        expectedCash: exp.expected,
        counted: a,
        variance: v,
        classification: cls,
        ...exp,
        nonCash: {
          mpesa: mp,
          card: nc("card"),
          mpesaMatchesStatement: i.mpesaStatement < 0 ? null : i.mpesaStatement === mp,
        },
        depositSlip: {
          bagRef: `DEP-${t.id}-${sha(JSON.stringify(t.chain.at(-1)))
            .slice(0, 6)
            .toUpperCase()}`,
          total: depTotal,
          retainedFloat: a - depTotal,
          breakdown: depCounts,
          preparedBy: me,
          supervisor: i.supervisor || null,
          note: "Seal the bag, record the bag number and have the bank count it: any difference there is a separate variance.",
        },
        chain: verifyChain(t),
      };
    }
    need(false, "unknown action");
  },
});
