// A15 (PRV010) — the data-retention schedule as data, so it can be shown, reviewed and tested rather than living only in
// the purge job's env variables. `purged` rows are removed by the retention job (lib/reminder-jobs.ts); `kept` rows are
// never purged automatically and say why. The default periods are configuration, not legal advice: confirm them with the
// data-protection officer.
export type RetentionRule = {
  key: string;
  label: string;
  envVar: string | null;
  defaultDays: number | null;
  days: number | null;
  action: "purged" | "kept";
  reason: string;
};

const days = (env: NodeJS.ProcessEnv, k: string, d: number) => {
  const n = Number(env[k]);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : d;
};

export function retentionSchedule(env: NodeJS.ProcessEnv = process.env): RetentionRule[] {
  const purged = (
    key: string,
    label: string,
    envVar: string,
    d: number,
    reason: string,
  ): RetentionRule => ({
    key,
    label,
    envVar,
    defaultDays: d,
    days: days(env, envVar, d),
    action: "purged",
    reason,
  });
  const kept = (key: string, label: string, reason: string): RetentionRule => ({
    key,
    label,
    envVar: null,
    defaultDays: null,
    days: null,
    action: "kept",
    reason,
  });
  return [
    purged(
      "failed_logins",
      "Failed sign-in attempts",
      "RETENTION_FAILED_LOGIN_DAYS",
      90,
      "Needed only to detect brute-force attacks.",
    ),
    purged(
      "reset_tokens",
      "Spent or expired password-reset tokens",
      "RETENTION_RESET_TOKEN_DAYS",
      30,
      "Single-use links have no value once spent.",
    ),
    purged(
      "read_notifications",
      "Read in-app notifications",
      "RETENTION_READ_NOTIFICATION_DAYS",
      365,
      "Convenience history, not a record.",
    ),
    {
      key: "idempotency",
      label: "Request replay keys",
      envVar: null,
      defaultDays: 2,
      days: 2,
      action: "purged",
      reason: "The replay window is two days.",
    },
    kept(
      "academic_records",
      "Results, transcripts and certificates",
      "Academic records are kept for the life of the qualification and are never purged automatically.",
    ),
    kept(
      "financial_records",
      "Invoices, payments and receipts",
      "Financial records follow statutory retention; removal is a manual, approved action.",
    ),
    kept("audit_log", "Audit log", "The audit trail is append-only and is not purged by this job."),
  ];
}

export function describeSchedule(rules: RetentionRule[]): string[] {
  return rules.map((r) =>
    r.action === "purged"
      ? `${r.label}: removed after ${r.days} day(s).`
      : `${r.label}: kept — ${r.reason}`,
  );
}

/** A19 (ADM019) — saved settings win over environment variables, which win over the built-in defaults. Pure. */
export function applyRetentionSetting(
  env: NodeJS.ProcessEnv,
  s: { failedLoginDays?: number; resetTokenDays?: number; readNotificationDays?: number },
): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...env };
  if (s.failedLoginDays) out.RETENTION_FAILED_LOGIN_DAYS = String(s.failedLoginDays);
  if (s.resetTokenDays) out.RETENTION_RESET_TOKEN_DAYS = String(s.resetTokenDays);
  if (s.readNotificationDays) out.RETENTION_READ_NOTIFICATION_DAYS = String(s.readNotificationDays);
  return out;
}

/** A22 (GOV009) — the purge job's cut-off dates, derived from the schedule itself so the shown periods and the enforced periods cannot drift apart. */
export function retentionCutoffs(env: NodeJS.ProcessEnv = process.env, now = new Date()) {
  const byKey = new Map(retentionSchedule(env).map((r) => [r.key, r.days ?? 0]));
  const cut = (k: string) => new Date(now.getTime() - (byKey.get(k) ?? 0) * 86_400_000);
  return {
    failedLogins: cut("failed_logins"),
    resetTokens: cut("reset_tokens"),
    readNotifications: cut("read_notifications"),
  };
}

/** A22 (GOV009) — the purge only runs from the daily scheduler; say plainly when that scheduler is off. Pure. */
export function retentionEnforcement(env: NodeJS.ProcessEnv = process.env): {
  enforced: boolean;
  message: string;
} {
  const on = env.REMINDER_SCHEDULER_ENABLED === "true";
  return on
    ? { enforced: true, message: "The daily job removes the records marked 'removed after' below." }
    : {
        enforced: false,
        message:
          "The daily scheduler is OFF (REMINDER_SCHEDULER_ENABLED is not 'true'): nothing is removed automatically. An administrator can still run the purge by hand.",
      };
}
