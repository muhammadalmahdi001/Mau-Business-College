import { svc, f } from "../../core/define.mjs";
import { signRequest, verifyRequest, PORTAL_SECRET } from "../../core/portal.mjs";
export default svc({
  id: "PTL-103",
  lab: "PTLLAB",
  title: "Signed service-to-service request verifier (HMAC, replay window)",
  summary:
    "Verifies an X-VTL-Timestamp / X-VTL-Signature pair for a method, path and body using the production verifier, or (blank signature) generates a valid request and tests tampered body, wrong path, stale timestamp, missing headers and a wrong secret, showing why each is rejected.",
  actor: "admin",
  fields: [
    f("method", "text", "POST"),
    f("path", "text", "/api/v1/portal/roster"),
    f("body", "area", '{"users":[{"id":"stu-001"}]}'),
    f("timestamp", "text", ""),
    f("signature", "text", ""),
    f("skewSec", "number", 300),
  ],
  run(i) {
    const secret = PORTAL_SECRET();
    if (i.signature) {
      const r = verifyRequest({
        secret,
        ts: i.timestamp,
        sig: i.signature,
        method: i.method,
        path: i.path,
        body: i.body,
        skewSec: i.skewSec,
      });
      return {
        accepted: r.ok,
        reason: r.reason || "signature valid and within replay window",
        canonicalString: `${i.timestamp}.${i.method.toUpperCase()}.${i.path}.<body ${Buffer.byteLength(i.body)} bytes>`,
      };
    }
    const ts = String(Math.floor(Date.now() / 1000)),
      sig = signRequest(secret, ts, i.method, i.path, i.body),
      v = (o) =>
        verifyRequest({
          secret,
          ts,
          sig,
          method: i.method,
          path: i.path,
          body: i.body,
          skewSec: i.skewSec,
          ...o,
        }),
      tests = [
        ["valid request", v({}), true],
        ["body tampered by one character", v({ body: i.body + " " }), false],
        ["same signature replayed on another path", v({ path: i.path + "/x" }), false],
        ["same signature with different method", v({ method: "GET" }), false],
        ["replayed 10 minutes later", v({ now: Date.now() + 600000 }), false],
        ["signed for the future by 10 minutes", v({ now: Date.now() - 600000 }), false],
        ["missing signature header", v({ sig: "" }), false],
        ["wrong shared secret", v({ secret: "not-the-secret" }), false],
      ].map(([name, r, expect]) => ({
        test: name,
        accepted: r.ok,
        reason: r.reason || "ok",
        expectedAccepted: expect,
        passed: r.ok === expect,
      }));
    return {
      example: {
        headers: { "X-VTL-Timestamp": ts, "X-VTL-Signature": sig },
        canonical: "timestamp.METHOD.path.body",
        algorithm: "HMAC-SHA256 hex",
      },
      selfTest: tests,
      allPassed: tests.every((t) => t.passed),
      secretSource: process.env.VTL_PORTAL_SECRET
        ? "VTL_PORTAL_SECRET"
        : process.env.VTL_SECRET
          ? "VTL_SECRET"
          : "DEV DEFAULT: change before connecting the portal",
    };
  },
});
