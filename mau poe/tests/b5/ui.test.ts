import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { createApp, type PoeApp } from "../../src/backend/runtime/app";
import { createHttpServer } from "../../src/backend/runtime/server";
import { seedDemo, seedDemoUsers, makePng } from "../../src/backend/runtime/demo-seed";
import { C } from "../../src/backend/runtime/collections";
import { hashPassword } from "../../src/backend/core/crypto";
const { chromium } = createRequire(import.meta.url)("playwright");

const PW = "correct-horse-battery";
let app: PoeApp;
let server: ReturnType<typeof createHttpServer>;
let base = "";
let browser: any;
const shots = join(process.cwd(), "tests", "b5", ".screens");

before(async () => {
  app = createApp({ secret: "u".repeat(40) });
  await seedDemo(app);
  seedDemoUsers(app, PW, hashPassword);
  server = createHttpServer(app, {
    staticDir: join(process.cwd(), "dist"),
    maxRequestsPerMinute: 100000,
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  browser = await chromium.launch();
  mkdirSync(shots, { recursive: true });
});
after(async () => {
  await browser?.close();
  await new Promise((ok) => server?.close(ok));
  app?.close();
});

async function signIn(page: any, user: string) {
  await page.goto(base);
  await page.getByLabel("Username").fill(user);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("navigation", { name: "Features" }).waitFor();
}

test("POE-UI-001: sign-in refuses a wrong password with a readable message and accepts the right one", async () => {
  const page = await browser.newPage();
  await page.goto(base);
  await page.getByLabel("Username").fill("demo-admin");
  await page.getByLabel("Password").fill("wrong-password-xx");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("alert").waitFor();
  assert.ok((await page.getByRole("alert").innerText()).length > 3);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("navigation", { name: "Features" }).waitFor();
  assert.match(await page.locator("header.top").innerText(), /demo-admin/);
  await page.close();
});

test("POE-UI-002: the navigation lists 100+ features, groups them, and search narrows them", async () => {
  const page = await browser.newPage();
  await signIn(page, "demo-admin");
  const links = await page.locator("nav a").count();
  assert.ok(links >= 100, `only ${links} links`);
  await page.getByLabel("Find a feature").fill("backup");
  const n = await page.locator("nav a").count();
  assert.ok(n >= 1 && n < 15, `search left ${n}`);
  await page.close();
});

test("POE-UI-003: a form validates before sending, focuses the first error, and then shows the real service result", async () => {
  const page = await browser.newPage();
  await signIn(page, "demo-admin");
  await page.goto(`${base}/#/POE-AUD-001`);
  await page.getByRole("heading", { name: "Hash some content" }).waitFor();
  await page.getByRole("textbox", { name: "Content", exact: true }).fill("");
  await page.getByRole("button", { name: "Run" }).click();
  await page.getByText("Content is required").waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("name")), "content");
  await page.getByRole("textbox", { name: "Content", exact: true }).fill("hello");
  await page.getByRole("button", { name: "Run" }).click();
  await page
    .getByText("2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824")
    .waitFor();
  await page.screenshot({ path: join(shots, "form-result.png") });
  await page.close();
});

test("POE-UI-004: read-only monitoring panels run on open and show a verdict", async () => {
  const page = await browser.newPage();
  await signIn(page, "demo-admin");
  await page.goto(`${base}/#/POE-OPS-016`);
  await page.locator("section.result .pill").waitFor();
  const v = await page.locator("section.result .pill").innerText();
  assert.match(v, /status:/);
  await page.close();
});

test("POE-UI-005: server-side roles still apply: a learner opening an admin panel gets a refusal, not data", async () => {
  const page = await browser.newPage();
  await signIn(page, "demo-learner");
  await page.goto(`${base}/#/POE-ADM-024`);
  await page.getByRole("heading", { name: /Export the audit log/ }).waitFor();
  await page.getByRole("button", { name: /Refresh|Run/ }).click();
  const box = page.locator(".error-box");
  await box.waitFor();
  assert.match(await box.innerText(), /403|FORBIDDEN|not permitted/i);
  await page.close();
});

test("POE-UI-006: uploading a real PNG goes through chunking, hashing, scanning and evidence rules, and the stored file verifies", async () => {
  const page = await browser.newPage();
  await signIn(page, "demo-learner");
  await page.goto(`${base}/#/upload`);
  await page.getByRole("heading", { name: "Upload evidence" }).waitFor();
  await page.setInputFiles("#up-f", {
    name: "second.png",
    mimeType: "image/png",
    buffer: Buffer.from(makePng(800, 600, 90)),
  });
  await page.getByLabel("Title").fill("Second photo at the bench");
  await page
    .getByLabel(/Description for screen readers/)
    .fill("Learner marks a line on a plank with a pencil");
  await page.getByRole("button", { name: "Upload" }).click();
  await Promise.race([
    page.locator("section.result .pill").waitFor({ timeout: 30000 }),
    page.locator("p.err").waitFor({ timeout: 30000 }),
  ]);
  const problem = await page.locator("p.err").allInnerTexts();
  assert.deepEqual(problem, [], `upload problem: ${problem.join(" | ")}`);
  assert.match(await page.locator("section.result .pill").innerText(), /ok: yes/);
  await page.screenshot({ path: join(shots, "upload-done.png") });
  const evs = app.rt.store.list(C.evidence).map((e: any) => e.doc);
  assert.equal(evs.filter((e: any) => e.title === "Second photo at the bench").length, 1);
  const ver: any = await app.rt.call(
    "POE-STO-012",
    { portfolioId: "P1" },
    { id: "sys", roles: ["system_admin"] },
  );
  assert.equal(ver.problems.length, 0, JSON.stringify(ver));
  await page.close();
});

test("POE-UI-007: every form control has an accessible name and the page is operable by keyboard", async () => {
  const page = await browser.newPage();
  await signIn(page, "demo-admin");
  for (const code of ["POE-SEC-007", "POE-AUD-008", "POE-STO-005", "POE-INT-014"]) {
    await page.goto(`${base}/#/${code}`);
    await page.locator("article.panel").waitFor();
    const unnamed = await page.evaluate(
      () =>
        [...document.querySelectorAll("main input, main select, main textarea")].filter((el) => {
          const e = el as HTMLInputElement;
          return !(e.labels && e.labels.length) && !e.getAttribute("aria-label");
        }).length,
    );
    assert.equal(unnamed, 0, `${code} has ${unnamed} unlabeled controls`);
  }
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.className), "skip");
  await page.close();
});

test("POE-UI-008: the layout works at phone width without horizontal scrolling", async () => {
  const page = await browser.newPage({ viewport: { width: 375, height: 800 } });
  await signIn(page, "demo-admin");
  await page.goto(`${base}/#/POE-STO-006`);
  await page.locator("article.panel").waitFor();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  assert.ok(overflow <= 1, `page scrolls horizontally by ${overflow}px`);
  await page.close();
});
