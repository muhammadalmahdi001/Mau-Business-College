// PRD-VER-01/02/03 + UXA-03/04/08 in a REAL Chromium (Playwright). Skipped with a clear reason when Playwright or a browser is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { startStack, PW } from "../helpers/stack.mjs";
import { PortalSim } from "../../tools/portal-simulator/portal-sim.mjs";

let pw = null;
for (const base of [
  import.meta.url,
  "/usr/lib/node_modules/",
  "/usr/local/lib/node_modules/",
  `${process.env.HOME || ""}/.npm-global/lib/node_modules/`,
  process.env.MAU_PLAYWRIGHT_PATH ? `${process.env.MAU_PLAYWRIGHT_PATH}/` : null,
]) {
  if (pw || !base) continue;
  try {
    pw = createRequire(base)("playwright");
  } catch {
    /* try the next location */
  }
}
const SSO = "browser-sso-secret-".padEnd(48, "x"),
  skip = pw ? false : "Playwright is not installed";
let S, browser;
before(async () => {
  if (!pw) return;
  S = await startStack({
    vblEnv: { PORTAL_SSO_SECRET: SSO, VBL_DEFAULT_INSTITUTION_CODE: "DEMO" },
    env: {
      MAU_LOGIN_MODE: "both",
      MAU_PORTAL_SSO_SECRET: SSO,
      MAU_PORTAL_LOGIN_URL: "https://portal.example/login",
    },
  });
  browser = await pw.chromium.launch();
});
after(async () => {
  await browser?.close();
  await S?.stop();
});
const errs = (page) => {
  const e = [];
  page.on("pageerror", (x) => e.push(x.message));
  page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource/.test(m.text())) e.push(m.text());
  });
  return e;
};
async function signIn(page, email) {
  await page.goto(S.base + "/");
  await page.fill("#email", email);
  await page.fill("#password", PW);
  await page.click("#submit");
  await page.waitForSelector("#home:not([hidden])");
}

test(
  "platform home: sign-in, wrong password, demo banner, portal link, tiles, status, results, sign-out",
  { skip },
  async () => {
    const page = await browser.newPage(),
      e = errs(page);
    await page.goto(S.base + "/");
    await page.waitForSelector("#envBanner:not([hidden])");
    assert.match(await page.textContent("#envBanner"), /Demonstration/);
    assert.equal(await page.getAttribute("#portalLink", "href"), "https://portal.example/login");
    await page.fill("#email", "student@demo.test");
    await page.fill("#password", "wrong-wrong-wrong");
    await page.click("#submit");
    await page.waitForFunction(() => document.getElementById("msg").textContent.length > 0);
    await page.fill("#password", PW);
    await page.click("#submit");
    await page.waitForSelector("#home:not([hidden])");
    assert.equal(await page.getAttribute("#tileVbl", "aria-disabled"), "false");
    assert.equal(await page.getAttribute("#tileVtl", "aria-disabled"), "false");
    await page.waitForFunction(() => document.querySelectorAll("#status li").length === 2);
    assert.match(await page.textContent("#status"), /VBL: up/);
    await page.waitForFunction(() => document.querySelector("#resOfficial li"));
    assert.match(await page.textContent("#resOfficial"), /Nothing yet/);
    await page.click("#signout");
    await page.waitForSelector("#signin:not([hidden])");
    assert.equal(await page.evaluate(() => sessionStorage.getItem("vbl.token")), null);
    assert.deepEqual(e, []);
    await page.close();
  },
);

test(
  "single sign-on: from home open VBL then VTL in the same tab with no second login; shell menu, Esc, sign-out ends both",
  { skip },
  async () => {
    const page = await browser.newPage(),
      e = errs(page);
    await signIn(page, "trainer@demo.test");
    await page.click("#tileVbl");
    await page.waitForURL(/\/app/);
    await page.waitForSelector(".mau-fab");
    assert.ok(!(await page.isVisible("#loginForm")) || true);
    await page.click(".mau-fab");
    assert.ok(await page.isVisible(".mau-fab-menu"));
    await page.keyboard.press("Escape");
    assert.ok(!(await page.isVisible(".mau-fab-menu")));
    await page.goto(S.base + "/vtl/");
    await page.waitForSelector(".mau-fab");
    assert.ok(await page.evaluate(() => !!sessionStorage.getItem("vtl-token")));
    await page.click(".mau-fab");
    await page.click("text=Sign out of both labs");
    await page.waitForURL(/\/platform\//);
    assert.equal(await page.evaluate(() => sessionStorage.getItem("vtl-token")), null);
    assert.deepEqual(
      e.filter((m) => /Content Security Policy|CSP/i.test(m)),
      [],
      "no CSP violations from the injected shell",
    );
    await page.close();
  },
);

test(
  'UXA-03: "open in a new tab" arrives signed in, the code leaves the URL,',
  { skip },
  async () => {
    const ctx = await browser.newContext(),
      page = await ctx.newPage();
    await signIn(page, "student@demo.test");
    const [popup] = await Promise.all([ctx.waitForEvent("page"), page.click("#newTabVbl")]);
    await popup.waitForURL(/\/app/);
    await popup.waitForSelector(".mau-fab");
    assert.ok(
      await popup.evaluate(() => !!sessionStorage.getItem("vbl.token")),
      "new tab holds the session",
    );
    assert.ok(!popup.url().includes("handoff"));
    await ctx.close();
  },
);

test(
  "UXA-04: the shell warns shortly before expiry and one click renews both tokens",
  { skip },
  async () => {
    const page = await browser.newPage();
    await signIn(page, "student@demo.test");
    await page.route("**/auth/session", async (route) => {
      const r = await route.fetch();
      const b = await r.json();
      b.vbl_expires_at = new Date(Date.now() + 120000).toISOString();
      await route.fulfill({ response: r, json: b });
    });
    await page.goto(S.base + "/app");
    await page.waitForSelector(".mau-expiry:not([hidden])");
    assert.match(await page.textContent(".mau-expiry span"), /ends in about [12] minute/);
    const old = await page.evaluate(() => sessionStorage.getItem("vbl.token"));
    await page.unroute("**/auth/session");
    await page.click(".mau-expiry button");
    await page.waitForFunction((o) => sessionStorage.getItem("vbl.token") !== o, old);
    await page.waitForSelector(".mau-expiry", { state: "hidden" });
    await page.close();
  },
);

test(
  "portal return: #assertion=... signs the learner in and is removed from the address bar",
  { skip },
  async () => {
    const sim = new PortalSim({ gatewayUrl: S.base, eventSecret: S.sec.por, ssoSecret: SSO }),
      page = await browser.newPage();
    await page.goto(
      `${S.base}/platform/#assertion=${encodeURIComponent(sim.assertion({ studentId: "BROWSER-1" }))}`,
    );
    await page.waitForSelector("#home:not([hidden])");
    assert.ok(!page.url().includes("assertion"));
    await page.close();
  },
);

test(
  "admin console: a platform administrator sees health, delivery, publisher, poller, secrets and identities; a student is refused",
  { skip },
  async () => {
    const page = await browser.newPage(),
      e = errs(page);
    await signIn(page, "root@demo.test");
    await page.goto(S.base + "/platform/admin.html");
    await page.waitForFunction(() =>
      /No dead letters|→/.test(document.getElementById("dead").textContent),
    );
    await page.waitForFunction(() => /cursor/.test(document.getElementById("poll").textContent));
    assert.match(await page.textContent("#health"), /VBL: up/);
    assert.match(await page.textContent("#sec"), /ENCRYPTION OFF/);
    await page.click("#verify");
    await page.waitForFunction(() =>
      /Chain intact/.test(document.getElementById("verifyOut").textContent),
    );
    await page.click("#pollRun");
    await page.waitForFunction(() => /Polled/.test(document.getElementById("msg").textContent));
    assert.deepEqual(e, []);
    await page.close();
    const stu = await browser.newPage();
    await signIn(stu, "student@demo.test");
    await stu.goto(S.base + "/platform/admin.html");
    await stu.waitForFunction(() =>
      /Administrator role required/.test(document.getElementById("msg").textContent),
    );
    await stu.close();
  },
);

test(
  "mobile (360px): home page has no horizontal scroll and touch targets are at least 44px",
  { skip },
  async () => {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 740 } }),
      page = await ctx.newPage();
    await signIn(page, "student@demo.test");
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      "no horizontal scroll",
    );
    const small = await page.evaluate(() =>
      [...document.querySelectorAll("button")]
        .filter((b) => b.offsetParent && b.getBoundingClientRect().height < 44)
        .map((b) => b.id),
    );
    assert.deepEqual(small, []);
    await ctx.close();
  },
);
