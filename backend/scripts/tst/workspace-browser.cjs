const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({
    serviceWorkers: "block",
    viewport: { width: 1280, height: 900 },
  });
  const mk = (role) =>
    "x." +
    Buffer.from(
      JSON.stringify({ role, id: "u1", exp: Math.floor(Date.now() / 1000) + 3600 }),
    ).toString("base64") +
    ".y";
  await ctx.addInitScript((t) => localStorage.setItem("kvbdtc_token", t), mk("SUPER_ADMIN"));
  const page = await ctx.newPage();
  const calls = [];
  const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url());
    const m = route.request().method();
    calls.push(m + " " + u.pathname + u.search);
    const j = (o, s = 200) =>
      route.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(o) });
    if (u.pathname.includes("/settings/public")) return j({});
    if (u.pathname === "/api/registry-onb39/student-onboarding" && m === "GET")
      return j({
        items: [
          {
            id: "i1",
            key: "profile",
            title: "Complete your profile",
            done: false,
            dueAt: "2026-11-20T10:00:00.000Z",
          },
          { id: "i2", key: "tour", title: "Take the tour", done: true },
        ],
      });
    if (u.pathname.endsWith("/tick")) return j({ ok: true, message: "Step saved" });
    return j({});
  });
  const out = {};
  await page.goto("http://localhost:4173/admin/workspace", { waitUntil: "networkidle" });
  out.hubTitle = await page.locator("h1").first().textContent();
  out.hubCards = await page.locator("ul li a[href*='/admin/workspace/']").count();
  await page.goto("http://localhost:4173/admin/workspace/onb/ONB001", { waitUntil: "networkidle" });
  out.sectionTitle = await page.locator("article h2").first().textContent();
  out.rows = await page.locator("table tbody tr").count();
  out.cell = await page.locator("table tbody tr").first().textContent();
  await page.getByRole("button", { name: "Open" }).first().click();
  out.record = await page.getByRole("region", { name: "Selected record" }).count();
  await page.locator("details summary", { hasText: "tick" }).first().click();
  await page.locator("details[open]").getByLabel("Key").fill("profile");
  await page.locator("details[open] button", { hasText: "Submit" }).click();
  await page.waitForTimeout(600);
  out.note = await page
    .locator("[role=status]")
    .first()
    .textContent()
    .catch(() => null);
  out.calls = calls.filter((c) => c.includes("onb39"));
  out.errs = errs;
  await page.setViewportSize({ width: 390, height: 800 });
  await page.screenshot({ path: "/home/claude/out/ws-mobile.png" });
  out.noHScroll = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth + 1,
  );
  console.log(JSON.stringify(out, null, 1));
  await b.close();
})().catch((e) => {
  console.error("FAIL", e.message);
  process.exit(1);
});
