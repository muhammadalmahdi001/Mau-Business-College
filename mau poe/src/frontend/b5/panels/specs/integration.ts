import { area, bool, json, list, num, op, on, panel, sel, text } from "../../kit/dsl";
const G = "Integration";
export const INTEGRATION = [
  panel(
    "POE-INT-005",
    G,
    "Gradebook outbox",
    "Posts approved outcomes only. Each post has an idempotency key, so a retry can never create a second grade. Shows queued, sent and dead-lettered posts.",
    [
      op(["status", "enqueue", "flush", "requeue"]),
      on("flush", num("max", "Max to send", { default: 25 })),
      on("requeue", text("id", "Post id", { required: true })),
    ],
    { autorun: true },
  ),
  panel(
    "POE-INT-006",
    G,
    "External storage mirror",
    "Off-site encrypted copy of evidence. Only ciphertext leaves; verify and restore check every frame and the content hash.",
    [
      op(["status", "mirror", "verify", "restore"]),
      on("mirror", num("max", "Max blobs", { default: 20 })),
      on("mirror", num("maxBytes", "Max bytes")),
      on("verify", text("key", "Blob key", { required: true })),
      on("restore", text("key", "Blob key", { required: true })),
    ],
    { autorun: true },
  ),
  panel(
    "POE-INT-007",
    G,
    "Notification service",
    "Whether the delivery path is live, a labelled test message, and the outbox backlog.",
    [
      op(["status", "queue_health", "test"]),
      on("test", text("to", "Recipient id", { required: true })),
      on("test", sel("channel", "Channel", ["email", "sms"])),
    ],
    { autorun: true },
  ),
  panel(
    "POE-INT-009",
    G,
    "Pull Virtual Business Lab activity",
    "Imports approved lab activities as clearly marked simulated evidence.",
    [
      text("portfolioId", "Portfolio"),
      text("since", "Since", { placeholder: "2026-09-01T00:00:00Z" }),
    ],
  ),
  panel(
    "POE-INT-010",
    G,
    "Forward the audit log",
    "Sends audit entries to the institution's audit service in batches, verifying the acknowledgement hash.",
    [
      num("batchSize", "Batch size", { default: 200 }),
      num("maxBatches", "Max batches", { default: 5 }),
    ],
  ),
  panel(
    "POE-INT-011",
    G,
    "API contract",
    "The OpenAPI document for every service you may call.",
    [
      text("baseUrl", "Base URL", { default: "/api/poe" }),
      bool("includeAll", "Include services I cannot call", { default: false }),
    ],
    { autorun: true },
  ),
  panel(
    "POE-INT-012",
    G,
    "Idempotent ingestion",
    "Decides whether an incoming message is new, a replay or a conflicting reuse of a key.",
    [
      text("key", "Key", { required: true, default: "msg-0001" }),
      text("payloadSha256", "Payload SHA-256", { required: true, default: "c".repeat(64) }),
      json("ledger", "Seen so far", [{ key: "msg-0001", payloadSha256: "c".repeat(64) }]),
    ],
  ),
  panel(
    "POE-INT-013",
    G,
    "Retry and reconcile",
    "After a failed call: retry, give up, or check the remote side first. Or compare keyed hashes of two sides.",
    [
      op(["decide", "reconcile"]),
      on("decide", json("outcome", "Outcome", { ok: false, status: 503 })),
      on("decide", num("attempt", "Attempt", { required: true, default: 1 })),
      on(
        "reconcile",
        json("local", "Local", [
          { key: "a", sha256: "1" },
          { key: "b", sha256: "2" },
        ]),
      ),
      on(
        "reconcile",
        json("remote", "Remote", [
          { key: "a", sha256: "1" },
          { key: "b", sha256: "9" },
        ]),
      ),
    ],
  ),
  panel(
    "POE-INT-014",
    G,
    "Integration failures",
    "Repeated identical failures fold into one record with a count; people acknowledge and resolve them with a note.",
    [
      op(["list", "record", "ack", "resolve"]),
      on("record", text("integration", "Integration", { required: true, default: "gradebook" })),
      on("record", text("operation", "Operation", { required: true, default: "post-grade" })),
      on(
        "record",
        text("message", "Message", { required: true, default: "HTTP 503 from upstream" }),
      ),
      on("record", num("status", "HTTP status")),
      on("list", text("integration", "Integration")),
      on("ack", text("id", "Failure id", { required: true })),
      on("resolve", text("id", "Failure id", { required: true })),
      on("resolve", text("resolution", "What fixed it", { required: true })),
    ],
  ),
  panel(
    "POE-INT-015",
    G,
    "Duplicate-safe sync plan",
    "For each incoming record: link, create, flag a merge candidate, or flag a conflict. It never merges on its own.",
    [
      text("source", "Source system", { required: true, default: "sis" }),
      json("naturalKeys", "Natural keys", [["registrationNo"]]),
      json("incoming", "Incoming", [
        { sourceId: "S1", fields: { registrationNo: "R-1" } },
        { sourceId: "S2", fields: { registrationNo: "R-9" } },
      ]),
      json("existing", "Existing", [
        { localId: "L1", source: null, sourceId: null, fields: { registrationNo: "R-1" } },
      ]),
    ],
  ),
  panel(
    "POE-INT-017",
    G,
    "Export format versions",
    "Validate an export document against its version or convert between versions; downgrades say exactly what was dropped.",
    [
      op(["validate", "convert"]),
      json("doc", "Document", {
        format: "poe-export",
        version: "1",
        portfolio: { id: "P1", learnerRegNo: "R-1", programme: "PRG1", state: "verified" },
        evidence: [],
        decisions: [],
      }),
      on("convert", sel("to", "Convert to version", ["2", "3", "1"])),
    ],
  ),
  panel(
    "POE-INT-018",
    G,
    "xAPI statement",
    "Builds a spec-conformant xAPI statement with a stable id (same event, same statement) or validates one.",
    [
      op(["build", "validate"]),
      on(
        "build",
        json("event", "Event", {
          sourceEventId: "ev-1",
          verb: "submitted",
          actor: { email: "amina@example.test" },
          objectId: "https://example.test/portfolio/P1",
          objectName: "Portfolio P1",
          timestamp: "2026-10-22T09:00:00Z",
        }),
      ),
      on("validate", json("statement", "Statement", {})),
    ],
  ),
  panel(
    "POE-INT-020",
    G,
    "Integrations that are not available",
    "What cannot be done truthfully, why, what would unblock it and what to use meanwhile.",
    [text("id", "Entry")],
    { autorun: true },
  ),
  panel(
    "POE-INT-021",
    G,
    "Check a regulatory endpoint",
    "Refuses placeholder or undocumented endpoints: a document citation and a matching host are required.",
    [
      text("name", "Name", { required: true, default: "Example body" }),
      text("url", "URL", { required: true, default: "https://api.example.test/v1" }),
      json("documentedBy", "Documented by", {
        title: "API guide",
        reference: "v1.2",
        issuer: "Body",
        date: "2026-01-01",
      }),
      list("documentedHosts", "Hosts named in the documentation"),
    ],
  ),
  panel(
    "POE-INT-022",
    G,
    "Check portal automation",
    "Scripted logins and shared credentials are never allowed; a supported method also needs written authorisation.",
    [
      text("portal", "Portal", { required: true, default: "regulator" }),
      text("method", "Method", { required: true, default: "scripted_login" }),
      json("authorisation", "Authorisation", {
        reference: "REF-1",
        grantedBy: "Registrar",
        date: "2026-01-01",
        methods: ["api_key"],
      }),
    ],
  ),
  panel(
    "POE-INT-023",
    G,
    "Source identifiers",
    "Which external id belongs to which local record. Re-linking needs a reason and is audited.",
    [
      op(["resolve", "link"]),
      text("source", "Source", { required: true, default: "sis" }),
      text("entity", "Entity", { required: true, default: "learner" }),
      text("sourceId", "Source id", { default: "S1" }),
      text("localId", "Local id"),
      on("link", text("relink.reason", "Re-link reason", { path: "relink.reason" })),
    ],
  ),
];
void area;
