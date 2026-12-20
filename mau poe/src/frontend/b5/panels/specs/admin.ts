import { bool, json, num, op, on, panel, sel, text, when, area } from "../../kit/dsl";
const G = "Administration";
export const ADMIN = [
  panel(
    "POE-ADM-001",
    G,
    "Setup readiness",
    "What is configured and what is still missing before the subsystem can run on its own.",
    [text("programmeId", "Programme")],
    { autorun: true },
  ),
  panel(
    "POE-ADM-012",
    G,
    "Notification settings",
    "Validate or apply notification settings: which events notify whom, on which channel. Applying needs a four-eyes approval.",
    [
      op(["get", "validate", "set"]),
      on(
        "validate",
        json("config", "Config", { events: {}, quiet: { from: "21:00", to: "07:00" } }),
      ),
      on("set", json("config", "Config", { events: {}, quiet: { from: "21:00", to: "07:00" } })),
      on("set", text("approvalId", "Approval id", { required: true })),
    ],
  ),
  panel(
    "POE-ADM-013",
    G,
    "Role permissions",
    "Compare a proposed permission matrix with the live one; roles that may never hold a permission are refused. Applying needs approval.",
    [
      op(["diff", "effective", "apply"]),
      on(
        "diff",
        json("proposed", "Proposed matrix", { "decision.finalise": ["internal_assessor"] }),
      ),
      on(
        "effective",
        text("permission", "Permission", { required: true, default: "decision.finalise" }),
      ),
      on("effective", text("role", "Role", { required: true, default: "internal_assessor" })),
      on("apply", json("proposed", "Proposed matrix", {})),
      on("apply", text("approvalId", "Approval id", { required: true })),
    ],
  ),
  panel(
    "POE-ADM-020",
    G,
    "Four-eyes approvals",
    "A change cannot be approved by the person who proposed it. Approvals expire and bind to one exact payload.",
    [
      op(["list", "request", "decide", "get"]),
      on(
        "request",
        text("key", "What is changing", { required: true, placeholder: "notifications" }),
      ),
      on("request", area("summary", "Summary", { required: true })),
      on(
        "request",
        text("payloadSha256", "Payload SHA-256", { required: true, default: "b".repeat(64) }),
      ),
      on("request", num("ttlHours", "Valid for (hours)", { default: 24 })),
      on("decide", text("id", "Approval id", { required: true })),
      on("decide", bool("approve", "Approve", { default: true })),
      on("decide", text("reason", "Reason")),
      on("get", text("id", "Approval id", { required: true })),
      on(
        "list",
        sel("status", "Status", ["pending", "approved", "rejected", "consumed", "expired"], {
          required: false,
          default: "",
        }),
      ),
    ],
  ),
  panel(
    "POE-ADM-021",
    G,
    "Feature flag evaluation",
    "Whether a flag is on for a role and programme, including percentage rollout and kill switch.",
    [
      json("flag", "Flag", { key: "new-review-ui", enabled: true, rolloutPct: 50 }),
      json("context", "Context", { roles: ["student"], programmeId: "PRG1", userBucket: 30 }),
    ],
  ),
  panel(
    "POE-ADM-022",
    G,
    "Probe availability",
    "Availability and trend of recorded health probes.",
    [num("windowHours", "Window (hours)", { default: 24 })],
    { autorun: true },
  ),
  panel(
    "POE-ADM-024",
    G,
    "Export the audit log",
    "Filter the hash-chained log and get a signed export; the chain is verified first and the export says if it is broken.",
    [
      text("from", "From", { placeholder: "2026-10-01T00:00:00Z" }),
      text("to", "To"),
      text("actor", "Actor"),
      text("actionPrefix", "Action starts with"),
      text("entity", "Entity"),
      text("entityId", "Entity id"),
      num("limit", "Limit", { default: 100, min: 1, max: 5000 }),
    ],
    { autorun: true },
  ),
  panel(
    "POE-ADM-025",
    G,
    "Inspect a decision's history",
    "Shows a decision's revision chain and proves its hash links; an attempt to silently change an approved decision is refused.",
    [
      op(["inspect", "attempt_change"]),
      text("decisionId", "Decision", { required: true }),
      on("attempt_change", json("patch", "Attempted change", { outcome: "competent" })),
    ],
  ),
];
void when;
