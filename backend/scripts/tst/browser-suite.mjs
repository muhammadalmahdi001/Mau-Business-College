#!/usr/bin/env node
// A46 TST023/024/025/026 — browser suite (Playwright). Usage: FRONTEND_URL=http://localhost:5173 node scripts/tst/browser-suite.mjs a11y|mobile|cross|lowbw
// Needs: npm i -D playwright && npx playwright install chromium firefox webkit. Prints JSON with problems; POST a summary to the pack's runs endpoint to record it.
import { chromium, firefox, webkit } from "playwright";
const URL_ = (process.env.FRONTEND_URL || "").replace(/\/+$/, "");
if (!URL_) {
  console.error("Set FRONTEND_URL.");
  process.exit(2);
}
const mode = process.argv[2] || "a11y";
const pages = ["/", "/login", "/student", "/trainer", "/admin"];
const out = { mode, problems: [], pages: [] };
const vp = {
  "phone-small": [360, 640],
  phone: [390, 844],
  tablet: [768, 1024],
  laptop: [1366, 768],
};
const lum = (c) => {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
async function a11yChecks(page, path) {
  const r = await page.evaluate(() => {
    const p = [];
    document.querySelectorAll("img:not([alt])").forEach(() => p.push("img without alt"));
    document.querySelectorAll("button, a[href]").forEach((el) => {
      if (!el.textContent.trim() && !el.getAttribute("aria-label") && !el.getAttribute("title"))
        p.push(`${el.tagName.toLowerCase()} without accessible name`);
    });
    document
      .querySelectorAll("input:not([type=hidden]):not([type=submit]):not([type=button])")
      .forEach((el) => {
        const id = el.id;
        if (
          !el.getAttribute("aria-label") &&
          !el.getAttribute("aria-labelledby") &&
          !(id && document.querySelector(`label[for="${id}"]`)) &&
          !el.closest("label")
        )
          p.push("input without label");
      });
    if (!document.documentElement.lang) p.push("html has no lang");
    if (!document.querySelector("main, [role=main]")) p.push("no main landmark");
    const h = [...document.querySelectorAll("h1,h2,h3,h4")].map((x) => +x.tagName[1]);
    if (h.filter((x) => x === 1).length !== 1)
      p.push(`expected one h1, found ${h.filter((x) => x === 1).length}`);
    for (let i = 1; i < h.length; i++)
      if (h[i] > h[i - 1] + 1) {
        p.push("heading levels skip");
        break;
      }
    return p;
  });
  const tabbed = [];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    tabbed.push(
      await page.evaluate(() => {
        const a = document.activeElement;
        if (!a || a === document.body) return "body";
        const s = getComputedStyle(a);
        return s.outlineStyle !== "none" || s.boxShadow !== "none" ? "ok" : "no-focus-style";
      }),
    );
  }
  if (tabbed.includes("no-focus-style"))
    r.push("an element receives keyboard focus with no visible focus style");
  return r.map((x) => `${path}: ${x}`);
}
async function run() {
  for (const [name, type] of mode === "cross"
    ? [
        ["chromium", chromium],
        ["firefox", firefox],
        ["webkit", webkit],
      ]
    : [["chromium", chromium]]) {
    const b = await type.launch();
    try {
      for (const path of pages) {
        if (mode === "mobile")
          for (const [n, [w, h]] of Object.entries(vp)) {
            const c = await b.newContext({ viewport: { width: w, height: h } });
            const pg = await c.newPage();
            await pg.goto(URL_ + path, { waitUntil: "networkidle" }).catch(() => {});
            const over = await pg.evaluate(
              () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
            );
            const small = await pg.evaluate(
              () =>
                [...document.querySelectorAll("button, a[href], input, select")].filter((e) => {
                  const r = e.getBoundingClientRect();
                  return r.width > 0 && (r.width < 24 || r.height < 24);
                }).length,
            );
            out.pages.push({
              browser: name,
              page: path,
              viewport: n,
              overflow: over,
              smallTargets: small,
            });
            if (over) out.problems.push(`${path} @${n}: horizontal scroll`);
            if (small > 3 && w < 500)
              out.problems.push(`${path} @${n}: ${small} touch targets under 24px`);
            await c.close();
          }
        else if (mode === "lowbw") {
          const c = await b.newContext();
          const pg = await c.newPage();
          const cdp = await c.newCDPSession(pg);
          await cdp.send("Network.enable");
          await cdp.send("Network.emulateNetworkConditions", {
            offline: false,
            latency: 400,
            downloadThroughput: (400 * 1024) / 8,
            uploadThroughput: (400 * 1024) / 8,
          });
          const t0 = Date.now();
          let bytes = 0;
          pg.on("response", async (r) => {
            try {
              bytes += (await r.body()).length;
            } catch {}
          });
          await pg.goto(URL_ + path, { waitUntil: "load", timeout: 60000 }).catch(() => {});
          const sec = (Date.now() - t0) / 1000;
          out.pages.push({ page: path, seconds: sec, kb: Math.round(bytes / 1024) });
          if (sec > 12) out.problems.push(`${path}: ${sec.toFixed(1)} s on a slow 3G profile`);
          await c.close();
        } else {
          const c = await b.newContext();
          const pg = await c.newPage();
          const errs = [];
          pg.on("pageerror", (e) => errs.push(e.message));
          const resp = await pg.goto(URL_ + path, { waitUntil: "networkidle" }).catch(() => null);
          out.pages.push({
            browser: name,
            page: path,
            status: resp?.status() ?? 0,
            errors: errs.length,
          });
          if (!resp || resp.status() >= 400)
            out.problems.push(`${name} ${path}: status ${resp?.status() ?? "none"}`);
          for (const e of errs) out.problems.push(`${name} ${path}: ${e}`);
          if (mode === "a11y" && name === "chromium")
            out.problems.push(...(await a11yChecks(pg, path)));
          await c.close();
        }
      }
    } finally {
      await b.close();
    }
  }
  console.log(JSON.stringify({ ...out, tests: out.pages.length, failed: out.problems.length }));
  process.exit(out.problems.length ? 1 : 0);
}
run();
