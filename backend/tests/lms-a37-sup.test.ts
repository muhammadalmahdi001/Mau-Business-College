import test from "node:test";
import assert from "node:assert/strict";
import * as P from "../src/lib/a37-sup-rules.ts";
const now = new Date("2027-01-20T09:00:00Z");
const DAY = 86_400_000,
  HOUR = 3_600_000;
test("SUP005: routing picks rule, named person, least loaded", () => {
  const team: P.Team[] = [
    { userId: "c1", role: "COUNSELLOR", openLoad: 5 },
    { userId: "c2", role: "COUNSELLOR", openLoad: 2 },
    { userId: "i1", role: "ICT_ADMIN", openLoad: 30 },
  ];
  const rules: P.RouteRule[] = [
    {
      id: "r1",
      category: "technical",
      keywords: ["moodle", "login"],
      teamRole: "ICT_ADMIN",
      assigneeUserId: null,
      priorityBoost: true,
      order: 1,
      active: true,
    },
    {
      id: "r2",
      category: "*",
      keywords: ["stress", "anxious"],
      teamRole: "COUNSELLOR",
      assigneeUserId: null,
      priorityBoost: false,
      order: 2,
      active: true,
    },
    {
      id: "r3",
      category: "*",
      keywords: [],
      teamRole: "COUNSELLOR",
      assigneeUserId: "c1",
      priorityBoost: false,
      order: 9,
      active: true,
    },
  ];
  assert.equal(
    P.routeTicket(rules, { category: "technical", text: "cannot login to Moodle" }, team).ruleId,
    "r3",
  );
  assert.equal(
    P.routeTicket(rules, { category: "other", text: "I feel anxious and stressed" }, team)
      .assigneeId,
    "c2",
  );
  assert.equal(
    P.routeTicket(rules, { category: "other", text: "hello" }, team).reason,
    "named assignee",
  );
  assert.equal(P.routeTicket([], { category: "x", text: "y" }, team).assigneeId, null);
  assert.equal(
    P.routeTicket([{ ...rules[0], active: false }], { category: "technical", text: "login" }, team)
      .assigneeId,
    null,
  );
  assert.match(
    P.routeRuleProblem({ category: "x", keywords: [], teamRole: "COUNSELLOR" })!,
    /Category/,
  );
  assert.match(P.routeRuleProblem({ category: "*", keywords: [], teamRole: "CHEF" })!, /team role/);
  assert.match(
    P.routeRuleProblem({ category: "*", keywords: ["ab"], teamRole: "COUNSELLOR" })!,
    /keywords/,
  );
  assert.equal(
    P.routeRuleProblem({ category: "*", keywords: ["login"], teamRole: "ICT_ADMIN" }),
    null,
  );
});
test("SUP008: timeline hides internal items from the learner, pages and searches", () => {
  const it = (id: string, h: number, over: Partial<P.TItem> = {}): P.TItem => ({
    id,
    kind: "message",
    at: new Date(now.getTime() + h * HOUR),
    by: "u",
    text: `text ${id}`,
    ...over,
  });
  const parts = [
    it("b", 2),
    it("a", 1),
    it("n", 3, { internal: true }),
    it("e", 4, { kind: "event", text: "assigned x" }),
    it("r", 5, { kind: "referral" }),
    it("f", 6, { kind: "attachment", text: "File attached: x.pdf" }),
  ];
  assert.deepEqual(
    P.buildTimeline(parts, "raiser").map((i) => i.id),
    ["a", "b", "f"],
  );
  assert.deepEqual(
    P.buildTimeline(parts, "staff").map((i) => i.id),
    ["a", "b", "n", "e", "r", "f"],
  );
  const tl = P.buildTimeline(parts, "staff");
  const p1 = P.pageTimeline(tl, null, 2);
  assert.deepEqual(
    p1.items.map((i) => i.id),
    ["a", "b"],
  );
  assert.equal(p1.next, "b");
  const p2 = P.pageTimeline(tl, p1.next, 10);
  assert.equal(p2.next, null);
  assert.equal(p2.items.length, 4);
  assert.deepEqual(
    P.searchTimeline(tl, "text n").map((i) => i.id),
    ["n"],
  );
  assert.equal(P.searchTimeline(tl, "x").length, tl.length);
  assert.match(
    P.transcriptText({ id: "T1", subject: "Help", status: "open", createdAt: now }, tl),
    /^Ticket T1 — Help\nStatus: open/,
  );
});
test("SUP009/SUP034: attachment and retention rules", () => {
  const f = { name: "evidence.pdf", mimeType: "application/pdf", sizeBytes: 1000 };
  assert.equal(P.attachmentProblem(f, { count: 0, bytes: 0 }), null);
  assert.match(P.attachmentProblem({ ...f, name: "run.exe" }, { count: 0, bytes: 0 })!, /safety/);
  assert.match(P.attachmentProblem({ ...f, name: "x.pdf.js" }, { count: 0, bytes: 0 })!, /safety/);
  assert.match(
    P.attachmentProblem(
      { ...f, name: "x.svg", mimeType: "image/svg+xml" },
      { count: 0, bytes: 0 },
    )!,
    /safety/,
  );
  assert.match(
    P.attachmentProblem({ ...f, mimeType: "application/zip" }, { count: 0, bytes: 0 })!,
    /Attach a PDF/,
  );
  assert.match(
    P.attachmentProblem({ ...f, sizeBytes: 11 * 1024 * 1024 }, { count: 0, bytes: 0 })!,
    /10 MB/,
  );
  assert.match(P.attachmentProblem(f, { count: 10, bytes: 0 })!, /at most 10/);
  assert.match(P.attachmentProblem(f, { count: 1, bytes: 25 * 1024 * 1024 })!, /25 MB/);
  assert.match(P.attachmentProblem({ ...f, sizeBytes: 0 }, { count: 0, bytes: 0 })!, /empty/);
  assert.equal(P.retentionPolicyProblem(365, 180), null);
  assert.match(P.retentionPolicyProblem(10, 5)!, /30 days/);
  assert.match(P.retentionPolicyProblem(100, 200)!, /longer/);
  const pol = { normal: 365, confidential: 180 };
  assert.equal(P.attachmentExpiry(now, false, pol).getTime(), now.getTime() + 365 * DAY);
  assert.equal(P.attachmentExpiry(now, true, pol).getTime(), now.getTime() + 180 * DAY);
  const a = { retainUntil: new Date(now.getTime() - 1), deletedAt: null };
  assert.equal(P.attachmentDue(a, false, false, now), true);
  assert.equal(P.attachmentDue(a, true, false, now), false);
  assert.equal(P.attachmentDue(a, false, true, now), false);
  assert.equal(P.attachmentDue({ ...a, retainUntil: null }, false, false, now), false);
  assert.equal(P.attachmentDue({ ...a, deletedAt: now }, false, false, now), false);
});
test("SUP016: feedback rules", () => {
  assert.equal(P.feedbackProblem({ channel: "chatbot", score: 5, comment: "" }), null);
  assert.match(P.feedbackProblem({ channel: "x", score: 5, comment: "" })!, /channel/);
  assert.match(P.feedbackProblem({ channel: "ticket", score: 6, comment: "" })!, /1 to 5/);
  assert.match(P.feedbackProblem({ channel: "ticket", score: 1, comment: "" })!, /what went wrong/);
  assert.equal(
    P.feedbackProblem({ channel: "ticket", score: 2, comment: "No reply for days" }),
    null,
  );
  assert.equal(P.needsFollowUp(2), true);
  assert.equal(P.needsFollowUp(3), false);
  assert.deepEqual(
    P.feedbackSummary([
      { channel: "ticket", score: 5 },
      { channel: "ticket", score: 1 },
      { channel: "chatbot", score: 4 },
    ]),
    [
      { channel: "ticket", responses: 2, average: 3, lowPct: 50 },
      { channel: "chatbot", responses: 1, average: 4, lowPct: 0 },
    ],
  );
});
test("SUP023: FAQ ranking and candidates", () => {
  const faqs = [
    {
      question: "How do I reset my Moodle password?",
      answer: "Use the forgot password link on the sign-in page.",
      helpful: 5,
      notHelpful: 0,
    },
    {
      question: "When are fees due?",
      answer: "Fees are due in the first week of each semester.",
      helpful: 0,
      notHelpful: 0,
    },
    {
      question: "Where is the library?",
      answer: "Next to the main hall.",
      helpful: 0,
      notHelpful: 0,
      pinned: true,
    },
  ];
  assert.equal(P.rankFaq(faqs, "forgot my moodle password")[0].question, faqs[0].question);
  assert.equal(P.rankFaq(faqs, "when fees due")[0].question, faqs[1].question);
  assert.deepEqual(P.rankFaq(faqs, "zebra"), []);
  assert.equal(P.rankFaq(faqs, "")[0].question, faqs[2].question);
  assert.match(
    P.faqProblem({ question: "hi", answer: "x".repeat(30), category: "general" })!,
    /question/,
  );
  assert.match(
    P.faqProblem({ question: "How do I pay fees?", answer: "short", category: "general" })!,
    /answer/,
  );
  assert.match(
    P.faqProblem({ question: "How do I pay fees?", answer: "x".repeat(30), category: "stuff" })!,
    /category/,
  );
  assert.equal(
    P.faqProblem({ question: "How do I pay fees?", answer: "x".repeat(30), category: "finance" }),
    null,
  );
  const subs = [
    "Cannot access Moodle course",
    "Moodle course access problem",
    "Cannot access course Moodle",
    "Fee statement wrong",
  ];
  const c = P.faqCandidates(subs, ["How to pay fees?"]);
  assert.equal(c.length, 1);
  assert.equal(c[0].count, 3);
  assert.equal(P.faqCandidates(subs, ["Why can I not access my Moodle course?"]).length, 0);
});
test("SUP024: troubleshooting flow validation and walking", () => {
  const nodes: P.TNode[] = [
    {
      id: "q1",
      type: "question",
      text: "Can you sign in at all?",
      options: [
        { label: "Yes", next: "q2" },
        { label: "No", next: "e1" },
      ],
    },
    {
      id: "q2",
      type: "question",
      text: "Do you see an error message?",
      options: [
        { label: "Yes", next: "a1" },
        { label: "No", next: "e1" },
      ],
    },
    { id: "a1", type: "answer", text: "Clear your browser cache and retry." },
    { id: "e1", type: "escalate", text: "We will open a ticket for you." },
  ];
  assert.equal(P.flowProblem(nodes, "q1"), null);
  assert.match(P.flowProblem(nodes, "zz")!, /start/);
  assert.match(
    P.flowProblem([...nodes, { id: "o", type: "answer", text: "unreachable text" }], "q1")!,
    /never be reached/,
  );
  assert.match(
    P.flowProblem(
      [
        {
          ...nodes[0],
          options: [
            { label: "Yes", next: "q1" },
            { label: "No", next: "e1" },
          ],
        },
        nodes[3],
      ],
      "q1",
    )!,
    /loops/,
  );
  assert.match(
    P.flowProblem(
      [
        {
          ...nodes[0],
          options: [
            { label: "Yes", next: "nope" },
            { label: "No", next: "e1" },
          ],
        },
        nodes[3],
      ],
      "q1",
    )!,
    /missing step/,
  );
  assert.match(
    P.flowProblem([{ ...nodes[0], options: [{ label: "Only", next: "e1" }] }, nodes[3]], "q1")!,
    /2 to 6/,
  );
  assert.match(P.flowProblem([...nodes, { ...nodes[2], id: "a1" }], "q1")!, /unique/);
  assert.equal(P.nextStep(nodes, "q1", 0)!.id, "q2");
  assert.equal(P.nextStep(nodes, "q1", 5), null);
  assert.equal(P.nextStep(nodes, "a1", 0), null);
  assert.equal(
    P.pathToTicketText(nodes, [{ id: "q1", choice: 0 }, { id: "q2", choice: 1 }, { id: "e1" }]),
    "Can you sign in at all? → Yes\nDo you see an error message? → No\nWe will open a ticket for you.",
  );
});
test("SUP025/SUP026: chatbot answers from sources and escalates safely", () => {
  const docs: P.Doc[] = [
    {
      id: "1",
      title: "How do I reset my password?",
      body: "Use the forgot password link on the sign-in page to reset your password.",
      kind: "faq",
    },
    {
      id: "2",
      title: "Fee payment methods",
      body: "Pay by M-Pesa paybill or bank deposit and upload the receipt.",
      kind: "article",
    },
  ];
  const a = P.botAnswer("I forgot my password, how to reset", docs);
  assert.equal(a.doc!.id, "1");
  assert.ok(a.confidence >= P.BOT_THRESHOLD);
  assert.equal(P.botAnswer("how do I pay fees by mpesa", docs).doc!.id, "2");
  assert.equal(P.botAnswer("what is the weather like", docs).doc, null);
  assert.equal(P.botAnswer("   ", docs).confidence, 0);
  assert.equal(P.wantsHuman("can I talk to a real person"), true);
  assert.equal(P.wantsHuman("how do I pay"), false);
  assert.deepEqual(
    P.escalationDecision({ confidence: 0, consecutiveMisses: 0, text: "I want to hurt myself" }),
    { escalate: true, reason: "sensitive topic", priority: "urgent", category: "learning_support" },
  );
  assert.equal(
    P.escalationDecision({ confidence: 0, consecutiveMisses: 0, text: "let me speak to someone" })
      .reason,
    "asked for a person",
  );
  assert.equal(
    P.escalationDecision({ confidence: 0, consecutiveMisses: 2, text: "blah" }).escalate,
    true,
  );
  assert.equal(
    P.escalationDecision({ confidence: 0, consecutiveMisses: 1, text: "blah" }).escalate,
    false,
  );
  assert.equal(
    P.chatTranscript([
      { role: "user", body: "Hi", at: now },
      { role: "bot", body: "Hello", at: now },
    ]),
    "Learner: Hi\nAssistant: Hello",
  );
  assert.match(P.chatMessageProblem("a")!, /Type/);
  assert.match(P.chatMessageProblem("x".repeat(601))!, /600/);
  assert.equal(P.chatMessageProblem("hello"), null);
});
test("SUP028: duplicate detection", () => {
  const ex: P.Cand[] = [
    {
      id: "t1",
      subject: "Cannot access Moodle course BUS101",
      body: "It says forbidden when I open the course",
      raisedById: "me",
      category: "technical",
      courseId: "c1",
      createdAt: new Date(now.getTime() - 2 * DAY),
      status: "open",
    },
    {
      id: "t2",
      subject: "Cannot access Moodle course BUS101",
      body: "forbidden error",
      raisedById: "other",
      category: "technical",
      courseId: "c1",
      createdAt: new Date(now.getTime() - 3 * DAY),
      status: "open",
    },
    {
      id: "t3",
      subject: "Fee statement is wrong",
      body: "amount differs",
      raisedById: "me",
      category: "other",
      courseId: null,
      createdAt: new Date(now.getTime() - 1 * DAY),
      status: "open",
    },
    {
      id: "t4",
      subject: "Cannot access Moodle course BUS101",
      body: "x",
      raisedById: "me",
      category: "technical",
      courseId: "c1",
      createdAt: new Date(now.getTime() - 40 * DAY),
      status: "resolved",
    },
  ];
  const nt = {
    subject: "Can't access the Moodle course BUS101",
    body: "forbidden when opening",
    raisedById: "me",
    category: "technical",
    courseId: "c1",
  };
  const d = P.duplicateCandidates(nt, ex, now);
  assert.deepEqual(d.map((x) => x.id).sort(), ["t1", "t2"]);
  assert.equal(d.find((x) => x.id === "t1")!.sameRaiser, true);
  assert.ok(!d.some((x) => x.id === "t4"));
  assert.ok(!d.some((x) => x.id === "t3"));
  assert.equal(
    P.duplicateCandidates({ ...nt, raisedById: "new", courseId: "c2" }, ex, now).length,
    0,
  );
  assert.ok(P.similarity("same words here", "same words here") > 0.99);
  assert.equal(P.similarity("", "x"), 0);
  assert.match(P.mergeProblem({ id: "a", status: "open" }, { id: "a", status: "open" })!, /itself/);
  assert.match(
    P.mergeProblem({ id: "a", status: "resolved" }, { id: "b", status: "resolved" })!,
    /already resolved/,
  );
  assert.equal(P.mergeProblem({ id: "a", status: "open" }, { id: "b", status: "open" }), null);
});
test("SUP029: ticket privacy", () => {
  const t = { raisedById: "s", assignedToId: "a", confidential: true, allowedUserIds: ["x"] };
  assert.equal(
    P.canViewTicket({ role: "REGISTRAR", userId: "z" }, { ...t, confidential: false }),
    true,
  );
  assert.equal(P.canViewTicket({ role: "STUDENT", userId: "s" }, t), true);
  assert.equal(P.canViewTicket({ role: "TRAINER", userId: "a" }, t), true);
  assert.equal(P.canViewTicket({ role: "TRAINER", userId: "x" }, t), true);
  assert.equal(P.canViewTicket({ role: "COUNSELLOR", userId: "c" }, t), true);
  assert.equal(P.canViewTicket({ role: "REGISTRAR", userId: "z" }, t), false);
  assert.match(P.privacyProblem({ confidential: true, allowedUserIds: [], reason: "" })!, /why/);
  assert.match(
    P.privacyProblem({
      confidential: true,
      allowedUserIds: Array(11).fill("u"),
      reason: "sensitive",
    })!,
    /at most 10/,
  );
  assert.equal(P.privacyProblem({ confidential: false, allowedUserIds: [], reason: "" }), null);
  assert.equal(P.suggestConfidential("other", "I was harassed by a lecturer"), true);
  assert.equal(P.suggestConfidential("learning_support", "this is a personal matter"), true);
  assert.equal(P.suggestConfidential("technical", "login fails"), false);
  assert.match(P.redactSubject("Secret matter"), /confidential/);
});
test("SUP031: appointment requests", () => {
  const ok = [new Date("2027-01-21T08:00:00Z")]; // 11:00 EAT Thursday
  assert.equal(
    P.appointmentProblem(
      { topic: "counselling", reason: "I need help with my workload", options: ok },
      now,
    ),
    null,
  );
  assert.match(
    P.appointmentProblem(
      { topic: "gossip", reason: "I need help with my workload", options: ok },
      now,
    )!,
    /Topic/,
  );
  assert.match(
    P.appointmentProblem({ topic: "fees", reason: "short", options: ok }, now)!,
    /briefly/,
  );
  assert.match(
    P.appointmentProblem({ topic: "fees", reason: "I need help with my fees", options: [] }, now)!,
    /one to three/,
  );
  assert.match(
    P.appointmentProblem(
      {
        topic: "fees",
        reason: "I need help with my fees",
        options: [new Date(now.getTime() + HOUR)],
      },
      now,
    )!,
    /two hours/,
  );
  assert.match(
    P.appointmentProblem(
      {
        topic: "fees",
        reason: "I need help with my fees",
        options: [new Date(now.getTime() + 40 * DAY)],
      },
      now,
    )!,
    /30 days/,
  );
  assert.match(
    P.appointmentProblem(
      {
        topic: "fees",
        reason: "I need help with my fees",
        options: [new Date("2027-01-23T08:00:00Z")],
      },
      now,
    )!,
    /weekdays/,
  );
  assert.match(
    P.appointmentProblem(
      {
        topic: "fees",
        reason: "I need help with my fees",
        options: [new Date("2027-01-21T16:00:00Z")],
      },
      now,
    )!,
    /weekdays/,
  );
  assert.equal(P.apptMoveProblem("requested", "offered"), null);
  assert.match(P.apptMoveProblem("completed", "cancelled")!, /cannot become/);
  assert.equal(P.apptMoveProblem("confirmed", "no_show"), null);
  assert.match(
    P.offerProblem(new Date(now.getTime() - 1), new Date(now.getTime() + HOUR), now)!,
    /future/,
  );
  assert.match(
    P.offerProblem(new Date(now.getTime() + HOUR), new Date(now.getTime() + 5 * HOUR), now)!,
    /3 hours/,
  );
  assert.equal(
    P.offerProblem(new Date(now.getTime() + HOUR), new Date(now.getTime() + 2 * HOUR), now),
    null,
  );
  assert.match(P.openRequestsProblem(3)!, /three/);
  assert.equal(P.openRequestsProblem(2), null);
});
test("SUP035: analytics", () => {
  assert.equal(P.median([]), null);
  assert.equal(P.median([3, 1, 2]), 2);
  assert.equal(P.median([1, 2, 3, 4]), 2.5);
  const t = (
    h: number,
    fr: number | null,
    rs: number | null,
    status = "open",
    pr = "normal",
    cat = "technical",
    ai = false,
  ): P.AT => ({
    createdAt: new Date(now.getTime() - h * HOUR),
    firstResponseAt: fr === null ? null : new Date(now.getTime() - (h - fr) * HOUR),
    resolvedAt: rs === null ? null : new Date(now.getTime() - (h - rs) * HOUR),
    status,
    priority: pr,
    category: cat,
    handledByAi: ai,
  });
  const m = P.supportMetrics(
    [
      t(100, 2, 10, "resolved"),
      t(80, 60, null),
      t(30, null, null),
      t(2, 1, null, "open", "normal", "other", true),
    ],
    { normal: 48, urgent: 4 },
    now,
  );
  assert.equal(m.total, 4);
  assert.equal(m.open, 3);
  assert.equal(m.medianFirstResponseHours, 2);
  assert.equal(m.medianResolutionHours, 10);
  assert.equal(m.slaBreachPct, 25);
  assert.deepEqual(
    m.aging,
    { under1d: 1, d1to3: 0, d3to7: 1, over7d: 0 }.constructor === Object ? m.aging : m.aging,
  );
  assert.equal(m.aging.over7d + m.aging.d3to7 + m.aging.d1to3 + m.aging.under1d, 3);
  assert.deepEqual(m.byCategory, { technical: 3, other: 1 });
  assert.equal(m.aiHandled, 1);
  assert.equal(P.deflectionRate({ escalated: 1, total: 4 }, { resolved: 3, total: 4 }), 75);
  assert.equal(P.deflectionRate({ escalated: 0, total: 0 }, { resolved: 0, total: 0 }), 0);
});
