// INT-204 (PRD-UXA-01) accessibility audit and INT-205 (PRD-PRF-04) weight and speed budget, measured in a REAL Chromium.
// Also covers: INT-155 and INT-157 (the home v2 and help pages are the pages audited).
// The audit is automated (structure, names, labels, contrast in light AND dark, focus visibility, keyboard order, touch targets).
// It does not replace a screen-reader pass with a person; that remains in the register as not executed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { startStack, PW, ROOT } from "../helpers/stack.mjs";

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
  B = JSON.parse(readFileSync(join(ROOT, "tools/quality/budgets.json"), "utf8"));
let S, browser;
before(async () => {
  if (!pw) return;
  S = await startStack({ env: { MAU_NOTICE_TEXT: "We keep your learning records." } });
  browser = await pw.chromium.launch();
});
after(async () => {
  await browser?.close();
  await S?.stop();
});

// ---- runs inside the page ---------------------------------------------------------------------------------------------------------------------
function audit() {
  const out = [],
    vis = (e) => {
      const r = e.getBoundingClientRect(),
        s = getComputedStyle(e);
      return (
        r.width > 0 &&
        r.height > 0 &&
        s.visibility !== "hidden" &&
        s.display !== "none" &&
        !e.closest("[hidden]")
      );
    };
  const lum = ([r, g, b]) => {
    const f = (c) => {
      c /= 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const parse = (c) => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return [0, 0, 0, 1];
    const p = m[1]
      .split(/[ ,/]+/)
      .filter(Boolean)
      .map(Number);
    return [p[0], p[1], p[2], p[3] === undefined ? 1 : p[3]];
  };
  const over = (top, bot) => {
    const a = top[3];
    return [
      top[0] * a + bot[0] * (1 - a),
      top[1] * a + bot[1] * (1 - a),
      top[2] * a + bot[2] * (1 - a),
      1,
    ];
  };
  const bg = (e) => {
    const chain = [];
    for (let n = e; n; n = n.parentElement) chain.push(parse(getComputedStyle(n).backgroundColor));
    let c = [255, 255, 255, 1];
    for (const x of chain.reverse()) c = over(x, c);
    return c;
  };
  if (!document.documentElement.lang) out.push("html has no lang");
  if (!document.title.trim()) out.push("no <title>");
  const h1 = [...document.querySelectorAll("h1")].filter(vis);
  if (h1.length !== 1) out.push(`expected exactly one visible h1, found ${h1.length}`);
  let prev = 0;
  for (const h of [...document.querySelectorAll("h1,h2,h3,h4")].filter(vis)) {
    const l = +h.tagName[1];
    if (prev && l > prev + 1)
      out.push(
        `heading level jumps from h${prev} to h${l} at "${h.textContent.trim().slice(0, 30)}"`,
      );
    prev = l;
  }
  if (document.querySelectorAll("main").length !== 1) out.push("expected exactly one <main>");
  const ids = [...document.querySelectorAll("[id]")].map((e) => e.id),
    dup = ids.filter((x, i) => ids.indexOf(x) !== i);
  if (dup.length) out.push(`duplicate ids: ${[...new Set(dup)].join(",")}`);
  for (const e of document.querySelectorAll("input,select,textarea")) {
    if (!vis(e) || e.type === "hidden") continue;
    const lab = (e.id && document.querySelector(`label[for="${e.id}"]`)) || e.closest("label");
    if (!lab && !e.getAttribute("aria-label") && !e.getAttribute("aria-labelledby"))
      out.push(`control #${e.id || e.name} has no label`);
  }
  for (const e of document.querySelectorAll("button,a[href],[role=button]")) {
    if (!vis(e)) continue;
    const name = (e.getAttribute("aria-label") || e.textContent || "").trim();
    if (!name) out.push(`${e.tagName.toLowerCase()}#${e.id} has no accessible name`);
  }
  for (const e of document.querySelectorAll("img"))
    if (!e.hasAttribute("alt")) out.push("img without alt");
  for (const e of document.querySelectorAll("[tabindex]"))
    if (+e.getAttribute("tabindex") > 0) out.push("positive tabindex");
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT),
    seen = new Set();
  let n;
  while ((n = w.nextNode())) {
    const t = n.textContent.trim(),
      e = n.parentElement;
    if (
      !t ||
      !e ||
      seen.has(e) ||
      !vis(e) ||
      e.closest("script,style,option") ||
      e.closest("[aria-disabled=true],:disabled")
    )
      continue;
    seen.add(e);
    const s = getComputedStyle(e),
      fg = parse(s.color),
      b = bg(e),
      f = over(fg, b),
      L1 = lum(f),
      L2 = lum(b),
      ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05),
      px = parseFloat(s.fontSize),
      large = px >= 24 || (px >= 18.66 && +s.fontWeight >= 700);
    if (ratio < (large ? 3 : 4.5))
      out.push(
        `low contrast ${ratio.toFixed(2)} (<${large ? 3 : 4.5}) on "${t.slice(0, 28)}" in <${e.tagName.toLowerCase()}${e.className ? "." + e.className : ""}>`,
      );
  }
  return out;
}
async function focusIssues(page) {
  // every focusable control must show a visible focus indicator
  const bad = [];
  await page.keyboard.press("Tab");
  const seen = new Set();
  for (let i = 0; i < 40; i++) {
    const r = await page.evaluate(() => {
      const e = document.activeElement;
      if (!e || e === document.body) return null;
      const s = getComputedStyle(e);
      return {
        id: `${e.id || e.tagName}:${(e.textContent || "").trim().slice(0, 12)}:${e.getAttribute("href") || ""}`,
        outline: s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2,
        shadow: s.boxShadow !== "none",
      };
    });
    if (!r || seen.has(r.id)) break;
    seen.add(r.id);
    if (!r.outline && !r.shadow) bad.push(r.id);
    await page.keyboard.press("Tab");
  }
  return { bad, count: seen.size };
}
const pages = [
  ["sign-in", "/"],
  ["help", "/platform/help.html"],
];
for (const scheme of ["light", "dark"])
  for (const [name, path] of pages)
    test(
      `INT-204: ${name} page passes the automated accessibility checks (${scheme} mode)`,
      { skip },
      async () => {
        const ctx = await browser.newContext({ colorScheme: scheme }),
          page = await ctx.newPage();
        await page.goto(S.base + path);
        await page.waitForSelector("main");
        const problems = await page.evaluate(audit);
        assert.deepEqual(problems, []);
        const f = await focusIssues(page);
        assert.deepEqual(f.bad, [], "every focusable control has a visible focus ring");
        assert.ok(f.count >= 3);
      },
    );
for (const scheme of ["light", "dark"])
  test(
    `INT-204: the signed-in home and the admin console pass (${scheme} mode)`,
    { skip },
    async () => {
      const ctx = await browser.newContext({ colorScheme: scheme }),
        page = await ctx.newPage();
      await page.goto(S.base + "/");
      await page.check("#noticeAck");
      await page.fill("#email", "root@demo.test");
      await page.fill("#password", PW);
      await page.click("#submit");
      await page.waitForSelector("#home:not([hidden])");
      await page.waitForSelector("#stats .stat");
      await page.waitForSelector("#timeline li");
      assert.deepEqual(await page.evaluate(audit), [], "home");
      const f = await focusIssues(page);
      assert.deepEqual(f.bad, []);
      await page.goto(S.base + "/platform/admin.html");
      await page.waitForSelector("#health li");
      assert.deepEqual(await page.evaluate(audit), [], "admin");
    },
  );
test(
  "INT-204: keyboard only: skip link first, then language, sign-in fields in reading order, Enter submits",
  { skip },
  async () => {
    const page = await (await browser.newContext()).newPage();
    await page.goto(S.base + "/");
    const order = [];
    for (let i = 0; i < 22; i++) {
      await page.keyboard.press("Tab");
      order.push(
        await page.evaluate(
          () =>
            document.activeElement.id ||
            document.activeElement.className ||
            document.activeElement.tagName,
        ),
      );
    }
    assert.equal(order[0], "skip");
    assert.ok(
      order.indexOf("email") < order.indexOf("password") &&
        order.indexOf("password") < order.indexOf("submit"),
      order.join(),
    );
    assert.ok(order.includes("lang"));
    await page.focus("#email");
    await page.keyboard.type("student@demo.test");
    await page.keyboard.press("Tab");
    await page.keyboard.type(PW);
    await page.check("#noticeAck");
    await page.focus("#password");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#home:not([hidden])");
  },
);
test(
  "INT-204: touch targets are at least 44px on a 360px phone for the home, help and admin pages; nothing scrolls sideways",
  { skip },
  async () => {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true }),
      page = await ctx.newPage();
    for (const path of ["/", "/platform/help.html"]) {
      await page.goto(S.base + path);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
        `${path} scrolls sideways`,
      );
      const small = await page.evaluate(() =>
        [...document.querySelectorAll("button,input:not([type=checkbox]),select")]
          .filter((e) => e.offsetParent && e.getBoundingClientRect().height < 44)
          .map((e) => e.id || e.tagName),
      );
      assert.deepEqual(small, [], `${path} small targets`);
    }
    await page.goto(S.base + "/");
    await page.check("#noticeAck");
    await page.fill("#email", "root@demo.test");
    await page.fill("#password", PW);
    await page.click("#submit");
    await page.waitForSelector("#stats .stat");
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
      "signed-in home scrolls sideways",
    );
    const small = await page.evaluate(() =>
      [...document.querySelectorAll("#home button,#home select,#home input")]
        .filter((e) => e.offsetParent && e.getBoundingClientRect().height < 44)
        .map((e) => e.id),
    );
    assert.deepEqual(small, []);
    await page.goto(S.base + "/platform/admin.html");
    await page.waitForSelector("#health li");
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
      "admin scrolls sideways",
    );
    await page.goto(S.base + "/app");
    await page.waitForSelector(".mau-fab");
    await page.click(".mau-fab");
    const r = await page.evaluate(() => {
      const m = document.querySelector(".mau-fab-menu").getBoundingClientRect();
      return { l: m.left, r: m.right, w: innerWidth };
    });
    assert.ok(r.l >= 0 && r.r <= r.w, `shell menu fits the screen: ${JSON.stringify(r)}`);
  },
);
test(
  "INT-205: the home page stays inside its weight, request and time budget on a throttled phone",
  { skip },
  async () => {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 740 } }),
      page = await ctx.newPage(),
      cdp = await ctx.newCDPSession(page),
      T = B.throttle;
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: T.cpu_slowdown });
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: T.rtt_ms,
      downloadThroughput: (T.down_kbps * 1024) / 8,
      uploadThroughput: (T.up_kbps * 1024) / 8,
    });
    let bytes = 0,
      reqs = 0;
    page.on("response", async (r) => {
      if (!r.url().startsWith(S.base)) return;
      reqs++;
      try {
        bytes += (await r.body()).length;
      } catch {
        /* redirect */
      }
    });
    const t0 = Date.now();
    await page.goto(S.base + "/", { waitUntil: "load" });
    await page.waitForSelector("#email", { state: "visible" });
    await page.waitForFunction(() => document.getElementById("h-signin").textContent.length > 0);
    const ms = Date.now() - t0;
    console.log(
      `# home sign-in: ${reqs} requests, ${bytes} bytes, interactive in ${ms} ms (CPU x${T.cpu_slowdown}, ${T.down_kbps} kbps, ${T.rtt_ms} ms RTT)`,
    );
    assert.ok(reqs <= B.home_signin.max_requests, `${reqs} requests`);
    assert.ok(bytes <= B.home_signin.max_bytes, `${bytes} bytes`);
    assert.ok(ms <= B.home_signin.max_interactive_ms_throttled, `${ms} ms`);
    const shell = ["shell.js", "shell.css"].reduce(
      (a, f) => a + statSync(join(ROOT, "integration/gateway/public", f)).size,
      0,
    );
    console.log(`# shell: ${shell} bytes`);
    assert.ok(shell <= B.shell.max_bytes, `shell ${shell} bytes`);
  },
);
