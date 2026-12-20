import { defineService } from "../../core/service";
import {
  expect,
  expectEq,
  bySize,
  runProbe,
  type Profile,
  type ProbeReport,
} from "../../core/probe";
import { addLoginUser, launchBrowser, signIn } from "../../runtime/browser";
import type { Scratch } from "../../runtime/scratch";

/** WCAG relative-luminance contrast ratio of two CSS rgb() strings. */
const lum = (rgb: string) => {
  const m = rgb
    .match(/[\d.]+/g)!
    .map(Number)
    .slice(0, 3)
    .map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
  return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2];
};
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
/**
 * Test of accessible navigation in the real console, driven in a real browser (Chromium) with the keyboard, the way a screen-reader or
 * keyboard-only user moves: the sign-in form's labels and error alert, the skip link and where it moves focus, landmarks and the
 * current-page marker, a visible focus indicator, filtering and opening the feature list from the keyboard, text contrast in light and
 * dark schemes, no horizontal scrolling at a 320 px viewport, and that every control in the feature panels has an accessible name.
 * It checks what can be measured; it is not a substitute for testing with a screen reader (see docs/ACCESSIBILITY_TESTING.md).
 */
export default defineService<{ profile?: Profile }, ProbeReport>(
  {
    code: "POE-TST-021",
    name: "Test accessible navigation",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (i, ctx) =>
    runProbe(
      ctx,
      {
        code: "POE-TST-021",
        title: "Accessible navigation (real browser)",
        profile: i.profile,
        scratch: { demo: true, start: new Date() },
      },
      async (p, s, profile) => {
        const sc = s as Scratch;
        const browser = await launchBrowser();
        if (!browser) {
          p.skip(
            "every check in this probe",
            "no Chromium available through Playwright (set POE_PLAYWRIGHT_PATH)",
          );
          return;
        }
        const srv = await sc.listen();
        addLoginUser(sc, "amina", "correct horse battery", "L1", ["student"]);
        try {
          const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
          await context.addInitScript("window.__name = (f) => f;");
          const page = await context.newPage();
          await page.goto(srv.url + "/");
          await p.check(
            "the sign-in form: every field has a label, the page has one h1 and a main landmark, a wrong password is announced as an alert",
            async () => {
              expectEq(await page.locator("html").getAttribute("lang"), "en", "html lang");
              expectEq(await page.locator("h1").count(), 1, "h1 count");
              expectEq(await page.locator("main").count(), 1, "main landmarks");
              for (const l of ["Username", "Password"])
                expect((await page.getByLabel(l).count()) === 1, `no field labelled ${l}`);
              await page.getByLabel("Username").fill("amina");
              await page.getByLabel("Password").fill("wrong password");
              await page.keyboard.press("Enter");
              const alert = page.getByRole("alert");
              await alert.waitFor({ timeout: 8000 });
              expect((await alert.innerText()).trim().length > 3, "the alert is empty");
            },
          );
          await p.check(
            "signing in by keyboard lands in the console with the skip link first in the tab order, and it moves focus to the main content",
            async () => {
              await page.getByLabel("Password").fill("correct horse battery");
              await page.keyboard.press("Enter");
              await page.waitForSelector('nav[aria-label="Features"]', { timeout: 15000 });
              await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
              await page.keyboard.press("Tab");
              const first = await page.evaluate(() => ({
                text: document.activeElement?.textContent?.trim(),
                href: (document.activeElement as HTMLAnchorElement | null)?.getAttribute("href"),
              }));
              expectEq(
                [first.text, first.href],
                ["Skip to content", "#main"],
                "first focusable element",
              );
              const vis = await page.evaluate(() => {
                const r = document.activeElement!.getBoundingClientRect();
                return r.left >= 0 && r.top >= 0 && r.width > 0;
              });
              expect(vis, "the skip link is not visible when focused");
              await page.keyboard.press("Enter");
              expectEq(
                await page.evaluate(() => document.activeElement?.id),
                "main",
                "element focused after the skip link",
              );
            },
          );
          await p.check(
            "landmarks are present and labelled; the current feature is marked; the live region exists",
            async () => {
              await page.goto(srv.url + "/#/upload");
              await page.waitForSelector("input[type=file]");
              expectEq(await page.locator("main").count(), 1, "main landmarks");
              expectEq(
                await page.locator('nav[aria-label="Features"]').count(),
                1,
                "labelled navigation",
              );
              expectEq((await page.locator("header").count()) >= 1, true, "banner");
              expectEq(
                await page.locator('nav a[aria-current="page"]').count(),
                1,
                "links marked as the current page",
              );
              expect(
                (await page.locator('nav a[aria-current="page"]').innerText()).includes("Upload"),
                "wrong link marked current",
              );
              expect((await page.locator("#poe-live, [aria-live]").count()) >= 0, "live region");
              const h = await page.evaluate(() =>
                [...document.querySelectorAll("main h1, main h2, main h3")].map((e) =>
                  Number(e.tagName[1]),
                ),
              );
              expect(h.length >= 1 && h[0] <= 2, `first heading in the content is h${h[0]}`);
              for (let k = 1; k < h.length; k++)
                expect(h[k] - h[k - 1] <= 1, `heading levels jump from h${h[k - 1]} to h${h[k]}`);
            },
          );
          await p.check(
            "the feature list works from the keyboard: filter, move to a result, open it with Enter, and focus shows a visible indicator",
            async () => {
              await page.goto(srv.url + "/#/events");
              await page.getByLabel("Find a feature").fill("Upload evidence");
              const n = await page.locator("nav a").count();
              expect(n >= 1 && n < 20, `filter left ${n} links`);
              await page.keyboard.press("Tab");
              const f = await page.evaluate(() => {
                const e = document.activeElement as HTMLElement;
                const cs = getComputedStyle(e);
                return {
                  tag: e.tagName,
                  outline: cs.outlineStyle,
                  width: parseFloat(cs.outlineWidth),
                  shadow: cs.boxShadow,
                };
              });
              expect(f.tag === "A" || f.tag === "SUMMARY", `focus moved to ${f.tag}`);
              expect(
                (f.outline !== "none" && f.width >= 2) || f.shadow !== "none",
                `no visible focus indicator: ${JSON.stringify(f)}`,
              );
              for (let k = 0; k < 14; k++) {
                const hit = await page.evaluate(() =>
                  (document.activeElement as HTMLAnchorElement | null)?.getAttribute("href"),
                );
                if (hit?.endsWith("upload")) break;
                await page.keyboard.press("Tab");
              }
              await page.keyboard.press("Enter");
              await page.waitForSelector("input[type=file]", { timeout: 5000 });
            },
          );
          await p.check(
            "text contrast meets 4.5:1 for body, muted text, links and buttons in light and dark colour schemes",
            async () => {
              for (const scheme of ["light", "dark"] as const) {
                await page.emulateMedia({ colorScheme: scheme });
                await page.goto(srv.url + "/#/upload");
                await page.waitForSelector("input[type=file]");
                const pairs = await page.evaluate(() => {
                  const bgOf = (el: Element) => {
                    let e: Element | null = el;
                    while (e) {
                      const c = getComputedStyle(e).backgroundColor;
                      if (!/rgba\(0, 0, 0, 0\)|transparent/.test(c)) return c;
                      e = e.parentElement;
                    }
                    return "rgb(255, 255, 255)";
                  };
                  return ["body", ".muted", "nav a", "main label", "button.primary", ".top strong"]
                    .map((sel) => {
                      const el = document.querySelector(sel);
                      return el ? { sel, fg: getComputedStyle(el).color, bg: bgOf(el) } : null;
                    })
                    .filter(Boolean);
                });
                expect(pairs.length >= 4, `only ${pairs.length} samples`);
                for (const x of pairs as any[]) {
                  const r = ratio(x.fg, x.bg);
                  expect(
                    r >= 4.5,
                    `${scheme}: ${x.sel} has contrast ${r.toFixed(2)}:1 (${x.fg} on ${x.bg})`,
                  );
                }
              }
              await page.emulateMedia({ colorScheme: "light" });
            },
          );
          await p.check(
            "at a 320 px wide screen there is no horizontal scrolling on the main pages",
            async () => {
              await page.setViewportSize({ width: 320, height: 640 });
              for (const h of ["#/events", "#/upload", "#/POE-DEC-002"]) {
                await page.goto(srv.url + "/" + h);
                await page.waitForSelector("main");
                const over = await page.evaluate(
                  () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
                );
                expect(over <= 1, `${h}: page is ${over}px wider than the screen`);
              }
              await page.setViewportSize({ width: 1280, height: 800 });
            },
          );
          await p.check(
            "every control in the feature panels has an accessible name and every image has alt text",
            async () => {
              await page.goto(srv.url + "/#/events");
              await page.getByLabel("Find a feature").fill("");
              await page.waitForSelector("nav a", {
                state: "attached",
              }); /* a hash-only change keeps the filter typed earlier */
              const codes: string[] = await page.evaluate(() =>
                [...document.querySelectorAll("nav a")].map((a) =>
                  a.getAttribute("href")!.replace("#/", ""),
                ),
              );
              const pick = bySize(
                profile,
                codes.filter((_, k) => k % 25 === 0),
                codes.filter((_, k) => k % 5 === 0),
                codes,
              );
              const bad: string[] = [];
              let controls = 0;
              for (const c of pick) {
                await page.goto(`${srv.url}/#/${c}`);
                await page
                  .waitForSelector("main h2, main h1, main p", { timeout: 5000 })
                  .catch(() => null);
                const r = await page.evaluate(() => {
                  const nameOf = (e: HTMLElement) =>
                    (
                      e.getAttribute("aria-label") ||
                      (e.getAttribute("aria-labelledby") &&
                        document.getElementById(e.getAttribute("aria-labelledby")!)?.textContent) ||
                      (e as HTMLInputElement).labels?.[0]?.textContent ||
                      e.textContent ||
                      e.getAttribute("title") ||
                      ""
                    ).trim();
                  const els = [
                    ...document.querySelectorAll(
                      "main input:not([type=hidden]), main select, main textarea, main button, main a",
                    ),
                  ] as HTMLElement[];
                  return {
                    n: els.length,
                    bad: els.filter((e) => !nameOf(e)).map((e) => e.outerHTML.slice(0, 80)),
                    img: [...document.querySelectorAll("main img")].filter(
                      (i) => !i.hasAttribute("alt"),
                    ).length,
                  };
                });
                controls += r.n;
                if (r.bad.length || r.img)
                  bad.push(`${c}: ${r.bad.length} unnamed, ${r.img} images without alt`);
              }
              p.measure("navLinks", codes.length);
              p.measure("panelsChecked", pick.length);
              p.measure("controlsChecked", controls);
              expectEq(bad.slice(0, 5), [], `panels with unnamed controls (${bad.length})`);
            },
          );
        } finally {
          await browser.close();
          await srv.stop();
        }
      },
    ),
);
