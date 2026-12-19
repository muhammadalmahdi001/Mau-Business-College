// INT-155..158, 190, 191, 208 in a REAL Chromium: home v2 (progress, timeline, search, calendar, worklist), Kiswahili, help,
// Also covers: INT-152 (the .ics download in the first test), INT-153 (staff worklist), INT-162 (step-up prompt in the admin console), INT-206 (this suite).
// privacy notice, OIDC click-through, per-lab hosts with token hand-over, step-up in the admin console.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { startStack, PW } from "../helpers/stack.mjs";
import { PortalSim } from "../../tools/portal-simulator/portal-sim.mjs";
import { OidcProvider } from "../../tools/portal-simulator/oidc-provider.mjs";
import { readFileSync } from "node:fs";

let pw = null;
for (const base of [
  import.meta.url,
  "/usr/lib/node_modules/",
  `${process.env.HOME || ""}/.npm-global/lib/node_modules/`,
  process.env.MAU_PLAYWRIGHT_PATH ? `${process.env.MAU_PLAYWRIGHT_PATH}/` : null,
]) {
  if (pw || !base) continue;
  try {
    pw = createRequire(base)("playwright");
  } catch {
    /* next */
  }
}
const skip = pw ? false : "Playwright is not installed",
  SSO = "b2-sso-secret-".padEnd(48, "x"),
  STEP = "b2-step-secret-".padEnd(48, "x");
let S, S2, idp, browser, sim;
const V = (path, { method = "GET", token, body } = {}) =>
  fetch(`http://127.0.0.1:${S.ports.vbl}/api/v1${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }));
before(async () => {
  if (!pw) return;
  idp = new OidcProvider({
    clientId: "gw",
    clientSecret: "sec",
    users: {
      stu: { sub: "BR-STU-1", claims: { role: "student", registration_number: "REG/BR/1" } },
    },
  });
  idp.autoUser = "stu";
  await idp.listen();
  S = await startStack({
    vblEnv: { PORTAL_SSO_SECRET: SSO, VBL_DEFAULT_INSTITUTION_CODE: "DEMO" },
    env: {
      MAU_LOGIN_MODE: "both",
      MAU_PORTAL_SSO_SECRET: SSO,
      MAU_STEPUP: "1",
      MAU_STEPUP_SECRET: STEP,
      MAU_NOTICE_TEXT: "We keep your learning records for the length of your programme.",
      MAU_NOTICE_VERSION: "2",
      MAU_OIDC_ISSUER: idp.issuer,
      MAU_OIDC_ALLOW_HTTP: "1",
      MAU_OIDC_CLIENT_ID: "gw",
      MAU_OIDC_CLIENT_SECRET: "sec",
      MAU_OIDC_REDIRECT_URI: "http://localhost:1/x",
      MAU_VBL_HOST: "vbl.localhost",
      MAU_VTL_HOST: "vtl.localhost",
      MAU_HOST_SCHEME: "http",
      MAU_VBL_SERVICE_ACCOUNTS: JSON.stringify([{ email: "admin@demo.test", password: PW }]),
      MAU_PUBLISH_VBL: "0",
    },
  });
  const port = S.gw.server.address().port;
  S.gw.cfg.hosts.port = String(port);
  S.gw.cfg.oidc.redirectUri = `http://localhost:${port}/api/v1/integration/auth/oidc/callback`;
  idp.redirectUris.push(S.gw.cfg.oidc.redirectUri);
  S.url = `http://localhost:${port}`;
  sim = new PortalSim({
    gatewayUrl: S.base,
    eventSecret: S.sec.por,
    ssoSecret: SSO,
    institution: "DEMO",
  });
  S2 = await startStack({
    env: {
      MAU_NOTICE_TEXT: "Enforced notice text.",
      MAU_NOTICE_ENFORCE: "1",
      MAU_NOTICE_VERSION: "9",
    },
  });
  browser = await pw.chromium.launch();
});
after(async () => {
  await browser?.close();
  await S?.stop();
  await S2?.stop();
  await idp?.close();
});
const errs = (page) => {
  const e = [];
  page.on("pageerror", (x) => e.push(x.message));
  page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource/.test(m.text())) e.push(m.text());
  });
  return e;
};
async function signIn(page, email, base = S.base) {
  await page.goto(base + "/");
  if (await page.isVisible("#noticeBox")) await page.check("#noticeAck");
  await page.fill("#email", email);
  await page.fill("#password", PW);
  await page.click("#submit");
  await page.waitForSelector("#home:not([hidden])");
}

test(
  "home v2: progress cards, next sessions, timeline, search, calendar download, help page, no console errors",
  { skip },
  async () => {
    const page = await browser.newPage(),
      e = errs(page),
      j = (await S.login("student@demo.test")).json,
      uid = j.unified.unified_id;
    S.gw.store.run(
      "UPDATE identities SET cohort_id='SIM-COHORT-1', programme_id='SIM-PROG' WHERE unified_id=?",
      uid,
    );
    assert.ok((await sim.scenario({ unifiedId: uid })).ok);
    S.gw.store.run(
      "INSERT INTO records(kind,rkey,institution_code,unified_id,source,payload,created_at) VALUES ('timetable','tt-future','DEMO',NULL,'portal',?,?)",
      JSON.stringify({
        timetable_id: "FUT1",
        title: "Router lab: static routes",
        starts_at: "2031-03-01T08:00:00.000Z",
        ends_at: "2031-03-01T10:00:00.000Z",
        cohort_id: "SIM-COHORT-1",
        unit_ref: "SIM-U1",
        location: "Lab 2",
        lab: "vtl",
        status: "scheduled",
      }),
      new Date().toISOString(),
    );
    await signIn(page, "student@demo.test");
    await page.waitForSelector("#stats .stat");
    assert.ok((await page.locator("#stats .stat").count()) >= 6);
    assert.match(await page.textContent("#stats"), /Official results/);
    assert.match(await page.textContent("#next"), /Router lab: static routes/);
    await page.waitForSelector("#timeline li");
    assert.ok((await page.locator("#timeline li").count()) >= 1);
    await page.selectOption("#tlKind", "timetable");
    await page.waitForFunction(() =>
      [...document.querySelectorAll("#timeline .tag")].every((t) => t.textContent === "Timetable"),
    );
    await page.fill("#q", "router");
    await page.click("#searchGo");
    await page.waitForSelector("#searchOut li");
    assert.match(await page.textContent("#searchOut"), /Router lab/);
    await page.fill("#q", "SIM-U1");
    await page.click("#searchGo");
    await page.waitForFunction(() => /unit/.test(document.getElementById("searchOut").textContent));
    await page.fill("#q", "x");
    await page.click("#searchGo");
    assert.match(await page.textContent("#searchOut"), /at least two/);
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#ics")]);
    assert.equal(dl.suggestedFilename(), "mau-timetable.ics");
    const text = readFileSync(await dl.path(), "utf8");
    assert.match(text, /BEGIN:VCALENDAR/);
    assert.match(text, /Router lab: static routes/);
    assert.equal(await page.isVisible("#workCard"), false, "a learner has no staff worklist");
    await page.click("#helpLink");
    await page.waitForSelector("h1");
    assert.match(await page.textContent("h1"), /How to use the platform/);
    assert.ok((await page.locator('a[href="/platform/"]').count()) >= 1);
    assert.deepEqual(e, []);
  },
);
test(
  "INT-156: switching to Kiswahili translates the page, sets lang, is remembered, and falls back to English for a missing key",
  { skip },
  async () => {
    const ctx = await browser.newContext({ locale: "en-US" }),
      page = await ctx.newPage(),
      e = errs(page);
    await page.goto(S.base + "/");
    assert.equal(await page.getAttribute("html", "lang"), "en");
    assert.match(await page.textContent("#h-signin"), /Sign in once/);
    await page.selectOption("#lang", "sw");
    assert.match(await page.textContent("#h-signin"), /Ingia mara moja/);
    assert.equal(await page.getAttribute("html", "lang"), "sw");
    assert.match(await page.textContent("#submit"), /Ingia/);
    await page.reload();
    assert.match(await page.textContent("#h-signin"), /Ingia mara moja/, "remembered");
    await page.click("#helpLink");
    await page.waitForFunction(() =>
      /Jinsi ya kutumia jukwaa/.test(document.querySelector("h1").textContent),
    );
    assert.match(await page.textContent("h1"), /Jinsi ya kutumia jukwaa/);
    const sw = await browser.newContext({ locale: "sw-KE" }),
      p2 = await sw.newPage();
    await p2.goto(S.base + "/");
    assert.match(
      await p2.textContent("#h-signin"),
      /Ingia mara moja/,
      "browser language decides when nothing is stored",
    );
    await page.goto(S.base + "/");
    await page.fill("#email", "student@demo.test");
    await page.fill("#password", "wrong-wrong-wrong");
    if (await page.isVisible("#noticeBox")) await page.check("#noticeAck");
    await page.click("#submit");
    await page.waitForFunction(() => document.getElementById("msg").textContent.length > 0);
    assert.ok((await page.textContent("#msg")).length > 0);
    assert.deepEqual(e, []);
    const { DICT } = await import("../../integration/gateway/public/i18n.js");
    assert.deepEqual(
      Object.keys(DICT.sw).sort(),
      Object.keys(DICT.en).sort(),
      "every English key has a Kiswahili string and vice versa",
    );
    for (const k of Object.keys(DICT.en)) assert.ok(DICT.sw[k].length > 0, k);
    for (const k of Object.keys(DICT.en)) {
      const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
      assert.equal(ph(DICT.sw[k]), ph(DICT.en[k]), `placeholders in ${k}`);
    }
  },
);
test(
  "INT-158: the privacy notice is shown before sign-in; when enforced the form refuses until it is accepted",
  { skip },
  async () => {
    const page = await browser.newPage(),
      e = errs(page);
    await page.goto(S2.base + "/");
    await page.waitForSelector("#noticeBox:not([hidden])");
    assert.match(await page.textContent("#noticeText"), /Enforced notice text/);
    await page.fill("#email", "student@demo.test");
    await page.fill("#password", PW);
    await page.click("#submit");
    await page.waitForFunction(() =>
      /accept the privacy notice/.test(document.getElementById("msg").textContent),
    );
    assert.equal(await page.isVisible("#home"), false);
    await page.check("#noticeAck");
    await page.click("#submit");
    await page.waitForSelector("#home:not([hidden])");
    assert.ok(S2.gw.audit.list({ action: "notice.accepted" }).length >= 1);
    assert.deepEqual(e, []);
  },
);
test(
  'INT-190: "Sign in with the portal" runs the whole OIDC code+PKCE flow in the browser and lands signed in on both labs',
  { skip },
  async () => {
    const page = await browser.newPage(),
      e = errs(page);
    await page.goto(S.url + "/");
    await page.waitForSelector("#portalRow:not([hidden])");
    assert.match(await page.getAttribute("#portalLink", "href"), /auth\/oidc\/start$/);
    await page.click("#portalLink");
    await page.waitForSelector("#home:not([hidden])", { timeout: 15000 });
    assert.equal(page.url(), S.url + "/platform/");
    assert.ok(!page.url().includes("assertion"), "the assertion is removed from the address bar");
    assert.match(await page.textContent("#who"), /student/);
    assert.equal(await page.getAttribute("#tileVtl", "aria-disabled"), "false");
    assert.deepEqual(e, []);
  },
);
test(
  'INT-191: per-lab host names: the lab tile hands the session over to vtl.localhost with no second sign-in; "/" on a lab host goes to that lab',
  { skip },
  async () => {
    const ctx = await browser.newContext(),
      page = await ctx.newPage(),
      e = errs(page),
      port = S.gw.server.address().port;
    await page.goto(`http://localhost:${port}/`);
    if (await page.isVisible("#noticeBox")) await page.check("#noticeAck");
    await page.fill("#email", "student@demo.test");
    await page.fill("#password", PW);
    await page.click("#submit");
    await page.waitForSelector("#home:not([hidden])");
    await page.waitForFunction(
      () => document.getElementById("tileVtl").getAttribute("aria-disabled") === "false",
    );
    await Promise.all([
      page.waitForURL(new RegExp(`^http://vtl\\.localhost:${port}/vtl/`)),
      page.click("#tileVtl"),
    ]);
    assert.ok(!page.url().includes("handoff"), "the one-time code is not left in the address bar");
    assert.ok(
      await page.evaluate(() => !!sessionStorage.getItem("vtl-token")),
      "the token arrived in the VTL origin",
    );
    await page.waitForSelector(".mau-fab");
    await page.click(".mau-fab");
    assert.match(await page.textContent(".mau-fab-menu"), /Signed in/);
    const p2 = await ctx.newPage();
    await p2.goto(`http://vtl.localhost:${port}/`);
    assert.match(p2.url(), /\/vtl\/$/, "the root of a lab host is that lab");
    assert.deepEqual(e, []);
  },
);
test(
  "INT-154: a deep link /platform/go opens the right lab page in the same tab and keeps the session",
  { skip },
  async () => {
    const page = await browser.newPage();
    await signIn(page, "student@demo.test");
    await page.goto(S.base + "/platform/go?lab=vtl&service=EVL-004");
    await page.waitForURL(/\/vtl\/#EVL-004$/);
    assert.ok(await page.evaluate(() => !!sessionStorage.getItem("vtl-token")), "still signed in");
    await page.goto(S.base + "/platform/go?lab=vbl&page=assessments");
    await page.waitForURL(/\/app#\/assessments$/);
    const bad = await page.goto(S.base + "/platform/go?lab=vbl&page=%2F%2Fevil.test");
    assert.equal(bad.status(), 400);
  },
);
test(
  "INT-208: in the admin console a dangerous action asks for the password again, then completes; a wrong password is refused",
  { skip },
  async () => {
    const page = await browser.newPage(),
      e = errs(page);
    await signIn(page, "root@demo.test");
    await page.goto(S.base + "/platform/admin.html");
    await page.waitForSelector("#health li");
    await page.waitForSelector("#sess li");
    await page.fill("#cursor", "0");
    await page.click("#cursorSet");
    await page.waitForSelector("#stepCard:not([hidden])");
    await page.fill("#stEmail", "root@demo.test");
    await page.fill("#stPass", "Wrong-Password-123");
    await page.click("#stGo");
    await page.waitForFunction(() =>
      /not accepted/.test(document.getElementById("stMsg").textContent),
    );
    await page.fill("#stPass", PW);
    await page.click("#stGo");
    await page.waitForFunction(() => /Cursor set/.test(document.getElementById("msg").textContent));
    assert.equal(await page.isVisible("#stepCard"), false);
    await page.click("#reloadGo");
    await page.waitForFunction(() =>
      /Reloaded/.test(document.getElementById("reloadOut").textContent),
    );
    await page.click("#auditVerifyArc");
    await page.waitForFunction(() => document.getElementById("auditOut").textContent.length > 0);
    await page.fill("#subId", (await S.login("student@demo.test")).json.unified.unified_id);
    await page.click("#subExport");
    await page.waitForFunction(() => /records/.test(document.getElementById("subOut").textContent));
    assert.deepEqual(e, []);
    const learner = await browser.newPage();
    await signIn(learner, "student@demo.test");
    await learner.goto(S.base + "/platform/admin.html");
    await learner.waitForFunction(() =>
      /Administrator role required/.test(document.getElementById("msg").textContent),
    );
  },
);
test(
  "INT-155: the staff worklist appears for an assessor and lists evidence awaiting a decision",
  { skip },
  async () => {
    const stu = (
        await V("/auth/login", {
          method: "POST",
          body: { email: "student@demo.test", password: PW },
        })
      ).json.token,
      cid =
        (await V("/competencies", { token: stu })).json.items[1]?.id ||
        (await V("/competencies", { token: stu })).json.items[0].id;
    assert.equal(
      (
        await V("/evidence", {
          method: "POST",
          token: stu,
          body: {
            competency_id: cid,
            title: "Awaiting evidence",
            content: "body " + Math.random(),
            source_type: "DOCUMENT",
            source_ref: "w1",
          },
        })
      ).status,
      200,
    );
    const ass = (await S.login("assessor@demo.test")).json;
    const root = (await S.login("root@demo.test")).json;
    await S.call("/api/v1/integration/publishers/vbl/run", {
      method: "POST",
      token: root.vbl.token,
    });
    const page = await browser.newPage(),
      e = errs(page);
    await signIn(page, "assessor@demo.test");
    await page.waitForSelector("#workCard:not([hidden])");
    await page.waitForFunction(() => document.getElementById("workList").children.length >= 1);
    assert.deepEqual(e, []);
  },
);
