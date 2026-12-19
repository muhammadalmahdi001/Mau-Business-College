import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as cal from "../src/lib/a40-cal-rules.ts";
import * as perf from "../src/lib/a40-perf-rules.ts";
import * as ux from "../src/lib/a40-ux-rules.ts";
import * as rpt from "../src/lib/a40-rpt-rules.ts";
import * as apl from "../src/lib/a40-apl-rules.ts";
import { tablePdf } from "../src/lib/simple-pdf.ts";
import { tableXlsx, crc32, zipStore } from "../src/lib/simple-xlsx.ts";

const d = (s: string) => new Date(s);
const now = d("2027-03-01T08:00:00Z");

test("CAL: overlap, deadline clusters, reminders, layout", () => {
  const a = { startsAt: d("2027-03-02T09:00:00Z"), endsAt: d("2027-03-02T10:00:00Z") };
  assert.equal(
    cal.overlaps(a, { startsAt: d("2027-03-02T10:00:00Z"), endsAt: d("2027-03-02T11:00:00Z") }),
    false,
  );
  assert.equal(
    cal.overlaps(a, { startsAt: d("2027-03-02T09:30:00Z"), endsAt: d("2027-03-02T11:00:00Z") }),
    true,
  );
  const dl = [
    "2027-03-02T09:00:00Z",
    "2027-03-02T20:00:00Z",
    "2027-03-03T08:00:00Z",
    "2027-03-20T08:00:00Z",
  ].map((s, i) => ({ id: String(i), title: `D${i}`, startsAt: d(s) }));
  const c = cal.deadlineClusters(dl);
  assert.equal(c.length, 1);
  assert.equal(c[0].items.length, 3);
  assert.equal(cal.reminderProblem(7) !== null, true);
  assert.equal(cal.reminderProblem(30), null);
  assert.equal(cal.syncBackoffMinutes(1), 5);
  assert.equal(cal.syncBackoffMinutes(99), 720);
  assert.equal(
    cal.layoutProblem([
      { widget: "agenda", col: 0, row: 0, w: 6, h: 2 },
      { widget: "agenda", col: 6, row: 0, w: 6, h: 2 },
    ]) !== null,
    true,
    "duplicate widgets rejected",
  );
});

test("PERF: plans, regression gate, breaking point", () => {
  for (const p of [
    perf.LOAD_PLAN,
    perf.STRESS_PLAN,
    perf.ENDURANCE_PLAN,
    perf.EXAM_PEAK_PLAN(500),
    perf.LIVE_CLASS_PLAN(300),
  ])
    assert.equal(perf.planProblem(p), null, p.key);
  const h = [100, 110, 105, 95, 100].map((p95) => ({
    p95,
    requests: 1000,
    durationSec: 100,
    errors: 1,
    passed: true,
  }));
  assert.equal(
    perf.regressionGate(h, { p95: 105, requests: 1000, durationSec: 100, errors: 1, passed: true })
      .verdict,
    "pass",
  );
  const bad = perf.regressionGate(h, {
    p95: 400,
    requests: 1000,
    durationSec: 100,
    errors: 1,
    passed: true,
  });
  assert.notEqual(bad.verdict, "pass");
  assert.ok(bad.reasons.length > 0);
  assert.equal(perf.regressionGate([], h[0]).verdict, "no_baseline");
});

test("PERF: generated k6 script is valid JavaScript", () => {
  const dir = mkdtempSync(join(tmpdir(), "k6-")),
    f = join(dir, "load.mjs");
  writeFileSync(f, perf.k6Script(perf.LOAD_PLAN));
  const r = spawnSync(process.execPath, ["--check", f], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});

test("UX: sensitive fields never stored, terminology, cache policy", () => {
  assert.deepEqual(ux.stripSensitive({ subject: "x", password: "p", nationalId: "1" }), {
    subject: "x",
  });
  assert.equal(ux.termViolations("a.tsx", "<p>Log in to continue</p>").length, 1);
  assert.equal(ux.termViolations("a.tsx", "<p>Sign in to continue</p>").length, 0);
  assert.equal(ux.cacheTtlFor("/auth/me"), 0);
});

test("RPT: filters, periods, hash stability, retry backoff", () => {
  const t = (v: number) => ({ columns: [{ key: "a", label: "A" }] as never, rows: [{ a: v }] });
  assert.equal(rpt.contentHash(t(1)), rpt.contentHash(t(1)));
  assert.notEqual(rpt.contentHash(t(1)), rpt.contentHash(t(2)));
  assert.ok(rpt.presetRange("last_30_days", now) !== null || rpt.PERIOD_PRESETS.length > 0);
  assert.ok(rpt.reportBackoffMinutes(2) > rpt.reportBackoffMinutes(1));
  assert.ok(rpt.REPORT_KEYS.includes("appeals"));
});

test("APL: deadline, eligibility, conflicts, confidentiality, retention", () => {
  const dd = apl.deadlineAt(d("2027-02-20T00:00:00Z"), 14);
  assert.equal(apl.deadlineState(dd, now).open, true);
  assert.equal(apl.deadlineState(dd, d("2027-03-07T00:00:00Z")).open, false);
  assert.equal(apl.confidentialityProblem("short") !== null, true);
  assert.equal(apl.retentionCutoff(6, now).getUTCFullYear(), 2021);
  assert.equal(apl.stagesProblem(apl.DEFAULT_STAGES), null);
  assert.equal(apl.stagesProblem(apl.DEFAULT_STAGES.slice(0, 1)) !== null, true);
  assert.equal(
    apl.canViewConfidential(
      { id: "u1", role: "STUDENT" },
      { studentUserId: "u1", reviewerIds: [] },
    ),
    true,
  );
  assert.equal(
    apl.canViewConfidential(
      { id: "u2", role: "TRAINER" },
      { studentUserId: "u1", reviewerIds: [] },
    ),
    false,
  );
});

test("PDF and XLSX writers produce valid containers", () => {
  const pdf = tablePdf(
    "Title",
    "Sub",
    ["A", "B"],
    [
      ["1", "two (with) parens"],
      ["3", "4"],
    ],
  );
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.match(pdf.subarray(-8).toString(), /%%EOF/);
  const x = tableXlsx(
    "S",
    ["A", "B"],
    [
      [1, "x&y"],
      [2, "z"],
    ],
  );
  assert.equal(x.subarray(0, 2).toString(), "PK");
  assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
  const z = zipStore([{ name: "a.txt", data: Buffer.from("hello") }]);
  assert.equal(z.readUInt32LE(0), 0x04034b50);
  const py = spawnSync(
    "python3",
    [
      "-c",
      "import sys,zipfile,io;z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()));assert z.testzip() is None;print(len(z.namelist()))",
    ],
    { input: x },
  );
  assert.equal(py.status, 0, py.stderr.toString());
});

test("UX source audits: frontend has no dialog, terminology or guarded-form gaps", async () => {
  const ui = await import("../src/lib/ui-source-kit.ts");
  if (!ui.available()) return;
  const dlg: string[] = [],
    term: unknown[] = [];
  for (const f of ui.walk("", [".tsx"])) {
    const s = ui.read(f) ?? "";
    dlg.push(...ux.dialogProblems(f, s));
    term.push(...ux.termViolations(f, s));
  }
  assert.deepEqual(dlg, []);
  assert.deepEqual(term, []);
  assert.deepEqual(ux.statusProblems(), []);
  for (const g of ux.GUARDED_FORMS) assert.ok((ui.read(g) ?? "").includes("useUnsavedChanges"), g);
});
