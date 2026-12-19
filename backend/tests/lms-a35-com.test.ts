import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/a35-com-rules.ts";

const now = new Date("2026-11-10T09:00:00Z");
const m = (min: number) => new Date(now.getTime() + min * 60_000);
const pref = { inApp: true, email: true, sms: false, mutedCategories: [] as string[] };
const base = {
  channel: "email",
  category: "academic",
  priority: "normal",
  pref,
  consent: [] as R.Consent[],
  quiet: R.DEFAULT_QUIET,
  now,
  suppressed: false,
  hasAddress: true,
};

test("COM022: templates validate placeholders and render with language fallback", () => {
  const t = {
    key: "exam.reminder",
    language: "en",
    channel: "email",
    subject: "Exam {title}",
    body: "{title} starts {when}",
    placeholders: ["title", "when"],
  };
  assert.equal(R.templateProblem(t), null);
  assert.match(R.templateProblem({ ...t, placeholders: ["title"] })!, /Declare/);
  assert.match(R.templateProblem({ ...t, placeholders: ["title", "when", "x"] })!, /not used/);
  assert.match(R.templateProblem({ ...t, channel: "email", subject: "" })!, /subject/);
  assert.match(
    R.templateProblem({
      ...t,
      channel: "sms",
      subject: null,
      body: "x".repeat(400),
      placeholders: [],
    })!,
    /320/,
  );
  const r = R.renderTemplate(t, { title: "Maths <b>", when: "at 9" });
  assert.equal(r.body, "Maths b starts at 9");
  assert.deepEqual(R.renderTemplate(t, { title: "x" }).missing, ["when"]);
  const list = [
    { language: "en", channel: "email", active: true },
    { language: "sw", channel: "email", active: true },
    { language: "fr", channel: "email", active: false },
  ];
  assert.equal(R.pickTemplate(list, "sw", "email")!.language, "sw");
  assert.equal(R.pickTemplate(list, "fr", "email")!.language, "en");
  assert.equal(R.pickTemplate(list, "en", "sms"), null);
});
test("COM023/024: status machine and backoff", () => {
  assert.equal(R.canMove("queued", "sending"), true);
  assert.equal(R.canMove("dead", "sending"), false);
  assert.equal(R.canMove("sent", "bounced"), true);
  assert.equal(R.canMove("sent", "queued"), false);
  assert.equal(R.backoffMs(1), 5 * 60_000);
  assert.equal(R.backoffMs(3), 20 * 60_000);
  assert.equal(R.backoffMs(20), 6 * 3_600_000);
  assert.deepEqual(R.afterFailure(2, "transient", now), { status: "failed", nextAttemptAt: m(10) });
  assert.equal(R.afterFailure(5, "transient", now).status, "dead");
  assert.equal(R.afterFailure(1, "bounce", now).status, "bounced");
  assert.equal(R.retryDue({ status: "failed", nextAttemptAt: m(-1), attempts: 2 }, now), true);
  assert.equal(R.retryDue({ status: "failed", nextAttemptAt: m(1), attempts: 2 }, now), false);
  assert.equal(R.retryDue({ status: "failed", nextAttemptAt: m(-1), attempts: 5 }, now), false);
  assert.equal(
    R.deliveryStats([
      { status: "sent", channel: "email" },
      { status: "failed", channel: "sms" },
    ]).successRatePct,
    50,
  );
});
test("COM031: failures classify; bounced addresses suppress; webhook secret", () => {
  assert.equal(R.classifyFailure("550 mailbox not found"), "bounce");
  assert.equal(R.classifyFailure("Invalid phone number"), "invalid");
  assert.equal(R.classifyFailure("SMS gateway unreachable: timeout"), "transient");
  const sup = [{ channel: "email", address: "A@x.com", liftedAt: null }];
  assert.match(R.suppressionBlock(sup, "email", "a@X.com")!, /suppressed/);
  assert.equal(R.suppressionBlock([{ ...sup[0], liftedAt: now }], "email", "a@x.com"), null);
  assert.equal(R.bounceWebhookOk("s".repeat(20), "s".repeat(20)), true);
  assert.equal(R.bounceWebhookOk("x", undefined), false);
  assert.equal(R.bounceWebhookOk("short", "short"), false);
});
test("COM025: deduplication window and keys", () => {
  assert.equal(R.isDuplicate([m(-30)], now), true);
  assert.equal(R.isDuplicate([m(-61)], now), false);
  assert.equal(R.isDuplicate([m(-61)], now, 120), true);
  assert.equal(R.contentRef("a", "b"), R.contentRef("a", "b"));
  assert.notEqual(R.contentRef("a", "b"), R.contentRef("a", "c"));
  assert.ok(R.dedupeKeyOf("u", "email", "exam", "x").includes("|exam|"));
});
test("COM029: quiet hours across midnight and deferral", () => {
  const q = R.DEFAULT_QUIET; // 22–06 at UTC+3
  assert.equal(R.inQuietHours(new Date("2026-11-10T19:30:00Z"), q), true); // 22:30 local
  assert.equal(R.inQuietHours(new Date("2026-11-10T02:00:00Z"), q), true); // 05:00 local
  assert.equal(R.inQuietHours(new Date("2026-11-10T09:00:00Z"), q), false);
  assert.equal(R.inQuietHours(new Date("2026-11-10T19:30:00Z"), { ...q, enabled: false }), false);
  assert.equal(
    R.quietEnd(new Date("2026-11-10T19:30:00Z"), q).toISOString(),
    "2026-11-11T03:00:00.000Z",
  );
  assert.equal(
    R.quietEnd(new Date("2026-11-10T02:00:00Z"), q).toISOString(),
    "2026-11-10T03:00:00.000Z",
  );
  assert.match(R.quietProblem({ ...q, endHour: 22 })!, /same hour/);
  assert.match(R.quietProblem({ ...q, startHour: 25 })!, /0 to 23/);
});
test("COM035/COM028: consent is final, urgent overrides quiet hours but not consent", () => {
  const night = new Date("2026-11-10T19:30:00Z");
  const out = R.decideChannel({ ...base, now: night });
  assert.equal(out.defer, true);
  assert.equal(out.deferUntil!.toISOString(), "2026-11-11T03:00:00.000Z");
  assert.equal(R.decideChannel({ ...base, now: night, priority: "urgent" }).send, true);
  const withdrawn: R.Consent[] = [
    { channel: "email", category: "*", granted: false, createdAt: m(-5) },
  ];
  assert.equal(R.decideChannel({ ...base, consent: withdrawn, priority: "urgent" }).send, false);
  assert.match(R.decideChannel({ ...base, consent: withdrawn })!.reason!, /consent/);
  const regrant = [
    ...withdrawn,
    { channel: "email", category: "*", granted: true, createdAt: m(-1) },
  ];
  assert.equal(R.decideChannel({ ...base, consent: regrant }).send, true);
  assert.equal(
    R.consentFor(
      [
        { channel: "sms", category: "*", granted: true, createdAt: m(-9) },
        { channel: "sms", category: "fees", granted: false, createdAt: m(-10) },
      ],
      "sms",
      "fees",
    ),
    false,
  );
  assert.equal(R.decideChannel({ ...base, channel: "sms" }).send, false);
  assert.equal(
    R.decideChannel({
      ...base,
      channel: "sms",
      consent: [{ channel: "sms", category: "*", granted: true, createdAt: m(-1) }],
    }).send,
    true,
  );
  assert.equal(R.decideChannel({ ...base, suppressed: true }).send, false);
  assert.equal(R.decideChannel({ ...base, hasAddress: false }).send, false);
  assert.equal(
    R.decideChannel({
      ...base,
      channel: "in_app",
      pref: { ...pref, mutedCategories: ["academic"] },
    }).send,
    false,
  );
  assert.equal(
    R.decideChannel({
      ...base,
      channel: "in_app",
      category: "security",
      pref: { ...pref, mutedCategories: ["security"] },
    }).send,
    true,
  );
  assert.equal(R.decideChannel({ ...base, channel: "push" }).send, false);
  assert.equal(R.consentProblem("in_app", "*") !== null, true);
  assert.equal(R.consentProblem("email", "bogus") !== null, true);
  assert.equal(R.currentConsent(regrant).length, 1);
  assert.match(R.urgentProblem("STUDENT", "x".repeat(30))!, /can't mark/);
  assert.match(R.urgentProblem("TRAINER", "short")!, /15/);
  assert.equal(R.urgentProblem("TRAINER", "Exam venue changed to Hall B"), null);
  assert.equal(R.suggestUrgent("Class cancelled", "today"), true);
  assert.equal(R.suggestUrgent("Notes", "chapter 3"), false);
});
test("COM034/COM009/COM010/COM032: bulk approval, group rules, schedule, escalation", () => {
  assert.equal(R.bulkNeedsApproval(49, ["email"]), false);
  assert.equal(R.bulkNeedsApproval(50, ["email"]), true);
  assert.equal(R.bulkNeedsApproval(20, ["sms"]), true);
  assert.match(R.approvalProblem("a", "a", "PRINCIPAL", "pending_approval")!, /second person/);
  assert.match(R.approvalProblem("a", "b", "TRAINER", "pending_approval")!, /Only the principal/);
  assert.equal(R.approvalProblem("a", "b", "REGISTRAR", "pending_approval"), null);
  assert.match(R.approvalProblem("a", "b", "REGISTRAR", "sent")!, /already/);
  assert.match(
    R.bulkProblem({
      title: "Hi",
      body: "hello there",
      recipients: 3,
      channels: ["email"],
      priority: "normal",
    })!,
    /title/,
  );
  assert.match(
    R.bulkProblem({
      title: "Notice",
      body: "x".repeat(400),
      recipients: 3,
      channels: ["sms"],
      priority: "normal",
    })!,
    /320/,
  );
  assert.equal(
    R.bulkProblem({
      title: "Notice",
      body: "hello there",
      recipients: 3,
      channels: ["email"],
      priority: "normal",
    }),
    null,
  );
  assert.equal(R.groupSendProblem("TRAINER", "course", true), null);
  assert.match(R.groupSendProblem("TRAINER", "roles", true)!, /course you teach/);
  assert.match(R.groupSendProblem("STUDENT", "course", true)!, /can't send/);
  assert.equal(R.groupSendProblem("REGISTRAR", "roles", false), null);
  assert.match(R.scheduleRunProblem(m(0), now)!, /minute ahead/);
  assert.equal(R.scheduleRunProblem(m(120), now), null);
  assert.match(R.scheduleRunProblem(m(60 * 24 * 200), now)!, /180/);
  assert.equal(
    R.scheduledDue(
      [
        { status: "pending", runAt: m(-1) },
        { status: "pending", runAt: m(5) },
        { status: "sent", runAt: m(-1) },
      ],
      now,
    ).length,
    1,
  );
  const d = {
    priority: "urgent",
    status: "sent",
    channel: "in_app",
    createdAt: m(-300),
    escalatedAt: null,
  };
  assert.equal(R.escalationDue(d, null, now), true);
  assert.equal(R.escalationDue(d, m(-10), now), false);
  assert.equal(R.escalationDue({ ...d, createdAt: m(-60) }, null, now), false);
  assert.equal(R.escalationDue({ ...d, priority: "normal" }, null, now), false);
  assert.deepEqual(R.escalationRoles("STUDENT"), ["PROGRAMME_COORDINATOR", "REGISTRAR"]);
});
test("COM012/014–019: event notices in three languages; live reminder offsets; adapters", () => {
  for (const k of R.EVENT_KINDS)
    for (const l of R.LANGS) {
      const c = R.eventNotice(k, l, { title: "Maths", when: "in 1 hour", course: "Algebra" });
      assert.ok(c.title.length && c.body.length, `${k}/${l}`);
    }
  assert.match(R.eventNotice("exam", "sw", { title: "Hisabati", when: "kesho" }).title, /Kumbusho/);
  assert.match(R.eventNotice("exam", "xx", { title: "X", when: "now" }).title, /Exam reminder/);
  assert.equal(R.categoryOfEvent("access"), "security");
  assert.deepEqual(R.dueLiveOffsets(m(50), now, []), [60]);
  assert.deepEqual(R.dueLiveOffsets(m(8), now, []), [10]);
  assert.deepEqual(R.dueLiveOffsets(m(8), now, [10]), []);
  assert.deepEqual(R.dueLiveOffsets(m(90), now, []), []);
  assert.deepEqual(R.dueLiveOffsets(m(-1), now, []), []);
  assert.equal(R.whenLabel(m(5), now), "in 5 minutes");
  assert.equal(R.normaliseKenyanPhone("0712 345 678"), "+254712345678");
  assert.equal(R.normaliseKenyanPhone("12"), null);
  assert.equal(R.smsSegments("x".repeat(161)), 2);
  assert.match(R.emailProblem("bad", "s", "b")!, /not valid/);
  assert.match(R.emailProblem("a@b.co", "x\ny", "b")!, /one line/);
  assert.equal(R.emailProblem("a@b.co", "s", "b"), null);
  assert.match(
    R.pushSubscriptionProblem({
      endpoint: "http://x",
      p256dh: "k".repeat(30),
      authKey: "a".repeat(10),
    })!,
    /https/,
  );
  assert.equal(JSON.parse(R.pushPayload("T", "B", "/x")).url, "/x");
  assert.equal(JSON.parse(R.pushPayload("T", "B", "http://evil")).url, undefined);
});
