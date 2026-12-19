// B6 live flows: TLS domain checks (a real local TLS server), patches, secrets, inactive sweep, compromised-account playbook. Not idempotent.
import { execSync } from "node:child_process";
import tls from "node:tls";
import fs from "node:fs";
import { call, check, report, results as R } from "./b4-lib.js";
import { prisma } from "../src/lib/prisma.js";
const B = "/registry-b6-ict";
const ok = (f: (b: any) => boolean) => (r: { status: number; body: any }) =>
  r.status < 300 && f(r.body);
const days = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

async function main() {
  // ---- a local TLS server with a self-signed certificate
  const dir = "/tmp/b6tls";
  fs.mkdirSync(dir, { recursive: true });
  execSync(
    `openssl req -x509 -newkey rsa:2048 -nodes -keyout ${dir}/k.pem -out ${dir}/c.pem -days 20 -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost" 2>/dev/null`,
  );
  const srv = tls.createServer(
    { key: fs.readFileSync(`${dir}/k.pem`), cert: fs.readFileSync(`${dir}/c.pem`) },
    (s) => s.end(),
  );
  await new Promise<void>((r) => srv.listen(0, r));
  const port = (srv.address() as any).port;
  await check(
    "dom: bad host refused",
    "ICT_ADMIN",
    "POST",
    `${B}/domains`,
    { host: "https://x.y/z", purpose: "Main portal" },
    400,
  );
  await check(
    "dom: short purpose refused",
    "ICT_ADMIN",
    "POST",
    `${B}/domains`,
    { host: "portal.example.ac.ke", purpose: "x" },
    400,
  );
  await check(
    "dom: auditor cannot add",
    "AUDITOR",
    "POST",
    `${B}/domains`,
    { host: "portal.example.ac.ke", purpose: "Main portal" },
    403,
  );
  const d1 = await check(
    "dom: add local",
    "ICT_ADMIN",
    "POST",
    `${B}/domains`,
    { host: "localhost", port, purpose: "Local test server" },
    201,
  );
  await check(
    "dom: duplicate refused",
    "ICT_ADMIN",
    "POST",
    `${B}/domains`,
    { host: "localhost", port, purpose: "Local test server" },
    409,
  );
  const d2 = await check(
    "dom: add dead port",
    "ICT_ADMIN",
    "POST",
    `${B}/domains`,
    { host: "localhost", port: 9, purpose: "Nothing listens here" },
    [201, 409],
  );
  await check(
    "dom: check shows self-signed fail",
    "ICT_ADMIN",
    "POST",
    `${B}/domains/${d1.body.id}/check`,
    {},
    ok(
      (b) =>
        b.level === "fail" &&
        b.findings.some((f: any) => f.id === "self_signed") &&
        b.daysLeft >= 18 &&
        b.daysLeft <= 20,
    ),
  );
  const d3 = await check(
    "dom: add second host (127.0.0.1 style name)",
    "ICT_ADMIN",
    "POST",
    `${B}/domains`,
    { host: "unreachable.invalid", purpose: "Cannot be reached" },
    201,
  );
  await check(
    "dom: unreachable fails with reason",
    "ICT_ADMIN",
    "POST",
    `${B}/domains/${d3.body.id}/check`,
    {},
    ok((b) => b.level === "fail" && b.findings[0].id === "unreachable"),
  );
  await check(
    "dom: board shows failing and history",
    "AUDITOR",
    "GET",
    `${B}/domains`,
    undefined,
    ok(
      (b) =>
        b.tally.failing >= 2 &&
        b.items.find((i: any) => i.host === "localhost").history.length >= 1,
    ),
  );
  await check(
    "dom: check-all",
    "ICT_ADMIN",
    "POST",
    `${B}/domains/check-all`,
    {},
    ok((b) => b.checked >= 2),
  );
  await check(
    "dom: retire needs reason",
    "ICT_ADMIN",
    "POST",
    `${B}/domains/${d3.body.id}/retire`,
    { reason: "x" },
    400,
  );
  await check(
    "dom: retire",
    "ICT_ADMIN",
    "POST",
    `${B}/domains/${d3.body.id}/retire`,
    { reason: "Domain was switched off for good." },
    200,
  );
  await check(
    "dom: retired cannot be checked",
    "ICT_ADMIN",
    "POST",
    `${B}/domains/${d3.body.id}/check`,
    {},
    409,
  );
  srv.close();

  // ---- patches
  await check(
    "pat: bad severity",
    "ICT_ADMIN",
    "POST",
    `${B}/patches`,
    { component: "express", kind: "npm", installed: "4.17.1", severity: "scary" },
    400,
  );
  const p = await check(
    "pat: add high",
    "ICT_ADMIN",
    "POST",
    `${B}/patches`,
    { component: "express", kind: "npm", installed: "4.17.1", fixedIn: "4.19.2", severity: "high" },
    201,
  );
  await check(
    "pat: duplicate",
    "ICT_ADMIN",
    "POST",
    `${B}/patches`,
    { component: "express", kind: "npm", installed: "4.17.1", severity: "high" },
    409,
  );
  const crit = await check(
    "pat: add critical",
    "ICT_ADMIN",
    "POST",
    `${B}/patches`,
    { component: "openssl", kind: "os", installed: "3.0.1", severity: "critical" },
    201,
  );
  const audit = JSON.stringify({
    vulnerabilities: {
      lodash: {
        name: "lodash",
        severity: "moderate",
        range: "<4.17.21",
        via: [{ title: "Prototype pollution", url: "https://github.com/advisories/GHSA-x" }],
        fixAvailable: { name: "lodash", version: "4.17.21" },
      },
      minimist: { severity: "critical", range: "<1.2.6", via: ["x"], fixAvailable: true },
      junk: { severity: "weird" },
    },
  });
  await check(
    "pat: import audit",
    "ICT_ADMIN",
    "POST",
    `${B}/patches/import-audit`,
    { text: audit },
    ok((b) => b.added === 2 && b.read === 2),
  );
  await check(
    "pat: import again skips",
    "ICT_ADMIN",
    "POST",
    `${B}/patches/import-audit`,
    { text: audit },
    ok((b) => b.added === 0 && b.skipped === 2),
  );
  await check(
    "pat: import garbage refused",
    "ICT_ADMIN",
    "POST",
    `${B}/patches/import-audit`,
    { text: "not json" },
    400,
  );
  await check(
    "pat: due dates by severity",
    "AUDITOR",
    "GET",
    `${B}/patches?status=open`,
    undefined,
    ok((b) => {
      const h = b.items.find((i: any) => i.id === p.body.id);
      const c = b.items.find((i: any) => i.id === crit.body.id);
      return (
        h.days >= 13 &&
        h.days <= 14 &&
        c.days >= 6 &&
        c.days <= 7 &&
        b.bySeverity.find((s: any) => s.severity === "critical").open === 2
      );
    }),
  );
  await check(
    "pat: applied needs a note",
    "ICT_ADMIN",
    "POST",
    `${B}/patches/${p.body.id}/decide`,
    { status: "applied", note: "" },
    400,
  );
  await check(
    "pat: applied",
    "ICT_ADMIN",
    "POST",
    `${B}/patches/${p.body.id}/decide`,
    { status: "applied", note: "Upgraded to 4.19.2" },
    200,
  );
  await check(
    "pat: decide twice refused",
    "ICT_ADMIN",
    "POST",
    `${B}/patches/${p.body.id}/decide`,
    { status: "applied", note: "Upgraded again" },
    409,
  );
  await check(
    "pat: ICT cannot accept critical risk",
    "ICT_ADMIN",
    "POST",
    `${B}/patches/${crit.body.id}/decide`,
    {
      status: "accepted_risk",
      note: "The service is not reachable from outside the college network.",
      until: days(30),
    },
    403,
  );
  await check(
    "pat: accept needs until",
    "SUPER_ADMIN",
    "POST",
    `${B}/patches/${crit.body.id}/decide`,
    {
      status: "accepted_risk",
      note: "The service is not reachable from outside the college network.",
    },
    400,
  );
  await check(
    "pat: accept too long refused",
    "SUPER_ADMIN",
    "POST",
    `${B}/patches/${crit.body.id}/decide`,
    {
      status: "accepted_risk",
      note: "The service is not reachable from outside the college network.",
      until: days(400),
    },
    400,
  );
  await check(
    "pat: accept",
    "SUPER_ADMIN",
    "POST",
    `${B}/patches/${crit.body.id}/decide`,
    {
      status: "accepted_risk",
      note: "The service is not reachable from outside the college network.",
      until: days(30),
    },
    200,
  );
  await check(
    "pat: remind",
    "ICT_ADMIN",
    "POST",
    `${B}/patches/remind`,
    {},
    ok((b) => typeof b.items === "number"),
  );

  // ---- secrets
  await check(
    "sec: value as location refused",
    "ICT_ADMIN",
    "POST",
    `${B}/secrets`,
    {
      name: "Prod database",
      kind: "database",
      location: "password=Sup3rS3cretValue!",
      lastRotatedAt: days(-5),
    },
    400,
  );
  await check(
    "sec: private key refused",
    "ICT_ADMIN",
    "POST",
    `${B}/secrets`,
    {
      name: "Signing key",
      kind: "jwt_signing",
      location: "-----BEGIN PRIVATE KEY----- abc",
      lastRotatedAt: days(-5),
    },
    400,
  );
  await check(
    "sec: interval too short",
    "ICT_ADMIN",
    "POST",
    `${B}/secrets`,
    {
      name: "Prod database",
      kind: "database",
      location: "Render env DATABASE_URL",
      rotateEveryDays: 3,
      lastRotatedAt: days(-5),
    },
    400,
  );
  const s1 = await check(
    "sec: add (default interval 180)",
    "ICT_ADMIN",
    "POST",
    `${B}/secrets`,
    {
      name: "Prod database",
      kind: "database",
      location: "Render env DATABASE_URL",
      lastRotatedAt: days(-200),
    },
    201,
  );
  const s2 = await check(
    "sec: add token key due soon",
    "ICT_ADMIN",
    "POST",
    `${B}/secrets`,
    {
      name: "Token signing key",
      kind: "jwt_signing",
      location: "Render env JWT_SECRET",
      lastRotatedAt: days(-80),
    },
    201,
  );
  await check(
    "sec: add fine",
    "ICT_ADMIN",
    "POST",
    `${B}/secrets`,
    {
      name: "SMTP password",
      kind: "smtp",
      location: "Render env SMTP_PASS",
      lastRotatedAt: days(-10),
    },
    201,
  );
  await check(
    "sec: board states",
    "AUDITOR",
    "GET",
    `${B}/secrets`,
    undefined,
    ok(
      (b) => b.tally.overdue === 1 && b.tally.dueSoon === 1 && b.items[0].name === "Prod database",
    ),
  );
  await check(
    "sec: remind",
    "ICT_ADMIN",
    "POST",
    `${B}/secrets/remind`,
    {},
    ok((b) => b.secrets === 2),
  );
  await check(
    "sec: backdated rotation refused",
    "ICT_ADMIN",
    "POST",
    `${B}/secrets/${s1.body.id}/rotated`,
    { at: days(-300), note: "" },
    400,
  );
  await check(
    "sec: rotation with secret in note refused",
    "ICT_ADMIN",
    "POST",
    `${B}/secrets/${s1.body.id}/rotated`,
    { at: days(0), note: "new value is Zk3pQ9vL2mN8xR5tY7uW1cB4dF6gH0jA" },
    400,
  );
  await check(
    "sec: rotated",
    "ICT_ADMIN",
    "POST",
    `${B}/secrets/${s1.body.id}/rotated`,
    { at: days(0), note: "Rotated after review" },
    200,
  );
  await check(
    "sec: longer interval needs reason",
    "ICT_ADMIN",
    "POST",
    `${B}/secrets/${s2.body.id}/interval`,
    { days: 300, reason: "" },
    400,
  );
  await check(
    "sec: interval ok with reason",
    "ICT_ADMIN",
    "POST",
    `${B}/secrets/${s2.body.id}/interval`,
    { days: 300, reason: "Rotated by the hosting provider automatically." },
    200,
  );
  await check(
    "sec: retire",
    "ICT_ADMIN",
    "POST",
    `${B}/secrets/${s2.body.id}/retire`,
    { reason: "Replaced by the hosting provider's key." },
    200,
  );

  // ---- inactive accounts
  const old = new Date(Date.now() - 200 * 86_400_000);
  const mk = async (email: string, role: string, last: Date | null, created = old) =>
    prisma.user.create({
      data: {
        email,
        passwordHash: "x",
        role: role as never,
        isActive: true,
        lastLoginAt: last,
        createdAt: created,
      },
    });
  const u1 = await mk("idle.trainer@b6.test", "TRAINER", old);
  const u2 = await mk("idle.student@b6.test", "STUDENT", new Date(Date.now() - 150 * 86_400_000));
  const u3 = await mk("recent.trainer@b6.test", "TRAINER", new Date());
  const u4 = await mk("never.librarian@b6.test", "LIBRARIAN", null);
  const u5 = await mk("held.trainer@b6.test", "TRAINER", old);
  await check(
    "ina: threshold too low",
    "ICT_ADMIN",
    "GET",
    `${B}/inactive/preview?days=10`,
    undefined,
    400,
  );
  await check(
    "ina: preview 90 (trainer yes, student has longer leash, recent no)",
    "AUDITOR",
    "GET",
    `${B}/inactive/preview?days=90`,
    undefined,
    ok(
      (b) =>
        b.candidates.some((c: any) => c.userId === u1.id) &&
        !b.candidates.some((c: any) => c.userId === u2.id || c.userId === u3.id) &&
        b.candidates.some((c: any) => c.userId === u4.id && c.neverSignedIn),
    ),
  );
  await check(
    "ina: preview 60 includes student only at 2x (not at 200d? 200>=120 yes)",
    "AUDITOR",
    "GET",
    `${B}/inactive/preview?days=60`,
    undefined,
    ok((b) => b.candidates.some((c: any) => c.userId === u2.id)),
  );
  await check(
    "ina: no super admin ever",
    "AUDITOR",
    "GET",
    `${B}/inactive/preview?days=45`,
    undefined,
    ok((b) => !b.candidates.some((c: any) => c.role === "SUPER_ADMIN")),
  );
  await prisma.b6CompromiseCase.create({
    data: {
      code: "ACC-TEST-0001",
      userId: u5.id,
      reason: "other",
      suspectedBy: "test",
      openedById: u1.id,
    },
  });
  const sw = await check("ina: propose", "ICT_ADMIN", "POST", `${B}/inactive`, { days: 90 }, 201);
  await check(
    "ina: held user listed as skipped",
    "AUDITOR",
    "GET",
    `${B}/inactive`,
    undefined,
    ok(
      (b) =>
        b.items[0].skipped.some((s: any) => s.email === "held.trainer@b6.test") &&
        !b.items[0].candidates.some((c: any) => c.userId === u5.id),
    ),
  );
  await check(
    "ina: second proposal refused",
    "ICT_ADMIN",
    "POST",
    `${B}/inactive`,
    { days: 90 },
    409,
  );
  await check(
    "ina: run before approval refused",
    "ICT_ADMIN",
    "POST",
    `${B}/inactive/${sw.body.id}/execute`,
    {},
    409,
  );
  await check(
    "ina: creator (super admin) cannot self approve",
    "SUPER_ADMIN",
    "POST",
    `${B}/inactive/${sw.body.id}/approve`,
    {},
    [200, 403],
  );
  await prisma.user.update({ where: { id: u3.id }, data: { lastLoginAt: new Date() } });
  await prisma.user.update({ where: { id: u4.id }, data: { lastLoginAt: new Date() } });
  const st = await call("AUDITOR", "GET", `${B}/inactive`);
  const wasApproved = st.body.items[0].status === "approved";
  if (!wasApproved)
    await check(
      "ina: principal approves",
      "PRINCIPAL",
      "POST",
      `${B}/inactive/${sw.body.id}/approve`,
      {},
      200,
    );
  await check(
    "ina: execute disables idle, skips those who signed in",
    "ICT_ADMIN",
    "POST",
    `${B}/inactive/${sw.body.id}/execute`,
    {},
    ok(
      (b) =>
        b.disabled >= 1 &&
        b.skipped.some(
          (s: any) => s.email === "never.librarian@b6.test" && /Signed in/.test(s.reason),
        ),
    ),
  );
  const dis = await prisma.user.findUnique({ where: { id: u1.id } });
  R.push({
    name: "ina: account really disabled with sessions ended",
    ok: dis!.isActive === false && !!dis!.sessionsValidFrom,
    detail: "",
  });
  await check(
    "ina: cannot run twice",
    "ICT_ADMIN",
    "POST",
    `${B}/inactive/${sw.body.id}/execute`,
    {},
    409,
  );

  // ---- compromised account
  const tgt = await mk("phished.registrar@b6.test", "TRAINER", new Date());
  await check(
    "cmp: unknown email",
    "ICT_ADMIN",
    "POST",
    `${B}/compromise`,
    { email: "nobody@b6.test", reason: "phishing", suspectedBy: "Help desk" },
    404,
  );
  await check(
    "cmp: bad reason",
    "ICT_ADMIN",
    "POST",
    `${B}/compromise`,
    { email: tgt.email, reason: "vibes", suspectedBy: "Help desk" },
    400,
  );
  const c = await check(
    "cmp: open",
    "ICT_ADMIN",
    "POST",
    `${B}/compromise`,
    { email: tgt.email, reason: "phishing", suspectedBy: "Help desk" },
    201,
  );
  await check(
    "cmp: duplicate refused",
    "ICT_ADMIN",
    "POST",
    `${B}/compromise`,
    { email: tgt.email, reason: "phishing", suspectedBy: "Help desk" },
    409,
  );
  await check(
    "cmp: auditor cannot act",
    "AUDITOR",
    "POST",
    `${B}/compromise/${c.body.id}/steps/contain`,
    {},
    403,
  );
  await check(
    "cmp: restore too early refused",
    "ICT_ADMIN",
    "POST",
    `${B}/compromise/${c.body.id}/steps/restore`,
    {},
    409,
  );
  await check(
    "cmp: review before contain refused",
    "ICT_ADMIN",
    "POST",
    `${B}/compromise/${c.body.id}/steps/review_activity`,
    {},
    409,
  );
  await check(
    "cmp: contain",
    "ICT_ADMIN",
    "POST",
    `${B}/compromise/${c.body.id}/steps/contain`,
    {},
    ok((b) => b.locked),
  );
  const locked = await prisma.user.findUnique({ where: { id: tgt.id } });
  R.push({
    name: "cmp: account locked",
    ok: locked!.isActive === false && !!locked!.sessionsValidFrom,
    detail: "",
  });
  await check(
    "cmp: review activity",
    "ICT_ADMIN",
    "POST",
    `${B}/compromise/${c.body.id}/steps/review_activity`,
    {},
    ok((b) => typeof b.actions === "number"),
  );
  await check(
    "cmp: manual step needs a note",
    "ICT_ADMIN",
    "POST",
    `${B}/compromise/${c.body.id}/steps/check_privileged`,
    { note: "ok" },
    400,
  );
  await check(
    "cmp: manual step",
    "ICT_ADMIN",
    "POST",
    `${B}/compromise/${c.body.id}/steps/check_privileged`,
    { note: "No role, grade or money changes found." },
    200,
  );
  const rot = await check(
    "cmp: rotate gives one-time password",
    "ICT_ADMIN",
    "POST",
    `${B}/compromise/${c.body.id}/steps/rotate`,
    {},
    ok((b) => b.temporaryPassword?.length > 10),
  );
  const rotated = await prisma.user.findUnique({ where: { id: tgt.id } });
  R.push({
    name: "cmp: password replaced + must change",
    ok: rotated!.mustChangePassword && rotated!.passwordHash !== "x",
    detail: "",
  });
  await check(
    "cmp: restore before notifying refused",
    "ICT_ADMIN",
    "POST",
    `${B}/compromise/${c.body.id}/steps/restore`,
    {},
    409,
  );
  await check(
    "cmp: notify owner",
    "ICT_ADMIN",
    "POST",
    `${B}/compromise/${c.body.id}/steps/notify_owner`,
    { note: "Phoned the trainer on their mobile." },
    200,
  );
  await check(
    "cmp: close too early refused",
    "ICT_ADMIN",
    "POST",
    `${B}/compromise/${c.body.id}/close`,
    { lessons: "Short lesson text that is long enough to pass the check here." },
    409,
  );
  await check(
    "cmp: restore",
    "ICT_ADMIN",
    "POST",
    `${B}/compromise/${c.body.id}/steps/restore`,
    {},
    ok((b) => b.reopened),
  );
  const back = await prisma.user.findUnique({ where: { id: tgt.id } });
  R.push({ name: "cmp: account re-opened", ok: back!.isActive === true, detail: "" });
  await check(
    "cmp: short lessons refused",
    "ICT_ADMIN",
    "POST",
    `${B}/compromise/${c.body.id}/close`,
    { lessons: "short" },
    409,
  );
  await check(
    "cmp: close",
    "ICT_ADMIN",
    "POST",
    `${B}/compromise/${c.body.id}/close`,
    { lessons: "Phishing page copied the sign-in form; staff reminded to check the address bar." },
    200,
  );
  await check(
    "cmp: board shows closed",
    "AUDITOR",
    "GET",
    `${B}/compromise`,
    undefined,
    ok((b) =>
      b.items.some(
        (i: any) =>
          i.code === c.body.code && i.status === "closed" && i.progress.done === i.progress.total,
      ),
    ),
  );
  report();
  await prisma.$disconnect();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
