// A36 IAM — pure rules for identity: email/phone verification, TOTP + recovery codes, sessions, temporary accounts, login notices, password-policy configuration, duplicate detection, delegation, support recovery and profile visibility. No database here.
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
} from "node:crypto";
import { PRIVILEGED } from "./access-review-rules.js";

const DAY = 86_400_000,
  MIN = 60_000;
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");

/* ---- IAM013 email verification ---- */
export const EMAIL_TTL_MS = 48 * 3_600_000;
export const emailTokenProblem = (
  t: { usedAt: Date | null; expiresAt: Date },
  now: Date,
): string | null =>
  t.usedAt
    ? "This link was already used."
    : t.expiresAt <= now
      ? "This link has expired. Ask for a new one."
      : null;
export const resendProblem = (lastCreatedAt: Date | null, now: Date, minutes = 2) =>
  lastCreatedAt && now.getTime() - lastCreatedAt.getTime() < minutes * MIN
    ? `Wait ${minutes} minutes before asking again.`
    : null;
export const loginGate = (o: { requireEmail: boolean; emailVerified: boolean; role: string }) =>
  o.requireEmail && !o.emailVerified && !["SUPER_ADMIN"].includes(o.role)
    ? "EMAIL_UNVERIFIED"
    : null;

/* ---- IAM014 phone verification ---- */
export const OTP_TTL_MS = 10 * MIN;
export const OTP_MAX_ATTEMPTS = 5;
export const newOtp = () => String(randomInt(0, 1_000_000)).padStart(6, "0");
export const otpHash = (userId: string, code: string, secret: string) =>
  createHmac("sha256", secret).update(`${userId}:${code}`).digest("hex");
export function normaliseKePhone(raw: string): string | null {
  const d = raw.replace(/[\s\-()]/g, "");
  const m = /^(?:\+?254|0)([17]\d{8})$/.exec(d);
  return m ? "+254" + m[1] : null;
}
export function otpProblem(
  r: { expiresAt: Date; attempts: number; verifiedAt: Date | null },
  now: Date,
): string | null {
  if (r.verifiedAt) return "This number is already verified.";
  if (r.expiresAt <= now) return "The code has expired. Ask for a new one.";
  if (r.attempts >= OTP_MAX_ATTEMPTS) return "Too many wrong tries. Ask for a new code.";
  return null;
}
export const otpRequestProblem = (sentInLastHour: number) =>
  sentInLastHour >= 5 ? "You've asked for too many codes. Try again in an hour." : null;

/* ---- IAM018 TOTP (RFC 6238, SHA-1, 6 digits, 30 s) ---- */
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const base32 = (b: Buffer) => {
  let bits = 0,
    v = 0,
    out = "";
  for (const x of b) {
    v = (v << 8) | x;
    bits += 8;
    while (bits >= 5) {
      out += B32[(v >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(v << (5 - bits)) & 31];
  return out;
};
export const unbase32 = (s: string) => {
  let bits = 0,
    v = 0;
  const out: number[] = [];
  for (const c of s.replace(/=+$/, "").toUpperCase()) {
    const i = B32.indexOf(c);
    if (i < 0) continue;
    v = (v << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((v >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
};
export const newTotpSecret = () => base32(randomBytes(20));
export function totp(secretB32: string, atMs: number, step = 30, digits = 6): string {
  const counter = Math.floor(atMs / 1000 / step);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const h = createHmac("sha1", unbase32(secretB32)).update(buf).digest();
  const o = h[h.length - 1] & 15;
  const code = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(code % 10 ** digits).padStart(digits, "0");
}
/** Accepts the current and neighbouring 30-second windows; refuses a window already used (replay). Returns the matched step or null. */
export function verifyTotp(
  secretB32: string,
  code: string,
  atMs: number,
  lastStep: number | null,
  window = 1,
): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const cur = Math.floor(atMs / 30_000);
  for (let d = -window; d <= window; d++) {
    const step = cur + d;
    if (lastStep !== null && step <= lastStep) continue;
    if (totp(secretB32, step * 30_000) === code) return step;
  }
  return null;
}
export const otpauthUrl = (issuer: string, account: string, secret: string) =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
export const newRecoveryCodes = (n = 8) =>
  Array.from({ length: n }, () => {
    const r = randomBytes(5).toString("hex").toUpperCase();
    return `${r.slice(0, 5)}-${r.slice(5)}`;
  });
export const normaliseRecovery = (c: string) => {
  const x = c.replace(/[\s-]/g, "").toUpperCase();
  return x.length === 10 ? `${x.slice(0, 5)}-${x.slice(5)}` : x;
};
export function useRecoveryCode(hashes: string[], code: string): string[] | null {
  const h = sha256(normaliseRecovery(code));
  return hashes.includes(h) ? hashes.filter((x) => x !== h) : null;
}
const key = (secret: string) => createHash("sha256").update(`mfa:${secret}`).digest();
export function sealSecret(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(secret), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64url")).join(".");
}
export function openSecret(sealed: string, secret: string): string | null {
  try {
    const [iv, tag, enc] = sealed.split(".").map((p) => Buffer.from(p, "base64url"));
    const d = createDecipheriv("aes-256-gcm", key(secret), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
export const CHALLENGE_TTL_MS = 5 * MIN;
export const CHALLENGE_MAX_ATTEMPTS = 5;
export const challengeProblem = (
  c: { expiresAt: Date; usedAt: Date | null; attempts: number },
  now: Date,
) =>
  c.usedAt
    ? "That sign-in step was already used. Sign in again."
    : c.expiresAt <= now
      ? "That sign-in step expired. Sign in again."
      : c.attempts >= CHALLENGE_MAX_ATTEMPTS
        ? "Too many wrong codes. Sign in again."
        : null;

/* ---- SEC052 admin MFA enforcement ---- */
export const isPrivilegedRole = (role: string) => (PRIVILEGED as readonly string[]).includes(role);
export type MfaEnforcement = { enforced: boolean; graceDays: number; startedAt: Date | null };
export function mfaGate(
  e: MfaEnforcement,
  user: { role: string; mfaConfirmed: boolean },
  now: Date,
): "ok" | "grace" | "setup_required" | "code_required" {
  if (user.mfaConfirmed) return "code_required";
  if (!e.enforced || !isPrivilegedRole(user.role)) return "ok";
  const end = e.startedAt ? e.startedAt.getTime() + e.graceDays * DAY : 0;
  return now.getTime() < end ? "grace" : "setup_required";
}
export const graceLeftDays = (e: MfaEnforcement, now: Date) =>
  e.startedAt
    ? Math.max(0, Math.ceil((e.startedAt.getTime() + e.graceDays * DAY - now.getTime()) / DAY))
    : 0;
export const enforcementProblem = (graceDays: number) =>
  !Number.isInteger(graceDays) || graceDays < 0 || graceDays > 90
    ? "The grace period must be 0 to 90 days."
    : null;

/* ---- IAM021/022 sessions ---- */
export const DEFAULT_MAX_SESSIONS = 5;
export const maxSessionsProblem = (n: number) =>
  !Number.isInteger(n) || n < 1 || n > 20 ? "Allow between 1 and 20 sessions." : null;
/** Which live sessions must go so that, after adding one more, at most `max` remain (oldest-seen first). */
export function sessionsToRevoke(live: { id: string; lastSeenAt: Date }[], max: number): string[] {
  const keep = Math.max(0, max - 1);
  return [...live]
    .sort((a, b) => a.lastSeenAt.getTime() - b.lastSeenAt.getTime())
    .slice(0, Math.max(0, live.length - keep))
    .map((s) => s.id);
}
export const sessionLive = (s: { revokedAt: Date | null; expiresAt: Date }, now: Date) =>
  !s.revokedAt && s.expiresAt > now;
export const revokeProblem = (
  s: { userId: string; revokedAt: Date | null } | null,
  actorId: string,
) =>
  !s || s.userId !== actorId
    ? "Session not found."
    : s.revokedAt
      ? "That session was already ended."
      : null;

/* ---- IAM036 temporary accounts ---- */
export function tempAccountProblem(expiresAt: Date, now: Date, role: string): string | null {
  if (expiresAt <= now) return "The end date must be in the future.";
  if (expiresAt.getTime() - now.getTime() > 366 * DAY)
    return "A temporary account can last at most a year.";
  if (isPrivilegedRole(role))
    return "Privileged accounts can't be temporary; use a time-limited delegation instead.";
  return null;
}
export const tempAction = (
  t: { expiresAt: Date; warnedAt: Date | null; expiredAt: Date | null },
  now: Date,
  warnDays = 3,
): "none" | "warn" | "expire" =>
  t.expiredAt
    ? "none"
    : t.expiresAt <= now
      ? "expire"
      : !t.warnedAt && t.expiresAt.getTime() - now.getTime() <= warnDays * DAY
        ? "warn"
        : "none";
export const extendProblem = (extensions: number, newEnd: Date, curEnd: Date, now: Date) =>
  extensions >= 3
    ? "A temporary account can be extended at most three times."
    : newEnd <= curEnd
      ? "The new end date must be later than the current one."
      : newEnd.getTime() - now.getTime() > 366 * DAY
        ? "Not more than a year ahead."
        : null;

/* ---- IAM039 login notices ---- */
export function loginNoticeWanted(
  s: { onNewDevice: boolean; onEveryLogin: boolean },
  flags: string[],
): boolean {
  return (
    s.onEveryLogin ||
    (s.onNewDevice && (flags.includes("new_device") || flags.includes("new_network")))
  );
}
export const failedNoticeWanted = (s: { onFailedAttempts: boolean }, recentFails: number) =>
  s.onFailedAttempts && recentFails >= 3;
export const loginNoticeText = (
  flags: string[],
  ip: string | null,
  device: string | null,
  at: Date,
) =>
  `Signed in${device ? ` on ${device}` : ""}${ip ? ` from ${ip}` : ""} at ${at.toISOString().slice(0, 16).replace("T", " ")} UTC.${flags.includes("new_device") ? " This is a device we haven't seen before." : ""} If this wasn't you, change your password and sign out everywhere.`;

/* ---- IAM037 password policy configuration ---- */
export type PasswordPolicy = {
  minLength: number;
  minClasses: number;
  maxAgeDays: number;
  blockReuse: number;
};
export const DEFAULT_POLICY: PasswordPolicy = {
  minLength: 10,
  minClasses: 3,
  maxAgeDays: 0,
  blockReuse: 1,
};
export function policyConfigProblem(p: Partial<PasswordPolicy>): string | null {
  if (
    p.minLength !== undefined &&
    (!Number.isInteger(p.minLength) || p.minLength < 8 || p.minLength > 64)
  )
    return "Minimum length must be 8 to 64.";
  if (
    p.minClasses !== undefined &&
    (!Number.isInteger(p.minClasses) || p.minClasses < 2 || p.minClasses > 4)
  )
    return "Character classes must be 2 to 4.";
  if (
    p.maxAgeDays !== undefined &&
    (!Number.isInteger(p.maxAgeDays) ||
      p.maxAgeDays < 0 ||
      (p.maxAgeDays > 0 && p.maxAgeDays < 30) ||
      p.maxAgeDays > 730)
  )
    return "Password age must be 0 (never) or 30 to 730 days.";
  if (
    p.blockReuse !== undefined &&
    (!Number.isInteger(p.blockReuse) || p.blockReuse < 1 || p.blockReuse > 10)
  )
    return "Remember 1 to 10 previous passwords.";
  return null;
}
export const mergePolicy = (stored: unknown): PasswordPolicy => ({
  ...DEFAULT_POLICY,
  ...(stored && typeof stored === "object"
    ? Object.fromEntries(
        Object.entries(stored as Record<string, unknown>).filter(
          ([k, v]) => k in DEFAULT_POLICY && Number.isInteger(v),
        ),
      )
    : {}),
});
export const passwordExpired = (changedAt: Date, maxAgeDays: number, now: Date) =>
  maxAgeDays > 0 && now.getTime() - changedAt.getTime() > maxAgeDays * DAY;

/* ---- IAM031 archival ---- */
export function archiveProblem(o: {
  actorId: string;
  targetId: string;
  targetRole: string;
  activeSuperAdmins: number;
  alreadyArchived: boolean;
  reason: string;
}): string | null {
  if (o.reason.trim().length < 5) return "Give a reason of at least 5 characters.";
  if (o.actorId === o.targetId) return "You can't archive your own account.";
  if (o.alreadyArchived) return "This account is already archived.";
  if (o.targetRole === "SUPER_ADMIN" && o.activeSuperAdmins <= 1)
    return "That is the last active super admin.";
  return null;
}

/* ---- IAM032 duplicates ---- */
export const normName = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join(" ");
export function lev(a: string, b: string): number {
  const m = a.length,
    n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
export const nameSimilarity = (a: string, b: string) => {
  const x = normName(a),
    y = normName(b);
  if (!x || !y) return 0;
  return 1 - lev(x, y) / Math.max(x.length, y.length);
};
export type Ident = { id: string; email: string; phone: string | null; name: string | null };
export function duplicateSignals(a: Ident, b: Ident): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;
  const pa = a.phone ? normaliseKePhone(a.phone) : null,
    pb = b.phone ? normaliseKePhone(b.phone) : null;
  if (pa && pa === pb) {
    score += 60;
    reasons.push("same phone number");
  }
  const la = a.email
      .split("@")[0]
      .toLowerCase()
      .replace(/[.\-_+\d]/g, ""),
    lb = b.email
      .split("@")[0]
      .toLowerCase()
      .replace(/[.\-_+\d]/g, "");
  if (la.length >= 5 && la === lb) {
    score += 25;
    reasons.push("same email name");
  }
  if (a.name && b.name) {
    const s = nameSimilarity(a.name, b.name);
    if (s >= 0.95) {
      score += 45;
      reasons.push("same name");
    } else if (s >= 0.8) {
      score += 25;
      reasons.push("very similar name");
    }
  }
  return { score, reasons };
}
export const isLikelyDuplicate = (score: number) => score >= 70;
export const isPossibleDuplicate = (score: number) => score >= 45;

/* ---- IAM041 delegation ---- */
export const DELEGABLE = [
  "unlock_account",
  "reset_password",
  "activate_account",
  "view_login_history",
] as const;
export function delegationProblem(
  o: {
    delegatorRole: string;
    delegatorId: string;
    delegateId: string;
    actions: string[];
    expiresAt: Date;
  },
  now: Date,
): string | null {
  if (o.delegatorId === o.delegateId) return "You can't delegate to yourself.";
  if (!isPrivilegedRole(o.delegatorRole)) return "Only administrators can delegate.";
  if (!o.actions.length || o.actions.some((a) => !(DELEGABLE as readonly string[]).includes(a)))
    return `Choose from: ${DELEGABLE.join(", ")}.`;
  if (o.expiresAt <= now) return "The end date must be in the future.";
  if (o.expiresAt.getTime() - now.getTime() > 90 * DAY)
    return "A delegation can last at most 90 days.";
  return null;
}
export const delegationActive = (
  d: { revokedAt: Date | null; expiresAt: Date; actions: string[] },
  action: string,
  now: Date,
) => !d.revokedAt && d.expiresAt > now && d.actions.includes(action);
export const delegatedTargetProblem = (targetRole: string, targetId: string, delegateId: string) =>
  targetId === delegateId
    ? "You can't act on your own account."
    : isPrivilegedRole(targetRole)
      ? "Delegated actions can't touch privileged accounts."
      : null;

/* ---- IAM042 support-assisted recovery ---- */
export const RECOVERY_CHECKS = [
  "id_document_seen",
  "student_or_staff_number_matches",
  "security_question_or_callback",
  "request_not_from_third_party",
] as const;
export const SUPPORT_ROLES = ["ICT_ADMIN", "REGISTRAR", "SUPER_ADMIN"];
export const RECOVERY_APPROVERS = ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "ICT_ADMIN"];
export function recoveryRequestProblem(o: {
  checks: Record<string, boolean>;
  reason: string;
  targetRole: string;
  openForTarget: number;
}): string | null {
  const missing = RECOVERY_CHECKS.filter((c) => !o.checks[c]);
  if (missing.length) return `Complete every identity check first: ${missing.join(", ")}.`;
  if (o.reason.trim().length < 10) return "Describe the request in at least 10 characters.";
  if (o.targetRole === "SUPER_ADMIN")
    return "Super-admin recovery is done by the system owner, not by support.";
  if (o.openForTarget) return "A recovery request for this person is already open.";
  return null;
}
export function recoveryDecisionProblem(
  r: { status: string; requestedById: string },
  deciderId: string,
  deciderRole: string,
): string | null {
  if (r.status !== "pending") return `This request is already ${r.status}.`;
  if (r.requestedById === deciderId) return "A second person must approve this.";
  if (!RECOVERY_APPROVERS.includes(deciderRole)) return "You can't approve recovery requests.";
  return null;
}
export const tempPassword = () => {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZ",
    b = "abcdefghijkmnopqrstuvwxyz",
    c = "23456789",
    d = "!@#$%&*";
  const pick = (s: string) => s[randomInt(0, s.length)];
  return [
    pick(a),
    pick(a),
    pick(b),
    pick(b),
    pick(b),
    pick(c),
    pick(c),
    pick(d),
    pick(a),
    pick(b),
    pick(c),
    pick(b),
  ].join("");
};
export const recoveryExpired = (createdAt: Date, now: Date) =>
  now.getTime() - createdAt.getTime() > 24 * 3_600_000;

/* ---- IAM045 profile visibility ---- */
export const VIS_LEVELS = ["everyone", "my_courses", "staff", "private"] as const;
export const visibilityProblem = (level: string) =>
  (VIS_LEVELS as readonly string[]).includes(level)
    ? null
    : `Level must be one of: ${VIS_LEVELS.join(", ")}.`;
export function visibleFields(
  v: {
    level: string;
    showEmail: boolean;
    showPhone: boolean;
    showPhoto: boolean;
    showLastSeen: boolean;
  },
  relation: { self: boolean; staff: boolean; sharesCourse: boolean },
) {
  if (relation.self)
    return { name: true, role: true, email: true, phone: true, photo: true, lastSeen: true };
  const allowed =
    v.level === "everyone" ||
    (v.level === "my_courses" && (relation.sharesCourse || relation.staff)) ||
    (v.level === "staff" && relation.staff);
  if (!allowed && !relation.staff)
    return {
      name: v.level !== "private",
      role: false,
      email: false,
      phone: false,
      photo: false,
      lastSeen: false,
    };
  return {
    name: true,
    role: true,
    email: v.showEmail || relation.staff,
    phone: v.showPhone || relation.staff,
    photo: v.showPhoto,
    lastSeen: v.showLastSeen || relation.staff,
  };
}
