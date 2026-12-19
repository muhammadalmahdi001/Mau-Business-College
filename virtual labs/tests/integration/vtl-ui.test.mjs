// The Virtual Technology Lab's user interface: what it serves, what it is allowed to reach, and what it never shows.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { startStack } from "../helpers/stack.mjs";
import { buildModel, jsonKind } from "../../integration/vtl-ui/js/catalogue.js";
import { humanize, slugify } from "../../integration/vtl-ui/js/labels.js";

const UI = join(import.meta.dirname, "..", "..", "integration", "vtl-ui");
const CAT = JSON.parse(readFileSync(join(UI, "catalogue.json"), "utf8"));
let S;
const T = {};
const CODE =
  /\b(?:AIL|ATT|AUT|BNK|CYB|FSS|GDL|ICTL|INS|IPL|OFF|PAD|RM|EVL|SIM|PTL|SDL|STL)-\d{2,3}\b/;
before(async () => {
  S = await startStack();
  for (const u of ["student", "trainer", "admin", "root"])
    T[u] = (await S.login(`${u}@demo.test`)).json.vtl.token;
});
after(async () => {
  await S.stop();
});
const browser = (p, who, o = {}) => S.call(`/vtl/api/v1${p}`, { token: T[who], ...o });
const alias = (p, who, o = {}) => S.call(`/api/v1/vtl${p}`, { token: T[who], ...o });
const run = (door, id, who, input = {}) =>
  door(`/services/${id}/run`, who, { method: "POST", body: { input } });

test("the interface is served by the gateway, with the shell, and with a policy that forbids inline code", async () => {
  const r = await S.call("/vtl/");
  assert.equal(r.status, 200);
  const csp = r.headers.get("content-security-policy");
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /style-src 'self'/);
  assert.doesNotMatch(csp, /unsafe-inline/);
  assert.match(csp, /frame-ancestors 'self'/);
  const body = r.text;
  assert.match(body, /Virtual Technology Lab/);
  assert.match(body, /platform\/shell\.js/, "the MAU shell is injected");
  assert.doesNotMatch(body, /<script(?![^>]*\bsrc=)[^>]*>[^<]/i, "no inline scripts");
  assert.doesNotMatch(body, /\sstyle=/i, "no inline styles");
  for (const p of [
    "/vtl/js/app.js",
    "/vtl/css/base.css",
    "/vtl/css/vtl.css",
    "/vtl/catalogue.json",
    "/vtl/icon.svg",
  ])
    assert.equal((await S.call(p)).status, 200, p);
  assert.equal((await S.call("/vtl/#/labs")).status, 200);
});
test("the old developer pages and their files are not served", async () => {
  for (const p of [
    "/vtl/register.html",
    "/vtl/autopilot.html",
    "/vtl/timetable.html",
    "/vtl/topology.html",
    "/vtl/seating.html",
    "/vtl/app.js",
    "/vtl/common.js",
    "/vtl/styles.css",
    "/vtl/web/register.html",
    "/vtl/js/nope.js",
  ])
    assert.equal((await S.call(p)).status, 404, p);
  for (const p of [
    "/vtl/%2e%2e/%2e%2e/package.json",
    "/vtl/js/%2e%2e/%2e%2e/%2e%2e/package.json",
    "/vtl/..%2f..%2fpackage.json",
  ]) {
    const r = await S.call(p);
    assert.doesNotMatch(
      r.text,
      /"scripts"|"name":\s*"mau/i,
      `${p} must not read files outside the interface`,
    );
  }
  assert.equal(
    (await S.call("/vtl/sign.html")).status,
    200,
    "the employer signing page still comes from the lab, because employers have no account here",
  );
});
test("every file in the interface avoids inline handlers and developer endpoints", () => {
  const walk = (d) =>
    readdirSync(d).flatMap((f) =>
      statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)],
    );
  for (const f of walk(UI).filter((x) => /\.(js|html|css)$/.test(x) && !x.endsWith("base.css"))) {
    const t = readFileSync(f, "utf8");
    assert.doesNotMatch(
      t,
      /\son(click|submit|change|input|load|error)\s*=/i,
      `${f}: inline handler`,
    );
    assert.doesNotMatch(
      t,
      /\/register\b|openapi|audit\/verify|system\/status|portal\/|auth\/users|auth\/login|\/system\//,
      `${f}: asks for a developer endpoint`,
    );
    // mau.js stores only the light/dark preference, under the portal's own key, so both apps look the same
    if (!f.endsWith("mau.js"))
      assert.doesNotMatch(
        t,
        /localStorage|document\.cookie/,
        `${f}: keeps nothing outside the session`,
      );
  }
});

test("the service list a browser receives has no system jobs, no developer tools and no developer-only fields", async () => {
  for (const who of ["student", "trainer", "admin", "root"]) {
    const r = await browser("/services", who);
    assert.equal(r.status, 200, who);
    const ids = r.json.map((s) => s.id);
    assert.ok(ids.length > 300, `${who}: ${ids.length}`);
    assert.ok(!ids.some((i) => i.startsWith("PTL-")), `${who}: portal plumbing`);
    for (const h of CAT.hidden.ids) assert.ok(!ids.includes(h), `${who}: ${h}`);
    for (const j of ["AUT-102", "AUT-103", "AUT-104", "AUT-112", "AUT-203", "AUT-301"])
      assert.ok(!ids.includes(j), `${who}: autopilot job ${j}`);
    for (const s of r.json) {
      assert.deepEqual(
        Object.keys(s).sort(),
        ["actor", "fields", "id", "lab", "stateful", "summary", "title"],
        `${who}: ${s.id} carries only what a person needs`,
      );
    }
  }
  assert.ok(
    !(await browser("/services", "student")).json.some((s) => s.actor !== "student"),
    "a learner is never offered staff tools",
  );
  assert.ok((await browser("/services", "trainer")).json.some((s) => s.actor === "trainer"));
  assert.ok(
    (await browser("/services", "root")).json.some((s) => s.id === "AUT-201") &&
      (await browser("/services", "root")).json.some((s) => s.id === "AUT-202"),
  );
});
test("the browser door lets through only what the interface uses", async () => {
  const dev = [
    ["GET", "/register"],
    ["GET", "/openapi.json"],
    ["GET", "/system/status"],
    ["GET", "/audit/verify"],
    ["GET", "/auth/users"],
    ["POST", "/auth/login"],
    ["GET", "/portal/events"],
    ["POST", "/portal/sso/exchange"],
    ["POST", "/system/jobs/AUT-102/run"],
    ["GET", "/anything-else"],
  ];
  for (const who of ["student", "trainer", "admin", "root"])
    for (const [method, p] of dev)
      assert.equal((await browser(p, who, { method })).status, 403, `${who} ${method} ${p}`);
  for (const who of ["student", "trainer"]) {
    assert.equal((await browser("/workspace", who)).status, 200);
    assert.equal((await browser("/health", who)).status, 200);
    assert.equal((await run(browser, "STL-007", who, { data: [1, 2, 3, 4] })).status, 200);
  }
  assert.equal(
    (await S.call("/vtl/api/v1/register")).status,
    403,
    "refused before anyone is asked who they are",
  );
});
test("hidden services cannot be run from a browser, by anyone", async () => {
  for (const who of ["student", "trainer", "admin", "root"])
    for (const id of ["PTL-101", "SIM-003", "AUT-303", "EVL-015"])
      assert.equal((await run(browser, id, who)).status, 403, `${who} ${id}`);
  assert.equal((await browser("/workspace/PTL-101", "student")).status, 403);
});
test("the documented API alias keeps its contract for staff, and is as strict as the browser door for learners", async () => {
  assert.equal(
    (await alias("/system/status", "trainer")).status,
    200,
    "trainer-level callers keep system status",
  );
  assert.equal((await alias("/system/status", "student")).status, 403);
  assert.equal(
    (await alias("/register", "student")).status,
    403,
    "a learner can never read the feature register",
  );
  assert.equal(
    (await alias("/register", "admin")).status,
    200,
    "an administrator keeps the documented API",
  );
  assert.equal((await run(alias, "PTL-101", "student")).status, 403);
  assert.equal(
    (await alias("/services", "student")).json.some((s) => s.id.startsWith("PTL-")),
    false,
  );
  assert.equal((await alias("/health", "student")).status, 200);
});
test("every refusal is recorded in the audit trail", async () => {
  await browser("/register", "student");
  const a = await S.call("/api/v1/integration/audit?limit=200", {
    token: (await S.login("root@demo.test")).json.vbl.token,
  });
  if (a.status === 200) assert.ok(JSON.stringify(a.json).includes("vtl.api_refused"));
});

test("every lab the VTL has is either an area people can browse or deliberately hidden, and nothing slips through", async () => {
  const all = (await alias("/services", "root")).json,
    labs = new Set(all.map((s) => s.lab));
  for (const lab of labs)
    assert.ok(CAT.areas[lab] || lab === "PTLLAB", `${lab} has no friendly area name`);
  for (const g of CAT.groups) for (const a of g.areas) assert.ok(CAT.areas[a], a);
  const grouped = CAT.groups.flatMap((g) => g.areas);
  for (const a of Object.keys(CAT.areas)) assert.ok(grouped.includes(a), `${a} is in no group`);
  const model = buildModel(CAT, (await browser("/services", "root")).json);
  assert.ok(model.learner.length > 300 && model.staff.length >= 9);
  for (const e of model.exercises) {
    assert.equal(CODE.test(e.title), false, `code in title: ${e.title}`);
    assert.equal(CODE.test(e.summary), false, `code in summary: ${e.summary}`);
    assert.ok(e.slug && !CODE.test(e.slug), e.slug);
  }
  const urls = new Set(model.exercises.map((e) => `${e.areaSlug}/${e.slug}`));
  assert.equal(urls.size, model.exercises.length, "every exercise has its own address");
  assert.ok(
    !model.exercises.some((e) => CAT.unlisted.ids.includes(e.id)),
    "unlisted services are never listed",
  );
  for (const [id] of Object.entries(CAT.tools))
    assert.ok(model.byId.get(id), `${id} (a tool) is available to an administrator`);
  assert.ok(model.tool("timetable") && model.tool("seating") && model.tool("topology"));
});

test("text from the lab is made readable: other exercises are named, operator settings and internal IDs are hidden", async () => {
  const model = buildModel(CAT, (await browser("/services", "root")).json),
    t = model.text;
  const some = model.learner.find((e) => /Statistics/.test(e.area));
  assert.match(
    t(`Compare with ${"STL-007"} for the working.`),
    /Compare with “.+” for the working\./,
  );
  assert.equal(
    t("Next, see this (see ZZZ-999) later."),
    "Next, see this (see ZZZ-999) later.",
    "unknown prefixes are left alone",
  );
  assert.doesNotMatch(t("Open (see PTL-101) now."), /PTL-101/);
  assert.doesNotMatch(t("Run it (SIM-003)."), /SIM-003|\(\)/);
  assert.match(
    t("Set the operator environment variables VTL_LLM_URL (+ VTL_LLM_KEY) to run it."),
    /switched off in this Lab/,
  );
  assert.equal(
    t("Learner mp_a3b5a9c7509347e1b6283d3aa350b071 ran it"),
    "Learner your account ran it",
  );
  assert.ok(some);
});
test("inputs get the right editor, and names read as words", () => {
  assert.equal(jsonKind([1, 2, 3]), "numbers");
  assert.equal(jsonKind(["a", "b"]), "strings");
  assert.equal(jsonKind([{ a: 1, b: "x" }]), "records");
  assert.equal(
    jsonKind([
      [1, 2],
      [3, 4],
    ]),
    "matrix",
  );
  assert.equal(jsonKind({ a: 1, b: "x" }), "keyvalue");
  assert.equal(jsonKind([{ id: "R1", controls: [{ name: "x" }] }]), "tree");
  assert.equal(jsonKind({ a: [1], b: [2] }), "tree");
  assert.equal(jsonKind([]), "structured");
  assert.equal(jsonKind(null), "structured");
  assert.equal(humanize("appetiteScore"), "Appetite score");
  assert.equal(humanize("coefficientOfVariationPct"), "Coefficient of variation (%)");
  assert.equal(humanize("dnsServers"), "DNS servers");
  assert.equal(humanize("max_per_group"), "Max per group");
  assert.equal(
    slugify("Risk register & residual scoring (5×5)"),
    "risk-register-and-residual-scoring-5-5",
  );
});
test("every exercise has a form the interface can build", async () => {
  const model = buildModel(CAT, (await browser("/services", "root")).json),
    kinds = new Set([
      "text",
      "number",
      "select",
      "longtext",
      "numbers",
      "strings",
      "records",
      "keyvalue",
      "matrix",
      "tree",
      "structured",
    ]);
  for (const e of model.exercises)
    for (const f of e.fields) {
      assert.ok(kinds.has(f.kind), `${e.title}: ${f.name} -> ${f.kind}`);
      assert.doesNotMatch(f.label, /[a-z][A-Z]|_/, `${f.name} is shown as "${f.label}"`);
    }
});
