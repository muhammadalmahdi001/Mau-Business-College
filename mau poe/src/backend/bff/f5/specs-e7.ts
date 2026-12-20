import * as F from "./fields";
import { portfolioCriteria } from "./helpers";
import { sum, yesNo, type Feature, type X } from "./kit";

/* Batch F11 (seventh part): notifications. Each of these shows exactly what would be sent, and to whom, before
 * anything goes out. Names, programmes, due dates and missing evidence come from the stored portfolio, so the person
 * previewing a message never retypes what the system already knows. */

const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
const list = (title: string, items: string[] | undefined) =>
  items && items.length ? [{ title, items }] : undefined;
const nums = (items: unknown): number[] =>
  (Array.isArray(items) ? items : []).map((x) => Number(x)).filter((x) => Number.isFinite(x));
const firstName = (full: string) => (full || "").trim().split(/\s+/)[0] || full;
const message = (subject: string, body: string) => [
  { title: `Subject: ${subject}`, items: body.split("\n").filter((l) => l.trim()) },
];

const learnerName = (x: X, portfolioId: string): string =>
  x.nameOf(x.portfolio(portfolioId).learnerId);
const dueOn = (x: X, portfolioId: string): string | undefined => {
  const p: any = x.portfolio(portfolioId);
  return p.dueAt ? String(p.dueAt).slice(0, 10) : undefined;
};
const programmeTitle = (x: X, portfolioId: string): string => {
  const p = x.portfolio(portfolioId);
  return (p as any).programmeTitle ?? p.programmeId;
};

const ALL_STAFF = ["coordinator", "assessor", "trainer", "verifier", "admin"] as const;

export const SPECS_E7: Feature[] = [
  {
    code: "POE-NOT-001",
    screen: "records",
    group: "notify",
    title: "Preview: portfolio created message",
    personas: [...ALL_STAFF],
    purpose:
      "Shows the message a learner receives when a portfolio is created. It never includes anything sensitive and carries a key that stops it being sent twice.",
    fields: [
      F.portfolio(),
      F.yes("recipientIsLearner", "The message goes to the learner", { initial: true }),
    ],
    build: (v, x) => ({
      recipientIsLearner: v.recipientIsLearner !== false,
      portfolio: {
        id: v.portfolioId,
        learnerName: learnerName(x, v.portfolioId),
        programmeTitle: programmeTitle(x, v.portfolioId),
        dueOn: dueOn(x, v.portfolioId),
        unitCount: x.portfolio(v.portfolioId).unitIds?.length ?? 0,
      },
    }),
    summarise: (o: any) =>
      sum(
        "Preview ready.",
        "neutral",
        [["Duplicate-proof key", o.dedupeKey]],
        message(o.subject, o.body),
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio, recipientIsLearner: true }),
  },
  {
    code: "POE-NOT-002",
    screen: "records",
    group: "notify",
    title: "Preview: missing evidence reminder",
    personas: [...ALL_STAFF],
    purpose:
      "Builds a reminder listing, unit by unit, the required criteria that still have no evidence. Nothing is sent if nothing is missing.",
    fields: [
      F.portfolio(),
      F.num("maxUnitsListed", "Most units to list", {
        required: false,
        min: 1,
        max: 20,
        initial: 5,
      }),
    ],
    build: (v, x) => {
      const p = x.portfolio(v.portfolioId);
      const covered = new Set(
        x
          .evidenceOf(p.id)
          .filter((e) => !["withdrawn", "rejected"].includes(e.status as string))
          .flatMap((e) => e.criterionIds ?? []),
      );
      const byUnit = new Map<string, number>();
      for (const k of portfolioCriteria(x, p.id)) {
        if (k.required && !covered.has(k.id)) byUnit.set(k.unitId, (byUnit.get(k.unitId) ?? 0) + 1);
      }
      return {
        learnerFirstName: firstName(x.nameOf(p.learnerId)),
        maxUnitsListed: v.maxUnitsListed,
        missing: [...byUnit].map(([unitId, criteriaCount]) => ({
          unitCode: x.unit(unitId).code,
          criteriaCount,
        })),
      };
    },
    summarise: (o: any) =>
      o.send
        ? sum(
            `A reminder would be sent for ${n(o.totalMissingCriteria, "criterion", "criteria")}.`,
            "warning",
            undefined,
            message(o.subject, o.body),
          )
        : sum("Nothing is missing, so no reminder would be sent.", "success"),
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio, maxUnitsListed: 5 }),
  },
  {
    code: "POE-NOT-003",
    screen: "records",
    group: "notify",
    title: "Preview: deadline reminder",
    personas: [...ALL_STAFF],
    purpose:
      "Works out whether a deadline reminder is due today, how urgent it should sound, and avoids repeating one already sent.",
    fields: [
      F.portfolio({ required: false, label: "Portfolio (to read its due date)" }),
      F.date("dueOn", "Due on", {
        required: false,
        help: "Leave empty to use the portfolio’s due date.",
      }),
      F.yes("submitted", "It has already been submitted"),
      F.lines("remindersAtDays", "Remind this many days before", {
        required: false,
        help: "One number per line. Default is 14, 7, 3 and 1.",
      }),
      F.lines("alreadySentDays", "Reminders already sent (days before)", { required: false }),
    ],
    build: (v, x) => ({
      dueOn: v.dueOn || (v.portfolioId ? dueOn(x, v.portfolioId) : undefined) || x.today,
      asOf: x.today,
      submitted: !!v.submitted,
      remindersAtDays: nums(v.remindersAtDays).length ? nums(v.remindersAtDays) : undefined,
      alreadySentDays: nums(v.alreadySentDays),
    }),
    summarise: (o: any) =>
      sum(
        o.send
          ? `Send ${o.tone === "urgent" ? "an" : "a"} ${o.tone} reminder (${n(o.daysLeft, "day")} left).`
          : "No reminder is due today.",
        o.tone === "urgent" || o.tone === "overdue" ? "warning" : "neutral",
        o.reminderDay != null
          ? [["Reminder band", o.reminderDay < 0 ? "Overdue" : `${o.reminderDay} days before`]]
          : undefined,
      ),
    sample: (s) => ({ dueOn: s.inDays(3), submitted: false }),
  },
  {
    code: "POE-NOT-004",
    screen: "records",
    group: "notify",
    title: "Preview: evidence returned message",
    personas: ["assessor", "trainer", "coordinator", "admin"],
    purpose:
      "Builds the message telling a learner which evidence items an assessor has sent back and what to change in each.",
    fields: [
      F.portfolio(),
      F.rows("returnedItems", "Evidence returned", [
        F.evidence(),
        F.text("comment", "What to change"),
      ]),
    ],
    build: (v, x) => ({
      learnerFirstName: firstName(learnerName(x, v.portfolioId)),
      assessorName: x.nameOf(x.actorId),
      returnedItems: v.returnedItems.map((r: any) => ({
        title: x.evidence(r.evidenceId).title,
        comment: r.comment,
      })),
    }),
    summarise: (o: any) =>
      sum(`${n(o.itemCount, "item")} listed.`, "neutral", undefined, message(o.subject, o.body)),
    subject: (v) => v.portfolioId,
    sample: (s) => ({
      portfolioId: s.portfolio,
      returnedItems: [
        { evidenceId: s.evidence, comment: "Please retake the photo with the joint in focus." },
      ],
    }),
  },
  {
    code: "POE-NOT-005",
    screen: "records",
    group: "notify",
    title: "Preview: decision message",
    personas: ["assessor", "coordinator", "admin"],
    purpose:
      "Builds the message a learner gets about a decision. A recommendation is worded as provisional; only a final decision is called an official result.",
    fields: [
      F.portfolio(),
      F.unit(),
      F.pick("status", "Status of the decision", [
        ["recommended", "Recommended (not yet final)"],
        ["final", "Final"],
        ["corrected", "Corrected"],
      ]),
      F.text("outcomeLabel", "Outcome in words", { help: "For example Competent." }),
    ],
    build: (v, x) => ({
      learnerFirstName: firstName(learnerName(x, v.portfolioId)),
      status: v.status,
      unitCode: x.unit(v.unitId).code,
      outcomeLabel: v.outcomeLabel,
    }),
    summarise: (o: any) =>
      sum(
        o.officialResult
          ? "This is worded as an official result."
          : "This is worded as provisional.",
        o.officialResult ? "success" : "neutral",
        undefined,
        message(o.subject, o.body),
      ),
    subject: (v) => v.portfolioId,
    sample: (s) => ({
      portfolioId: s.portfolio,
      unitId: s.unit,
      status: "recommended",
      outcomeLabel: "Competent",
    }),
  },
  {
    code: "POE-NOT-006",
    screen: "records",
    group: "notify",
    title: "Preview: assessor’s new assignments message",
    personas: ["coordinator", "admin", "assessor"],
    purpose:
      "Builds the message telling an assessor which portfolios have been assigned to them and the nearest due date.",
    fields: [
      F.staff({ id: "assessorId", label: "Assessor" }),
      F.rows("portfolios", "Portfolios assigned", [F.portfolio()]),
    ],
    build: (v, x) => ({
      assessorName: x.nameOf(v.assessorId),
      portfolios: v.portfolios.map((r: any) => ({
        id: r.portfolioId,
        programme: programmeTitle(x, r.portfolioId),
        dueOn: dueOn(x, r.portfolioId),
      })),
    }),
    summarise: (o: any) =>
      sum(
        `${n(o.count, "portfolio")} listed${o.nearestDue ? `, nearest due ${o.nearestDue}` : ""}.`,
        "neutral",
        undefined,
        message(o.subject, o.body),
      ),
    sample: (s) => ({ assessorId: s.assessor, portfolios: [{ portfolioId: s.portfolio }] }),
  },
  {
    code: "POE-NOT-007",
    screen: "records",
    group: "notify",
    title: "Preview: new submissions digest",
    personas: ["coordinator", "admin", "assessor"],
    purpose:
      "Groups recent submissions into a single digest for an assessor and says whether it should be sent now or has already gone.",
    fields: [
      F.staff({ id: "assessorId", label: "Assessor" }),
      F.num("digestWindowMin", "Gather submissions from the last (minutes)", {
        min: 1,
        max: 10080,
        initial: 60,
      }),
      F.lines("sentDigests", "Digests already sent (keys)", { required: false }),
      F.rows("submissions", "Submissions", [
        F.portfolio(),
        F.yes("resubmission", "It is a resubmission"),
        F.when("submittedAt", "Submitted at"),
      ]),
    ],
    build: (v, x) => ({
      assessorId: v.assessorId,
      asOf: x.now.toISOString(),
      digestWindowMin: v.digestWindowMin,
      sentDigests: v.sentDigests ?? [],
      submissions: v.submissions.map((s: any) => ({
        portfolioId: s.portfolioId,
        resubmission: !!s.resubmission,
        submittedAt: s.submittedAt.length === 16 ? `${s.submittedAt}:00.000Z` : s.submittedAt,
      })),
    }),
    summarise: (o: any) =>
      o.send
        ? sum(
            `Send one digest: ${n(o.firstSubmissions, "new submission")} and ${n(o.resubmissions, "resubmission")}.`,
            "neutral",
            [["Digest key", o.dedupeKey ?? ""]],
            o.subject ? [{ title: `Subject: ${o.subject}`, items: [] }] : undefined,
          )
        : sum("Nothing to send.", "neutral"),
    subject: (v) => v.portfolioId,
    sample: (s) => ({
      assessorId: s.assessor,
      digestWindowMin: 600,
      submissions: [
        {
          portfolioId: s.portfolio,
          resubmission: false,
          submittedAt: new Date().toISOString().slice(0, 16),
        },
      ],
    }),
  },
  {
    code: "POE-NOT-008",
    screen: "records",
    group: "notify",
    title: "Preview: sampling task message",
    personas: ["coordinator", "admin", "verifier"],
    purpose:
      "Builds the message telling a verifier about a sampling task: the period, how many portfolios and evidence items, and the due date.",
    fields: [
      F.staff({ id: "verifierId", label: "Verifier" }),
      F.text("period", "Period", { help: "For example 2026 Term 3." }),
      F.date("dueOn", "Due on"),
      F.num("sampledPortfolios", "Portfolios to check", { min: 0 }),
      F.num("sampledEvidence", "Evidence items to check", { min: 0 }),
    ],
    build: (v, x) => ({
      verifierName: x.nameOf(v.verifierId),
      plan: { period: v.period, dueOn: v.dueOn },
      sampledPortfolios: v.sampledPortfolios,
      sampledEvidence: v.sampledEvidence,
    }),
    summarise: (o: any) => sum("Preview ready.", "neutral", undefined, message(o.subject, o.body)),
    sample: (s) => ({
      verifierId: s.verifier,
      period: "2026 Term 3",
      dueOn: s.inDays(14),
      sampledPortfolios: 4,
      sampledEvidence: 20,
    }),
  },
  {
    code: "POE-NOT-009",
    screen: "records",
    group: "notify",
    title: "Remind staff about overdue actions",
    personas: ["admin"],
    purpose:
      "Finds corrective actions that are overdue and who would be reminded at which level. A practice run only shows who, and sends nothing.",
    fields: [F.yes("dryRun", "Practice run (send nothing)", { initial: true })],
    build: (v) => ({ dryRun: v.dryRun !== false }),
    summarise: (o: any, v, x) =>
      sum(
        o.notified.length
          ? `${n(o.notified.length, "reminder")} ${v.dryRun === false ? "sent" : "would be sent"}.`
          : "No reminders are due.",
        o.notified.length ? "warning" : "success",
        [["Skipped (already reminded recently)", String(o.skipped)]],
        list(
          "Who",
          o.notified.map(
            (r: any) =>
              `${r.actionId}: level ${r.level} to ${r.to.map((id: string) => x.nameOf(id)).join(", ")}`,
          ),
        ),
      ),
    sample: () => ({ dryRun: true }),
  },
  {
    code: "POE-NOT-010",
    screen: "records",
    group: "notify",
    title: "Integration failure alerts",
    personas: [...ALL_STAFF],
    purpose:
      "Decides when repeated failures of a connected service should raise a warning or a critical alert, and skips ones already reported.",
    fields: [
      F.num("notifyAfterConsecutive", "Alert after this many failures in a row", {
        required: false,
        min: 1,
        max: 50,
        initial: 3,
      }),
      F.lines("alreadyNotified", "Services already reported", { required: false }),
      F.rows("failures", "Failures", [
        F.text("integration", "Service"),
        F.when("at", "When"),
        F.yes("transient", "Probably temporary"),
        F.num("consecutive", "Failures in a row", { min: 1, max: 999 }),
      ]),
    ],
    build: (v) => ({
      notifyAfterConsecutive: v.notifyAfterConsecutive,
      alreadyNotified: v.alreadyNotified ?? [],
      failures: v.failures.map((f: any) => ({
        integration: f.integration,
        at: f.at.length === 16 ? `${f.at}:00.000Z` : f.at,
        transient: !!f.transient,
        consecutive: f.consecutive,
      })),
    }),
    summarise: (o: any[]) =>
      yesNo(
        o.length === 0,
        "No alert is needed.",
        `${n(o.length, "alert")} to send.`,
        o.map((a) => [a.integration, `${a.level}: ${a.message}`] as [string, string]),
      ),
    sample: (s) => ({
      notifyAfterConsecutive: 3,
      failures: [
        { integration: "Email service", at: `${s.today}T08:00`, transient: true, consecutive: 5 },
      ],
    }),
  },
  {
    code: "POE-NOT-014",
    screen: "records",
    group: "notify",
    title: "Fill in a message template",
    personas: ["coordinator", "admin"],
    purpose:
      "Fills a message template with real values and refuses placeholders that are not on its approved list, so nothing unexpected leaks into a message.",
    fields: [
      F.text("id", "Template name"),
      F.text("subject", "Subject"),
      F.area("body", "Message", {
        help: "Put placeholders in double curly brackets, for example {{firstName}}.",
      }),
      F.lines("allowedVars", "Placeholders allowed"),
      F.rows("vars", "Values to put in", [F.text("name", "Placeholder"), F.text("value", "Value")]),
    ],
    build: (v) => ({
      template: { id: v.id, subject: v.subject, body: v.body, allowedVars: v.allowedVars },
      vars: Object.fromEntries(v.vars.map((r: any) => [r.name, r.value])),
    }),
    summarise: (o: any) =>
      sum("Message filled in.", "success", undefined, message(o.subject, o.body)),
    sample: () => ({
      id: "welcome",
      subject: "Welcome, {{firstName}}",
      body: "Hello {{firstName}}, your portfolio is ready.",
      allowedVars: ["firstName"],
      vars: [{ name: "firstName", value: "Amina" }],
    }),
  },
  {
    code: "POE-NOT-017",
    screen: "records",
    group: "notify",
    title: "Should a failed message be retried?",
    personas: [...ALL_STAFF],
    purpose:
      "Decides whether a failed message should be retried, how long to wait, or whether it should be set aside after too many tries.",
    fields: [
      F.num("attempt", "Attempt that just failed", { min: 1, max: 100 }),
      F.num("maxAttempts", "Most attempts allowed", {
        required: false,
        min: 1,
        max: 100,
        initial: 5,
      }),
      F.num("baseDelaySec", "First wait (seconds)", {
        required: false,
        min: 1,
        max: 3600,
        initial: 30,
      }),
      F.num("maxDelaySec", "Longest wait (seconds)", {
        required: false,
        min: 1,
        max: 86400,
        initial: 3600,
      }),
      F.yes("transient", "The failure looks temporary (for example a timeout)"),
    ],
    build: (v) => ({
      attempt: v.attempt,
      maxAttempts: v.maxAttempts,
      baseDelaySec: v.baseDelaySec,
      maxDelaySec: v.maxDelaySec,
      error: { transient: !!v.transient },
      seed: 1,
    }),
    summarise: (o: any) =>
      o.retry
        ? sum(`Retry in about ${o.delaySec} seconds.`, "neutral")
        : sum(
            o.deadLetter
              ? "Give up and set the message aside for a person to look at."
              : "Do not retry.",
            "warning",
          ),
    sample: () => ({
      attempt: 2,
      maxAttempts: 5,
      baseDelaySec: 30,
      maxDelaySec: 3600,
      transient: true,
    }),
  },
  {
    code: "POE-NOT-018",
    screen: "records",
    group: "notify",
    title: "Stop a message being sent twice",
    personas: [...ALL_STAFF],
    purpose:
      "Makes a duplicate-proof key for a message from who, what and which item it is about, and says whether it has already been sent.",
    fields: [
      F.text("recipientId", "Recipient"),
      F.text("template", "Kind of message"),
      F.text("entityId", "What it is about (portfolio or item number)"),
      F.text("windowKey", "Time window", {
        required: false,
        help: "For example the week or day, so a weekly reminder can repeat.",
      }),
      F.lines("sentKeys", "Keys already sent", { required: false }),
    ],
    build: (v) => ({
      recipientId: v.recipientId,
      template: v.template,
      entityId: v.entityId,
      windowKey: v.windowKey || undefined,
      sentKeys: v.sentKeys ?? [],
    }),
    summarise: (o: any) =>
      sum(
        o.send ? "Not sent before. It may go." : "Already sent. It will be skipped.",
        o.send ? "success" : "neutral",
        [["Key", o.dedupeKey]],
      ),
    sample: () => ({
      recipientId: "learner-1",
      template: "deadline",
      entityId: "P-1",
      windowKey: "2026-W47",
    }),
  },
  {
    code: "POE-NOT-019",
    screen: "records",
    group: "notify",
    title: "Who to tell about an overdue action",
    personas: [...ALL_STAFF],
    purpose:
      "Works out who should be told, and at which level, as an action stays overdue, using your escalation ladder.",
    fields: [
      F.text("itemId", "Action"),
      F.staff({ id: "assigneeId", label: "Who must do it" }),
      F.when("dueAt", "Was due at"),
      F.num("remindersSent", "Reminders already sent", { min: 0, max: 50, initial: 0 }),
      F.staff({ id: "coordinator", label: "Their coordinator", required: false }),
      F.staff({ id: "qa", label: "Quality officer", required: false }),
      F.rows("ladder", "Escalation ladder", [
        F.num("afterHoursOverdue", "After this many hours overdue", { min: 0, max: 2000 }),
        F.pick("notify", "Tell", [
          ["assignee", "The person responsible"],
          ["coordinator", "Their coordinator"],
          ["qa_officer", "The quality officer"],
        ]),
      ]),
    ],
    build: (v, x) => ({
      asOf: x.now.toISOString(),
      item: {
        id: v.itemId,
        assigneeId: v.assigneeId,
        dueAt: v.dueAt.length === 16 ? `${v.dueAt}:00.000Z` : v.dueAt,
        remindersSent: v.remindersSent,
      },
      ladder: v.ladder.map((l: any) => ({
        afterHoursOverdue: l.afterHoursOverdue,
        notify: l.notify,
      })),
      managers: { coordinator: v.coordinator || undefined, qa: v.qa || undefined },
    }),
    summarise: (o: any, _v, x) =>
      o.notify.length
        ? sum(
            `Tell ${o.notify.map((r: any) => x.nameOf(r.to)).join(", ")} (level ${o.level}).`,
            "warning",
          )
        : sum("Nobody needs to be told yet.", "success"),
    sample: (s) => ({
      itemId: "ACT-1",
      assigneeId: s.trainer,
      dueAt: `${s.inDays(-3)}T08:00`,
      remindersSent: 1,
      coordinator: s.coordinator,
      ladder: [
        { afterHoursOverdue: 0, notify: "assignee" },
        { afterHoursOverdue: 48, notify: "coordinator" },
      ],
    }),
  },
  {
    code: "POE-NOT-020",
    screen: "records",
    group: "notify",
    title: "Remove sensitive details from a message",
    personas: [...ALL_STAFF],
    purpose:
      "Scans message wording for sensitive details such as file names, ID numbers or links to evidence, removes them and says what was removed.",
    fields: [
      F.area("text", "Message wording"),
      F.num("maxLen", "Longest message (characters)", {
        required: false,
        min: 20,
        max: 2000,
        initial: 320,
      }),
    ],
    build: (v) => ({ text: v.text, maxLen: v.maxLen }),
    summarise: (o: any) =>
      o.stripped.length
        ? sum(`${n(o.stripped.length, "detail")} removed.`, "warning", undefined, [
            { title: "Removed", items: o.stripped },
            { title: "Safe wording", items: [o.text] },
          ])
        : sum("Nothing sensitive found.", "success", undefined, [
            { title: "Wording", items: [o.text] },
          ]),
    sample: () => ({
      text: "Your photo IMG_2031.jpg for unit 2 was returned. See https://portal.example/evidence/991.",
    }),
  },
];
