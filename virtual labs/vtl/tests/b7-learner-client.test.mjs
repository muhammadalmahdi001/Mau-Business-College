// Pure client-side logic (no DOM): terminal command parsing and the skills score.
import test from "node:test";
import assert from "node:assert/strict";
import {
  tokenize,
  parseCommand,
  bindFields,
  complete,
  commonPrefix,
  COMMANDS,
} from "../web/learner/js/lib/terminal-parse.mjs";
import {
  compositeSkill,
  depthScore,
  quizByLab,
  skillRows,
  band,
  WEIGHTS,
} from "../web/learner/js/lib/skills.mjs";
import { GLOSSARY } from "../web/learner/js/data/glossary.mjs";
import { registryIds } from "./b7-helpers.mjs";

test("tokenize handles quotes, escapes and empty strings", () => {
  assert.deepEqual(tokenize('run IPL-003 a=1 b="two words"'), [
    "run",
    "IPL-003",
    "a=1",
    "b=two words",
  ]);
  assert.deepEqual(tokenize("note IPL-003 'it\\'s fine'"), ["note", "IPL-003", "it's fine"]);
  assert.deepEqual(tokenize('x ""'), ["x", ""]);
  assert.deepEqual(tokenize("   "), []);
  assert.throws(() => tokenize('run "unterminated'), /Unclosed/);
});

test("parseCommand splits key=value, flags and bare arguments", () => {
  const p = parseCommand("run IPL-003 cidr=10.0.0.0/24 newPrefix=26 --json");
  assert.equal(p.cmd, "run");
  assert.deepEqual(p.args, ["IPL-003"]);
  assert.deepEqual(p.kv, { cidr: "10.0.0.0/24", newPrefix: "26" });
  assert.ok(p.flags.has("json"));
  assert.equal(parseCommand("LS iplab").cmd, "ls");
  assert.equal(parseCommand("   "), null);
  assert.deepEqual(
    parseCommand("note IPL-003 a=b c").kv,
    { a: "b" },
    "only name=value tokens bind",
  );
  assert.deepEqual(parseCommand('run X area="a=b"').kv, { area: "a=b" }, "values may contain =");
});

test("bindFields reports unknown input names", () => {
  const fields = [{ name: "cidr" }, { name: "newPrefix" }];
  assert.deepEqual(bindFields(fields, { cidr: "x" }), {
    ok: true,
    unknown: [],
    values: { cidr: "x" },
  });
  const bad = bindFields(fields, { cidr: "x", nope: "1" });
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.unknown, ["nope"]);
  assert.deepEqual(bad.values, { cidr: "x" });
});

test("tab completion: commands first, then feature ids, nothing for key=value", () => {
  const ids = ["IPL-002", "IPL-003", "IPL-010", "CYB-101"];
  assert.deepEqual(complete("ru", ids).options, ["run"]);
  assert.deepEqual(
    complete("r", ids).options.sort(),
    COMMANDS.filter((c) => c.startsWith("r")).sort(),
  );
  assert.deepEqual(complete("run ipl-0", ids).options, ["IPL-002", "IPL-003", "IPL-010"]);
  assert.deepEqual(complete("run ipl-00", ids).options, ["IPL-002", "IPL-003"]);
  assert.deepEqual(complete("info ", ids).options, ids.slice(0, 4));
  assert.deepEqual(complete("run IPL-003 cidr=1", ids).options, []);
  assert.equal(commonPrefix(["IPL-002", "IPL-003"]), "IPL-00");
  assert.equal(commonPrefix([]), "");
});

test("skills score: weights, re-weighting without a quiz, depth cap, bands", () => {
  assert.equal(WEIGHTS.coverage + WEIGHTS.depth + WEIGHTS.quiz, 1);
  assert.equal(compositeSkill({ coverage: 100, depth: 100, quiz: 100 }), 100);
  assert.equal(compositeSkill({ coverage: 50, depth: 0, quiz: 100 }), 55); // 0.5*50 + 0.2*0 + 0.3*100
  assert.equal(compositeSkill({ coverage: 50, depth: 100, quiz: null }), 64); // (0.5*50 + 0.2*100) / 0.7 = 64.28
  assert.equal(depthScore(10, 5), 100);
  assert.equal(depthScore(100, 5), 100, "capped");
  assert.equal(depthScore(5, 10), 25);
  assert.equal(depthScore(3, 0), 0);
  assert.deepEqual([0, 10, 30, 60, 90].map(band), [
    "Not started",
    "Started",
    "Developing",
    "Solid",
    "Strong",
  ]);
});

test("quizByLab averages the best score of each quiz per lab and skips untried quizzes", () => {
  const quizzes = [
    { kind: "track", labs: ["IPLAB"], best: 100 },
    { kind: "track", labs: ["IPLAB"], best: 50 },
    { kind: "track", labs: ["CYBLAB"], best: null },
    { kind: "track", labs: ["ATTLAB", "EVLAB"], best: 80 },
    { kind: "placement", labs: [], best: 10 },
  ];
  assert.deepEqual(quizByLab(quizzes), { IPLAB: 75, ATTLAB: 80, EVLAB: 80 });
  const rows = skillRows(
    [
      { lab: "IPLAB", total: 10, tried: 5, runs: 10 },
      { lab: "CYBLAB", total: 10, tried: 0, runs: 0 },
    ],
    quizzes,
  );
  assert.equal(rows[0].lab, "IPLAB");
  assert.equal(rows[0].score, Math.round(0.5 * 50 + 0.2 * 50 + 0.3 * 75));
  assert.equal(rows[1].quiz, null);
});

test("every glossary entry points at a real learner-visible feature and terms are unique", async () => {
  const ids = await registryIds();
  assert.ok(GLOSSARY.length >= 100);
  assert.deepEqual(
    GLOSSARY.filter((g) => !ids.has(g.feature)).map((g) => g.term),
    [],
  );
  assert.equal(new Set(GLOSSARY.map((g) => g.term.toLowerCase())).size, GLOSSARY.length);
  for (const g of GLOSSARY)
    assert.ok(
      g.def.length >= 20 && g.def.endsWith("."),
      `${g.term}: definition should be a full sentence`,
    );
});

test("i18n: every English string has a Kiswahili one with the same placeholders, and t() falls back", async () => {
  const m = await import("../web/learner/js/lib/i18n.mjs");
  assert.deepEqual(m.missing(), []);
  assert.ok(Object.keys(m.DICTS.en).length >= 80);
  globalThis.document ??= { documentElement: {} };
  m.setLang("sw");
  assert.equal(m.t("nav.labs"), "Maabara");
  assert.equal(
    m.t("dash.tried", { n: 3, total: 400, labs: 2 }),
    "Umejaribu vipengele 3 kati ya 400 katika maabara 2.",
  );
  assert.equal(m.t("no.such.key"), "no.such.key");
  assert.equal(
    m.t("dash.xpToLevel", { n: 5 }),
    "Pointi 5 za XP hadi kiwango cha {level}",
    "missing variables are left visible, not blanked",
  );
  m.setLang("xx");
  assert.equal(m.getLang(), "en", "unknown language falls back to English");
  assert.equal(m.t("nav.labs"), "Labs");
  assert.deepEqual(m.placeholders("a {x} b {y} {x}"), ["x", "x", "y"]);
});

test("reference sheets: computed subnet table is right, every row matches its columns, ids unique", async () => {
  const { SHEETS, sheetLabs } = await import("../web/learner/js/data/reference.mjs");
  assert.ok(SHEETS.length >= 17);
  assert.equal(new Set(SHEETS.map((s) => s.id)).size, SHEETS.length);
  for (const s of SHEETS) {
    assert.ok(s.rows.length >= 3, s.id);
    for (const r of s.rows) {
      assert.equal(
        r.length,
        s.cols.length,
        `${s.id}: row has ${r.length} cells for ${s.cols.length} columns`,
      );
      assert.ok(
        r.every((c) => typeof c === "string"),
        s.id,
      );
    }
  }
  const sub = SHEETS.find((s) => s.id === "subnets").rows;
  const row = (p) => sub.find((r) => r[0] === `/${p}`);
  assert.deepEqual(row(24).slice(1, 4), ["255.255.255.0", "256", "254"]);
  assert.deepEqual(row(26).slice(1, 4), ["255.255.255.192", "64", "62"]);
  assert.deepEqual(row(30).slice(1, 4), ["255.255.255.252", "4", "2"]);
  assert.deepEqual(row(20).slice(1, 4), ["255.255.240.0", "4096", "4094"]);
  assert.deepEqual(row(16).slice(1, 3), ["255.255.0.0", "65536"]);
  const hex = SHEETS.find((s) => s.id === "number-systems").rows;
  assert.deepEqual(hex[10], ["10", "1010", "A"]);
  assert.deepEqual(hex[15], ["15", "1111", "F"]);
  const gates = SHEETS.find((s) => s.id === "gates").rows;
  assert.deepEqual(gates[1], ["0", "1", "0", "1", "1", "1", "0"]);
  assert.deepEqual(gates[3], ["1", "1", "1", "1", "0", "0", "0"]);
  assert.ok(sheetLabs().includes("IPLAB"));
});
