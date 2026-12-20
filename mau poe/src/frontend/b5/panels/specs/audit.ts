import { area, json, list, num, op, on, panel, sel, text, when, bool } from "../../kit/dsl";
const G = "Audit";
export const AUDIT = [
  panel(
    "POE-AUD-001",
    G,
    "Hash some content",
    "SHA-256 of pasted content, optionally compared with an expected value.",
    [
      area("content", "Content", { required: true, default: "hello" }),
      text("expectedSha256", "Expected SHA-256"),
    ],
  ),
  panel(
    "POE-AUD-002",
    G,
    "Evidence versions",
    "Replace evidence by superseding it: the original stays, linked to its successor. Replacing in place is refused.",
    [
      op(["history", "supersede", "replace_in_place"]),
      text("evidenceId", "Evidence", { required: true, default: "E1" }),
      on("supersede", text("newFileId", "New file id", { required: true })),
      on("supersede", text("title", "New title")),
      on("supersede", text("reason", "Reason", { required: true })),
    ],
  ),
  panel(
    "POE-AUD-004",
    G,
    "Upload history of an evidence item",
    "Who uploaded each version and when, and whether it agrees with the audit trail.",
    [text("evidenceId", "Evidence", { required: true, default: "E1" })],
  ),
  panel(
    "POE-AUD-005",
    G,
    "Check evidence dates",
    "Compares the date the learner claims, the file's own dates and the upload time, and flags delays or drift.",
    [
      text("evidenceId", "Evidence", { required: true, default: "E1" }),
      num("maxDelayDays", "Max upload delay (days)", { default: 30 }),
      num("maxEmbeddedDriftDays", "Max embedded drift (days)", { default: 2 }),
    ],
  ),
  panel(
    "POE-AUD-008",
    G,
    "Record an assessment decision",
    "Appends a hash-linked decision for the assigned assessor. A mistake is corrected by a new revision that states why; earlier decisions are never edited.",
    [
      op(["history", "record", "correct"]),
      on("record", text("portfolioId", "Portfolio", { required: true, default: "P1" })),
      on("record", text("criterionId", "Criterion")),
      on("record", text("unitId", "Unit")),
      on("record", text("outcome", "Outcome", { required: true, default: "competent" })),
      on("record", area("rationale", "Rationale", { required: true })),
      on("record", list("evidenceIds", "Evidence relied on")),
      on("correct", text("decisionId", "Decision", { required: true })),
      on("correct", text("outcome", "Outcome", { required: true })),
      on("correct", area("rationale", "Rationale", { required: true })),
      on("correct", text("reason", "Reason for correction", { required: true })),
      on("history", text("portfolioId", "Portfolio", { required: true, default: "P1" })),
      on("history", text("criterionId", "Criterion")),
    ],
  ),
  panel(
    "POE-AUD-009",
    G,
    "Record a verification or moderation outcome",
    "Adds a signed record of an internal verification or moderation decision and its basis.",
    [
      sel("kind", "Kind", ["verification", "moderation"]),
      text("subjectId", "Subject", { required: true, default: "P1" }),
      text("outcome", "Outcome", { required: true }),
      area("basis", "Basis", { required: true }),
      list("participants", "Participants"),
    ],
  ),
  panel(
    "POE-AUD-010",
    G,
    "Record a submission or export",
    "Writes what was sent, the hash of its content, who received it and by what method.",
    [
      sel("kind", "Kind", ["submission", "export"]),
      text("portfolioId", "Portfolio", { required: true, default: "P1" }),
      text("contentSha256", "Content SHA-256", { required: true, default: "a".repeat(64) }),
      text("recipient.name", "Recipient name", { path: "recipient.name" }),
      text("recipient.organisation", "Recipient organisation", { path: "recipient.organisation" }),
      text("method", "Method"),
    ],
  ),
  panel(
    "POE-AUD-011",
    G,
    "Administrative actions",
    "Record or list actions by administrators: what changed, who did it and why.",
    [
      op(["list", "record"]),
      on("list", text("actor", "Actor")),
      on("list", text("actionPrefix", "Action starts with")),
      on("list", num("limit", "Limit", { default: 50 })),
      on("record", text("action", "Action", { required: true, placeholder: "area.verb" })),
      on("record", text("entity", "Entity", { required: true })),
      on("record", text("entityId", "Entity id", { required: true })),
      on("record", text("reason", "Reason")),
    ],
  ),
  panel(
    "POE-AUD-018",
    G,
    "Audit log integrity",
    "Signs a checkpoint of the audit chain, verifies the chain end to end, or shows that a rewrite attempt is refused.",
    [
      op(["verify", "checkpoint", "attempt_rewrite"]),
      on("attempt_rewrite", num("seq", "Entry number", { required: true, default: 1 })),
    ],
    { autorun: true },
  ),
  panel(
    "POE-AUD-020",
    G,
    "Show a time in local time",
    "Displays a stored UTC instant in the institution time zone.",
    [
      text("instantUtc", "Instant (UTC)", { required: true, default: "2026-10-22T06:00:00Z" }),
      text("timeZone", "Time zone", { default: "Africa/Nairobi" }),
      sel("style", "Style", ["datetime", "date"]),
    ],
  ),
];
void json;
void when;
void bool;
