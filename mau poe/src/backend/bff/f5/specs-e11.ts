import * as F from "./fields";
import { sum, type Feature } from "./kit";

/* Batch F11 (eleventh part): the actions that keep a portfolio's own records: annotations, reflections, task dates,
 * missed assessments, AI disclosures and identity corrections. Each service does several things (add, change, close,
 * list); the screen asks what you want to do first and then only for what that needs. */

const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
const list = (title: string, items: string[] | undefined) =>
  items && items.length ? [{ title, items }] : undefined;
const ALL = ["learner", "trainer", "assessor", "verifier", "coordinator", "admin"] as const;
const LEARNER_SIDE = ["learner", "trainer", "assessor"] as const;

const ANNOTATION_OPS: Array<[string, string]> = [
  ["add", "Add a note"],
  ["edit", "Change a note"],
  ["resolve", "Mark a note as dealt with"],
  ["list", "Show the notes"],
];

/** Plain-words fallback for results whose exact shape varies by what was asked. */
function plain(
  o: any,
  empty = "Done.",
): { facts: Array<[string, string]>; lists: Array<{ title: string; items: string[] }> } {
  const facts: Array<[string, string]> = [];
  const lists: Array<{ title: string; items: string[] }> = [];
  if (o && typeof o === "object") {
    for (const [k, v] of Object.entries(o)) {
      const label = k
        .replace(/([A-Z])/g, " $1")
        .replace(/_/g, " ")
        .toLowerCase();
      if (v == null) continue;
      if (typeof v === "object" && !Array.isArray(v)) {
        for (const [k2, v2] of Object.entries(v as object)) {
          const label2 = `${label} ${k2
            .replace(/([A-Z])/g, " $1")
            .replace(/_/g, " ")
            .toLowerCase()}`;
          if (Array.isArray(v2)) {
            const items = v2.map((x) => String(x)).filter(Boolean);
            if (items.length) lists.push({ title: label2, items });
          } else if (v2 != null && typeof v2 !== "object") facts.push([label2, String(v2)]);
        }
        continue;
      }
      if (Array.isArray(v)) {
        const items = v
          .map((x) =>
            typeof x === "object"
              ? Object.values(x as object)
                  .filter((y) => typeof y !== "object")
                  .join(" · ")
              : String(x),
          )
          .filter(Boolean);
        if (items.length) lists.push({ title: label, items });
      } else facts.push([label, String(v)]);
    }
  }
  return { facts: facts.length || lists.length ? facts : [["Result", empty]], lists };
}

const annotationFields = (who: string) => [
  F.portfolio(),
  F.pick("op", "What do you want to do", ANNOTATION_OPS),
  F.evidence({ required: false, label: "Evidence the note is about" }),
  F.area("text", "Your note", { required: false, help: `For adding or changing a note. ${who}` }),
  F.criterion({ required: false, dependsOn: "portfolioId", label: "Criterion it relates to" }),
  F.text("noteId", "Note number", { required: false, help: "For changing or closing a note." }),
  F.yes("visibleToLearner", "The learner may read this note"),
];
const annotationBuild = (v: any) =>
  v.op === "add"
    ? {
        op: "add",
        portfolioId: v.portfolioId,
        evidenceId: v.evidenceId || undefined,
        text: v.text,
        criterionId: v.criterionId || undefined,
        visibleToLearner: !!v.visibleToLearner,
      }
    : v.op === "edit"
      ? { op: "edit", id: v.noteId, text: v.text }
      : v.op === "resolve"
        ? { op: "resolve", id: v.noteId }
        : { op: "list", portfolioId: v.portfolioId, evidenceId: v.evidenceId || undefined };
const annotationSummary = (o: any, v: any) => {
  const rows: any[] = o?.notes ?? o?.annotations ?? o?.items ?? (Array.isArray(o) ? o : []);
  if (v.op === "list")
    return rows.length
      ? sum(`${n(rows.length, "note")}.`, "neutral", undefined, [
          { title: "Notes", items: rows.map((r: any) => `${r.id ?? ""} ${r.text ?? ""}`.trim()) },
        ])
      : sum("There are no notes here yet.", "neutral");
  const p = plain(o, "Saved.");
  const said =
    v.op === "add"
      ? "Note added."
      : v.op === "edit"
        ? "Note changed. The earlier wording is kept in its history."
        : "Note marked as dealt with.";
  return sum(said, "success", p.facts, p.lists);
};

export const SPECS_E11: Feature[] = [
  {
    code: "POE-FOL-011",
    screen: "capture",
    group: "describe",
    title: "My notes on my own evidence",
    personas: ["learner"],
    purpose:
      "Lets a learner write notes on their own evidence. Notes can be changed until submission, every change is kept, and other learners never see them.",
    fields: annotationFields("Plain text only."),
    build: (v) => annotationBuild(v),
    summarise: annotationSummary,
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio, op: "list" }),
  },
  {
    code: "POE-FOL-012",
    screen: "assess",
    group: "feedback",
    title: "Assessor’s notes on a portfolio",
    personas: ["assessor", "verifier", "coordinator"],
    purpose:
      "Lets an assessor or verifier write notes on a portfolio or one evidence item, and choose whether the learner may read each note.",
    fields: annotationFields("Say what you saw and why it matters."),
    build: (v) => annotationBuild(v),
    summarise: annotationSummary,
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio, op: "list" }),
  },
  {
    code: "POE-REF-002",
    screen: "capture",
    group: "describe",
    title: "My own contribution",
    personas: [...LEARNER_SIDE],
    purpose:
      "Lets a learner describe, in their own words, what they personally did on a task, with checks for length and for vague or copied wording.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.pick("op", "What do you want to do", [
        ["check", "Check my wording first"],
        ["save", "Save it"],
        ["get", "Show what I saved"],
      ]),
      F.area("text", "What I did myself", {
        required: false,
        help: "Describe your own part, not the group’s.",
      }),
    ],
    build: (v) => ({
      op: v.op,
      portfolioId: v.portfolioId,
      evidenceId: v.evidenceId,
      text: v.text,
    }),
    summarise: (o: any, v) => {
      const p = plain(o, "Saved.");
      const problems: string[] = o?.problems ?? o?.hints ?? [];
      const said = problems.length
        ? "The statement needs more work."
        : v.op === "save"
          ? "Your statement is saved."
          : v.op === "check"
            ? "The statement meets the guidance."
            : "This is the guidance for the statement.";
      return sum(said, problems.length ? "warning" : "success", p.facts, [
        ...(list("To improve", problems) ?? []),
        ...p.lists,
      ]);
    },
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio, evidenceId: s.evidence, op: "get" }),
  },
  {
    code: "POE-REF-013",
    screen: "capture",
    group: "describe",
    title: "Declare help from an AI tool",
    personas: [...ALL],
    purpose:
      "Lets a learner declare whether an AI tool helped with a piece of work, and lets staff see the policy and a report of declarations.",
    fields: [
      F.pick("op", "What do you want to do", [
        ["declare", "Make a declaration"],
        ["report", "See the declarations for a portfolio"],
        ["policy", "Read the AI policy"],
      ]),
      F.portfolio({ required: false }),
      F.evidence({ required: false, label: "Evidence it is about" }),
      F.pick(
        "kind",
        "Kind of work",
        [
          ["reflection", "Reflection"],
          ["written_work", "Written work"],
          ["practical_record", "Practical record"],
        ],
        { required: false },
      ),
      F.yes("used", "An AI tool was used"),
      F.lines("tools", "Tools used", { required: false }),
      F.lines("uses", "What it was used for", { required: false }),
      F.area("howUsed", "In your own words, how it was used", { required: false }),
    ],
    build: (v) =>
      v.op === "declare"
        ? {
            op: "declare",
            portfolioId: v.portfolioId,
            evidenceId: v.evidenceId || undefined,
            kind: v.kind,
            used: !!v.used,
            tools: v.tools ?? [],
            uses: v.uses ?? [],
            howUsed: v.howUsed,
          }
        : v.op === "report"
          ? { op: "report", portfolioId: v.portfolioId }
          : { op: "policy" },
    summarise: (o: any, v) => {
      const p = plain(o, "Saved.");
      return sum(
        v.op === "declare"
          ? "Your declaration is recorded."
          : v.op === "report"
            ? "Declarations for this portfolio."
            : "The college’s AI policy.",
        "success",
        p.facts,
        p.lists,
      );
    },
    sample: () => ({ op: "policy" }),
  },
  {
    code: "POE-REF-014",
    screen: "capture",
    group: "describe",
    title: "Is this wording written by AI, and does it count as proof?",
    personas: ["assessor", "verifier", "trainer", "learner"],
    purpose:
      "Checks whether a piece of text looks AI-written, and whether a criterion can be judged from practical performance. Reflection text alone never proves a practical skill.",
    fields: [
      F.pick("op", "What do you want to check", [
        ["classify", "The wording of some text"],
        ["gate", "Whether a criterion has real practical proof"],
      ]),
      F.area("text", "Text to check", { required: false }),
      F.portfolio({ required: false }),
      F.criterion({ required: false, dependsOn: "portfolioId" }),
    ],
    build: (v) =>
      v.op === "gate"
        ? { op: "gate", portfolioId: v.portfolioId, criterionId: v.criterionId }
        : { op: "classify", text: v.text },
    summarise: (o: any) => {
      const p = plain(o);
      return sum(
        "Checked. This is a flag for a person to think about, never a finding of misconduct.",
        "neutral",
        p.facts,
        p.lists,
      );
    },
    sample: () => ({
      op: "classify",
      text: "I measured the frame, checked it was square, and cut the rails to length.",
    }),
  },
  {
    code: "POE-CONT-013",
    screen: "tracking",
    group: "events",
    title: "Task start and finish dates",
    personas: [...LEARNER_SIDE, "coordinator"],
    purpose:
      "Records when a task was started, completed or waived, and shows a portfolio’s task timeline. A waiver needs a reason.",
    fields: [
      F.portfolio(),
      F.pick("op", "What do you want to do", [
        ["start", "Start a task"],
        ["complete", "Mark a task complete"],
        ["waive", "Waive a task"],
        ["timeline", "Show the timeline"],
      ]),
      F.task({ required: false, dependsOn: "portfolioId" }),
      F.date("completedAt", "Completed on", { required: false, help: "Leave empty for today." }),
      F.text("note", "Note", { required: false }),
      F.text("reason", "Reason for waiving", { required: false }),
    ],
    build: (v) =>
      v.op === "timeline"
        ? { op: "timeline", portfolioId: v.portfolioId }
        : v.op === "waive"
          ? { op: "waive", portfolioId: v.portfolioId, taskId: v.taskId, reason: v.reason }
          : v.op === "complete"
            ? {
                op: "complete",
                portfolioId: v.portfolioId,
                taskId: v.taskId,
                completedAt: v.completedAt || undefined,
                note: v.note || undefined,
              }
            : { op: "start", portfolioId: v.portfolioId, taskId: v.taskId },
    summarise: (o: any, v) => {
      const rows: any[] = o?.timeline ?? o?.tasks ?? [];
      if (v.op === "timeline")
        return rows.length
          ? sum(`${n(rows.length, "task")} on the timeline.`, "neutral", undefined, [
              {
                title: "Timeline",
                items: rows.map((r: any) =>
                  Object.values(r)
                    .filter((y) => typeof y !== "object")
                    .join(" · "),
                ),
              },
            ])
          : sum("No task has been started yet.", "neutral");
      const p = plain(o, "Saved.");
      const said =
        v.op === "start"
          ? "Task started."
          : v.op === "complete"
            ? "Task marked complete."
            : "Task waived, with your reason on record.";
      return sum(said, "success", p.facts, p.lists);
    },
    subject: (v) => v.portfolioId,
    sample: (s) => ({ portfolioId: s.portfolio, op: "timeline" }),
  },
  {
    code: "POE-CONT-015",
    screen: "tracking",
    group: "events",
    title: "Assessments that could not go ahead",
    personas: ["assessor", "trainer", "coordinator", "learner"],
    purpose:
      "Records an assessment that did not happen and why, sets who must follow up, lets you reschedule or close it, and lists the ones still open.",
    fields: [
      F.pick("op", "What do you want to do", [
        ["record_incomplete", "Record one that did not happen"],
        ["reschedule", "Reschedule one"],
        ["close", "Close one"],
        ["open", "Show the open ones"],
      ]),
      F.portfolio({ required: false }),
      F.task({ required: false, dependsOn: "portfolioId" }),
      F.date("scheduledFor", "It was planned for", { required: false }),
      F.pick(
        "reason",
        "Why not",
        [
          ["learner_absent", "The learner was absent"],
          ["equipment_failure", "Equipment failed"],
          ["assessor_absent", "The assessor was absent"],
          ["safety_stop", "Stopped for safety"],
          ["weather", "Weather"],
          ["candidate_unwell", "The learner was unwell"],
          ["insufficient_evidence", "Not enough evidence"],
          ["other", "Something else"],
        ],
        { required: false },
      ),
      F.text("detail", "What happened", { required: false }),
      F.staff({ id: "followUpBy", label: "Who will follow up", required: false }),
      F.text("eventId", "Event number", { required: false, help: "For rescheduling or closing." }),
      F.date("newDate", "New date", { required: false }),
      F.text("closeReason", "Why it is being closed", { required: false }),
    ],
    build: (v) =>
      v.op === "record_incomplete"
        ? {
            op: "record_incomplete",
            portfolioId: v.portfolioId,
            taskId: v.taskId || undefined,
            scheduledFor: v.scheduledFor,
            reason: v.reason,
            detail: v.detail,
            followUpBy: v.followUpBy,
          }
        : v.op === "reschedule"
          ? { op: "reschedule", id: v.eventId, newDate: v.newDate }
          : v.op === "close"
            ? { op: "close", id: v.eventId, reason: v.closeReason }
            : { op: "open", portfolioId: v.portfolioId || undefined },
    summarise: (o: any, v) => {
      const rows: any[] = o?.events ?? o?.open ?? (Array.isArray(o) ? o : []);
      if (v.op === "open")
        return rows.length
          ? sum(
              `${n(rows.length, "open event")}, ${o?.overdue ?? 0} overdue.`,
              "warning",
              undefined,
              [
                {
                  title: "Open",
                  items: rows.map(
                    (r: any) =>
                      `${r.id} · ${r.scheduledFor} · ${String(r.reason ?? "").replace(/_/g, " ")}`,
                  ),
                },
              ],
            )
          : sum("Nothing is waiting to be rescheduled.", "success");
      const p = plain(o, "Saved.");
      const said =
        v.op === "record_incomplete"
          ? "Recorded. Someone must follow this up."
          : v.op === "reschedule"
            ? "Rescheduled."
            : "Closed.";
      return sum(said, "success", p.facts, p.lists);
    },
    sample: () => ({ op: "open" }),
  },
  {
    code: "POE-ID-001",
    screen: "portfolios",
    group: "identity",
    title: "The learner’s official names",
    personas: ["coordinator", "admin", "learner"],
    purpose:
      "Captures a learner’s names the way they appear on their official document and compares them with the names used in the portfolio.",
    fields: [
      F.text("surname", "Surname"),
      F.lines("given", "Given names", { help: "One per line, in order." }),
      F.text("docSurname", "Surname on the official document", { required: false }),
      F.lines("docGiven", "Given names on the official document", { required: false }),
    ],
    build: (v) => ({
      names: { surname: v.surname, given: v.given },
      document: v.docSurname ? { surname: v.docSurname, given: v.docGiven ?? [] } : undefined,
    }),
    summarise: (o: any) => {
      const p = plain(o, "Saved.");
      const unverified = o?.documentMatch === "no_document" || (o?.warnings ?? []).length > 0;
      return sum(
        unverified
          ? "Names recorded, but not yet checked against an official document."
          : "Names recorded and matched to the document.",
        unverified ? "warning" : "success",
        p.facts,
        p.lists,
      );
    },
    sample: () => ({ surname: "Otieno", given: ["Amina", "Wanjiru"] }),
  },
  {
    code: "POE-ID-011",
    screen: "portfolios",
    group: "identity",
    title: "Correct identity details",
    personas: ["coordinator", "admin", "learner"],
    purpose:
      "Lets a learner or staff request a correction to a name, registration number, date of birth or contact detail, and lets an authorised person approve or reject it with a note.",
    fields: [
      F.pick("op", "What do you want to do", [
        ["request", "Ask for a correction"],
        ["decide", "Approve or reject a request"],
        ["list", "Show requests"],
      ]),
      F.learner({ id: "personId", label: "Whose details", required: false }),
      F.pick(
        "field",
        "Which detail",
        [
          ["name", "Name"],
          ["registrationNo", "Registration number"],
          ["dateOfBirth", "Date of birth"],
          ["email", "Email"],
          ["phone", "Phone"],
        ],
        { required: false },
      ),
      F.text("newValue", "The correct value", { required: false }),
      F.text("reason", "Why it is wrong", { required: false }),
      F.text("supportingDocId", "Supporting document number", { required: false }),
      F.text("requestId", "Request number", {
        required: false,
        help: "For approving or rejecting.",
      }),
      F.yes("approve", "Approve it"),
      F.text("note", "Note on the decision", { required: false }),
    ],
    build: (v) =>
      v.op === "request"
        ? {
            op: "request",
            personId: v.personId,
            field: v.field,
            newValue: v.newValue,
            reason: v.reason,
            supportingDocId: v.supportingDocId || undefined,
          }
        : v.op === "decide"
          ? { op: "decide", id: v.requestId, approve: !!v.approve, note: v.note }
          : { op: "list", personId: v.personId || undefined },
    summarise: (o: any, v) => {
      const rows: any[] = o?.corrections ?? o?.requests ?? (Array.isArray(o) ? o : []);
      if (v.op === "list")
        return rows.length
          ? sum(`${n(rows.length, "request")}.`, "neutral", undefined, [
              {
                title: "Requests",
                items: rows.map((r: any) => `${r.id} · ${r.field} · ${r.status}`),
              },
            ])
          : sum("There are no correction requests.", "neutral");
      const p = plain(o, "Saved.");
      return sum(
        v.op === "request"
          ? "Your request is waiting for an authorised person."
          : v.approve
            ? "Approved and applied."
            : "Rejected, with your note on record.",
        "success",
        p.facts,
        p.lists,
      );
    },
    sample: () => ({ op: "list" }),
  },
];

void ALL;
