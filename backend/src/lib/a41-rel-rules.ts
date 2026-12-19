// A41 REL — pure rules for release management: semantic versions, release states, two-person approval, release notes, promotion gates between environments, secret names, migration scanning, rollback plans, smoke-test evaluation, the hash-chained deployment audit, staged rollouts, maintenance windows and notice schedules, dependency update plans and incident rollbacks.
import { createHash } from "node:crypto";
const hour = 3_600_000,
  day = 86_400_000;
// Versions
export type Ver = { major: number; minor: number; patch: number; pre: string | null };
export const parseVersion = (v: string): Ver | null => {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(v.trim());
  return m ? { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] ?? null } : null;
};
export const fmt = (v: Ver) => `${v.major}.${v.minor}.${v.patch}${v.pre ? `-${v.pre}` : ""}`;
export const cmpVersion = (a: Ver, b: Ver) =>
  a.major - b.major ||
  a.minor - b.minor ||
  a.patch - b.patch ||
  (a.pre === b.pre ? 0 : a.pre === null ? 1 : b.pre === null ? -1 : a.pre < b.pre ? -1 : 1);
export const bumpVersion = (cur: string, kind: "major" | "minor" | "patch") => {
  const v = parseVersion(cur) ?? { major: 0, minor: 0, patch: 0, pre: null };
  return kind === "major"
    ? fmt({ major: v.major + 1, minor: 0, patch: 0, pre: null })
    : kind === "minor"
      ? fmt({ major: v.major, minor: v.minor + 1, patch: 0, pre: null })
      : fmt({ major: v.major, minor: v.minor, patch: v.patch + 1, pre: null });
};
export const CHANNELS = ["stable", "rc", "hotfix"] as const;
export function versionProblem(
  version: string,
  channel: string,
  existing: string[],
  latestStable: string | null,
): string | null {
  const v = parseVersion(version);
  if (!v) return "Use a version like 1.4.0 (major.minor.patch).";
  if (!(CHANNELS as readonly string[]).includes(channel)) return `Channel: ${CHANNELS.join(", ")}.`;
  if (existing.map((e) => parseVersion(e)).some((e) => e && cmpVersion(e, v) === 0))
    return "That version already exists.";
  if (channel === "rc" && !v.pre) return "A release candidate needs a suffix, e.g. 1.5.0-rc.1.";
  if (channel !== "rc" && v.pre) return "Only release candidates carry a suffix.";
  const l = latestStable ? parseVersion(latestStable) : null;
  if (l && channel === "stable" && cmpVersion(v, l) <= 0)
    return `A new stable version must be higher than ${latestStable}.`;
  if (
    channel === "hotfix" &&
    l &&
    (v.major !== l.major || v.minor !== l.minor || v.patch <= l.patch)
  )
    return `A hotfix raises only the patch number of ${latestStable}.`;
  return null;
}
// States
export const RELEASE_STATES = [
  "draft",
  "pending_approval",
  "approved",
  "deployed",
  "rolled_back",
  "rejected",
] as const;
const NEXT: Record<string, string[]> = {
  draft: ["pending_approval"],
  pending_approval: ["approved", "rejected", "draft"],
  approved: ["deployed", "draft"],
  deployed: ["rolled_back"],
  rolled_back: [],
  rejected: ["draft"],
};
export const releaseMoveProblem = (from: string, to: string) =>
  !(NEXT[from] ?? []).includes(to)
    ? `A ${from.replace("_", " ")} release cannot become ${to.replace("_", " ")}.`
    : null;
// Approvals: two different people, neither the author, at least one from QA or ICT; any rejection blocks.
export const APPROVER_ROLES = [
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "QA_OFFICER",
];
export function approvalState(
  createdById: string,
  rows: { approverId: string; approverRole: string; decision: string }[],
  need = 2,
) {
  const rejected = rows.filter((r) => r.decision === "reject"),
    ok = [
      ...new Map(
        rows
          .filter((r) => r.decision === "approve" && r.approverId !== createdById)
          .map((r) => [r.approverId, r]),
      ).values(),
    ];
  const hasTech = ok.some((r) =>
    ["QA_OFFICER", "ICT_ADMIN", "SUPER_ADMIN"].includes(r.approverRole),
  );
  const approved = !rejected.length && ok.length >= need && hasTech;
  return {
    approved,
    approvals: ok.length,
    need,
    rejected: rejected.length,
    missing: rejected.length
      ? ["A rejection must be cleared first."]
      : [
          ...(ok.length < need
            ? [`${need - ok.length} more approval(s) from people other than the author.`]
            : []),
          ...(ok.length >= need && !hasTech ? ["One approval must come from QA or ICT."] : []),
        ],
  };
}
export const approvalProblem = (o: {
  role: string;
  approverId: string;
  createdById: string;
  status: string;
  decision: string;
  comment?: string;
}) =>
  !APPROVER_ROLES.includes(o.role)
    ? "Your role cannot approve releases."
    : o.approverId === o.createdById
      ? "You cannot approve a release you prepared."
      : o.status !== "pending_approval"
        ? "This release is not waiting for approval."
        : !["approve", "reject"].includes(o.decision)
          ? "Decision: approve or reject."
          : o.decision === "reject" && (o.comment ?? "").trim().length < 10
            ? "Say why you are rejecting (at least 10 characters)."
            : null;
// Notes
export const NOTE_CATEGORIES = [
  "feature",
  "improvement",
  "fix",
  "security",
  "migration",
  "breaking",
  "deprecation",
] as const;
export const noteProblem = (category: string, text: string) =>
  !(NOTE_CATEGORIES as readonly string[]).includes(category)
    ? `Category: ${NOTE_CATEGORIES.join(", ")}.`
    : text.trim().length < 8 || text.length > 400
      ? "Write the note in 8 to 400 characters."
      : null;
export function renderNotes(
  r: { version: string; channel: string; summary: string; deployedAt: Date | null },
  entries: { category: string; text: string; audience: string }[],
  audience: "staff" | "public",
) {
  const rows = entries.filter((e) => audience === "staff" || e.audience === "public"),
    out = [
      `# Release ${r.version}${r.channel === "stable" ? "" : ` (${r.channel})`}`,
      r.deployedAt ? `Released ${r.deployedAt.toISOString().slice(0, 10)}` : "Not released yet",
      "",
      r.summary,
      "",
    ];
  for (const c of NOTE_CATEGORIES) {
    const l = rows.filter((e) => e.category === c);
    if (l.length)
      out.push(`## ${c[0].toUpperCase()}${c.slice(1)}`, ...l.map((e) => `- ${e.text}`), "");
  }
  return out.join("\n").trim() + "\n";
}
export const notesReady = (entries: { category: string }[]) =>
  entries.length > 0
    ? null
    : "Add at least one release note before sending the release for approval.";
// Environments and gates
export const ENVS = ["test", "staging", "production"] as const;
const PREV: Record<string, string | null> = { test: null, staging: "test", production: "staging" };
export type GateFacts = {
  releaseState: string;
  previousDeployed: boolean;
  previousSmokePassed: boolean;
  missingSecrets: string[];
  pendingDestructiveMigrations: number;
  openFailure: boolean;
  maintenanceActive: boolean;
  notesWritten: boolean;
};
export function deployGate(
  env: string,
  f: GateFacts,
): { name: string; ok: boolean; detail: string }[] {
  if (!(ENVS as readonly string[]).includes(env))
    return [{ name: "environment", ok: false, detail: `Environment: ${ENVS.join(", ")}.` }];
  const prev = PREV[env],
    stateOk =
      env === "test"
        ? ["draft", "pending_approval", "approved", "deployed"].includes(f.releaseState)
        : ["approved", "deployed"].includes(f.releaseState);
  return [
    {
      name: "release_state",
      ok: stateOk,
      detail: stateOk
        ? `Release is ${f.releaseState.replace("_", " ")}.`
        : env === "test"
          ? `A ${f.releaseState} release cannot be deployed.`
          : "The release must be approved first.",
    },
    {
      name: "release_notes",
      ok: f.notesWritten || env === "test",
      detail: f.notesWritten ? "Release notes written." : "Write release notes first.",
    },
    ...(prev
      ? [
          {
            name: "previous_environment",
            ok: f.previousDeployed,
            detail: f.previousDeployed ? `Deployed to ${prev}.` : `Deploy to ${prev} first.`,
          },
          {
            name: "previous_smoke",
            ok: f.previousSmokePassed,
            detail: f.previousSmokePassed
              ? `Smoke tests passed on ${prev}.`
              : `Run smoke tests on ${prev} and pass them.`,
          },
        ]
      : []),
    {
      name: "secrets",
      ok: f.missingSecrets.length === 0,
      detail: f.missingSecrets.length
        ? `Missing: ${f.missingSecrets.join(", ")}.`
        : "All required secrets are set.",
    },
    {
      name: "migrations",
      ok: f.pendingDestructiveMigrations === 0 || env === "test",
      detail: f.pendingDestructiveMigrations
        ? `${f.pendingDestructiveMigrations} destructive migration(s) need review.`
        : "No destructive migrations pending.",
    },
    {
      name: "no_open_failure",
      ok: !f.openFailure,
      detail: f.openFailure
        ? "A previous deployment to this environment failed and is not closed."
        : "No open failure.",
    },
    ...(env === "production"
      ? [
          {
            name: "maintenance_window",
            ok: !f.maintenanceActive,
            detail: f.maintenanceActive
              ? "A maintenance window is active; finish it first."
              : "No conflicting maintenance.",
          },
        ]
      : []),
  ];
}
export const gatesPass = (g: { ok: boolean }[]) => g.every((x) => x.ok);
// Secrets
export const SECRET_NAME = /^[A-Z][A-Z0-9_]{2,63}$/;
export const BASE_REQUIRED = ["DATABASE_URL", "JWT_SECRET"];
export const secretProblem = (env: string, key: string) =>
  !(ENVS as readonly string[]).includes(env)
    ? `Environment: ${ENVS.join(", ")}.`
    : !SECRET_NAME.test(key)
      ? "A secret name is upper case letters, digits and _ (3–64 characters)."
      : null;
export const fingerprint = (value: string) =>
  createHash("sha256").update(value).digest("hex").slice(0, 8);
export const missingSecrets = (required: string[], present: Set<string>) =>
  required.filter((k) => !present.has(k)).sort();
export const driftBetween = (a: string[], b: string[]) => ({
  onlyInFirst: a.filter((k) => !b.includes(k)).sort(),
  onlyInSecond: b.filter((k) => !a.includes(k)).sort(),
});
export const WEAK = ["changeme", "secret", "password", "12345678", "jwt_secret", "default"];
export const weakSecret = (v: string, env: string) =>
  env === "production" && (v.length < 24 || WEAK.includes(v.toLowerCase()));
// Migrations
export const pendingMigrations = (onDisk: string[], applied: string[]) => {
  const a = new Set(applied);
  return [...onDisk].sort().filter((m) => !a.has(m));
};
export const DESTRUCTIVE = [
  /\bDROP\s+TABLE\b/i,
  /\bDROP\s+COLUMN\b/i,
  /\bTRUNCATE\b/i,
  /\bDELETE\s+FROM\b/i,
  /\bALTER\s+COLUMN\s+\S+\s+(?:SET\s+DATA\s+)?TYPE\b/i,
  /\bADD\s+COLUMN\s+\S+\s+\S+(?:\s+\S+)*\s+NOT\s+NULL(?!\s+DEFAULT)/i,
  /\bDROP\s+INDEX\b/i,
  /\bRENAME\s+(?:COLUMN|TO)\b/i,
];
export const destructiveStatements = (sql: string) =>
  sql
    .split(";")
    .map((s) => s.trim())
    .filter((s) => DESTRUCTIVE.some((r) => r.test(s)) && !/^--/.test(s))
    .map((s) => s.replace(/\s+/g, " ").slice(0, 160));
// Rollback
export function rollbackPlan(o: {
  from: string;
  to: string;
  migrationsSince: { name: string; destructive: boolean }[];
}) {
  const bad = o.migrationsSince.filter((m) => m.destructive),
    steps = [
      "Announce the rollback and pause new deployments.",
      `Take a database backup before touching anything.`,
      `Redeploy the build for ${o.to} (same image tag, same environment variables).`,
      ...(o.migrationsSince.length
        ? [
            `Leave the ${o.migrationsSince.length} additive migration(s) in place; ${o.to} ignores new tables and columns.`,
          ]
        : []),
      ...(bad.length
        ? [
            `STOP: ${bad.length} migration(s) changed existing data or columns (${bad.map((m) => m.name).join(", ")}). Restore the pre-release backup into a scratch database, check it, and only then restore production. The system owner decides.`,
          ]
        : []),
      "Run the smoke tests and confirm the version endpoint shows the target version.",
      "Write the incident note and close the rollback.",
    ];
  return {
    steps,
    databaseSafe: bad.length === 0,
    risk: bad.length ? "high" : o.migrationsSince.length > 3 ? "medium" : "low",
  };
}
export const rollbackProblem = (from: string, to: string) => {
  const a = parseVersion(from),
    b = parseVersion(to);
  return !a || !b
    ? "Both versions must be valid."
    : cmpVersion(b, a) >= 0
      ? "The rollback target must be older than the current version."
      : null;
};
// Smoke tests
export type SmokeCheck = {
  name: string;
  method: "GET";
  path: string;
  expect: number[];
  maxMs: number;
};
export const SMOKE_CHECKS: SmokeCheck[] = [
  { name: "Liveness", method: "GET", path: "/api/health", expect: [200], maxMs: 1500 },
  {
    name: "Readiness (database up)",
    method: "GET",
    path: "/api/ready",
    expect: [200],
    maxMs: 3000,
  },
  {
    name: "Protected route refuses anonymous callers",
    method: "GET",
    path: "/api/registry-srch41/history",
    expect: [401],
    maxMs: 1500,
  },
  {
    name: "Search privacy self-test requires sign-in",
    method: "GET",
    path: "/api/registry-srch41/privacy/self-test",
    expect: [401],
    maxMs: 1500,
  },
  {
    name: "Gamification config requires sign-in",
    method: "GET",
    path: "/api/registry-gam41/config",
    expect: [401],
    maxMs: 1500,
  },
];
export const evaluateSmoke = (
  results: { name: string; status: number | null; ms: number; error?: string }[],
  checks = SMOKE_CHECKS,
) => {
  const rows = checks.map((c) => {
    const r = results.find((x) => x.name === c.name);
    const ok = !!r && r.status !== null && c.expect.includes(r.status) && r.ms <= c.maxMs;
    return {
      name: c.name,
      path: c.path,
      ok,
      status: r?.status ?? null,
      ms: r?.ms ?? null,
      expected: c.expect,
      reason: !r
        ? "not run"
        : r.error
          ? r.error
          : !c.expect.includes(r.status as number)
            ? `status ${r.status}, expected ${c.expect.join("/")}`
            : r.ms > c.maxMs
              ? `slow: ${r.ms} ms > ${c.maxMs} ms`
              : null,
    };
  });
  return { passed: rows.every((r) => r.ok), rows };
};
// Audit chain
export const GENESIS = "0".repeat(64);
export const chainHash = (
  prev: string,
  e: {
    seq: number;
    actorId: string | null;
    action: string;
    releaseId: string | null;
    environment: string | null;
    detail: unknown;
    createdAt: Date;
  },
) =>
  createHash("sha256")
    .update(
      [
        prev,
        e.seq,
        e.actorId ?? "",
        e.action,
        e.releaseId ?? "",
        e.environment ?? "",
        JSON.stringify(e.detail ?? {}),
        e.createdAt.toISOString(),
      ].join("|"),
    )
    .digest("hex");
export function verifyChain(
  rows: {
    seq: number;
    actorId: string | null;
    action: string;
    releaseId: string | null;
    environment: string | null;
    detail: unknown;
    createdAt: Date;
    prevHash: string;
    hash: string;
  }[],
) {
  const sorted = [...rows].sort((a, b) => a.seq - b.seq);
  let prev = sorted.length && sorted[0].seq === 1 ? GENESIS : (sorted[0]?.prevHash ?? GENESIS);
  for (let i = 0; i < sorted.length; i++) {
    const r = sorted[i];
    if (i > 0 && r.seq !== sorted[i - 1].seq + 1)
      return { ok: false, brokenAt: r.seq, reason: "A record is missing before this one." };
    if (r.prevHash !== prev)
      return {
        ok: false,
        brokenAt: r.seq,
        reason: "The link to the previous record does not match.",
      };
    if (chainHash(prev, r) !== r.hash)
      return { ok: false, brokenAt: r.seq, reason: "The record was changed after it was written." };
    prev = r.hash;
  }
  return { ok: true, brokenAt: null, reason: null, checked: sorted.length };
}
// Rollouts
export const STAGES = [5, 25, 50, 100];
export const MIN_SOAK_MINUTES = 30;
export const rolloutProblem = (flagKey: string, stages: number[]) =>
  !/^[a-z][a-z0-9._-]{2,60}$/.test(flagKey)
    ? "Flag key: lower case letters, digits . _ - (3–61 characters)."
    : stages.length < 2 || stages.length > 8
      ? "A rollout has 2 to 8 stages."
      : stages.some(
            (s, i) => !Number.isInteger(s) || s < 1 || s > 100 || (i > 0 && s <= stages[i - 1]),
          )
        ? "Stages must be whole percentages that increase."
        : stages[stages.length - 1] !== 100
          ? "The last stage must be 100%."
          : null;
export const canAdvance = (
  r: { status: string; currentStage: number; stages: number[]; stageStartedAt: Date },
  now: Date,
) =>
  r.status !== "running"
    ? `The rollout is ${r.status}.`
    : r.currentStage >= r.stages.length - 1
      ? "Already at the final stage."
      : now.getTime() - r.stageStartedAt.getTime() < MIN_SOAK_MINUTES * 60_000
        ? `Let this stage run for ${MIN_SOAK_MINUTES} minutes first (${Math.ceil((MIN_SOAK_MINUTES * 60_000 - (now.getTime() - r.stageStartedAt.getTime())) / 60_000)} left).`
        : null;
// Maintenance
export const WINDOW_KINDS = ["planned", "emergency"] as const;
export function windowProblem(
  o: { startsAt: Date; endsAt: Date; kind: string; reason: string; owner: string },
  now: Date,
) {
  if (!(WINDOW_KINDS as readonly string[]).includes(o.kind)) return "Kind: planned or emergency.";
  if (o.reason.trim().length < 10)
    return "Say what the maintenance is for (at least 10 characters).";
  if (o.owner.trim().length < 3) return "Name the person in charge.";
  if (o.endsAt <= o.startsAt) return "The window must end after it starts.";
  if (o.endsAt.getTime() - o.startsAt.getTime() > 12 * hour)
    return "A window can last at most 12 hours.";
  if (o.kind === "planned" && o.startsAt.getTime() - now.getTime() < 48 * hour)
    return "Planned maintenance needs 48 hours notice. Use emergency for urgent work.";
  if (o.kind === "emergency" && o.startsAt.getTime() < now.getTime() - 5 * 60_000)
    return "The start cannot be in the past.";
  return null;
}
export const overlaps = (
  a: { startsAt: Date; endsAt: Date },
  b: { startsAt: Date; endsAt: Date },
) => a.startsAt < b.endsAt && b.startsAt < a.endsAt;
export const noticeKinds = ["announce", "24h", "1h", "start", "end"] as const;
export const noticeDue = (
  w: { startsAt: Date; endsAt: Date; status: string },
  sent: Set<string>,
  now: Date,
) => {
  if (w.status === "cancelled") return [] as string[];
  const t = (k: string, at: Date) =>
    now >= at &&
    !sent.has(k) &&
    now < new Date(at.getTime() + (k === "end" ? 6 * hour : k === "start" ? hour : 12 * hour));
  return [
    "24h|" + new Date(w.startsAt.getTime() - 24 * hour).toISOString(),
    "1h|" + new Date(w.startsAt.getTime() - hour).toISOString(),
    "start|" + w.startsAt.toISOString(),
    "end|" + w.endsAt.toISOString(),
  ]
    .filter((x) => {
      const [k, at] = x.split("|");
      return t(k, new Date(at));
    })
    .map((x) => x.split("|")[0]);
};
export const noticeText = (kind: string, w: { startsAt: Date; endsAt: Date; reason: string }) => {
  const when = `${w.startsAt.toUTCString()} to ${w.endsAt.toUTCString()}`;
  return kind === "announce"
    ? {
        title: "Planned system maintenance",
        body: `The portal will be unavailable ${when}. ${w.reason}. Save your work before then.`,
      }
    : kind === "24h"
      ? {
          title: "Maintenance tomorrow",
          body: `The portal will be unavailable ${when}. Submit time-sensitive work before it starts.`,
        }
      : kind === "1h"
        ? {
            title: "Maintenance starts in one hour",
            body: `The portal goes offline at ${w.startsAt.toUTCString()}. Please save and sign out.`,
          }
        : kind === "start"
          ? {
              title: "Maintenance has started",
              body: `The portal is offline until about ${w.endsAt.toUTCString()}.`,
            }
          : {
              title: "Maintenance finished",
              body: "The portal is back. If anything looks wrong, tell support.",
            };
};
// Dependencies
export const bumpKind = (cur: string, target: string): "major" | "minor" | "patch" | null => {
  const a = parseVersion(cur.replace(/^[^\d]*/, "")),
    b = parseVersion(target.replace(/^[^\d]*/, ""));
  if (!a || !b || cmpVersion(b, a) <= 0) return null;
  return b.major > a.major ? "major" : b.minor > a.minor ? "minor" : "patch";
};
export const CORE_PACKAGES = [
  "@prisma/client",
  "prisma",
  "express",
  "react",
  "react-dom",
  "jsonwebtoken",
  "typescript",
  "vite",
];
export const riskOf = (name: string, bump: string, advisory: boolean) =>
  advisory
    ? "low"
    : bump === "major"
      ? "high"
      : CORE_PACKAGES.includes(name) && bump === "minor"
        ? "medium"
        : bump === "minor"
          ? "medium"
          : "low";
export const DEP_STATES = ["proposed", "testing", "approved", "applied", "rejected"] as const;
const DEP_NEXT: Record<string, string[]> = {
  proposed: ["testing", "rejected"],
  testing: ["approved", "rejected", "proposed"],
  approved: ["applied", "rejected"],
  applied: [],
  rejected: ["proposed"],
};
export const depMoveProblem = (o: {
  from: string;
  to: string;
  risk: string;
  tested: boolean;
  note?: string;
}) =>
  !(DEP_NEXT[o.from] ?? []).includes(o.to)
    ? `A ${o.from} update cannot become ${o.to}.`
    : o.to === "approved" && !o.tested
      ? "Record a passing test run before approving."
      : o.to === "rejected" && (o.note ?? "").trim().length < 5
        ? "Say why you reject it."
        : o.to === "applied" && o.risk === "high" && !(o.note ?? "").trim()
          ? "Note how the major upgrade was applied."
          : null;
export const readDeps = (pkg: {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}) => ({ ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) });
// Incident rollback
export const SEVERITIES = ["medium", "high", "critical"] as const;
export const incidentProblem = (o: {
  incidentRef: string;
  reason: string;
  severity: string;
  currentProduction: boolean;
}) =>
  o.incidentRef.trim().length < 3
    ? "Give the incident reference."
    : o.reason.trim().length < 15
      ? "Explain what is wrong (at least 15 characters)."
      : !(SEVERITIES as readonly string[]).includes(o.severity)
        ? `Severity: ${SEVERITIES.join(", ")}.`
        : !o.currentProduction
          ? "Only the version running in production can be rolled back."
          : null;
export const incidentApprovalProblem = (o: {
  requesterId: string;
  approverId: string;
  approverRole: string;
  severity: string;
  status: string;
}) =>
  o.status !== "requested"
    ? "This rollback is not waiting for approval."
    : !["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL"].includes(o.approverRole)
      ? "Your role cannot approve an incident rollback."
      : o.requesterId === o.approverId &&
          !(o.severity === "critical" && o.approverRole === "SUPER_ADMIN")
        ? "A second person must approve the rollback."
        : null;
export const VERIFY_STEPS = [
  "version_endpoint_matches_target",
  "smoke_tests_passed",
  "error_rate_back_to_normal",
  "users_informed",
] as const;
export const verificationDone = (v: Record<string, boolean>) =>
  VERIFY_STEPS.every((s) => v[s] === true);
