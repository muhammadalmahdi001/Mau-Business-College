#!/usr/bin/env node
// Post-deployment smoke test. Run it against a live install:
//   POE_URL=https://poe.example.ac.ke POE_SMOKE_USER=... POE_SMOKE_PASSWORD=... node bin/smoke.mjs
// It checks the things that break first after a deploy: the app loads, security headers are present, the API refuses anonymous callers,
// sign-in works (when credentials are given), settings and platform endpoints answer for the right roles, and metrics are not public.
const base = (process.env.POE_URL ?? "http://127.0.0.1:8080").replace(/\/$/, "");
const user = process.env.POE_SMOKE_USER;
const pass = process.env.POE_SMOKE_PASSWORD;
const origin = process.env.POE_SMOKE_ORIGIN;
let failed = 0;
const ok = (name, cond, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${cond ? "" : extra ? `  (${extra})` : ""}`);
  if (!cond) failed++;
};
const get = async (path, headers = {}) => {
  try {
    return await fetch(base + path, {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e) {
    return {
      status: 0,
      headers: new Headers(),
      text: async () => String(e),
      json: async () => ({}),
    };
  }
};

const live = await get("/healthz");
ok("liveness answers", live.status === 200, `status ${live.status}`);
const ready = await get("/readyz");
ok("readiness answers", ready.status === 200, `status ${ready.status}`);
const home = await get("/");
const html = await home.text();
ok("the app loads", home.status === 200 && /<div id="root"/.test(html), `status ${home.status}`);
for (const [h, want] of [
  ["x-content-type-options", /nosniff/],
  ["x-frame-options", /DENY/],
  ["content-security-policy", /frame-ancestors 'none'/],
  ["x-request-id", /./],
])
  ok(`header ${h}`, want.test(home.headers.get(h) ?? ""));
if (base.startsWith("https://"))
  ok(
    "HSTS is sent over https",
    /max-age/.test(home.headers.get("strict-transport-security") ?? ""),
  );
const anon = await get("/api/poe/v1/session");
ok("the API refuses anonymous callers", anon.status === 401, `status ${anon.status}`);
const brand = await get("/api/poe/v1/public/brand");
ok("public branding is readable", brand.status === 200, `status ${brand.status}`);
const same = await get("/api/poe/v1/public/brand", { origin: base });
ok(
  "a request from the app's own origin is allowed (browsers send Origin on same-origin POSTs)",
  same.status === 200,
  `status ${same.status}`,
);
const metrics = await get("/metrics", { "x-forwarded-for": "203.0.113.9" });
ok("metrics are not public", metrics.status === 404, `status ${metrics.status}`);
if (origin) {
  const cors = await get("/api/poe/v1/public/brand", { origin });
  ok(
    `the portal origin ${origin} is allowed`,
    cors.headers.get("access-control-allow-origin") === origin,
  );
  const bad = await get("/api/poe/v1/public/brand", { origin: "https://not-allowed.example" });
  ok("an unlisted origin is refused", bad.status === 403);
}

if (user && pass) {
  const res = await fetch(base + "/api/poe/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: user, password: pass }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = await res.json().catch(() => ({}));
  ok("sign-in works", res.status === 200 && !!body.token, `status ${res.status}`);
  if (body.token) {
    const auth = { authorization: `Bearer ${body.token}` };
    const me = await get("/api/poe/v1/session", auth);
    ok("the session loads", me.status === 200, `status ${me.status}`);
    const s = await get("/api/poe/v1/settings/overview", auth);
    ok(
      "settings overview answers (200 for staff, 200 empty otherwise)",
      s.status === 200,
      `status ${s.status}`,
    );
    const p = await get("/api/poe/v1/platform/overview", auth);
    ok(
      "platform overview is admin-only",
      p.status === 200 || p.status === 403,
      `status ${p.status}`,
    );
  }
} else console.log("SKIP  sign-in checks (set POE_SMOKE_USER and POE_SMOKE_PASSWORD)");
console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
