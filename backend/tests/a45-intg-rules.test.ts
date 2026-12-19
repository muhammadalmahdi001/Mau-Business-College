import test from "node:test";
import assert from "node:assert/strict";
import * as r from "../src/lib/a45-intg-rules.js";
const d = (s: string) => new Date(s);
test("INTG002 SSO config, claims and role safety", () => {
  const ok = {
    key: "campus-sso",
    issuer: "https://login.college.ac.ke",
    authUrl: "https://login.college.ac.ke/auth",
    tokenUrl: "https://login.college.ac.ke/token",
    clientId: "abc123",
    emailDomains: ["college.ac.ke"],
  };
  assert.deepEqual(r.ssoProblems(ok), []);
  assert.ok(r.ssoProblems({ ...ok, issuer: "http://login.college.ac.ke" }).length);
  assert.ok(r.ssoProblems({ ...ok, tokenUrl: "https://192.168.1.5/token" }).length);
  assert.ok(r.ssoProblems({ ...ok, emailDomains: [] }).length);
  assert.ok(r.ssoProblems({ ...ok, roleMap: { admins: "SUPER_ADMIN" } }).length);
  const want = {
    issuer: ok.issuer,
    clientId: "abc123",
    nonce: "n1",
    domains: ["college.ac.ke"],
    nowSec: 1000,
  };
  const claims = {
    sub: "s",
    iss: ok.issuer,
    aud: "abc123",
    exp: 2000,
    nonce: "n1",
    email: "a@college.ac.ke",
    email_verified: true,
  };
  assert.deepEqual(r.claimsProblems(claims, want), []);
  assert.ok(r.claimsProblems({ ...claims, exp: 500 }, want).length);
  assert.ok(r.claimsProblems({ ...claims, nonce: "x" }, want).length);
  assert.ok(r.claimsProblems({ ...claims, aud: "other" }, want).length);
  assert.ok(r.claimsProblems({ ...claims, email: "a@evil.com" }, want).length);
  assert.ok(r.claimsProblems({ ...claims, email_verified: false }, want).length);
  assert.deepEqual(r.roleFromGroups({ staff: "TRAINER" }, ["staff"], "STUDENT"), {
    role: "STUDENT",
    change: "blocked",
  });
  assert.equal(r.roleFromGroups({ staff: "TRAINER" }, ["staff"], "TRAINER").change, "none");
  const jwt = "h." + Buffer.from(JSON.stringify({ sub: "1" })).toString("base64url") + ".s";
  assert.deepEqual(r.decodeJwtPayload(jwt), { sub: "1" });
  assert.equal(r.decodeJwtPayload("bad"), null);
  assert.equal(r.emailDomainAllowed("x@college.ac.ke", ["college.ac.ke"]), true);
  assert.equal(r.emailDomainAllowed("x@evil.com", ["college.ac.ke"]), false);
  const u = new URL(r.ssoAuthUrl(ok, "https://lms.example/cb", "st", "no"));
  assert.equal(u.searchParams.get("state"), "st");
  assert.equal(u.searchParams.get("nonce"), "no");
  assert.equal(u.searchParams.get("client_id"), "abc123");
});
test("INTG006 term validation and overlaps", () => {
  const t = {
    programmeId: "p",
    semesterNumber: 1,
    academicYear: "2026/2027",
    startDate: "2026-09-01",
    endDate: "2026-12-15",
  };
  assert.deepEqual(r.termProblems(t), []);
  assert.ok(r.termProblems({ ...t, academicYear: "2026-27" }).length);
  assert.ok(r.termProblems({ ...t, academicYear: "2026/2028" }).length);
  assert.ok(r.termProblems({ ...t, endDate: "2026-08-01" }).length);
  assert.ok(r.termProblems({ ...t, semesterNumber: 0 }).length);
  assert.ok(r.termProblems({ ...t, endDate: "2027-12-01" }).length);
  const dates = r.termDates(t);
  assert.ok(dates.startDate < dates.endDate);
  assert.ok(Array.isArray(r.termSequenceProblems(dates)));
  assert.equal(
    r.overlappingTerms(
      { semesterNumber: 2, startDate: d("2026-12-01"), endDate: d("2027-03-01") },
      [{ semesterNumber: 1, startDate: d("2026-09-01"), endDate: d("2026-12-15") }],
    ).length,
    1,
  );
  assert.equal(
    r.overlappingTerms(
      { semesterNumber: 2, startDate: d("2027-01-10"), endDate: d("2027-03-01") },
      [{ semesterNumber: 1, startDate: d("2026-09-01"), endDate: d("2026-12-15") }],
    ).length,
    0,
  );
});
test("INTG007 slot checks and double-booking", () => {
  assert.deepEqual(
    r.slotProblems({
      externalId: "a1",
      title: "Maths",
      startsAt: "2027-02-01T08:00:00Z",
      endsAt: "2027-02-01T10:00:00Z",
    }),
    [],
  );
  assert.ok(
    r.slotProblems({
      externalId: "a1",
      title: "Maths",
      startsAt: "2027-02-01T10:00:00Z",
      endsAt: "2027-02-01T08:00:00Z",
    }).length,
  );
  assert.ok(
    r.slotProblems({ externalId: "bad id!", title: "M", startsAt: "x", endsAt: "y" }).length,
  );
  const c = r.slotConflicts([
    {
      externalId: "a",
      venue: "Lab 1",
      trainerUserId: "t",
      startsAt: d("2027-02-01T08:00Z"),
      endsAt: d("2027-02-01T10:00Z"),
    },
    {
      externalId: "b",
      venue: "lab 1",
      trainerUserId: "t2",
      startsAt: d("2027-02-01T09:00Z"),
      endsAt: d("2027-02-01T11:00Z"),
    },
    {
      externalId: "c",
      venue: "Lab 2",
      trainerUserId: "t",
      startsAt: d("2027-02-01T09:30Z"),
      endsAt: d("2027-02-01T10:30Z"),
    },
    {
      externalId: "d",
      venue: "Lab 1",
      startsAt: d("2027-02-01T10:00Z"),
      endsAt: d("2027-02-01T12:00Z"),
    },
  ]);
  assert.ok(c.get("a")!.length >= 2);
  assert.ok(c.has("b"));
  assert.ok(c.has("c"));
  assert.equal(c.get("d")?.length, 1);
});
test("INTG009 retry schedule and signed bodies", () => {
  assert.equal(
    r.nextAttemptAt(1, d("2027-01-01T00:00:00Z")).toISOString(),
    "2027-01-01T00:05:00.000Z",
  );
  assert.equal(
    r.nextAttemptAt(99, d("2027-01-01T00:00:00Z")).toISOString(),
    "2027-01-02T00:00:00.000Z",
  );
  assert.equal(r.MAX_ATTEMPTS, 8);
  const s = r.signBody("secret", '{"a":1}', 1000);
  assert.ok(r.verifySignedBody("secret", '{"a":1}', s.timestamp, s.signature, 1010));
  assert.equal(r.verifySignedBody("secret", '{"a":2}', s.timestamp, s.signature, 1010), false);
  assert.equal(r.verifySignedBody("other", '{"a":1}', s.timestamp, s.signature, 1010), false);
  assert.equal(r.verifySignedBody("secret", '{"a":1}', s.timestamp, s.signature, 9999), false);
  assert.ok(
    r.completionPayloadProblems({
      enrollmentId: "e",
      studentRegNo: null,
      unitId: "u",
      semester: "1",
      completedAt: "x",
    }).length,
  );
  assert.deepEqual(
    r.completionPayloadProblems({
      enrollmentId: "e",
      studentRegNo: "S1",
      courseId: "c",
      unitId: "u",
      semester: "1",
      finalGrade: "A",
      completedAt: "2027-01-01T00:00:00Z",
    }),
    [],
  );
});
test("INTG015 email templates, header injection, decisions", () => {
  assert.deepEqual(r.renderTemplate("Hi {{name}}", { name: "Ann" }), {
    text: "Hi Ann",
    unknown: [],
  });
  assert.deepEqual(r.renderTemplate("Hi {{who}}", { name: "Ann" }).unknown, ["who"]);
  assert.equal(r.cleanSubject("Hello\r\nBcc: evil@x.com"), "Hello Bcc: evil@x.com");
  assert.equal(r.validEmail("a@b.co"), true);
  assert.equal(r.validEmail("a b@c.co"), false);
  assert.equal(
    r.emailDecision({ email: "a@b.co", suppressed: false, sentToday: 0, dailyCap: 5 }).ok,
    true,
  );
  assert.equal(
    r.emailDecision({ email: "a@b.co", suppressed: true, sentToday: 0, dailyCap: 5 }).ok,
    false,
  );
  assert.equal(
    r.emailDecision({ email: "a@b.co", suppressed: false, sentToday: 5, dailyCap: 5 }).ok,
    false,
  );
  assert.equal(
    r.emailDecision({ email: "a@b.co", suppressed: false, sentToday: 5, dailyCap: 5, urgent: true })
      .ok,
    true,
  );
  assert.equal(r.bounceKind(550), "hard");
  assert.equal(r.bounceKind(450), "soft");
  assert.equal(r.bounceKind(250), "none");
});
test("INTG016 SMS numbers, segments and decisions", () => {
  assert.equal(r.kenyanMsisdn("0712 345 678"), "+254712345678");
  assert.equal(r.kenyanMsisdn("+254112345678"), "+254112345678");
  assert.equal(r.kenyanMsisdn("12345"), null);
  assert.equal(r.maskMsisdn("+254712345678"), "*********5678");
  assert.equal(r.smsSegments("a".repeat(160)).segments, 1);
  assert.equal(r.smsSegments("a".repeat(161)).segments, 2);
  assert.equal(r.smsSegments("Habari 😀").unicode, true);
  const ok = {
    to: "+254712345678",
    text: "Class moved to 10am",
    optedOut: false,
    sentToday: 0,
    dailyCap: 3,
  };
  assert.equal(r.smsDecision(ok).ok, true);
  assert.equal(r.smsDecision({ ...ok, to: null }).ok, false);
  assert.equal(r.smsDecision({ ...ok, optedOut: true }).ok, false);
  assert.equal(r.smsDecision({ ...ok, optedOut: true, urgent: true }).ok, true);
  assert.equal(r.smsDecision({ ...ok, sentToday: 3 }).ok, false);
  assert.equal(r.smsDecision({ ...ok, text: "x".repeat(2000) }).ok, false);
});
test("INTG017 push payload and push-service answers", () => {
  assert.deepEqual(r.pushPayloadProblems({ title: "Hi", body: "There" }), []);
  assert.ok(r.pushPayloadProblems({ title: "", body: "x" }).length);
  assert.ok(r.pushPayloadProblems({ title: "T".repeat(200), body: "x" }).length);
  assert.ok(r.pushPayloadProblems({ title: "T", body: "x", url: "javascript:alert(1)" }).length);
  assert.equal(JSON.parse(r.pushBody({ title: " T ", body: "b" })).url, "/");
  assert.deepEqual([201, 404, 410, 429, 500, 400].map(r.pushOutcome), [
    "sent",
    "gone",
    "gone",
    "retry",
    "retry",
    "rejected",
  ]);
});
test("INTG018 payment signature and outcomes", () => {
  const body = '{"x":1}';
  const sig = "sha256=" + r.hmacHex("s".repeat(16), body);
  assert.equal(r.paymentSignatureOk("s".repeat(16), body, sig), true);
  assert.equal(r.paymentSignatureOk("s".repeat(16), body + " ", sig), false);
  assert.equal(r.paymentSignatureOk("s".repeat(16), body, undefined), false);
  const e = {
    provider: "mpesa",
    eventId: "1",
    reference: "R1",
    amount: 500,
    status: "success",
    invoiceRef: "i",
  };
  assert.deepEqual(r.paymentEventProblems(e), []);
  assert.ok(r.paymentEventProblems({ ...e, amount: -1 }).length);
  assert.ok(r.paymentEventProblems({ ...e, status: "weird" }).length);
  const inv = { amountDue: 1000, amountPaid: 0, status: "unpaid" };
  const a = r.paymentOutcome(inv, e, false);
  assert.equal(a.action, "post");
  assert.equal(a.newStatus, "partial");
  assert.equal(r.paymentOutcome({ ...inv, amountPaid: 500 }, e, false).newStatus, "paid");
  assert.equal(r.paymentOutcome({ ...inv, amountPaid: 800 }, e, false).action, "hold");
  assert.equal(r.paymentOutcome(null, e, false).action, "hold");
  assert.equal(r.paymentOutcome(inv, e, true).action, "ignore");
  assert.equal(r.paymentOutcome(inv, { ...e, status: "pending" }, false).action, "ignore");
  const rev = r.paymentOutcome({ ...inv, amountPaid: 500 }, { ...e, status: "reversed" }, true);
  assert.equal(rev.action, "reverse");
  assert.equal(rev.newPaid, 0);
  assert.equal(rev.newStatus, "unpaid");
  assert.equal(r.paymentOutcome(inv, { ...e, status: "reversed" }, false).action, "ignore");
  assert.equal(r.invoiceStatus(100, 100), "paid");
  assert.equal(r.round2(1.005 + 1.005), 2.01);
});
test("INTG022 calendar guidance", () => {
  const l = r.calendarLinks("google", "https://api.example/api/cal/abc.ics");
  assert.ok(l.webcal.startsWith("webcal://"));
  assert.ok(l.steps.length >= 2);
  assert.equal(r.feedUrlFor("https://a.b/", "/x.ics"), "https://a.b/x.ics");
  assert.ok(r.CAL_PROVIDERS.includes("outlook"));
});
test("INTG023 uploads, names, signed links", () => {
  assert.deepEqual(
    r.uploadProblems({
      fileName: "notes.pdf",
      mimeType: "application/pdf",
      bytes: 1000,
      ownerType: "course",
    }),
    [],
  );
  assert.ok(
    r.uploadProblems({
      fileName: "x.exe",
      mimeType: "application/x-msdownload",
      bytes: 10,
      ownerType: "course",
    }).length,
  );
  assert.ok(
    r.uploadProblems({
      fileName: "a.pdf",
      mimeType: "application/pdf",
      bytes: 99_000_000,
      ownerType: "course",
    }).length,
  );
  assert.ok(
    r.uploadProblems({
      fileName: "a.pdf",
      mimeType: "application/pdf",
      bytes: 0,
      ownerType: "course",
    }).length,
  );
  assert.equal(r.safeName("../../etc/passwd"), "etc-passwd");
  assert.equal(r.safeName("Résumé final.pdf"), "Resume-final.pdf");
  assert.equal(r.safeName("..."), "file");
  const key = r.objectKeyFor({
    ownerType: "course",
    ownerRef: "c1",
    fileName: "../a b.pdf",
    nonce: "n",
    now: d("2027-01-02"),
  });
  assert.ok(!key.includes("..") && key.startsWith("course/c1/2027-01-02/"));
  const o = {
    method: "GET" as const,
    host: "s3.example.com",
    path: "/bucket/key.pdf",
    region: "us-east-1",
    accessKey: "AK",
    secretKey: "SK",
    now: d("2027-01-01T00:00:00Z"),
    expires: 120,
  };
  const a = r.presignUrl(o),
    b = r.presignUrl(o);
  assert.equal(a, b);
  assert.ok(a.includes("X-Amz-Signature=") && a.includes("X-Amz-Expires=120"));
  assert.notEqual(r.presignUrl({ ...o, method: "PUT" }), a);
  assert.notEqual(r.presignUrl({ ...o, secretKey: "OTHER" }), a);
  assert.equal(r.clampExpiry(99999), 3600);
  assert.equal(r.clampExpiry(1), 30);
  assert.equal(r.clampExpiry(undefined), 300);
});
test("INTG024 video links parse to safe embeds", () => {
  const y = r.parseVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.equal(y?.provider, "youtube");
  assert.equal(y?.videoId, "dQw4w9WgXcQ");
  assert.ok(y?.embedUrl.startsWith("https://www.youtube-nocookie.com/embed/"));
  assert.equal(r.parseVideoUrl("https://youtu.be/dQw4w9WgXcQ")?.videoId, "dQw4w9WgXcQ");
  assert.equal(r.parseVideoUrl("https://vimeo.com/123456789")?.provider, "vimeo");
  assert.equal(r.parseVideoUrl("https://evil.com/watch?v=dQw4w9WgXcQ"), null);
  assert.equal(r.parseVideoUrl("http://www.youtube.com/watch?v=dQw4w9WgXcQ"), null);
  assert.equal(r.parseVideoUrl("javascript:alert(1)"), null);
  assert.ok(r.videoProblems("Lecture 1", null).length);
  assert.deepEqual(r.videoProblems("Lecture 1", y), []);
});
test("INTG026 helpdesk redaction, priority, refs", () => {
  const t = r.redact("Call me on 0712345678 or ann@example.com, card 4111 1111 1111 1111");
  assert.ok(
    !t.includes("0712345678") && !t.includes("ann@example.com") && !t.includes("4111 1111"),
  );
  assert.equal(r.redact("my password is hunter2 ok"), "my password: [removed] ok");
  assert.ok(r.redact("phone 0712 345 678").includes("0712 345 678"));
  assert.deepEqual(
    r.ticketProblems({
      category: "technical",
      subject: "Cannot open video",
      body: "The video on lesson 2 does not load for me.",
    }),
    [],
  );
  assert.ok(
    r.ticketProblems({
      category: "x",
      subject: "Cannot open video",
      body: "The video on lesson 2 does not load for me.",
    }).length,
  );
  assert.equal(r.ticketPriority("technical", "I cannot submit my work, deadline tonight"), "high");
  assert.equal(r.ticketPriority("assessment", "question"), "high");
  assert.equal(r.localRefOf(7, d("2027-01-01")), "HD-2027-00007");
});
test("INTG035 CSV parsing, headers, rows and formula neutralising", () => {
  const rows = r.parseCsv('a,b\r\n"x, y","he said ""hi"""\r\n');
  assert.deepEqual(rows[1], ["x, y", 'he said "hi"']);
  const o = r.csvToObjects("Title,Type\nOpening,term\n");
  assert.deepEqual(o.header, ["title", "type"]);
  assert.equal(o.rows[0].title, "Opening");
  assert.ok(r.headerProblems("calendar-events", ["type"]).length);
  assert.deepEqual(
    r.headerProblems("calendar-events", ["title", "type", "startdate", "enddate"]),
    [],
  );
  assert.ok(r.headerProblems("nope", []).length);
  assert.deepEqual(
    r.eventRowProblems({
      title: "Opening day",
      type: "term",
      startdate: "2027-01-10",
      enddate: "2027-01-10",
    }),
    [],
  );
  assert.ok(
    r.eventRowProblems({
      title: "Opening day",
      type: "bogus",
      startdate: "2027-01-10",
      enddate: "2027-01-10",
    }).length,
  );
  assert.ok(
    r.eventRowProblems({ title: "x", type: "term", startdate: "2027-01-10", enddate: "2027-01-01" })
      .length,
  );
  assert.equal(r.safeCell("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(r.safeCell("+254"), "'+254");
  assert.equal(r.safeCell("plain"), "plain");
  assert.equal(r.MAX_SHEET_ROWS, 2000);
});
test("INTG043 alert thresholds, cool-down and error scrubbing", () => {
  const rule = { threshold: 3, cooldownMin: 60, enabled: true };
  const now = d("2027-01-01T12:00:00Z");
  assert.equal(
    r.alertDecision({ consecutive: 2, lastAlertAt: null, openSince: null }, rule, now).alert,
    false,
  );
  assert.equal(
    r.alertDecision({ consecutive: 3, lastAlertAt: null, openSince: null }, rule, now).alert,
    true,
  );
  assert.equal(
    r.alertDecision(
      { consecutive: 5, lastAlertAt: d("2027-01-01T11:30:00Z"), openSince: null },
      rule,
      now,
    ).alert,
    false,
  );
  assert.equal(
    r.alertDecision(
      { consecutive: 5, lastAlertAt: d("2027-01-01T10:00:00Z"), openSince: null },
      rule,
      now,
    ).alert,
    true,
  );
  assert.equal(
    r.alertDecision(
      { consecutive: 9, lastAlertAt: null, openSince: null },
      { ...rule, enabled: false },
      now,
    ).alert,
    false,
  );
  assert.ok(
    r.alertRuleProblems({ threshold: 0, cooldownMin: 60, notifyRoles: ["ICT_ADMIN"] }).length,
  );
  assert.ok(r.alertRuleProblems({ threshold: 3, cooldownMin: 60, notifyRoles: [] }).length);
  assert.deepEqual(
    r.alertRuleProblems({ threshold: 3, cooldownMin: 60, notifyRoles: ["ICT_ADMIN"] }),
    [],
  );
  assert.ok(!r.trimError("failed token=abc123 now").includes("abc123"));
});
test("INTG049 fake providers are deterministic and can simulate outages", () => {
  assert.deepEqual(r.fakeProvider("sms", "hello"), r.fakeProvider("sms", "hello"));
  assert.equal(r.fakeProvider("sms", "hello").ok, true);
  assert.equal(r.fakeProvider("payment", "please FAIL").ok, false);
  assert.notEqual(r.fakeProvider("sms", "a").detail, r.fakeProvider("sms", "b").detail);
  assert.equal(r.TEST_PROVIDERS.length, 9);
  assert.deepEqual(r.testEnvProblems({ name: "My test env", days: 7, mode: "fake" }), []);
  assert.ok(r.testEnvProblems({ name: "x", days: 7, mode: "fake" }).length);
  assert.ok(r.testEnvProblems({ name: "My test env", days: 99, mode: "fake" }).length);
  assert.ok(r.testEnvProblems({ name: "My test env", days: 7, mode: "live" }).length);
});
