import { area, bool, json, list, num, op, on, panel, sel, text, date } from "../../kit/dsl";
const G = "Security";
const A = ["view", "download", "edit", "review", "verify", "export"];
export const SECURITY = [
  panel(
    "POE-SEC-002",
    G,
    "Check a permission",
    "Asks the role matrix whether you hold a permission, or explains every permission you hold and through which role.",
    [
      op(["explain", "check", "require"]),
      on(
        "check",
        text("permission", "Permission", { required: true, default: "decision.finalise" }),
      ),
      on(
        "require",
        text("permission", "Permission", { required: true, default: "decision.finalise" }),
      ),
    ],
  ),
  panel(
    "POE-SEC-007",
    G,
    "External reviewer access",
    "Grant an outside verifier or auditor access to named portfolios for a limited number of days, with a stated reason. Grants expire on their own.",
    [
      op(["list", "my", "grant", "revoke"]),
      on("grant", text("actorId", "Reviewer id", { required: true })),
      on("grant", sel("role", "Role", ["external_verifier", "external_assessor", "auditor"])),
      on("grant", list("portfolioIds", "Portfolios", { required: true, default: "P1" })),
      on("grant", num("days", "Days (max 90)", { required: true, default: 14, min: 1, max: 90 })),
      on("grant", text("reason", "Reason", { required: true })),
      on("revoke", text("grantId", "Grant id", { required: true })),
      on("revoke", text("reason", "Reason", { required: true })),
      on("list", text("actorId", "Reviewer id")),
      on("list", bool("activeOnly", "Active only", { default: true })),
    ],
  ),
  panel(
    "POE-SEC-010",
    G,
    "Can I do this to this portfolio?",
    "The server-side access decision for a portfolio and action, with the basis it was based on.",
    [
      text("portfolioId", "Portfolio", { required: true, default: "P1" }),
      sel("action", "Action", A),
    ],
  ),
  panel(
    "POE-SEC-013",
    G,
    "Signed download link",
    "Creates or verifies a short-lived link bound to one evidence version and the person it was issued to.",
    [
      op(["sign", "verify"]),
      text("secret", "Signing secret", {
        required: true,
        help: "At least 32 characters. Enter the real secret only on a trusted device.",
      }),
      text("evidenceId", "Evidence", { required: true, default: "E1" }),
      on("sign", num("versionNo", "Version", { required: true, default: 1 })),
      on("sign", num("ttlSec", "Valid for (seconds)", { default: 120, max: 900 })),
      on("verify", text("token", "Token", { required: true })),
    ],
  ),
  panel(
    "POE-SEC-015",
    G,
    "Scan a stored file",
    "Scans a stored file for embedded executables, script payloads, archive bombs and mismatched types.",
    [
      text("filename", "File name", { required: true, default: "photo.png" }),
      text("mime", "Declared type", { default: "image/png" }),
      text("blobKey", "Blob key", {
        required: true,
        help: "The storage key from the evidence record.",
      }),
      num("maxScanBytes", "Max bytes to scan"),
    ],
  ),
  panel(
    "POE-SEC-016",
    G,
    "Encryption check",
    "Re-reads a sample of stored files to prove they decrypt and match their hash, lists files still under an old key, and checks transport settings.",
    [
      num("sample", "Files to check", { default: 5, min: 0 }),
      text("currentKeyId", "Current key id", { default: "k1" }),
    ],
    { autorun: true },
  ),
  panel(
    "POE-SEC-017",
    G,
    "Log a file access",
    "Writes an access-log entry for a view, download, preview or export, with purpose for confidential files.",
    [
      text("evidenceId", "Evidence", { required: true, default: "E1" }),
      sel("action", "Action", ["view", "download", "preview", "export"]),
      bool("confidential", "Confidential", { default: false }),
      text("purpose", "Purpose"),
      text("ip", "IP address"),
    ],
  ),
  panel(
    "POE-SEC-018",
    G,
    "Export and download log",
    "Append-only record of who took data out, with detection of unusual volumes.",
    [
      op(["list", "record", "anomalies"]),
      on("record", sel("kind", "Kind", ["export", "download"])),
      on("record", text("portfolioId", "Portfolio", { required: true, default: "P1" })),
      on("record", text("purpose", "Purpose")),
      on("record", text("recipient", "Recipient")),
      on("list", text("portfolioId", "Portfolio")),
      on("list", text("actorId", "Actor")),
      on("list", num("limit", "Limit", { default: 50 })),
      on("anomalies", num("windowHours", "Window (hours)", { default: 24 })),
      on("anomalies", num("maxPerActor", "Max files per actor", { default: 50 })),
    ],
  ),
  panel(
    "POE-SEC-019",
    G,
    "Review audit activity",
    "Lists audited actions with flags for activity outside working hours or unusually broad.",
    [
      when2("from", "From"),
      when2("to", "To"),
      text("actor", "Actor"),
      num("workStartHour", "Work starts (hour)", { default: 7 }),
      num("workEndHour", "Work ends (hour)", { default: 19 }),
    ],
  ),
  panel(
    "POE-SEC-022",
    G,
    "Multi-factor authentication",
    "Enrol an authenticator, confirm it, verify a code, or check whether a sensitive action needs a fresh step-up.",
    [
      op(["enroll", "confirm", "verify", "stepup"]),
      on("enroll", text("username", "Username", { required: true })),
      on("confirm", text("username", "Username", { required: true })),
      on("confirm", text("code", "6-digit code", { required: true })),
      on("verify", text("username", "Username", { required: true })),
      on("verify", text("code", "6-digit code", { required: true })),
      on("stepup", text("action", "Action", { required: true, default: "decision.finalise" })),
      on("stepup", num("maxAgeMin", "Max age of last MFA (minutes)", { default: 15 })),
    ],
  ),
  panel(
    "POE-SEC-023",
    G,
    "Credential vault",
    "Stores integration credentials sealed with a per-secret key. The list shows only masked hints; a person can never read a value back.",
    [
      op(["list", "put", "rotate", "delete"]),
      on("put", text("name", "Name", { required: true, placeholder: "gradebook.token" })),
      on("put", text("value", "Value", { required: true })),
      on("rotate", text("name", "Name", { required: true })),
      on("rotate", text("value", "New value", { required: true })),
      on("delete", text("name", "Name", { required: true })),
      on("delete", text("reason", "Reason", { required: true })),
    ],
    { confirm: "Vault changes affect live integrations. Continue?" },
  ),
  panel(
    "POE-SEC-025",
    G,
    "Legal holds",
    "Place and release holds that block disposal, and check whether a portfolio can lawfully be deleted. Releasing needs a different person from the one who placed it.",
    [
      op(["list", "place", "release", "may_delete", "approve_disposal"]),
      on(
        "place",
        sel("scope", "Applies to", ["portfolio", "learner"], {
          help: "A hold on a learner covers all of their portfolios.",
        }),
      ),
      on("place", text("targetId", "Target id", { required: true, default: "P1" })),
      on("place", text("reason", "Reason", { required: true })),
      on(
        "place",
        text("authority", "Authority", {
          required: true,
          placeholder: "Who requires the hold, and the reference",
        }),
      ),
      on("release", text("holdId", "Hold id", { required: true })),
      on("release", text("reason", "Reason", { required: true })),
      on("may_delete", text("portfolioId", "Portfolio", { required: true, default: "P1" })),
      on("approve_disposal", text("disposalId", "Disposal id", { required: true })),
      on("list", bool("activeOnly", "Active only", { default: true })),
    ],
  ),
  panel(
    "POE-SEC-031",
    G,
    "Scan text for personal data",
    "Finds phone numbers, ID numbers, emails and amounts in text before it is shared or exported.",
    [
      area("text", "Text", {
        required: true,
        default: "Call Asha on 0712 345 678 or asha@example.test about invoice KES 12,500.",
      }),
      bool("maskAmounts", "Mask amounts", { default: false }),
    ],
  ),
  panel(
    "POE-SEC-033",
    G,
    "Break-glass access",
    "A request, a second person's time-limited approval, and a log of every actual access to confidential evidence.",
    [
      op(["list", "request", "decide", "record_access"]),
      on("request", text("fileId", "File id", { required: true })),
      on("request", text("reason", "Reason", { required: true })),
      on("request", text("ticketRef", "Ticket reference", { required: true })),
      on("decide", text("id", "Request id", { required: true })),
      on("decide", bool("approve", "Approve", { default: true })),
      on("decide", num("minutes", "Minutes (max 60)", { default: 30, max: 60 })),
      on("decide", text("reason", "Reason")),
      on("record_access", text("id", "Request id", { required: true })),
      on("record_access", sel("action", "Action", ["view", "download"])),
      on("list", text("fileId", "File id")),
    ],
  ),
];
function when2(name: string, label: string) {
  return { name, label, type: "text" as const, placeholder: "2026-10-01T00:00:00Z" };
}
void date;
