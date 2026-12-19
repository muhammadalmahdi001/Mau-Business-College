// A39 BKP001–BKP020 — pure rules for the backup and recovery programme. No database, no clock: `now` is always passed in.
export const BACKUP_KINDS = ["db", "files", "config"] as const;
export type BackupKind = (typeof BACKUP_KINDS)[number];
export const isKind = (k: string): k is BackupKind =>
  (BACKUP_KINDS as readonly string[]).includes(k);

/** BKP001–003: a job schedule is "every N minutes". Returns an error message or null. */
export function jobProblem(j: {
  kind: string;
  name: string;
  everyMinutes: number;
  target: string;
  retainDays: number;
}): string | null {
  if (!isKind(j.kind)) return `Kind is one of ${BACKUP_KINDS.join(", ")}.`;
  if (j.name.trim().length < 3) return "Name the backup job (at least 3 characters).";
  if (!Number.isInteger(j.everyMinutes) || j.everyMinutes < 15 || j.everyMinutes > 10080)
    return "Run the job every 15 minutes to 7 days.";
  if (j.target.trim().length < 3) return "Say where the backup is written.";
  if (!Number.isInteger(j.retainDays) || j.retainDays < 1 || j.retainDays > 3650)
    return "Keep backups between 1 and 3650 days.";
  return null;
}
/** BKP001: is a job due? A job that never ran is due as soon as it is enabled. */
export const jobDue = (
  j: { enabled: boolean; everyMinutes: number; lastRunAt: Date | null },
  now: Date,
) =>
  j.enabled && (!j.lastRunAt || now.getTime() - j.lastRunAt.getTime() >= j.everyMinutes * 60_000);
export const nextRunAt = (j: { everyMinutes: number; lastRunAt: Date | null }, now: Date) =>
  j.lastRunAt ? new Date(j.lastRunAt.getTime() + j.everyMinutes * 60_000) : now;

/** BKP003: stable stringify so the same configuration always gives the same checksum. */
export function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (v && typeof v === "object" && !(v instanceof Date))
    return `{${Object.keys(v as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(v instanceof Date ? v.toISOString() : (v ?? null));
}
const SECRET_KEY = /(secret|token|password|passphrase|apikey|api_key|private|credential)/i;
export const redactSecrets = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(redactSecrets)
    : v && typeof v === "object" && !(v instanceof Date)
      ? Object.fromEntries(
          Object.entries(v as object).map(([k, x]) => [
            k,
            SECRET_KEY.test(k) ? "[redacted]" : redactSecrets(x),
          ]),
        )
      : v;
export const configDiff = (a: Record<string, unknown>, b: Record<string, unknown>) => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  const out: { key: string; change: "added" | "removed" | "changed" }[] = [];
  for (const k of [...keys].sort()) {
    if (!(k in a)) out.push({ key: k, change: "added" });
    else if (!(k in b)) out.push({ key: k, change: "removed" });
    else if (stableJson(a[k]) !== stableJson(b[k])) out.push({ key: k, change: "changed" });
  }
  return out;
};

/** BKP004: encryption posture of one run. */
export const encryptionGap = (
  r: { encrypted: boolean; keyVersion: number | null },
  activeVersion: number | null,
): string | null =>
  !r.encrypted
    ? "Stored without encryption."
    : r.keyVersion === null
      ? "Encrypted, but the key version was not recorded."
      : activeVersion !== null && r.keyVersion < activeVersion
        ? `Sealed with key v${r.keyVersion}; the active key is v${activeVersion}.`
        : null;

/** BKP005: who may see backup records and who may see locations. */
export const BACKUP_READERS = ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL", "QA_OFFICER"];
export const BACKUP_LOCATION_READERS = ["SUPER_ADMIN", "ICT_ADMIN"];
export const maskLocation = (loc: string, role: string) => {
  if (BACKUP_LOCATION_READERS.includes(role)) return loc;
  const m = /^([a-z][a-z0-9+.-]*):\/\//i.exec(loc);
  return m ? `${m[1]}://…/` : "…/";
};

/** BKP006: expiry for a run given the retention for its kind. A run younger than the minimum copies kept is never expired. */
export function expiredRuns<
  T extends { id: string; kind: string; status: string; startedAt: Date },
>(runs: T[], retainDaysByKind: Record<string, number>, now: Date, keepAtLeast = 3): T[] {
  const out: T[] = [];
  for (const kind of BACKUP_KINDS) {
    const good = runs
      .filter((r) => r.kind === kind && r.status === "success")
      .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
    const days = retainDaysByKind[kind];
    if (!days) continue;
    for (const [i, r] of good.entries())
      if (i >= keepAtLeast && now.getTime() - r.startedAt.getTime() > days * 86_400_000)
        out.push(r);
  }
  return out;
}

/** BKP007: checksum compare, case-insensitive hex. */
export const sameChecksum = (recorded: string | null | undefined, seen: string) =>
  !!recorded &&
  recorded.trim().toLowerCase() === seen.trim().toLowerCase() &&
  /^[0-9a-f]{32,128}$/.test(seen.trim().toLowerCase());

/** BKP008: restore drills. */
export const drillProblem = (d: { area: string; everyDays: number }): string | null =>
  d.area.trim().length < 3
    ? "Name the area to restore (database, files, configuration…)."
    : !Number.isInteger(d.everyDays) || d.everyDays < 7 || d.everyDays > 400
      ? "Schedule drills every 7 to 400 days."
      : null;
export const drillState = (nextDueAt: Date, now: Date) => {
  const days = Math.ceil((nextDueAt.getTime() - now.getTime()) / 86_400_000);
  return days < 0
    ? { state: "overdue" as const, days: -days }
    : days <= 14
      ? { state: "due_soon" as const, days }
      : { state: "scheduled" as const, days };
};

/** BKP009: point-in-time recovery. We can recover to any moment between the oldest base backup still held and the last archived log. */
export function recoverableWindow(
  p: { enabled: boolean; windowHours: number; lastArchivedAt: Date | null },
  baseBackups: Date[],
  now: Date,
): { from: Date; to: Date } | null {
  if (!p.enabled || !p.lastArchivedAt || !baseBackups.length) return null;
  const limit = now.getTime() - p.windowHours * 3_600_000;
  const usable = baseBackups
    .filter((b) => b.getTime() <= p.lastArchivedAt!.getTime())
    .sort((a, b) => a.getTime() - b.getTime());
  if (!usable.length) return null;
  const from = Math.max(usable[0].getTime(), limit);
  const latestBase = usable[usable.length - 1].getTime();
  if (p.lastArchivedAt.getTime() < from) return null;
  return {
    from: new Date(Math.min(from, p.lastArchivedAt.getTime())),
    to: p.lastArchivedAt.getTime() >= latestBase ? p.lastArchivedAt : new Date(latestBase),
  };
}
export const canRecoverTo = (w: { from: Date; to: Date } | null, target: Date) =>
  !!w && target.getTime() >= w.from.getTime() && target.getTime() <= w.to.getTime();
export const pitrProblem = (p: { windowHours: number }) =>
  !Number.isInteger(p.windowHours) || p.windowHours < 1 || p.windowHours > 24 * 35
    ? "Keep a recovery window of 1 hour to 35 days."
    : null;

/** BKP010: scenarios the runbook must cover. */
export const DR_SCENARIOS = [
  "database_loss",
  "file_storage_loss",
  "ransomware",
  "hosting_outage",
  "credential_compromise",
] as const;
export const procedureProblem = (p: {
  scenario: string;
  title: string;
  steps: { instruction: string; owner: string; maxMinutes: number }[];
}): string | null => {
  if (!(DR_SCENARIOS as readonly string[]).includes(p.scenario))
    return `Scenario is one of ${DR_SCENARIOS.join(", ")}.`;
  if (p.title.trim().length < 5) return "Give the procedure a title.";
  if (p.steps.length < 3) return "A procedure needs at least three steps.";
  for (const [i, s] of p.steps.entries()) {
    if (s.instruction.trim().length < 10) return `Step ${i + 1}: say what to do.`;
    if (s.owner.trim().length < 2) return `Step ${i + 1}: name the owner.`;
    if (s.maxMinutes <= 0) return `Step ${i + 1}: give a time limit in minutes.`;
  }
  return null;
};
export const procedureMinutes = (steps: { maxMinutes: number }[]) =>
  steps.reduce((n, s) => n + s.maxMinutes, 0);
export const missingScenarios = (have: string[]) => DR_SCENARIOS.filter((s) => !have.includes(s));

/** BKP011/012: per-service recovery targets. */
export const targetProblem = (t: {
  service: string;
  tier: number;
  rtoMinutes: number;
  rpoMinutes: number;
}): string | null =>
  t.service.trim().length < 2
    ? "Name the service."
    : ![1, 2, 3].includes(t.tier)
      ? "Tier is 1 (critical), 2 or 3."
      : t.rtoMinutes <= 0
        ? "Recovery time must be above zero."
        : t.rpoMinutes < 0
          ? "Data-loss window cannot be negative."
          : t.tier === 1 && t.rtoMinutes > 240
            ? "A tier 1 service must recover within 4 hours (240 minutes)."
            : t.tier === 1 && t.rpoMinutes > 60
              ? "A tier 1 service may lose at most 60 minutes of data."
              : null;
export const rtoMet = (target: number, actualMinutes: number | null) =>
  actualMinutes === null ? null : actualMinutes <= target;
export const rpoMet = (targetMinutes: number, lastGoodAgeMinutes: number | null) =>
  lastGoodAgeMinutes === null ? false : lastGoodAgeMinutes <= targetMinutes;

/** BKP013/018/019: exercise step ticks. */
export type Tick = { key: string; doneAt: string | null; doneBy: string | null; note?: string };
export const newTicks = (keys: string[]): Tick[] =>
  keys.map((key) => ({ key, doneAt: null, doneBy: null }));
export const tickStep = (
  ticks: Tick[],
  key: string,
  by: string,
  now: Date,
  note?: string,
): Tick[] => {
  if (!ticks.some((t) => t.key === key)) throw new Error("No such step.");
  return ticks.map((t) =>
    t.key === key
      ? {
          ...t,
          doneAt: t.doneAt ?? now.toISOString(),
          doneBy: t.doneBy ?? by,
          note: note ?? t.note,
        }
      : t,
  );
};
export const nextStep = (ticks: Tick[]) => ticks.find((t) => !t.doneAt)?.key ?? null;
export const exerciseMinutes = (startedAt: Date, endedAt: Date) =>
  Math.max(1, Math.round((endedAt.getTime() - startedAt.getTime()) / 60_000));
export const progressPct = (ticks: Tick[]) =>
  ticks.length ? Math.round((ticks.filter((t) => t.doneAt).length / ticks.length) * 100) : 0;

/** BKP014: alert escalation. Level 0 = first line; each level adds `escalateAfterMinutes`. */
export type Route = { severity: string; role: string; level: number; escalateAfterMinutes: number };
export const routeProblem = (r: Route): string | null =>
  !["warning", "critical"].includes(r.severity)
    ? "Severity is warning or critical."
    : r.role.trim().length < 3
      ? "Name the role to alert."
      : !Number.isInteger(r.level) || r.level < 0 || r.level > 3
        ? "Level is 0 to 3."
        : r.escalateAfterMinutes < 5 || r.escalateAfterMinutes > 1440
          ? "Escalate after 5 minutes to 24 hours."
          : null;
export const rolesToAlert = (
  routes: Route[],
  severity: string,
  openedAt: Date,
  now: Date,
): string[] => {
  const mins = (now.getTime() - openedAt.getTime()) / 60_000;
  const mine = routes.filter((r) => r.severity === severity).sort((a, b) => a.level - b.level);
  const out: string[] = [];
  let at = 0;
  for (const lvl of [...new Set(mine.map((r) => r.level))]) {
    if (mins >= at) out.push(...mine.filter((r) => r.level === lvl).map((r) => r.role));
    at += Math.max(...mine.filter((r) => r.level === lvl).map((r) => r.escalateAfterMinutes));
  }
  return [...new Set(out)];
};

/** BKP015: history filters. */
export type HistoryFilter = { kind?: string; status?: string; from?: Date; to?: Date };
export const matchesHistory = (
  r: { kind: string; status: string; startedAt: Date },
  f: HistoryFilter,
) =>
  (!f.kind || r.kind === f.kind) &&
  (!f.status || r.status === f.status) &&
  (!f.from || r.startedAt >= f.from) &&
  (!f.to || r.startedAt <= f.to);

/** BKP016: audit report rows to CSV. */
export const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /^[=+\-@]/.test(s) ? `'${s}` : s;
};
export const toCsv = (head: string[], rows: unknown[][]) =>
  [head, ...rows]
    .map((r) =>
      r
        .map((c) => {
          const s = csvCell(c);
          return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(","),
    )
    .join("\n");
export const DR_AUDIT_ACTIONS = [
  "BACKUP_REPORTED",
  "BACKUP_VERIFIED",
  "BACKUP_CHECKSUM_MISMATCH",
  "BACKUP_JOB_DEFINED",
  "BACKUP_ENCRYPTION_CHECK",
  "BACKUP_ACCESS",
  "BACKUP_RETENTION_SWEEP",
  "DR_PLAN_DRAFTED",
  "DR_PLAN_APPROVED",
  "DR_RESTORE_TEST",
  "DR_EXERCISE_STARTED",
  "DR_EXERCISE_CLOSED",
  "DR_PROCEDURE_SAVED",
  "DR_FAILOVER_CHECK",
];

/** BKP017: critical dependencies. */
export const dependencyProblem = (d: {
  name: string;
  kind: string;
  impact: string;
  fallback: string;
  tier: number;
}): string | null =>
  d.name.trim().length < 2
    ? "Name the dependency."
    : ![
          "hosting",
          "database",
          "email",
          "sms",
          "payments",
          "identity",
          "storage",
          "dns",
          "other",
        ].includes(d.kind)
      ? "Kind is hosting, database, email, sms, payments, identity, storage, dns or other."
      : d.impact.trim().length < 10
        ? "Describe what stops working if it fails."
        : ![1, 2, 3].includes(d.tier)
          ? "Tier is 1, 2 or 3."
          : d.tier === 1 && d.fallback.trim().length < 10
            ? "A tier 1 dependency needs a written fallback."
            : null;
export const dependenciesWithoutFallback = (
  ds: { name: string; tier: number; fallback: string; active: boolean }[],
) => ds.filter((d) => d.active && d.tier <= 2 && d.fallback.trim().length < 10).map((d) => d.name);

/** BKP018: failover readiness. Each check is pass/fail with the reason. */
export type Check = { key: string; ok: boolean; detail: string };
export function failoverChecks(
  i: {
    planApproved: boolean;
    lastGoodBackupAgeMinutes: number | null;
    rpoMinutes: number;
    lastDrillPassedAt: Date | null;
    dependenciesWithoutFallback: string[];
    missingScenarios: string[];
    encryptedLatest: boolean;
  },
  now: Date,
): Check[] {
  const drillAge = i.lastDrillPassedAt
    ? Math.round((now.getTime() - i.lastDrillPassedAt.getTime()) / 86_400_000)
    : null;
  return [
    {
      key: "plan_approved",
      ok: i.planApproved,
      detail: i.planApproved
        ? "An approved recovery plan is in force."
        : "No approved recovery plan.",
    },
    {
      key: "backup_fresh",
      ok: i.lastGoodBackupAgeMinutes !== null && i.lastGoodBackupAgeMinutes <= i.rpoMinutes,
      detail:
        i.lastGoodBackupAgeMinutes === null
          ? "No successful backup on record."
          : `Newest good backup is ${i.lastGoodBackupAgeMinutes} min old (limit ${i.rpoMinutes}).`,
    },
    {
      key: "backup_encrypted",
      ok: i.encryptedLatest,
      detail: i.encryptedLatest ? "Newest backup is encrypted." : "Newest backup is not encrypted.",
    },
    {
      key: "drill_recent",
      ok: drillAge !== null && drillAge <= 180,
      detail:
        drillAge === null
          ? "No restore drill has passed."
          : `Last passing restore drill ${drillAge} days ago.`,
    },
    {
      key: "fallbacks",
      ok: i.dependenciesWithoutFallback.length === 0,
      detail: i.dependenciesWithoutFallback.length
        ? `No fallback for: ${i.dependenciesWithoutFallback.join(", ")}.`
        : "Every tier 1–2 dependency has a fallback.",
    },
    {
      key: "procedures",
      ok: i.missingScenarios.length === 0,
      detail: i.missingScenarios.length
        ? `No procedure for: ${i.missingScenarios.join(", ")}.`
        : "A procedure exists for every scenario.",
    },
  ];
}
export const readiness = (checks: Check[]) => ({
  ready: checks.every((c) => c.ok),
  failing: checks.filter((c) => !c.ok).map((c) => c.key),
  score: Math.round((checks.filter((c) => c.ok).length / Math.max(1, checks.length)) * 100),
});

/** BKP019: compare record counts before and after a recovery. */
export function reconcileCounts(
  before: Record<string, number>,
  after: Record<string, number>,
  tolerancePct = 0,
): { table: string; before: number; after: number; lost: number; ok: boolean }[] {
  return Object.keys(before)
    .sort()
    .map((table) => {
      const b = before[table],
        a = after[table] ?? 0,
        lost = Math.max(0, b - a);
      return {
        table,
        before: b,
        after: a,
        lost,
        ok: b === 0 ? true : (lost / b) * 100 <= tolerancePct,
      };
    });
}

/** BKP020: continuity document versions. */
export const continuityProblem = (d: { title: string; body: string }): string | null =>
  d.title.trim().length < 5
    ? "Give the document a title."
    : d.body.trim().length < 100
      ? "A continuity document needs at least 100 characters."
      : d.body.length > 100_000
        ? "Keep the document under 100,000 characters."
        : null;
export const nextVersion = (versions: number[]) =>
  versions.length ? Math.max(...versions) + 1 : 1;
export function lineDiff(a: string, b: string): { added: number; removed: number } {
  const x = new Set(
      a
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
    y = new Set(
      b
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean),
    );
  return {
    added: [...y].filter((l) => !x.has(l)).length,
    removed: [...x].filter((l) => !y.has(l)).length,
  };
}
export const reviewDue = (approvedAt: Date | null, now: Date, everyDays = 365) =>
  !approvedAt || now.getTime() - approvedAt.getTime() > everyDays * 86_400_000;
