import { area, bool, json, list, num, op, on, panel, sel, text } from "../../kit/dsl";
const G = "Storage";
export const STORAGE = [
  panel(
    "POE-STO-001",
    G,
    "Storage inventory",
    "Counts and sizes of stored blobs by encryption key, and anything orphaned or dangling between blobs, file records and evidence.",
    [bool("includeKeys", "List the keys", { default: false })],
    { autorun: true },
  ),
  panel(
    "POE-STO-002",
    G,
    "Where should this be stored?",
    "Decides blob versus inline for a size and type, or audits the database for large values that should have been blobs.",
    [
      op(["place", "audit"]),
      on("place", num("sizeBytes", "Size (bytes)", { required: true, default: 5_000_000 })),
      on("place", text("mime", "Type", { required: true, default: "video/mp4" })),
      on("audit", num("thresholdBytes", "Report values over (bytes)", { default: 65536 })),
    ],
  ),
  panel(
    "POE-STO-003",
    G,
    "File metadata and who can open it",
    "Metadata and permission summary for one file, or for every file in a portfolio you may see.",
    [
      op(["forPortfolio", "get"]),
      on("forPortfolio", text("portfolioId", "Portfolio", { required: true, default: "P1" })),
      on("get", text("fileId", "File id", { required: true })),
    ],
  ),
  panel(
    "POE-STO-004",
    G,
    "Quota check",
    "Says whether an incoming upload fits a quota, how much is left, and whether to warn.",
    [
      num("usedBytes", "Used (bytes)", { required: true, default: 80_000_000 }),
      num("incomingBytes", "Incoming (bytes)", { required: true, default: 30_000_000 }),
      num("quotaBytes", "Quota (bytes)", { required: true, default: 100_000_000 }),
      text("scope", "Scope", { required: true, default: "learner" }),
      num("warnAtPct", "Warn at (%)", { default: 80 }),
    ],
  ),
  panel(
    "POE-STO-005",
    G,
    "Storage quotas",
    "Read, set, or check configured quotas against real usage before bytes are stored. When setting, leave a box empty to keep its current value.",
    [
      op(["get", "check", "set"]),
      on("check", text("portfolioId", "Portfolio", { required: true, default: "P1" })),
      on("check", num("incomingBytes", "Incoming (bytes)", { required: true, default: 1_000_000 })),
      on("set", num("perPortfolioGb", "Per portfolio (GB)", { min: 0.001 })),
      on("set", num("perLearnerGb", "Per learner (GB)", { min: 0.001 })),
      on("set", num("perProgrammeGb", "Per programme (GB)", { min: 0.001 })),
      on("set", num("institutionGb", "Whole institution (GB)", { min: 0.001 })),
      on("set", num("maxFileMb", "Largest single file (MB)", { min: 1 })),
      on("set", num("warnAtPct", "Warn when this % of a quota is used", { min: 1, max: 100 })),
    ],
    {
      build: (v) => {
        if (v.op !== "set") return v;
        const GB = 1024 ** 3,
          MB = 1024 ** 2;
        const q: Record<string, number> = {};
        const put = (k: string, x: unknown, m: number) => {
          if (typeof x === "number") q[k] = Math.round(x * m);
        };
        put("perPortfolioBytes", v.perPortfolioGb, GB);
        put("perLearnerBytes", v.perLearnerGb, GB);
        put("perProgrammeBytes", v.perProgrammeGb, GB);
        put("institutionBytes", v.institutionGb, GB);
        put("maxFileBytes", v.maxFileMb, MB);
        if (typeof v.warnAtPct === "number") q.warnAtPct = v.warnAtPct;
        return { op: "set", quotas: q };
      },
    },
  ),
  panel(
    "POE-STO-006",
    G,
    "Where the space goes",
    "Storage grouped by learner, programme, kind or month, with the largest files.",
    [
      sel("by", "Group by", ["learner", "programme", "kind", "month"]),
      text("programmeId", "Programme"),
      num("top", "Top N", { default: 10 }),
    ],
    { autorun: true },
  ),
  panel(
    "POE-STO-012",
    G,
    "Verify evidence integrity",
    "Reads every file of a portfolio back, recomputes its hash and compares with the record. Returns a root hash for the whole set.",
    [text("portfolioId", "Portfolio", { required: true, default: "P1" })],
  ),
  panel(
    "POE-STO-015",
    G,
    "Retention schedule",
    "Each record class has a period, a start event and the authority that requires it. Resolve dates into the actual retain-until date. When setting, fill in the periods for every class you want to keep a rule for: the rules you give REPLACE the current schedule.",
    [
      op(["get", "resolve", "set"]),
      on(
        "resolve",
        sel("recordClass", "Record class", [
          "evidence",
          "decision",
          "audit",
          "portfolio",
          "appeal",
          "notification",
        ]),
      ),
      on("resolve", {
        name: "closure",
        label: "Closure date",
        type: "date",
        path: "dates.closure",
      }),
      on("resolve", {
        name: "last_activity",
        label: "Last activity date",
        type: "date",
        path: "dates.last_activity",
      }),
      on("resolve", {
        name: "decision",
        label: "Decision date",
        type: "date",
        path: "dates.decision",
      }),
      on("resolve", {
        name: "creation",
        label: "Creation date",
        type: "date",
        path: "dates.creation",
      }),
      on("set", num("portfolioYears", "Portfolios: keep for (years)", { min: 0, max: 100 })),
      on(
        "set",
        sel("portfolioStarts", "Portfolios: counted from", [
          "closure",
          "last_activity",
          "decision",
          "creation",
        ]),
      ),
      on("set", text("portfolioAuthority", "Portfolios: rule or law that requires this")),
      on("set", num("evidenceYears", "Evidence files: keep for (years)", { min: 0, max: 100 })),
      on(
        "set",
        sel("evidenceStarts", "Evidence files: counted from", [
          "closure",
          "last_activity",
          "decision",
          "creation",
        ]),
      ),
      on("set", text("evidenceAuthority", "Evidence files: rule or law that requires this")),
      on("set", num("decisionYears", "Decisions: keep for (years)", { min: 0, max: 100 })),
      on(
        "set",
        sel("decisionStarts", "Decisions: counted from", [
          "closure",
          "last_activity",
          "decision",
          "creation",
        ]),
      ),
      on("set", text("decisionAuthority", "Decisions: rule or law that requires this")),
      on("set", num("auditYears", "Audit log: keep for (years)", { min: 0, max: 100 })),
      on(
        "set",
        sel("auditStarts", "Audit log: counted from", [
          "closure",
          "last_activity",
          "decision",
          "creation",
        ]),
      ),
      on("set", text("auditAuthority", "Audit log: rule or law that requires this")),
      on("set", num("appealYears", "Appeals: keep for (years)", { min: 0, max: 100 })),
      on(
        "set",
        sel("appealStarts", "Appeals: counted from", [
          "closure",
          "last_activity",
          "decision",
          "creation",
        ]),
      ),
      on("set", text("appealAuthority", "Appeals: rule or law that requires this")),
      on("set", num("notificationYears", "Notifications: keep for (years)", { min: 0, max: 100 })),
      on(
        "set",
        sel("notificationStarts", "Notifications: counted from", [
          "closure",
          "last_activity",
          "decision",
          "creation",
        ]),
      ),
      on("set", text("notificationAuthority", "Notifications: rule or law that requires this")),
      on("set", text("approvalId", "Approval id", { help: "Approved through ADM-020." })),
    ],
    {
      build: (v) => {
        if (v.op !== "set") return v;
        const rules = ["portfolio", "evidence", "decision", "audit", "appeal", "notification"]
          .filter((c) => typeof v[c + "Years"] === "number")
          .map((c) => ({
            recordClass: c,
            years: v[c + "Years"],
            startsFrom: v[c + "Starts"],
            authority: String(v[c + "Authority"] ?? ""),
          }));
        return { op: "set", rules, approvalId: v.approvalId || undefined };
      },
    },
  ),
  panel(
    "POE-STO-016",
    G,
    "Carry out an approved disposal",
    "Tombstones evidence records and removes the blobs of an approved disposal. Idempotent: running it twice does nothing the second time.",
    [text("disposalId", "Disposal id", { required: true })],
    { confirm: "This permanently removes stored files for an approved disposal. Continue?" },
  ),
  panel(
    "POE-STO-017",
    G,
    "Backups",
    "Lists backup files and checks one: header, every collection, and the checksum.",
    [
      op(["list", "verify"]),
      on("verify", text("name", "Backup file", { required: true, placeholder: "poe-…bak" })),
    ],
    { autorun: true },
  ),
  panel(
    "POE-STO-020",
    G,
    "Verify after restore",
    "Checks every reference between portfolios, evidence, files and decisions after a restore.",
    [bool("deep", "Deep check (reads files)", { default: false })],
  ),
];
void area;
void list;
