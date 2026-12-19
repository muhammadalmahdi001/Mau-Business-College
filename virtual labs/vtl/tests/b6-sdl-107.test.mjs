import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import { call } from "./helpers.mjs";
import { createApp } from "../core/app.mjs";
// Expected values below are derived BY HAND from the definitions (McCabe; SonarSource Cognitive Complexity white paper), not copied from the tool's output.
const run = (code, over = {}) => call("SDL-107", { code, ...over });
const row = (r, name) => {
  const x = r.functions.find((f) => f.function === name);
  assert.ok(x, `function ${name} not found in ${r.functions.map((f) => f.function)}`);
  return x;
};
const m = (x) => [x.cyclomatic, x.cognitiveScore, x.maxNesting];

test("SDL-107 SonarSource white-paper examples: sumOfPrimes (labelled continue, nested loops) = 7, getWords (switch) = 1", async () => {
  const r = await run(`function sumOfPrimes(max) {
    let total = 0;
    OUT: for (let i = 1; i <= max; ++i) {   // +1
      for (let j = 2; j < i; ++j) {         // +2
        if (i % j == 0) {                   // +3
          continue OUT;                     // +1
        }
      }
      total += i;
    }
    return total;
  }
  function getWords(number) { switch (number) { case 1: return "one"; case 2: return "a couple"; case 3: return "a few"; default: return "lots"; } }`);
  assert.deepEqual(m(row(r, "sumOfPrimes")), [4, 7, 3]);
  assert.deepEqual(
    row(r, "sumOfPrimes").cognitiveBreakdown.map((x) => [x.line, x.construct, x.increment]),
    [
      [3, "for", 1],
      [4, "for", 2],
      [5, "if", 3],
      [6, "continue OUT", 1],
    ],
  );
  assert.deepEqual(m(row(r, "getWords")), [4, 1, 1]);
});
test("SDL-107 if / else-if / else, nesting and logical-operator runs counted by hand", async () => {
  const r =
    await run(`function f(a,b,c){ if(a){ if(b){ x() } else if (c) { y() } else { z() } } return a&&b||c; }
    function g(a,b,c,d,e){ return a && b && c || d || e; }
    function e(x){ if(x==1){} else if(x==2){} else if(x==3){} else {} }
    function n(a){ return a ? (a>1 ? 'x':'y') : 'z'; }`);
  assert.deepEqual(m(row(r, "f")), [6, 7, 2]); // cog: if +1, nested if +2, else if +1, else +1, && and || runs +2
  assert.deepEqual(m(row(r, "g")), [5, 2, 0]); // runs: && && | || ||
  assert.deepEqual(m(row(r, "e")), [4, 4, 1]);
  assert.deepEqual(m(row(r, "n")), [3, 3, 0]); // outer ?: +1, nested ?: +2
});
test("SDL-107 recursion, nested functions, try/catch", async () => {
  const r = await run(`function fact(n){ return n<=1?1:n*fact(n-1); }
    function outer(x,y){ const inner = () => { if (x) { return 1; } return 0; }; if (y) { return inner(); } return 2; }
    function t(){ try { risky(); } catch (e) { if (e) { log(e); } } finally { done(); } }`);
  assert.deepEqual(m(row(r, "fact")), [2, 2, 0]);
  assert.deepEqual(m(row(r, "outer")), [2, 3, 1]); // inner's `if` costs 1+1 (nesting) inside outer, plus its own `if (y)` = 3; cyclomatic excludes inner
  assert.deepEqual(m(row(r, "inner")), [2, 1, 1]);
  assert.deepEqual(m(row(r, "t")), [3, 3, 2]);
});
test("SDL-107 modern syntax: ??, ??=, ||=, optional chaining (implicit branches), default params, for await, classes, getters, static blocks, private methods", async () => {
  const r = await run(`function h(o){ o.a ??= 1; o.b ||= 2; return o?.c ?? o?.d?.e ?? 0; }
  class A {
    constructor(x){ if(x) this.x=x; }
    get v(){ return this.x ?? 0; }
    static s(){ for(;;){ break; } }
    static { if (A.q) { A.z = 1; } }
    async *gen(){ for await (const i of src()) { yield i; } }
    #priv(a=1){ return a; }
    m = () => { return 1 };
  }`);
  const h = row(r, "h");
  assert.equal(h.cyclomatic, 5);
  assert.equal(h.cognitiveScore, 1);
  assert.equal(h.optionalChains, 2);
  assert.deepEqual(
    [
      row(r, "A.constructor").kind,
      row(r, "A.v").kind,
      row(r, "A.s").kind,
      row(r, "A.<static block>").kind,
      row(r, "A.gen").kind,
      row(r, "A.#priv").kind,
      row(r, "A.m").kind,
    ],
    [
      "constructor",
      "getter",
      "static method",
      "static block",
      "generator async method",
      "method",
      "class field function",
    ],
  );
  assert.deepEqual(
    [
      row(r, "A.constructor"),
      row(r, "A.v"),
      row(r, "A.s"),
      row(r, "A.<static block>"),
      row(r, "A.gen"),
    ].map((x) => x.cyclomatic),
    [2, 2, 2, 2, 2],
  );
  assert.equal(row(r, "A.#priv").defaultValues, 1);
  assert.equal(row(r, "A.#priv").cyclomatic, 1);
  assert.equal(row(r, "A.m").cyclomatic, 1);
});
test("SDL-107 the old regex/brace-matching failure modes are gone: regex literals, templates, comments and strings full of braces and keywords", async () => {
  const r = await run(`// if (a) { while(1) {}
/* for (;;) { */
const re = /["'\`{}]/g; const re2 = /\\/\\*/;
function tricky(s) {
  const t = \`x \${ s ? "}" : '{' } y \${ \`nested \${ s && 1 }\` }\`;
  const d = s / 2 / 3;
  if (/if \\(/.test(s)) { return "while (x) {"; }
  return t + d;
}
const after = (q) => { return q ? 1 : 2; };`);
  assert.equal(r.functionCount, 2);
  assert.deepEqual(m(row(r, "tricky")), [4, 3, 1]);
  assert.deepEqual(m(row(r, "after")), [2, 1, 0]);
  assert.equal(
    r.functions.some((x) => x.kind === "program"),
    false,
  );
});
test("SDL-107 naming of anonymous and assigned functions, kinds, params, loc ignores blanks and comment-only lines", async () => {
  const r = await run(`module.exports.foo = function (a, b = 2, ...rest) {
  // comment only

  return a + b;
};
const o = { run() { return 1; }, get z() { return 2; }, k: async () => 3 };
list.forEach(function (x) { if (x) { go(); } });
export default async function* gen() {}`);
  const foo = row(r, "module.exports.foo");
  assert.equal(foo.params, 3);
  assert.equal(foo.loc, 3);
  assert.equal(foo.defaultValues, 1);
  assert.equal(foo.line, 1);
  assert.equal(foo.endLine, 5);
  assert.deepEqual(
    [row(r, "run").kind, row(r, "z").kind, row(r, "k").kind, row(r, "gen").kind],
    ["method", "getter", "async arrow", "generator async function"],
  );
  assert.ok(
    r.functions.some((x) => /^\(anonymous @ line 7\)$/.test(x.function) && x.cyclomatic === 2),
  );
  assert.equal(r.parsedAs, "ES module");
});
test("SDL-107 top-level code is analysed when there are no functions; classic scripts parse as scripts", async () => {
  const a = await run("if (a) { b(); } for (const x of y) {}");
  assert.equal(a.functions[0].function, "(top-level code)");
  assert.deepEqual(m(a.functions[0]), [3, 2, 1]);
  const s = await run("var x = 010; with (o) { f(); }");
  assert.equal(s.parsedAs, "classic script");
  const h = await run("#!/usr/bin/env node\nfunction q(){ return 1 }\nawait q();");
  assert.equal(h.functions[0].function, "q");
});
test("SDL-107 syntax errors name the line and column; bad settings refused", async () => {
  await assert.rejects(() => run("function ( {"), /syntax error at line 1, column \d+/i);
  await assert.rejects(() => run("const a = 1;\nconst b = ;\n"), /line 2, column 11/);
  await assert.rejects(() => run("   "), /paste some JavaScript/);
  await assert.rejects(() => run("x".repeat(200001)), /200000/);
  await assert.rejects(
    () => run("function a(){}", { thresholdModerate: 10, thresholdHigh: 5 }),
    /thresholdHigh/,
  );
});
test("SDL-107 risk follows both metrics and the thresholds", async () => {
  const many = `function big(x){ ${Array.from({ length: 25 }, (_, k) => `if (x === ${k}) { go(${k}); }`).join(" ")} }`;
  const r = await run(many);
  const b = row(r, "big");
  assert.equal(b.cyclomatic, 26);
  assert.match(b.risk, /^HIGH/);
  assert.match(b.riskBasis, /cyclomatic 26 > 20/);
  const lax = row(await run(many, { thresholdHigh: 40, thresholdModerate: 30 }), "big");
  assert.match(lax.risk, /^MODERATE/);
  assert.match(lax.riskBasis, /cognitive 25 > 15/); // cyclomatic 26 is now fine, cognitive 25 still flags
  const deep = await run(
    "function d(a){ " + "if (a) { ".repeat(6) + "go();" + " }".repeat(6) + " }",
  );
  assert.equal(row(deep, "d").cyclomatic, 7);
  assert.equal(row(deep, "d").cognitiveScore, 21);
  assert.match(row(deep, "d").risk, /^MODERATE/);
  assert.equal(row(deep, "d").maxNesting, 6); // 1+2+3+4+5+6 = 21: over 15, not over 30
  assert.equal(r.worst, "big");
  assert.equal(r.worstCognitive, "big");
});
test("SDL-107 handles a realistic 300-function file quickly", async () => {
  const src = Array.from(
    { length: 300 },
    (_, k) =>
      `function f${k}(a, b) { if (a > ${k}) { for (const x of b) { if (x) { return x; } } } return a ?? b; }`,
  ).join("\n");
  const t0 = Date.now();
  const r = await run(src);
  assert.equal(r.functionCount, 300);
  assert.ok(Date.now() - t0 < 3000);
  assert.deepEqual(m(row(r, "f7")), [5, 7, 3]); // cog: if 1 + for 2 + if 3 + ?? 1
});
test("SDL-107 analyses the VTL codebase itself (its own service files all parse; every function gets finite metrics)", async () => {
  let files = 0;
  for (const f of fs
    .readdirSync(new URL("../core/lib", import.meta.url))
    .filter((x) => x.endsWith(".mjs"))) {
    const code = fs.readFileSync(new URL("../core/lib/" + f, import.meta.url), "utf8");
    if (code.length > 200000) continue;
    const r = await run(code);
    assert.ok(
      r.functions.every(
        (x) =>
          Number.isInteger(x.cyclomatic) &&
          x.cyclomatic >= 1 &&
          Number.isInteger(x.cognitiveScore) &&
          x.maxNesting >= 0 &&
          x.endLine >= x.line,
      ),
      f,
    );
    files++;
  }
  assert.ok(files >= 20);
});
test("SDL-107 runs as its own HTTP service", async () => {
  const { server } = await createApp({
    only: ["SDL-107"],
    dataDir: fs.mkdtempSync(os.tmpdir() + "/vtl-svc-"),
  });
  await new Promise((ok) => server.listen(0, ok));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const { token } = await fetch(base + "/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "student1", password: "vtl-dev" }),
    }).then((r) => r.json());
    const post = (input) =>
      fetch(base + "/api/v1/services/SDL-107/run", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + token },
        body: JSON.stringify({ input }),
      });
    const ok = await post({ code: "function fact(n){ return n<=1?1:n*fact(n-1); }" });
    assert.equal(ok.status, 200);
    const body = await ok.json();
    const out = body.result || body.output || body;
    assert.equal(out.functions[0].cognitiveScore, 2);
    const bad = await post({ code: "function (" });
    assert.equal(bad.status, 422);
    assert.match((await bad.json()).error, /syntax error at line 1/i);
  } finally {
    server.close();
  }
});
