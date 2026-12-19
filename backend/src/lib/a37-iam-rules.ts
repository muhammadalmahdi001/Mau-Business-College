// A37 IAM — pure rules: course-manager / assessor MFA, reset and recovery hardening, invitations, observer accounts, onboarding/offboarding
// checklists, proof-of-work abuse challenge, logout fan-out signing, OIDC sign-in checks. No database or express imports; "now" is passed in.
import { createHash, createHmac, randomBytes } from "node:crypto";
import { PRIVILEGED } from "./access-review-rules.js";
const DAY = 86_400_000,
  MIN = 60_000;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = sha256;

/* ---- IAM005 / IAM007 course-manager and assessor authentication ---- */
export type StaffMfaPolicy = {
  courseManagers: boolean;
  assessors: boolean;
  graceDays: number;
  startedAt: Date | null;
};
export const COURSE_MANAGER_ROLES = ["PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD"],
  ASSESSOR_ROLES = ["EXAMINATION_OFFICER", "EXTERNAL_EXAMINER"];
export const isCourseManager = (s: { role: string; managedCourses: number }) =>
  COURSE_MANAGER_ROLES.includes(s.role) || s.managedCourses > 0;
export const isAssessor = (s: {
  role: string;
  gradedSubmissions: number;
  moderatedAssessments: number;
}) => ASSESSOR_ROLES.includes(s.role) || s.gradedSubmissions > 0 || s.moderatedAssessments > 0;
export const staffMfaPolicyProblem = (p: { graceDays: number }) =>
  !Number.isInteger(p.graceDays) || p.graceDays < 0 || p.graceDays > 90
    ? "The grace period must be 0 to 90 days."
    : null;
/** Extra MFA duty beyond the privileged-role rule: a course manager or assessor without MFA gets a grace period, then must enrol. Confirmed MFA is handled by the normal gate. */
export function staffMfaGate(
  p: StaffMfaPolicy,
  who: { courseManager: boolean; assessor: boolean; mfaConfirmed: boolean },
  now: Date,
): "ok" | "grace" | "setup_required" {
  if (who.mfaConfirmed) return "ok";
  const applies = (p.courseManagers && who.courseManager) || (p.assessors && who.assessor);
  if (!applies) return "ok";
  const end = p.startedAt ? p.startedAt.getTime() + p.graceDays * DAY : 0;
  return now.getTime() < end ? "grace" : "setup_required";
}

/* ---- IAM016 password reset / IAM017 account recovery ---- */
export const RESET_IP_LIMIT = 10;
export const resetIpProblem = (requestsFromIpLastHour: number) =>
  requestsFromIpLastHour >= RESET_IP_LIMIT
    ? "Too many reset requests from this network. Try again later."
    : null;
/** An account with confirmed MFA must prove the second factor to reset its password; otherwise a hijacked mailbox would bypass MFA. */
export const resetNeedsSecondFactor = (u: { mfaConfirmed: boolean }) => u.mfaConfirmed;
export const resetBlockedByRecovery = (openRecoveries: number) =>
  openRecoveries > 0
    ? "A support recovery is already open for this account; finish that first."
    : null;
export const resetEmailStale = (tokenCreatedAt: Date, emailChangedAt: Date | null) =>
  !!emailChangedAt && emailChangedAt.getTime() > tokenCreatedAt.getTime();
export const recoveryContacts = (u: { email: string; phone: string | null }) => [
  u.email,
  ...(u.phone ? [u.phone] : []),
];
export const WATCH_HOURS = 72;
export const recoveryWatchActive = (completedAt: Date | null, now: Date) =>
  !!completedAt && now.getTime() - completedAt.getTime() < WATCH_HOURS * 60 * MIN;

/* ---- IAM010 invitations ---- */
export const INVITE_TTL_DAYS = 7;
export const INVITABLE: Record<string, string[]> = {
  SUPER_ADMIN: ["*"],
  HR_OFFICER: [
    "TRAINER",
    "REGISTRAR",
    "FINANCE_OFFICER",
    "ACCOUNTANT",
    "LIBRARIAN",
    "QA_OFFICER",
    "ATTACHMENT_OFFICER",
    "ADMISSIONS_OFFICER",
    "EXAMINATION_OFFICER",
    "PROGRAMME_COORDINATOR",
    "COUNSELLOR",
    "CAREER_OFFICER",
    "DEPARTMENT_HEAD",
  ],
  REGISTRAR: ["STUDENT", "OBSERVER", "EXTERNAL_EXAMINER", "ALUMNUS"],
  PROGRAMME_COORDINATOR: ["OBSERVER", "EXTERNAL_EXAMINER"],
  ICT_ADMIN: ["OBSERVER", "EMPLOYER"],
};
export const mayInvite = (inviterRole: string, target: string) => {
  const a = INVITABLE[inviterRole] ?? [];
  return a.includes("*") || a.includes(target);
};
export const invitationProblem = (o: {
  email: string;
  role: string;
  inviterRole: string;
  accountExists: boolean;
  openInvites: number;
}): string | null =>
  !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(o.email)
    ? "Enter a valid e-mail address."
    : o.role === "SUPER_ADMIN" && o.inviterRole !== "SUPER_ADMIN"
      ? "Only a super administrator can invite another."
      : !mayInvite(o.inviterRole, o.role)
        ? `Your role cannot invite a ${o.role.toLowerCase().replace(/_/g, " ")}.`
        : o.accountExists
          ? "An account with this e-mail already exists."
          : o.openInvites > 0
            ? "This person already has an open invitation; revoke it first or wait for it to expire."
            : null;
export const inviteExpiry = (now: Date) => new Date(now.getTime() + INVITE_TTL_DAYS * DAY);
export function acceptProblem(
  i: { expiresAt: Date; acceptedAt: Date | null; revokedAt: Date | null },
  now: Date,
): string | null {
  return i.revokedAt
    ? "This invitation was withdrawn."
    : i.acceptedAt
      ? "This invitation has already been used."
      : i.expiresAt <= now
        ? "This invitation has expired. Ask for a new one."
        : null;
}
export const isPrivilegedInvite = (role: string) =>
  (PRIVILEGED as readonly string[]).includes(role);

/* ---- IAM009 observer / guest accounts ---- */
export const OBSERVER_READ_PREFIXES = [
  "/observer",
  "/registry-iam37/observer",
  "/auth/me",
  "/auth/logout",
  "/auth/change-password",
  "/notifications",
  "/registry-iam/my",
];
export const OBSERVER_WRITE_ALLOWED = [
  "/auth/logout",
  "/auth/change-password",
  "/notifications/read",
];
/** The role gate: observers read only the observer surface; the only writes are sign-out, password change and marking notices read. */
export function observerPathAllowed(method: string, path: string): boolean {
  const m = method.toUpperCase(),
    under = (p: string) => path === p || path.startsWith(`${p}/`);
  if (m === "GET" || m === "HEAD") return OBSERVER_READ_PREFIXES.some(under);
  return OBSERVER_WRITE_ALLOWED.some(under);
}
export const MAX_OBSERVER_DAYS = 365;
export function observerGrantProblem(
  g: { scope: string; courseId?: string | null; studentId?: string | null; expiresAt: Date },
  now: Date,
): string | null {
  if (!["course", "student"].includes(g.scope)) return "Scope must be course or student.";
  if (g.scope === "course" && !g.courseId) return "Choose the course the observer may view.";
  if (g.scope === "student" && !g.studentId)
    return "Choose the learner whose progress the observer may see.";
  if (g.expiresAt <= now) return "The end date must be in the future.";
  if (g.expiresAt.getTime() - now.getTime() > MAX_OBSERVER_DAYS * DAY)
    return `Observer access can last at most ${MAX_OBSERVER_DAYS} days; renew it instead.`;
  return null;
}
export const grantActive = (g: { expiresAt: Date; revokedAt: Date | null }, now: Date) =>
  !g.revokedAt && g.expiresAt > now;

/* ---- IAM044 onboarding / offboarding ---- */
export type Task = { key: string; label: string; auto?: boolean };
const BASE_ON: Task[] = [
  { key: "verify_email", label: "Verify e-mail address" },
  { key: "set_password", label: "Choose a password that meets the policy" },
  { key: "accept_conduct", label: "Read and accept the code of conduct" },
];
export function onboardingChecklist(role: string): Task[] {
  const t = [...BASE_ON];
  if (isPrivilegedRole(role)) t.push({ key: "enrol_mfa", label: "Set up two-step sign-in" });
  if (role === "TRAINER")
    t.push(
      { key: "licence", label: "Record TVETA licence number and expiry" },
      { key: "induction", label: "Complete induction" },
      { key: "background_check", label: "Background check cleared" },
    );
  if (role === "STUDENT") t.push({ key: "profile", label: "Complete emergency contact details" });
  if (
    ["REGISTRAR", "FINANCE_OFFICER", "ACCOUNTANT", "HR_OFFICER", "EXAMINATION_OFFICER"].includes(
      role,
    )
  )
    t.push({ key: "data_protection", label: "Complete data-protection briefing" });
  return t;
}
export function offboardingChecklist(
  role: string,
  o: { activeCourses: number; openTickets: number },
): Task[] {
  const t: Task[] = [
    { key: "end_sessions", label: "End all sign-in sessions", auto: true },
    { key: "archive_account", label: "Archive the account", auto: true },
    { key: "return_assets", label: "Collect devices, keys and cards" },
  ];
  if (o.activeCourses > 0)
    t.push({
      key: "reassign_courses",
      label: `Reassign ${o.activeCourses} active course(s)`,
      auto: true,
    });
  if (o.openTickets > 0)
    t.push({
      key: "reassign_tickets",
      label: `Reassign ${o.openTickets} open support ticket(s)`,
      auto: true,
    });
  if (isPrivilegedRole(role))
    t.push({ key: "review_access", label: "Review and remove privileged access and delegations" });
  return t;
}
export const checklistComplete = (tasks: { status: string }[]) =>
  tasks.length > 0 && tasks.every((t) => t.status === "done" || t.status === "skipped");
export const offboardingBlockers = (tasks: { key: string; status: string }[]) =>
  tasks
    .filter(
      (t) =>
        t.status === "open" &&
        ["reassign_courses", "reassign_tickets", "review_access"].includes(t.key),
    )
    .map((t) => t.key);
export const offboardingStartProblem = (o: {
  actorId: string;
  targetId: string;
  targetRole: string;
  activeSuperAdmins: number;
}) =>
  o.actorId === o.targetId
    ? "You cannot offboard yourself."
    : o.targetRole === "SUPER_ADMIN" && o.activeSuperAdmins <= 1
      ? "This is the last active super administrator."
      : null;
export const isPrivilegedRole = (role: string) => (PRIVILEGED as readonly string[]).includes(role);

/* ---- IAM028 proof-of-work abuse challenge ---- */
export const POW_TTL_MS = 5 * MIN;
export const CHALLENGE_AFTER_FAILURES = 3;
export const powDifficulty = (recentFailures: number) =>
  Math.min(22, 14 + Math.max(0, recentFailures - CHALLENGE_AFTER_FAILURES) * 2);
export const challengeRequired = (o: { recentFailures: number; enabled: boolean }) =>
  o.enabled && o.recentFailures >= CHALLENGE_AFTER_FAILURES;
const leadingZeroBits = (hex: string) => {
  let n = 0;
  for (const c of hex) {
    const v = parseInt(c, 16);
    if (v === 0) {
      n += 4;
      continue;
    }
    n += Math.clz32(v) - 28;
    break;
  }
  return n;
};
export const powHash = (nonce: string, solution: string) => sha256(`${nonce}:${solution}`);
export const powValid = (nonce: string, solution: string, difficulty: number) =>
  /^[A-Za-z0-9_-]{1,40}$/.test(solution) && leadingZeroBits(powHash(nonce, solution)) >= difficulty;
export const solvePow = (nonce: string, difficulty: number, limit = 5_000_000) => {
  for (let i = 0; i < limit; i++) {
    const s = i.toString(36);
    if (powValid(nonce, s, difficulty)) return s;
  }
  return null;
};
export const powProblem = (
  c: { expiresAt: Date; solvedAt: Date | null; nonce: string; difficulty: number },
  solution: string,
  now: Date,
) =>
  c.solvedAt
    ? "That challenge was already used."
    : c.expiresAt <= now
      ? "That challenge expired."
      : !powValid(c.nonce, solution, c.difficulty)
        ? "The challenge answer is wrong."
        : null;

/* ---- IAM029 logout across integrated applications ---- */
export const LOGOUT_MAX_ATTEMPTS = 5;
export const logoutPayload = (userId: string, sid: string | null, at: Date) =>
  JSON.stringify({ event: "user.logout", userId, sid, at: at.toISOString() });
export const signLogout = (body: string, secret: string) =>
  `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
export const logoutRetryDelayMs = (attempt: number) =>
  Math.min(60 * MIN, 30_000 * 2 ** Math.max(0, attempt - 1));
export const logoutTargetProblem = (t: { name: string; url: string; secretEnv: string }) =>
  t.name.trim().length < 2
    ? "Give the application a name."
    : !/^https:\/\//i.test(t.url)
      ? "The sign-out URL must start with https://."
      : /localhost|127\.0\.0\.1|^https:\/\/(10|192\.168)\./i.test(t.url)
        ? "The sign-out URL must be a public address."
        : !/^[A-Z][A-Z0-9_]{2,60}$/.test(t.secretEnv)
          ? "Name the environment variable that holds the shared secret, e.g. MOODLE_LOGOUT_SECRET (never the secret itself)."
          : null;

/* ---- IAM019 SSO / IAM035 external identity provider (OIDC authorisation code + PKCE) ---- */
export type Idp = {
  issuer: string;
  clientId: string;
  authUrl: string;
  scopes: string[];
  allowedDomains: string[];
  roleMap: Record<string, string>;
  autoProvision: boolean;
  defaultRole: string;
};
export const idpProblem = (i: {
  name: string;
  issuer: string;
  clientId: string;
  authUrl: string;
  tokenUrl: string;
  clientSecretEnv: string;
  defaultRole: string;
}) =>
  i.name.trim().length < 2
    ? "Give the provider a name."
    : [i.issuer, i.authUrl, i.tokenUrl].some((u) => !/^https:\/\/[^\s]+$/i.test(u))
      ? "Issuer, authorisation and token URLs must be https:// addresses."
      : !i.clientId.trim()
        ? "Enter the client id."
        : !/^[A-Z][A-Z0-9_]{2,60}$/.test(i.clientSecretEnv)
          ? "Name the environment variable that holds the client secret (never the secret)."
          : isPrivilegedRole(i.defaultRole) || ["SUPER_ADMIN", "STUDENT"].includes(i.defaultRole)
            ? "The default role for new accounts must be a low-privilege one (such as OBSERVER or APPLICANT)."
            : null;
export const pkceChallenge = (verifier: string) =>
  createHash("sha256").update(verifier).digest("base64url");
export const newPkceVerifier = () => randomBytes(48).toString("base64url");
export function buildAuthUrl(
  i: Idp,
  p: { redirectUri: string; state: string; nonce: string; verifier: string },
) {
  const q = new URLSearchParams({
    response_type: "code",
    client_id: i.clientId,
    redirect_uri: p.redirectUri,
    scope: i.scopes.join(" "),
    state: p.state,
    nonce: p.nonce,
    code_challenge: pkceChallenge(p.verifier),
    code_challenge_method: "S256",
  });
  return `${i.authUrl}${i.authUrl.includes("?") ? "&" : "?"}${q.toString()}`;
}
export const domainAllowed = (email: string, allowed: string[]) =>
  !allowed.length ||
  allowed
    .map((d) => d.toLowerCase().replace(/^@/, ""))
    .includes(email.split("@")[1]?.toLowerCase() ?? "");
export function claimsProblem(
  c: {
    iss?: string;
    aud?: string | string[];
    exp?: number;
    nonce?: string;
    email?: string;
    email_verified?: boolean;
    sub?: string;
  },
  i: Idp,
  nonce: string,
  nowSec: number,
): string | null {
  if (c.iss !== i.issuer) return "The token comes from a different issuer.";
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!aud.includes(i.clientId)) return "The token was not issued for this application.";
  if (!c.exp || c.exp <= nowSec) return "The token has expired.";
  if (!c.nonce || c.nonce !== nonce)
    return "The sign-in could not be matched to this browser session.";
  if (!c.sub) return "The token has no subject.";
  if (!c.email || c.email_verified !== true)
    return "The provider has not verified your e-mail address.";
  if (!domainAllowed(c.email, i.allowedDomains))
    return "Your e-mail domain is not allowed to sign in this way.";
  return null;
}
export const mapRole = (groups: string[] | undefined, i: Pick<Idp, "roleMap" | "defaultRole">) => {
  for (const g of groups ?? []) {
    const r = i.roleMap[g];
    if (r && !isPrivilegedRole(r) && r !== "SUPER_ADMIN") return r;
  }
  return i.defaultRole;
};
export const stateProblem = (s: { expiresAt: Date; usedAt: Date | null }, now: Date) =>
  s.usedAt
    ? "This sign-in was already completed."
    : s.expiresAt <= now
      ? "This sign-in attempt expired. Start again."
      : null;
