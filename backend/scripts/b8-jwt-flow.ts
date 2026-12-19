// B8 IAM-036 live check: issuer, audience and expiry are minted and enforced.
import jwt from "jsonwebtoken";
const BASE = process.env.BASE ?? "http://localhost:4040";
const SECRET = process.env.JWT_SECRET!;
let pass = 0,
  fail = 0;
const ok = (name: string, cond: boolean, extra = "") => {
  cond ? pass++ : fail++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${name} ${extra}`);
};
const me = (token: string) =>
  fetch(`${BASE}/api/courses/catalogue/browse`, {
    headers: { authorization: `Bearer ${token}` },
  }).then((r) => r.status);
async function main() {
  const login = (await (
    await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "registrar@b4.test", password: "B4-smoke-Password-2026!" }),
    })
  ).json()) as { token: string };
  const real = jwt.decode(login.token) as Record<string, unknown>;
  ok("login token carries iss", real.iss === "kvbdtc-lms", String(real.iss));
  ok("login token carries aud", real.aud === "kvbdtc-lms-api", String(real.aud));
  ok("login token carries exp", typeof real.exp === "number");
  ok("real token accepted", (await me(login.token)) === 200);
  const body = { sub: real.sub, role: real.role, email: real.email, mustChangePassword: false };
  const forged = (opts: jwt.SignOptions, secret = SECRET) => jwt.sign(body, secret, opts);
  ok(
    "same claims, signed right: accepted (control)",
    (await me(forged({ expiresIn: 600, issuer: "kvbdtc-lms", audience: "kvbdtc-lms-api" }))) ===
      200,
  );
  ok(
    "wrong audience refused",
    (await me(forged({ expiresIn: 600, issuer: "kvbdtc-lms", audience: "someone-else" }))) === 401,
  );
  ok(
    "wrong issuer refused",
    (await me(forged({ expiresIn: 600, issuer: "evil", audience: "kvbdtc-lms-api" }))) === 401,
  );
  ok("old-style token with no iss/aud refused", (await me(forged({ expiresIn: 600 }))) === 401);
  ok(
    "token with no expiry refused",
    (await me(forged({ issuer: "kvbdtc-lms", audience: "kvbdtc-lms-api" }))) === 401,
  );
  ok(
    "expired token refused",
    (await me(forged({ expiresIn: -60, issuer: "kvbdtc-lms", audience: "kvbdtc-lms-api" }))) ===
      401,
  );
  ok(
    "wrong secret refused",
    (await me(
      forged({ expiresIn: 600, issuer: "kvbdtc-lms", audience: "kvbdtc-lms-api" }, "x".repeat(40)),
    )) === 401,
  );
  const none =
    Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url") +
    "." +
    Buffer.from(
      JSON.stringify({
        ...body,
        iss: "kvbdtc-lms",
        aud: "kvbdtc-lms-api",
        exp: Math.floor(Date.now() / 1000) + 600,
      }),
    ).toString("base64url") +
    ".";
  ok("alg=none refused", (await me(none)) === 401);
  console.log(`\n${pass}/${pass + fail} passed`);
  process.exit(fail ? 1 : 0);
}
main();
