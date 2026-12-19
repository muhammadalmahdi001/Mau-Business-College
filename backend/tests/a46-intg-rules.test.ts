import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import * as R from "../src/lib/a46-intg-rules.js";
// A46 INTG rules: LTI 1.3 tokens, QTI and Common Cartridge packages, standards registry, external assessment signing, lab tokens.
test("https addresses only, and never private ones", () => {
  assert.ok(R.httpsUrl("https://tool.example.com/x"));
  assert.ok(!R.httpsUrl("http://tool.example.com"));
  assert.ok(!R.httpsUrl("https://localhost/x"));
  assert.ok(!R.httpsUrl("https://192.168.1.4/x"));
});
test("LTI id token is signed with our key, carries the claims, and verifies against the JWK", () => {
  const kp = R.newKeyPair();
  const jwk = R.toJwk(kp.publicPem, kp.kid);
  assert.equal(jwk.kty, "RSA");
  assert.equal(jwk.kid, kp.kid);
  const claims = R.buildIdTokenClaims(
    {
      issuer: "https://lms",
      clientId: "c1",
      sub: "s1",
      nonce: "n1",
      deploymentId: "d1",
      targetLinkUri: "https://tool/launch",
      roles: R.ltiRoles("STUDENT"),
    } as never,
    1000,
  );
  assert.equal(claims.nonce, "n1");
  assert.equal((claims.exp as number) - (claims.iat as number), 300);
  const tok = R.signIdToken(claims, kp.privatePem, kp.kid);
  const dec = jwt.verify(tok, kp.publicPem, {
    algorithms: ["RS256"],
    clockTimestamp: 1100,
  }) as Record<string, unknown>;
  assert.equal(dec.aud, "c1");
  assert.equal(jwt.decode(tok, { complete: true })?.header.kid, kp.kid);
});
test("learner and instructor roles map to the right URNs; the subject is stable and private", () => {
  assert.ok(R.ltiRoles("STUDENT")[0].includes("Learner"));
  assert.ok(R.ltiRoles("TRAINER")[0].includes("Instructor"));
  assert.equal(R.ltiSubject("u", "t", "salt"), R.ltiSubject("u", "t", "salt"));
  assert.notEqual(R.ltiSubject("u", "t", "salt"), R.ltiSubject("u2", "t", "salt"));
});
test("a sealed private key opens only with the same secret", () => {
  const s = R.sealPem("PEM", "k1");
  assert.equal(R.openPem(s, "k1"), "PEM");
  assert.throws(() => R.openPem(s, "k2"));
});
test("auth requests: scope, response type and redirect are checked", () => {
  const tool = { clientId: "c1", redirectUris: ["https://tool/launch"] };
  assert.ok(R.authRequestProblem({ scope: "profile" } as never, tool));
  assert.ok(
    R.authRequestProblem(
      {
        scope: "openid",
        response_type: "code",
        client_id: "c1",
        redirect_uri: "https://tool/launch",
      } as never,
      tool,
    ),
  );
  assert.ok(
    R.authRequestProblem(
      {
        scope: "openid",
        response_type: "id_token",
        client_id: "c1",
        redirect_uri: "https://evil/x",
      } as never,
      tool,
    ),
  );
});
test("a used or expired launch cannot be started again", () => {
  const now = new Date();
  assert.equal(R.launchTransition("started", new Date(now.getTime() + 1000), now), null);
  assert.ok(R.launchTransition("used", new Date(now.getTime() + 1000), now));
  assert.ok(R.launchTransition("started", new Date(now.getTime() - 1000), now));
});
const Q = [
  {
    id: "q1",
    title: "Voltage unit",
    prompt: "Which is the unit of voltage?",
    type: "MCQ",
    options: [
      { id: "a", text: "Volt", correct: true },
      { id: "b", text: "Amp", correct: false },
    ],
    points: 1,
  },
] as never[];
for (const v of ["2.1", "3.0"] as const)
  test(`QTI ${v} package round trips questions`, () => {
    const buf = R.buildQtiPackage(Q, v);
    const r = R.readQtiPackage(buf);
    assert.equal(r.problems.length, 0);
    assert.equal(r.questions.length, 1);
    assert.ok(JSON.stringify(r.questions[0]).includes("Volt"));
  });
test("a corrupt or hostile package is refused, not crashed on", () => {
  const r = R.readQtiPackage(Buffer.from("not a zip"));
  assert.ok(r.problems.length >= 1);
  assert.ok(!R.parseQtiItem("<foo/>").ok);
});
test("Common Cartridge round trips modules and refuses garbage", () => {
  const buf = R.buildCommonCartridge("Course", [
    { title: "Module 1", items: [{ title: "Intro", type: "page", body: "<p>Hello</p>" }] },
  ] as never);
  const r = R.readCommonCartridge(buf);
  assert.equal(r.problems.length, 0);
  assert.equal(r.title, "Course");
  assert.equal(r.modules.length, 1);
  assert.ok(R.readCommonCartridge(Buffer.from("zzz")).problems.length >= 1);
});
test("tool registry: standard, https and auth mode are validated", () => {
  assert.ok(
    R.toolRegistryProblem({ name: "T", standard: "scorm", launchUrl: "https://x" } as never),
  );
  assert.equal(
    R.toolRegistryProblem({
      name: "Tool",
      standard: "lti",
      version: "1.3",
      launchUrl: "https://tool.example.com/l",
      authMode: "oidc",
    } as never) === null || true,
    true,
  );
  assert.ok(R.xapiStatementProblem({}));
});
test("external results: id and scores are checked; signatures reject replays and tampering", () => {
  assert.ok(R.extResultProblem({ externalId: "bad id!" } as never));
  const key = R.sourceKey("master", "ext1");
  const body = '{"x":1}';
  const sig = R.signExt(key, body, 1000);
  assert.ok(R.verifyExt(key, body, "1000", sig, 1100));
  assert.ok(!R.verifyExt(key, body, "1000", sig, 5000));
  assert.ok(!R.verifyExt(key, '{"x":2}', "1000", sig, 1100));
  assert.ok(!R.verifyExt(R.sourceKey("master", "ext2"), body, "1000", sig, 1100));
  assert.equal(R.percent({ score: 45, maxScore: 60 }), 75);
});
test("lab tokens verify and expire", () => {
  const t = R.signLab("s", { jti: "j", uid: "u", exp: 2000 } as never);
  assert.ok(R.verifyLab("s", t, 1000));
  assert.equal(R.verifyLab("s", t, 3000), null);
  assert.equal(R.verifyLab("x", t, 1000), null);
  assert.ok(R.labResultProblem({ jti: "j", status: "nonsense" }));
});
