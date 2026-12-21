// Batch 69 — KFEAT-066/070/073/059: validated, admin-editable settings with defaults and a short cache.
import { applyRetentionSetting } from "./retention-schedule.js"; // A19
import { z } from "zod/v3";
import { prisma } from "./prisma.js";
import { TtlCache } from "./ttl-cache.js";
import { PASS_MARK_PERCENT, GRADE_BANDS, type GradeBand } from "./grade-scale.js";

export const SETTING_SCHEMAS = {
  "feature.flags": z.record(z.string().regex(/^[a-z][a-z0-9._-]{0,60}$/), z.boolean()),
  branding: z.object({
    institutionName: z.string().min(2).max(120),
    tagline: z.string().max(200).optional(),
    primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    supportEmail: z.string().email().optional(),
    footerText: z.string().max(300).optional(),
    logoUrl: z
      .string()
      .max(400_000)
      .regex(
        /^(\/[A-Za-z0-9._\/-]+|https:\/\/[^\s"'<>]+|data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\/=]+)$/,
        "Use a /path, an https:// URL or a PNG/JPEG/WebP data URI",
      )
      .optional(),
  }),
  "kpi.targets": z.object({
    collectionRatePercent: z.number().min(0).max(100),
    retentionPercent: z.number().min(0).max(100),
    passRatePercent: z.number().min(0).max(100),
    maxOpenTickets: z.number().int().min(0).max(100000),
  }),
  "academic.rules": z.object({
    passMarkPercent: z.number().min(0).max(100),
    lateSubmissionPenaltyPercent: z.number().min(0).max(100),
    maxAttemptsDefault: z.number().int().min(1).max(20),
  }),
  // GRD009 — the percentage → letter scale. At least two bands, one starting at 0, no duplicate starts or letters.
  "academic.gradeScale": z
    .array(z.object({ min: z.number().min(0).max(100), letter: z.string().trim().min(1).max(3) }))
    .min(2, "Add at least two bands")
    .max(12)
    .superRefine((bands, ctx) => {
      if (!bands.some((b) => b.min === 0))
        ctx.addIssue({
          code: "custom",
          message: "One band must start at 0 so every mark has a letter",
        });
      if (new Set(bands.map((b) => b.min)).size !== bands.length)
        ctx.addIssue({ code: "custom", message: "Two bands start at the same percentage" });
      if (new Set(bands.map((b) => b.letter.toUpperCase())).size !== bands.length)
        ctx.addIssue({ code: "custom", message: "Two bands use the same letter" });
    }),
  "finance.limits": z.object({ refundApprovalLimitKes: z.number().min(0).max(100_000_000) }),
  "privacy.notice": z.object({
    version: z.string().min(1).max(20),
    url: z.string().url().optional(),
    summary: z.string().min(10).max(2000),
  }),
  // A19 (ADM019) — how long operational data is kept before the retention job removes it. Unset fields fall back to RETENTION_*_DAYS, then the built-in default.
  "retention.days": z
    .object({
      failedLoginDays: z.number().int().min(7).max(3650).optional(),
      resetTokenDays: z.number().int().min(1).max(365).optional(),
      readNotificationDays: z.number().int().min(30).max(3650).optional(),
    })
    .strict(),
  // A22 (DEV006) — non-secret Virtual Lab address; PORTAL_WEBHOOK_SECRET / SSO secret stay in env or the credential store.
  "integration.lab": z.object({ baseUrl: z.string().url().max(300).optional() }),
  // A25 (ANA014/ANA015) — when a learner counts as inactive and how many overdue items count as missing work. Read by lib/at-risk-service.ts.
  "risk.thresholds": z.object({
    inactiveDays: z.number().int().min(3).max(90),
    missingWorkMin: z.number().int().min(1).max(10),
  }),
} as const;
export type SettingKey = keyof typeof SETTING_SCHEMAS;

export const SETTING_DEFAULTS: { [K in SettingKey]: z.infer<(typeof SETTING_SCHEMAS)[K]> } = {
  "feature.flags": {},
  branding: { institutionName: "MAU Business College", primaryColor: "#1B3A4B" },
  "kpi.targets": {
    collectionRatePercent: 85,
    retentionPercent: 90,
    passRatePercent: 75,
    maxOpenTickets: 25,
  },
  "academic.rules": {
    passMarkPercent: 40,
    lateSubmissionPenaltyPercent: 10,
    maxAttemptsDefault: 1,
  },
  "academic.gradeScale": GRADE_BANDS.map((b) => ({ ...b })),
  "finance.limits": { refundApprovalLimitKes: 0 },
  "privacy.notice": {
    version: "0",
    summary: "Privacy notice not yet published by the institution.",
  },
  "retention.days": {},
  "integration.lab": {},
  "risk.thresholds": { inactiveDays: 12, missingWorkMin: 1 }, // same numbers as RISK_DEFAULTS in lib/at-risk-rules.ts (a test pins them)
};
export const PUBLIC_SETTING_KEYS: SettingKey[] = ["feature.flags", "branding", "privacy.notice"];
export const isSettingKey = (k: string): k is SettingKey =>
  Object.prototype.hasOwnProperty.call(SETTING_SCHEMAS, k);

const cache = new TtlCache<unknown>(30_000, 50);
// The college is now "MAU Business College". A branding row saved under an earlier name/logo must not keep showing it,
// so legacy values are mapped to the current ones on read (the stored row is left untouched).
type BrandingValue = { institutionName: string; logoUrl?: string; [k: string]: unknown };
const LEGACY_COLLEGE_NAME = /\b(measur|kvbdtc|oivdbtc|open institute)\b/i;
function withCurrentBranding<T extends BrandingValue>(b: T): T {
  const out = { ...b };
  if (LEGACY_COLLEGE_NAME.test(out.institutionName)) out.institutionName = "MAU Business College";
  if (out.logoUrl && /\/logo\.jpe?g$/i.test(out.logoUrl)) out.logoUrl = "/logo.png";
  return out;
}

export async function getSetting<K extends SettingKey>(
  key: K,
): Promise<z.infer<(typeof SETTING_SCHEMAS)[K]>> {
  return cache.getOrLoad(key, async () => {
    const row = await prisma.systemSetting.findUnique({ where: { key } });
    const parsed = row ? SETTING_SCHEMAS[key].safeParse(row.value) : null;
    const value = parsed?.success ? parsed.data : SETTING_DEFAULTS[key]; // a corrupt row never breaks callers
    return key === "branding" ? withCurrentBranding(value as BrandingValue) : value;
  }) as Promise<z.infer<(typeof SETTING_SCHEMAS)[K]>>;
}
export const invalidateSettings = () => cache.invalidate();

/** The institution's pass mark (Settings → academic rules). Falls back to the built-in 40% if settings are unreadable. */
export async function getPassMarkPercent(): Promise<number> {
  try {
    return (await getSetting("academic.rules")).passMarkPercent;
  } catch {
    return PASS_MARK_PERCENT;
  }
}

/** The institution's letter-grade scale (Settings → academic.gradeScale), highest band first. Falls back to the built-in A–E scale. */
export async function getGradeBands(): Promise<GradeBand[]> {
  try {
    return [...(await getSetting("academic.gradeScale"))].sort((a, b) => b.min - a.min);
  } catch {
    return GRADE_BANDS.map((b) => ({ ...b }));
  }
}

/** A19 (ADM002) — attempts a new assessment gets when the author does not choose. Falls back to 1 if settings are unreadable. */
export async function getDefaultMaxAttempts(): Promise<number> {
  try {
    const lp = await prisma.learningPolicy.findUnique({ where: { key: "quiz.maxAttempts" } });
    if (lp && typeof lp.value === "number") return lp.value;
  } catch {
    /* fall through to the older setting */
  } // A38 LMS027
  try {
    return (await getSetting("academic.rules")).maxAttemptsDefault;
  } catch {
    return 1;
  }
}

/** A19 (ADM002) — late penalty (percent per day) a new assignment gets when the author does not set one. */
export async function getDefaultLatePenaltyPct(): Promise<number> {
  try {
    const lp = await prisma.learningPolicy.findUnique({ where: { key: "late.penaltyPercent" } });
    if (lp && typeof lp.value === "number") return lp.value;
  } catch {
    /* fall through */
  } // A38 LMS027
  try {
    return (await getSetting("academic.rules")).lateSubmissionPenaltyPercent;
  } catch {
    return 10;
  }
}

/** A19 (ADM019) — the env the retention schedule and purge job read, with any days saved under System Settings → retention.days applied on top. */
export async function retentionEnv(
  env: NodeJS.ProcessEnv = process.env,
): Promise<NodeJS.ProcessEnv> {
  try {
    return applyRetentionSetting(env, await getSetting("retention.days"));
  } catch {
    return env;
  }
}
