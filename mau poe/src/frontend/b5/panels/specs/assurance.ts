import { area, body, list, num, on, op, panel, sel, text, bool, json } from "../../kit/dsl";
const G = "Quality assurance";
const NONE: never[] = [];
const probe = (code: string, title: string, blurb: string) =>
  panel(
    code,
    G,
    title,
    `${blurb} Runs on a throw-away copy of the subsystem and returns a signed report; your data is not touched.`,
    NONE,
    { roles: ["qa_officer", "system_admin", "institution_admin"] },
  );
const slow = (code: string, title: string, blurb: string) =>
  panel(
    code,
    G,
    title,
    `${blurb} Opens a real browser on a throw-away copy; takes up to a minute.`,
    [
      text("run", 'Type "run" to start', {
        required: true,
        help: "Browser checks are slow, so they only start when you ask.",
      }),
    ],
    { roles: ["qa_officer", "system_admin", "institution_admin"], build: () => ({}) },
  );
export const ASSURANCE = [
  probe(
    "POE-TST-004",
    "Decision rules test",
    "Exercises every assessment outcome and refusal rule.",
  ),
  probe(
    "POE-TST-006",
    "Persistence test",
    "Writes work, restarts the instance and confirms nothing was lost.",
  ),
  probe(
    "POE-TST-007",
    "Evidence upload and download test",
    "Uploads and downloads evidence through the real web server.",
  ),
  probe(
    "POE-TST-008",
    "Submission test",
    "Submits portfolios and checks readiness, locking and history.",
  ),
  probe("POE-TST-009", "Assessor review test", "Runs reviews, returns and decisions as assessors."),
  probe(
    "POE-TST-010",
    "Internal verification test",
    "Checks sampling, verifier independence and the verified gate.",
  ),
  probe(
    "POE-TST-011",
    "Gradebook sync test",
    "Sends results to a mock gradebook and checks retries and mapping.",
  ),
  probe(
    "POE-TST-012",
    "VBL ingestion test",
    "Pulls lab results from a mock lab and checks malformed input is skipped.",
  ),
  probe(
    "POE-TST-013",
    "Notification test",
    "Checks who is told what, and that failures are retried.",
  ),
  probe(
    "POE-TST-014",
    "Export and restore test",
    "Exports everything, restores it elsewhere and compares.",
  ),
  probe(
    "POE-TST-015",
    "Cross-learner access test",
    "Tries to read other learners' work over HTTP and expects refusal each time.",
  ),
  probe(
    "POE-TST-016",
    "Unauthorised decision change test",
    "Tries to change decisions without the right role and expects refusal.",
  ),
  probe(
    "POE-TST-017",
    "Evidence versions test",
    "Replaces evidence and confirms every earlier version is kept.",
  ),
  probe(
    "POE-TST-020",
    "Rollback and recovery test",
    "Breaks a copy on purpose and recovers it, including on a real PostgreSQL.",
  ),
  slow(
    "POE-TST-021",
    "Accessible navigation test",
    "Walks the console by keyboard and checks names, focus and landmarks.",
  ),
  slow("POE-TST-022", "Mobile submission test", "Submits evidence on a phone-sized screen."),
  slow(
    "POE-TST-023",
    "Low-bandwidth test",
    "Uploads on a throttled connection and recovers from a drop.",
  ),
  probe(
    "POE-TST-024",
    "Retention and disposal test",
    "Checks that evidence is kept for its period and removed only with approval.",
  ),
  panel(
    "POE-TST-026",
    G,
    "Host LMS regression run",
    'Runs the host portal\'s regression suites through its test endpoint (integration "host_tests") and stores the result.',
    [
      op(["run", "status", "history"]),
      list("suites", "Suites", {
        showWhen: { field: "op", equals: "run" },
        required: true,
        placeholder: "login, gradebook",
      }),
      text("id", "Run id", { showWhen: { field: "op", equals: "status" }, required: true }),
    ],
    { autorun: false },
  ),
  panel(
    "POE-TST-027",
    G,
    "Test report",
    "Builds the test report from the runner output and checks the CI workflow does what it claims.",
    [op(["report", "ci_check"])],
    { view: "verdict" },
  ),
  panel(
    "POE-TST-028",
    G,
    "Check test results are genuine",
    "Re-verifies stored reports, the register against the test output, and the output against its own summary.",
    [sel("op", "Check", ["all", "runs", "register", "tap"])],
    { view: "verdict" },
  ),
  panel(
    "POE-TST-029",
    G,
    "Verify standards entries",
    "A named reviewer verifies an entry, or the gate lists entries still unverified.",
    [body({ op: "gate", entries: [] })],
  ),
  panel(
    "POE-TST-030",
    G,
    "Acceptance report",
    "Feature-by-feature report from the register, with sign-off and history.",
    [
      sel("op", "Operation", ["report", "signoff", "history"]),
      text("code", "Feature code", {
        showWhen: { field: "op", equals: "signoff" },
        required: true,
      }),
      sel("decision", "Decision", ["accepted", "rejected"], {
        showWhen: { field: "op", equals: "signoff" },
      }),
      area("notes", "Notes", { showWhen: { field: "op", equals: "signoff" }, required: true }),
    ],
  ),
  panel(
    "POE-DOC-003",
    G,
    "Existing-versus-new gap matrix",
    "Reads the host repository files you supply and shows what the host already has; unknown until you do.",
    [
      op(["matrix", "scan", "decide"]),
      json(
        "files",
        "Host files (path and text)",
        [{ path: "src/gradebook/index.ts", text: "export const gradebook = {}" }],
        { showWhen: { field: "op", equals: "scan" } },
      ),
      bool("save", "Save the result", { showWhen: { field: "op", equals: "scan" }, default: true }),
      text("id", "Capability id", { showWhen: { field: "op", equals: "decide" }, required: true }),
      sel("decision", "Decision", ["use-own", "extend-host", "reuse-host"], {
        showWhen: { field: "op", equals: "decide" },
      }),
    ],
  ),
  panel(
    "POE-DOC-009",
    G,
    "Configuration documentation",
    "Lists every environment variable, setting and integration the code reads; `check` finds drift from docs/CONFIGURATION.md.",
    [sel("op", "Operation", ["check", "generate"])],
    { view: "verdict" },
  ),
  panel(
    "POE-DOC-011",
    G,
    "Regulatory traceability",
    "Maps requirements to features, has a second person review, and lists every broken link.",
    [
      op(["trace", "map", "review"]),
      text("standardId", "Standard id", {
        showWhen: { field: "op", equals: "map" },
        required: true,
      }),
      text("requirement", "Requirement", {
        showWhen: { field: "op", equals: "map" },
        required: true,
      }),
      list("featureCodes", "Feature codes", {
        showWhen: { field: "op", equals: "map" },
        required: true,
        placeholder: "POE-CORE-010",
      }),
      text("requirementKey", "Mapping key", {
        showWhen: { field: "op", equals: "review" },
        required: true,
      }),
    ],
  ),
  panel(
    "POE-DOC-012",
    G,
    "Official sources and editions",
    "Records which publication and edition was read and when; review flags old, superseded or incomplete sources.",
    [
      op(["list", "review", "record", "supersede"]),
      text("id", "Source id", { required: true, showWhen: { field: "op", equals: "record" } }),
      text("title", "Title", { required: true, showWhen: { field: "op", equals: "record" } }),
      text("publisher", "Publisher", {
        required: true,
        showWhen: { field: "op", equals: "record" },
      }),
      text("edition", "Edition", { required: true, showWhen: { field: "op", equals: "record" } }),
      text("url", "Link", { required: true, showWhen: { field: "op", equals: "record" } }),
      text("retrievedOn", "Read on (date)", {
        required: true,
        showWhen: { field: "op", equals: "record" },
      }),
      num("maxAgeDays", "Oldest allowed (days)", {
        default: 365,
        showWhen: { field: "op", equals: "review" },
      }),
    ],
  ),
  panel(
    "POE-DOC-015",
    G,
    "Storage and backup requirements",
    "Measures this instance and projects the disk needed for your learners and retention period.",
    [
      op(["measure", "document", "plan"]),
      num("learners", "Learners", { default: 500, showWhen: { field: "op", equals: "plan" } }),
      num("retentionYears", "Retention (years)", {
        default: 7,
        showWhen: { field: "op", equals: "plan" },
      }),
    ],
  ),
  panel(
    "POE-DOC-016",
    G,
    "Integration dependencies",
    "What the subsystem calls on the host portal, whether each is configured, and a live reachability check.",
    [op(["status", "scan", "verify", "document"])],
  ),
  panel(
    "POE-VBL-001",
    "Host integrations",
    "Virtual Business Lab interface",
    "Documents and verifies the lab's interface contract before any sync; sync stays blocked until verified.",
    [op(["status", "document", "verify", "sync"])],
  ),
  panel(
    "POE-APPEAL-014",
    "Host integrations",
    "Complaint system handoff",
    "Raises a complaint to the host complaint system and tracks delivery.",
    [op(["status", "raise", "flush", "refresh"])],
  ),
  panel(
    "POE-DEC-013",
    "Host integrations",
    "Gradebook contract",
    "Documents and verifies the gradebook interface and translates outcomes to the host's vocabulary.",
    [op(["status", "document", "verify", "translate"])],
  ),
];
