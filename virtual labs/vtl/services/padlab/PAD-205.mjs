import { svc, f } from "../../core/define.mjs";
import { need, round, rng } from "../../core/util.mjs";
export default svc({
  id: "PAD-205",
  lab: "PADLAB",
  title:
    "Audit sampling by monetary units (MUS): sample size, selection & upper misstatement bound",
  summary:
    "Plans a monetary-unit sample for an audit population from tolerable misstatement, confidence and expected error (reliability factors from the Poisson table), selects items by systematic probability-proportional-to-size sampling with automatic selection of items above the sampling interval, then evaluates found misstatements to give the projected misstatement and upper bound.",
  fields: [
    f("population", "json", [
      { ref: "INV-001", amount: 125000 },
      { ref: "INV-002", amount: 8200 },
      { ref: "INV-003", amount: 56000 },
      { ref: "INV-004", amount: 310000 },
      { ref: "INV-005", amount: 4100 },
      { ref: "INV-006", amount: 72000 },
      { ref: "INV-007", amount: 15500 },
      { ref: "INV-008", amount: 98000 },
      { ref: "INV-009", amount: 22000 },
      { ref: "INV-010", amount: 41000 },
      { ref: "INV-011", amount: 7600 },
      { ref: "INV-012", amount: 183000 },
    ]),
    f("tolerablePct", "number", 5),
    f("confidencePct", "number", 95),
    f("expectedErrorPct", "number", 1),
    f("errorsFound", "json", [{ ref: "INV-003", bookValue: 56000, auditedValue: 50400 }]),
    f("seed", "text", "mus-1"),
  ],
  run(i) {
    const P = i.population,
      book = P.reduce((s, x) => s + x.amount, 0);
    need(
      P.length >= 5 &&
        P.every((x) => x.amount > 0 && x.ref) &&
        i.tolerablePct > 0 &&
        i.tolerablePct < 100 &&
        [90, 95, 99].includes(i.confidencePct) &&
        i.expectedErrorPct >= 0 &&
        i.expectedErrorPct < i.tolerablePct,
      "population >= 5 items; confidence 90/95/99; expected error < tolerable",
    );
    const RF = {
        90: [2.31, 3.89, 5.33, 6.69, 8.0],
        95: [3.0, 4.75, 6.3, 7.76, 9.16],
        99: [4.61, 6.64, 8.41, 10.05, 11.6],
      }[i.confidencePct],
      TM = (book * i.tolerablePct) / 100,
      EE = (book * i.expectedErrorPct) / 100;
    const EF = { 90: 1.5, 95: 1.6, 99: 1.9 }[i.confidencePct];
    need(EE * EF < TM, "expected error x expansion factor must be below tolerable misstatement");
    const n = Math.ceil((book * RF[0]) / (TM - EE * EF));
    const interval = book / n,
      big = P.filter((x) => x.amount >= interval),
      small = P.filter((x) => x.amount < interval),
      r = rng(i.seed),
      start = r() * interval;
    let cum = 0,
      hit = [];
    const hits = new Set();
    const pts = Array.from({ length: n }, (_, k) => start + k * interval);
    let acc = 0;
    for (const x of P) {
      const lo = acc,
        hi = acc + x.amount;
      if (pts.some((p) => p >= lo && p < hi)) hits.add(x.ref);
      acc = hi;
    }
    const sel = P.filter((x) => hits.has(x.ref) || x.amount >= interval),
      taint = [];
    for (const e of i.errorsFound) {
      const it = P.find((x) => x.ref === e.ref);
      need(it, `error ref ${e.ref} not in population`);
      need(e.bookValue > 0 && e.auditedValue >= 0, "error values");
      taint.push({
        ref: e.ref,
        bookValue: e.bookValue,
        auditedValue: e.auditedValue,
        misstatement: round(e.bookValue - e.auditedValue, 2),
        taintingPct: round(((e.bookValue - e.auditedValue) / e.bookValue) * 100, 2),
        aboveInterval: e.bookValue >= interval,
      });
    }
    const knownErr = taint.filter((t) => t.aboveInterval).reduce((s, t) => s + t.misstatement, 0),
      sampled = taint.filter((t) => !t.aboveInterval).sort((a, b) => b.taintingPct - a.taintingPct),
      projected = sampled.reduce((s, t) => s + (t.taintingPct / 100) * interval, 0),
      k = sampled.length,
      basic = RF[0] * interval;
    const upper =
      knownErr +
      projected +
      basic +
      sampled.reduce(
        (s, t, idx) =>
          s +
          (t.taintingPct / 100) * interval * Math.max(0, RF[Math.min(idx + 1, 4)] - RF[idx] - 1),
        0,
      );
    return {
      bookValue: book,
      tolerableMisstatement: round(TM, 0),
      reliabilityFactorZeroErrors: RF[0],
      sampleSize: n,
      samplingInterval: round(interval, 0),
      itemsAboveIntervalTestedInFull: big.map((x) => x.ref),
      itemsSelected: sel.length,
      selection: sel.map((x) => ({
        ref: x.ref,
        amount: x.amount,
        reason: x.amount >= interval ? "above interval (100% tested)" : "selected by interval hit",
      })),
      errors: taint,
      evaluation: {
        knownMisstatementInLargeItems: round(knownErr, 0),
        projectedMisstatementFromSample: round(projected, 0),
        basicPrecision: round(basic, 0),
        upperMisstatementBound: round(upper, 0),
        tolerableMisstatement: round(TM, 0),
      },
      conclusion:
        upper <= TM
          ? "ACCEPT: the upper bound is within tolerable misstatement"
          : "DO NOT ACCEPT: the upper bound exceeds tolerable misstatement; extend testing or request adjustment",
      note: "Reliability factors are the standard Poisson (AICPA) values for 0-4 errors; larger error counts need the full table. Items with zero or negative book value need a separate test because MUS cannot select them.",
    };
  },
});
