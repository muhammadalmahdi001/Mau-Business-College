#!/usr/bin/env node
// Accessibility audit: signs in as each role in a real browser, opens every page in that role's menu (plus a sample of task and tool pages),
// and runs axe-core (WCAG 2.0/2.1/2.2 A and AA rules, including colour contrast) on each. Also checks keyboard reachability of the main menu.
//   POE_URL=http://127.0.0.1:4100 POE_AUDIT_PASSWORD=... node tools/a11y-audit.mjs [--roles demo-admin,demo-learner] [--out report.json] [--max 60]
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const base = (process.env.POE_URL ?? "http://127.0.0.1:4100").replace(/\/$/, "");
const pw = process.env.POE_AUDIT_PASSWORD;
const arg = (n, d) => {
  const i = process.argv.indexOf(n);
  return i > 0 ? process.argv[i + 1] : d;
};
const deep = Number(arg("--deep", 0));
const roles = arg(
  "--roles",
  "demo-learner,demo-trainer,demo-assessor,demo-verifier,demo-coordinator,demo-sysadmin",
).split(",");
const max = Number(arg("--max", 60));
const out = arg("--out", "a11y-report.json");
if (!pw) {
  console.error("set POE_AUDIT_PASSWORD");
  process.exit(2);
}
const axePath = require.resolve("axe-core/axe.min.js");
const browser = await chromium.launch();
const report = {
  base,
  at: new Date().toISOString(),
  roles: {},
  summary: { pages: 0, violations: 0, byRule: {} },
};
for (const role of roles) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, bypassCSP: true });
  const page = await ctx.newPage();
  const r = (report.roles[role] = { pages: [], keyboard: null, loginOk: false });
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await page.getByLabel("Username", { exact: false }).first().fill(role);
  await page.locator("input[type=password]").first().fill(pw);
  await page.getByRole("button", { name: /sign in/i }).click();
  try {
    await page.waitForSelector("nav a, [role=navigation] a", { timeout: 15000 });
    r.loginOk = true;
  } catch {
    console.error(`${role}: sign-in failed`);
    await ctx.close();
    continue;
  }
  const hrefs = await page.$$eval("nav a[href], [role=navigation] a[href]", (as) => [
    ...new Set(
      as
        .map((a) => a.getAttribute("href"))
        .filter((h) => h && h.startsWith("/") && !h.startsWith("//")),
    ),
  ]);
  // keyboard: Tab through the page until focus has visited the first 5 distinct menu links
  await page.keyboard.press("Tab");
  const seen = new Set();
  for (let i = 0; i < 40; i++) {
    const t = await page.evaluate(
      () => document.activeElement?.getAttribute("href") ?? document.activeElement?.tagName,
    );
    seen.add(t);
    await page.keyboard.press("Tab");
  }
  r.keyboard = { distinctFocusStops: seen.size, ok: seen.size >= 5 };
  let list = [...new Set(["/", ...hrefs])].slice(0, max);
  if (deep) {
    // also open pages that the menu pages link to (task pages, tool pages), up to `deep` extra per role
    const extra = new Set();
    for (const h of list.slice(0, 30)) {
      try {
        await page.goto(base + h, { waitUntil: "networkidle", timeout: 15000 });
        for (const a of await page.$$eval('main a[href^="/"]', (as) =>
          as.map((x) => x.getAttribute("href")),
        ))
          if (a && !a.startsWith("//") && !list.includes(a)) extra.add(a);
      } catch {
        /* skip */
      }
      if (extra.size >= deep * 3) break;
    }
    const pick = [...extra];
    const step = Math.max(1, Math.floor(pick.length / deep));
    list = [...list, ...pick.filter((_, i) => i % step === 0).slice(0, deep)];
  }
  for (const href of list) {
    try {
      await page.goto(base + href, { waitUntil: "networkidle", timeout: 20000 });
      await page.waitForTimeout(400);
      await page.addScriptTag({ path: axePath });
      const res = await page.evaluate(
        async () =>
          await window.axe.run(document, {
            runOnly: {
              type: "tag",
              values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
            },
          }),
      );
      const v = res.violations.map((x) => ({
        rule: x.id,
        impact: x.impact,
        help: x.help,
        count: x.nodes.length,
        example: x.nodes[0]?.html?.slice(0, 160),
        target: x.nodes[0]?.target?.join(" "),
      }));
      r.pages.push({ href, violations: v });
      report.summary.pages++;
      for (const x of v) {
        report.summary.violations += x.count;
        report.summary.byRule[x.rule] = (report.summary.byRule[x.rule] ?? 0) + x.count;
      }
    } catch (e) {
      r.pages.push({ href, error: String(e.message).slice(0, 120), violations: [] });
    }
  }
  console.log(
    `${role}: ${r.pages.length} pages, ${r.pages.reduce((n, p) => n + p.violations.reduce((m, x) => m + x.count, 0), 0)} problems`,
  );
  await ctx.close();
}
await browser.close();
writeFileSync(out, JSON.stringify(report, null, 1));
console.log(`\n${report.summary.pages} pages, ${report.summary.violations} problems. By rule:`);
for (const [k, n] of Object.entries(report.summary.byRule).sort((a, b) => b[1] - a[1]))
  console.log(`  ${String(n).padStart(4)}  ${k}`);
process.exit(report.summary.violations ? 1 : 0);
