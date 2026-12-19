import test from "node:test";
import assert from "node:assert/strict";
import * as a from "../src/lib/a42-ana-rules.ts";

/* deterministic synthetic history: completion depends on attendance and marks */
const mk = (n: number): a.Labelled[] => {
  const out: a.Labelled[] = [];
  let seed = 7;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  for (let i = 0; i < n; i++) {
    const att = 40 + rnd() * 60,
      mark = 30 + rnd() * 65,
      comp = 20 + rnd() * 80,
      ot = rnd() * 100,
      days = Math.round(rnd() * 40);
    const z = (att - 70) / 12 + (mark - 55) / 12 + (comp - 60) / 25 - days / 30 + (rnd() - 0.5);
    out.push({
      id: `s${i}`,
      y: z > 0 ? 1 : 0,
      x: {
        attendancePct: att,
        avgMarkPct: mark,
        lessonCompletionPct: comp,
        onTimeSubmissionPct: ot,
        daysSinceActivity: days,
      },
      groups: { programme: i % 2 ? "BA" : "BB" },
    });
  }
  return out;
};

test("ANA012 logistic model learns the signal and validates on held-out learners", () => {
  const data = mk(300);
  assert.equal(a.trainingProblem(data), null);
  const { train, test: te } = a.split(data);
  const s = a.fitStandardisation(train.map((d) => d.x));
  const m = a.trainLogistic(train, s);
  const ev = a.evaluate(m, s, te);
  assert.ok(ev.accuracy > 0.78, `accuracy ${ev.accuracy}`);
  assert.ok(ev.auc! > 0.85, `auc ${ev.auc}`);
  assert.ok(m.w.attendancePct > 0 && m.w.avgMarkPct > 0 && m.w.daysSinceActivity < 0);
  assert.equal(ev.confusion.tp + ev.confusion.fp + ev.confusion.tn + ev.confusion.fn, te.length);
  assert.equal(
    ev.calibration.reduce((t, b) => t + b.n, 0),
    te.length,
  );
  assert.equal(a.usable(ev).usable, true);
  const again = a.evaluate(a.trainLogistic(train, s), s, te);
  assert.deepEqual(again.confusion, ev.confusion);
  const low = a.predict(m, s, {
      attendancePct: 40,
      avgMarkPct: 30,
      lessonCompletionPct: 20,
      onTimeSubmissionPct: 10,
      daysSinceActivity: 35,
    }),
    high = a.predict(m, s, {
      attendancePct: 98,
      avgMarkPct: 90,
      lessonCompletionPct: 95,
      onTimeSubmissionPct: 90,
      daysSinceActivity: 1,
    });
  assert.ok(low < 0.2 && high > 0.8);
  assert.equal(a.band(low), "high_risk");
  assert.equal(a.band(high), "on_track");
  const ex = a.explain(m, s, {
    attendancePct: 40,
    avgMarkPct: 80,
    lessonCompletionPct: 70,
    onTimeSubmissionPct: 50,
    daysSinceActivity: 5,
  });
  assert.equal(ex[0].feature, "attendancePct");
  assert.equal(ex[0].direction, "lowers");
});
test("ANA012 refuses to train on too little or one-sided history", () => {
  assert.match(a.trainingProblem(mk(20))!, /Need at least 50/);
  assert.match(
    a.trainingProblem(mk(80).map((d) => ({ ...d, y: 1 as const })))!,
    /5 completers and 5 non-completers/,
  );
  assert.equal(
    a.usable({
      n: 20,
      accuracy: 0.6,
      precision: 0.6,
      recall: 0.3,
      f1: 0.4,
      brier: 0.3,
      auc: 0.55,
      baselineAccuracy: 0.6,
      confusion: { tp: 1, fp: 1, tn: 1, fn: 1 },
      calibration: [],
      threshold: 0.5,
    }).usable,
    false,
  );
});
test("ANA039 drift (PSI), monitoring summary and live validation", () => {
  const base = mk(300).map((d) => d.x),
    s0 = a.featureStats(base);
  assert.equal(a.driftReport(s0, base).level, "ok");
  const shifted = base.map((x) => ({ ...x, attendancePct: Math.max(0, x.attendancePct - 35) }));
  const d = a.driftReport(s0, shifted);
  assert.equal(d.flag, true);
  assert.equal(d.perFeature.find((p) => p.feature === "attendancePct")!.psi >= 0.25, true);
  assert.equal(a.psi([0.5, 0.5], [0.5, 0.5]), 0);
  const m = (acc: number): a.Metrics => ({
    n: 50,
    accuracy: acc,
    precision: 0.8,
    recall: 0.8,
    f1: 0.8,
    brier: 0.15,
    auc: 0.9,
    baselineAccuracy: 0.6,
    confusion: { tp: 1, fp: 1, tn: 1, fn: 1 },
    calibration: [],
    threshold: 0.5,
  });
  const now = new Date("2026-11-08T00:00:00Z");
  const mon = a.monitoringSummary(
    [
      {
        version: 2,
        trainedAt: new Date("2026-03-01T00:00:00Z"),
        metrics: m(0.7),
        driftScore: 0.3,
        driftFlag: true,
      },
      {
        version: 1,
        trainedAt: new Date("2026-01-01T00:00:00Z"),
        metrics: m(0.85),
        driftScore: 0,
        driftFlag: false,
      },
    ],
    now,
  );
  assert.equal(mon.status, "attention");
  assert.equal(mon.issues.length, 3);
  assert.equal(a.monitoringSummary([], now).status, "no_model");
  assert.equal(a.liveValidation([{ probability: 0.9, outcome: "completed" }]).enough, false);
  const live = a.liveValidation(
    Array.from({ length: 12 }, (_, i) => ({
      probability: i % 2 ? 0.9 : 0.1,
      outcome: i % 2 ? "completed" : "not_completed",
    })),
  );
  assert.equal(live.enough, true);
  assert.equal((live as { accuracy: number }).accuracy, 1);
});
test("ANA040 fairness compares error rates and hides small groups", () => {
  const rows = [
    ...Array.from({ length: 20 }, (_, i) => ({
      group: "A",
      y: i < 14 ? 1 : 0,
      p: i < 14 ? 0.8 : 0.2,
    })),
    ...Array.from({ length: 20 }, (_, i) => ({
      group: "B",
      y: i < 14 ? 1 : 0,
      p: i < 7 ? 0.3 : i < 14 ? 0.8 : 0.2,
    })),
    ...Array.from({ length: 4 }, () => ({ group: "C", y: 1 as number, p: 0.9 })),
  ];
  const f = a.fairnessByGroup(rows);
  assert.deepEqual(f.suppressed, ["C"]);
  assert.equal(f.groups.find((g) => g.group === "A")!.falseAlarmRate, 0);
  assert.equal(f.groups.find((g) => g.group === "B")!.falseAlarmRate, 0.5);
  assert.ok(f.flags.find((x) => x.metric === "falseAlarmRate" && x.high === "B"));
  assert.match(a.FAIR_LIMITS, /not proof/);
  assert.equal(a.fairnessByGroup(rows.filter((r) => r.group === "A")).flags.length, 0);
  assert.equal(
    a.fairDecisionProblem("needs_work", "no"),
    "Explain the decision in at least 10 characters.",
  );
  assert.equal(a.fairDecisionProblem("accepted", ""), null);
});
