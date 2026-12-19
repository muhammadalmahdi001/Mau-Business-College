// A45 INTG — pure rules for the integration services (identity, terms, timetable, completion, email, SMS, push, payment, calendar, storage, video, helpdesk, spreadsheets, alerts, test environments). No database, no network.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const hmacHex = (secret: string, data: string) =>
  createHmac("sha256", secret).update(data).digest("hex");
export function safeEqualHex(a: string, b: string): boolean {
  const x = Buffer.from(a, "utf8"),
    y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}
export const isHttps = (u: string) => {
  try {
    return new URL(u).protocol === "https:";
  } catch {
    return false;
  }
};
export const privateHost = (h: string) =>
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h) ||
  /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
  h === "::1" ||
  h.endsWith(".internal") ||
  h.endsWith(".local");
export function publicHttpsProblem(u: string, label: string): string | null {
  try {
    const x = new URL(u);
    if (x.protocol !== "https:") return `${label} must use https.`;
    if (privateHost(x.hostname)) return `${label} must not point at a private address.`;
    return null;
  } catch {
    return `${label} is not a valid address.`;
  }
}

/* ---------- INTG002 identity / SSO (OpenID Connect authorisation-code flow) ---------- */
export const SSO_ROLES = [
  "STUDENT",
  "TRAINER",
  "REGISTRAR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "QA_OFFICER",
  "AUDITOR",
  "COUNSELLOR",
] as const;
export type SsoInput = {
  key: string;
  issuer: string;
  authUrl: string;
  tokenUrl: string;
  userinfoUrl?: string | null;
  clientId: string;
  emailDomains: string[];
  roleMap?: Record<string, string>;
};
export function ssoProblems(c: SsoInput): string[] {
  const p: string[] = [];
  if (!/^[a-z][a-z0-9-]{2,30}$/.test(c.key))
    p.push("key must be 3 to 31 lower-case letters, digits or dashes.");
  for (const [k, l] of [
    [c.issuer, "Issuer"],
    [c.authUrl, "Authorisation address"],
    [c.tokenUrl, "Token address"],
  ] as const) {
    const e = publicHttpsProblem(k, l);
    if (e) p.push(e);
  }
  if (c.userinfoUrl) {
    const e = publicHttpsProblem(c.userinfoUrl, "User-info address");
    if (e) p.push(e);
  }
  if (c.clientId.trim().length < 3) p.push("Enter the client id issued by the identity provider.");
  if (!c.emailDomains.length)
    p.push("List at least one institutional email domain, so strangers cannot sign in.");
  for (const d of c.emailDomains)
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) p.push(`"${d}" is not a valid domain.`);
  for (const [g, r] of Object.entries(c.roleMap ?? {})) {
    if (!(SSO_ROLES as readonly string[]).includes(r))
      p.push(`Role "${r}" cannot be granted through single sign-on.`);
    if (!g.trim()) p.push("A group name is empty.");
  }
  return p;
}
export function ssoAuthUrl(
  c: { authUrl: string; clientId: string },
  redirectUri: string,
  state: string,
  nonce: string,
): string {
  const u = new URL(c.authUrl);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", c.clientId);
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("scope", "openid email profile");
  u.searchParams.set("state", state);
  u.searchParams.set("nonce", nonce);
  return u.toString();
}
export const emailDomainAllowed = (email: string, domains: string[]) => {
  const m = /^[^@\s]+@([^@\s]+)$/.exec(email.trim().toLowerCase());
  return !!m && domains.map((d) => d.toLowerCase()).includes(m[1]);
};
export function decodeJwtPayload(jwt: string): Record<string, unknown> | null {
  const parts = jwt.split(".");
  if (parts.length !== 3) return null;
  try {
    const o = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return o && typeof o === "object" ? (o as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
export type IdClaims = {
  sub?: string;
  iss?: string;
  aud?: string | string[];
  exp?: number;
  nonce?: string;
  email?: string;
  email_verified?: boolean;
  groups?: string[];
};
/** Checks an id_token that was fetched directly from the token endpoint over TLS (signature verification is not required in that case by OpenID Connect Core 3.1.3.7). */
export function claimsProblems(
  c: IdClaims,
  want: { issuer: string; clientId: string; nonce: string; domains: string[]; nowSec: number },
): string[] {
  const p: string[] = [];
  if (!c.sub) p.push("The token has no subject.");
  if (c.iss !== want.issuer) p.push("The token was issued by a different provider.");
  const aud = Array.isArray(c.aud) ? c.aud : c.aud ? [c.aud] : [];
  if (!aud.includes(want.clientId)) p.push("The token was issued for a different application.");
  if (typeof c.exp !== "number" || c.exp <= want.nowSec) p.push("The token has expired.");
  if (c.nonce !== want.nonce) p.push("The sign-in did not match the request that started it.");
  if (!c.email || !emailDomainAllowed(c.email, want.domains))
    p.push("This email address is not from an allowed institutional domain.");
  if (c.email_verified === false)
    p.push("The identity provider has not verified this email address.");
  return p;
}
/** The highest-privilege mapped group wins only if the user is staff already; a role is never raised through SSO. */
export function roleFromGroups(
  map: Record<string, string>,
  groups: string[],
  current: string,
): { role: string; change: "none" | "blocked" } {
  const wanted = groups.map((g) => map[g]).filter(Boolean);
  if (!wanted.length || wanted.includes(current)) return { role: current, change: "none" };
  return { role: current, change: "blocked" };
}

/* ---------- INTG006 academic terms ---------- */
export type TermIn = {
  programmeId: string;
  semesterNumber: number;
  academicYear: string;
  startDate: string;
  endDate: string;
  registrationOpen?: string;
  registrationClose?: string;
  assessmentStart?: string;
  assessmentEnd?: string;
  resultsDueDate?: string;
  termWeeks?: number;
};
const day = 86_400_000;
const d = (s: string) => new Date(s);
export function termProblems(t: TermIn): string[] {
  const p: string[] = [];
  if (!t.programmeId) p.push("programmeId is required.");
  if (!Number.isInteger(t.semesterNumber) || t.semesterNumber < 1 || t.semesterNumber > 12)
    p.push("semesterNumber must be 1 to 12.");
  if (!/^\d{4}\/\d{4}$/.test(t.academicYear)) p.push('academicYear must look like "2026/2027".');
  else {
    const [a, b] = t.academicYear.split("/").map(Number);
    if (b !== a + 1) p.push("academicYear must span consecutive years.");
  }
  const s = d(t.startDate),
    e = d(t.endDate);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
    p.push("Start and end dates must be valid dates.");
    return p;
  }
  if (e <= s) p.push("The term must end after it starts.");
  else if ((e.getTime() - s.getTime()) / day > 200)
    p.push("A term longer than 200 days is probably a data error.");
  return p;
}
export function termDates(t: TermIn) {
  const s = d(t.startDate),
    e = d(t.endDate);
  const iso = (x: Date) => x.toISOString();
  const weeks = t.termWeeks ?? Math.max(1, Math.round((e.getTime() - s.getTime()) / (7 * day)));
  return {
    startDate: s,
    endDate: e,
    registrationOpen: d(t.registrationOpen ?? iso(new Date(s.getTime() - 30 * day))),
    registrationClose: d(t.registrationClose ?? iso(new Date(s.getTime() + 14 * day))),
    assessmentStart: d(t.assessmentStart ?? iso(new Date(e.getTime() - 14 * day))),
    assessmentEnd: d(t.assessmentEnd ?? iso(e)),
    resultsDueDate: d(t.resultsDueDate ?? iso(new Date(e.getTime() + 14 * day))),
    termWeeks: weeks,
  };
}
export function termSequenceProblems(t: ReturnType<typeof termDates>): string[] {
  const p: string[] = [];
  if (t.registrationClose < t.registrationOpen) p.push("Registration closes before it opens.");
  if (t.assessmentEnd < t.assessmentStart) p.push("Assessments end before they start.");
  if (t.resultsDueDate < t.assessmentEnd) p.push("Results are due before assessments end.");
  return p;
}
export function termChanged(
  existing: {
    startDate: Date;
    endDate: Date;
    registrationOpen: Date;
    registrationClose: Date;
    assessmentStart: Date;
    assessmentEnd: Date;
    resultsDueDate: Date;
    termWeeks: number;
  },
  next: ReturnType<typeof termDates>,
): string[] {
  const out: string[] = [];
  for (const k of [
    "startDate",
    "endDate",
    "registrationOpen",
    "registrationClose",
    "assessmentStart",
    "assessmentEnd",
    "resultsDueDate",
  ] as const)
    if (existing[k].getTime() !== next[k].getTime()) out.push(k);
  if (existing.termWeeks !== next.termWeeks) out.push("termWeeks");
  return out;
}
export function overlappingTerms<
  T extends { id?: string; semesterNumber: number; startDate: Date; endDate: Date },
>(incoming: { semesterNumber: number; startDate: Date; endDate: Date }, others: T[]): T[] {
  return others.filter(
    (o) =>
      o.semesterNumber !== incoming.semesterNumber &&
      o.startDate < incoming.endDate &&
      incoming.startDate < o.endDate,
  );
}

/* ---------- INTG007 master timetable ---------- */
export type SlotIn = {
  externalId: string;
  courseCode?: string | null;
  title: string;
  kind?: string;
  venue?: string | null;
  trainerUserId?: string | null;
  startsAt: string;
  endsAt: string;
};
export const SLOT_KINDS = ["lecture", "practical", "tutorial", "exam", "consultation"] as const;
export function slotProblems(s: SlotIn): string[] {
  const p: string[] = [];
  if (!/^[\w.:-]{1,80}$/.test(s.externalId))
    p.push("externalId must be 1 to 80 letters, digits or . : _ -");
  if (s.title.trim().length < 2) p.push("A slot needs a title.");
  if (s.kind && !(SLOT_KINDS as readonly string[]).includes(s.kind))
    p.push(`kind must be one of ${SLOT_KINDS.join(", ")}.`);
  const a = d(s.startsAt),
    b = d(s.endsAt);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime()))
    p.push("Start and end must be valid times.");
  else {
    if (b <= a) p.push("The slot must end after it starts.");
    if (b.getTime() - a.getTime() > 12 * 3_600_000)
      p.push("A slot longer than 12 hours is probably a data error.");
  }
  return p;
}
export type Placed = {
  externalId: string;
  venue?: string | null;
  trainerUserId?: string | null;
  startsAt: Date;
  endsAt: Date;
};
export function slotConflicts(slots: Placed[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (id: string, msg: string) => out.set(id, [...(out.get(id) ?? []), msg]);
  const sorted = [...slots].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  for (let i = 0; i < sorted.length; i++)
    for (let j = i + 1; j < sorted.length; j++) {
      const a = sorted[i],
        b = sorted[j];
      if (b.startsAt >= a.endsAt) break;
      if (a.venue && b.venue && a.venue.toLowerCase() === b.venue.toLowerCase()) {
        add(a.externalId, `Venue ${a.venue} is also used by ${b.externalId}.`);
        add(b.externalId, `Venue ${b.venue} is also used by ${a.externalId}.`);
      }
      if (a.trainerUserId && a.trainerUserId === b.trainerUserId) {
        add(a.externalId, `The trainer is also teaching ${b.externalId}.`);
        add(b.externalId, `The trainer is also teaching ${a.externalId}.`);
      }
    }
  return out;
}

/* ---------- INTG009 completion synchronisation ---------- */
export type CompletionPayload = {
  enrollmentId: string;
  studentRegNo: string | null;
  courseId: string | null;
  unitId: string;
  semester: string;
  finalGrade: string | null;
  completedAt: string;
};
export function completionPayloadProblems(p: Partial<CompletionPayload>): string[] {
  const o: string[] = [];
  if (!p.studentRegNo)
    o.push(
      "The learner has no registration number, so the student information system cannot match them.",
    );
  if (!p.finalGrade) o.push("There is no final grade yet.");
  return o;
}
export const BACKOFF_MIN = [1, 5, 15, 60, 360, 1440];
export const nextAttemptAt = (attempts: number, now = new Date()) =>
  new Date(now.getTime() + BACKOFF_MIN[Math.min(attempts, BACKOFF_MIN.length - 1)] * 60_000);
export const MAX_ATTEMPTS = 8;
export function signBody(secret: string, body: string, tsSec: number) {
  return { timestamp: String(tsSec), signature: `sha256=${hmacHex(secret, `${tsSec}.${body}`)}` };
}
export function verifySignedBody(
  secret: string,
  body: string,
  tsSec: string,
  sig: string,
  nowSec: number,
  skewSec = 300,
): boolean {
  const t = Number(tsSec);
  if (!Number.isFinite(t) || Math.abs(nowSec - t) > skewSec) return false;
  return safeEqualHex(sig, `sha256=${hmacHex(secret, `${tsSec}.${body}`)}`);
}

/* ---------- INTG015 email ---------- */
export const EMAIL_VARS = ["name", "course", "date", "link", "college"] as const;
export function renderTemplate(
  tpl: string,
  vars: Record<string, string>,
): { text: string; unknown: string[] } {
  const unknown: string[] = [];
  const text = tpl.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, k: string) => {
    if (!(EMAIL_VARS as readonly string[]).includes(k) || vars[k] === undefined) {
      unknown.push(k);
      return "";
    }
    return vars[k].replace(/[\r\n]+/g, " ");
  });
  return { text, unknown };
}
export const cleanSubject = (s: string) =>
  s
    .replace(/[\r\n\u0000-\u001f]+/g, " ")
    .trim()
    .slice(0, 150);
export const validEmail = (e: string) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(e);
export function emailDecision(o: {
  email: string;
  suppressed: boolean;
  sentToday: number;
  dailyCap: number;
  urgent?: boolean;
}): { ok: boolean; reason?: string } {
  if (!validEmail(o.email)) return { ok: false, reason: "That is not a valid email address." };
  if (o.suppressed)
    return { ok: false, reason: "This address bounced or opted out and is suppressed." };
  if (!o.urgent && o.sentToday >= o.dailyCap)
    return { ok: false, reason: `Daily limit of ${o.dailyCap} emails for this person reached.` };
  return { ok: true };
}
export const bounceKind = (smtpCode: number): "hard" | "soft" | "none" =>
  smtpCode >= 500 && smtpCode < 600 ? "hard" : smtpCode >= 400 && smtpCode < 500 ? "soft" : "none";

/* ---------- INTG016 SMS ---------- */
const GSM7 =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM7_EXT = "^{}\\[~]|€";
export function smsSegments(text: string): { segments: number; unicode: boolean; length: number } {
  let units = 0,
    unicode = false;
  for (const ch of text) {
    if (GSM7.includes(ch)) units += 1;
    else if (GSM7_EXT.includes(ch)) units += 2;
    else {
      unicode = true;
      break;
    }
  }
  if (unicode) {
    const len = [...text].reduce((n, c) => n + (c.codePointAt(0)! > 0xffff ? 2 : 1), 0);
    return { segments: len <= 70 ? 1 : Math.ceil(len / 67), unicode: true, length: len };
  }
  return { segments: units <= 160 ? 1 : Math.ceil(units / 153), unicode: false, length: units };
}
export function kenyanMsisdn(raw: string): string | null {
  const s = raw.replace(/[\s()-]/g, "");
  let m = /^\+?254([17]\d{8})$/.exec(s);
  if (m) return `+254${m[1]}`;
  m = /^0([17]\d{8})$/.exec(s);
  if (m) return `+254${m[1]}`;
  return null;
}
export function smsDecision(o: {
  to: string | null;
  text: string;
  optedOut: boolean;
  sentToday: number;
  dailyCap: number;
  maxSegments?: number;
  urgent?: boolean;
}): { ok: boolean; reason?: string; segments: number } {
  const seg = smsSegments(o.text).segments;
  if (!o.to)
    return { ok: false, reason: "That is not a valid Kenyan mobile number.", segments: seg };
  if (!o.text.trim()) return { ok: false, reason: "Write a message first.", segments: 0 };
  if (seg > (o.maxSegments ?? 3))
    return {
      ok: false,
      reason: `Message is ${seg} segments; keep it to ${o.maxSegments ?? 3}.`,
      segments: seg,
    };
  if (o.optedOut && !o.urgent)
    return { ok: false, reason: "This person opted out of text messages.", segments: seg };
  if (!o.urgent && o.sentToday >= o.dailyCap)
    return { ok: false, reason: `Daily limit of ${o.dailyCap} texts reached.`, segments: seg };
  return { ok: true, segments: seg };
}
export const maskMsisdn = (m: string) => `${"*".repeat(Math.max(0, m.length - 4))}${m.slice(-4)}`;

/* ---------- INTG017 push ---------- */
export type PushIn = { title: string; body: string; url?: string };
export function pushPayloadProblems(p: PushIn): string[] {
  const o: string[] = [];
  if (!p.title.trim()) o.push("A push message needs a title.");
  if (p.title.length > 80) o.push("Title is limited to 80 characters.");
  if (p.body.length > 240) o.push("Body is limited to 240 characters.");
  if (p.url && !/^\/[^/\\]/.test(p.url) && !isHttps(p.url))
    o.push("The link must be an in-app path or an https address.");
  return o;
}
export const pushBody = (p: PushIn) =>
  JSON.stringify({ title: p.title.trim(), body: p.body.trim(), url: p.url ?? "/" });
/** Providers answer 404 or 410 when a browser has unsubscribed; those devices are removed, other failures only count. */
export const pushOutcome = (status: number): "sent" | "gone" | "retry" | "rejected" =>
  status >= 200 && status < 300
    ? "sent"
    : status === 404 || status === 410
      ? "gone"
      : status === 429 || status >= 500
        ? "retry"
        : "rejected";
export const PUSH_MAX_FAILS = 5;

/* ---------- INTG018 payment status ---------- */
export type PayEvent = {
  provider: string;
  eventId: string;
  reference: string;
  amount: number;
  currency?: string;
  status: string;
  invoiceRef?: string;
  paidAt?: string;
};
export const PAY_STATUS = ["success", "failed", "pending", "reversed"] as const;
export function paymentEventProblems(e: Partial<PayEvent>): string[] {
  const p: string[] = [];
  if (!e.provider || !/^[a-z][a-z0-9_-]{1,20}$/.test(e.provider)) p.push("provider is required.");
  if (!e.eventId) p.push("eventId is required.");
  if (!e.reference) p.push("reference is required.");
  if (
    typeof e.amount !== "number" ||
    !Number.isFinite(e.amount) ||
    e.amount <= 0 ||
    e.amount > 10_000_000
  )
    p.push("amount must be a positive number.");
  if (!e.status || !(PAY_STATUS as readonly string[]).includes(e.status))
    p.push(`status must be one of ${PAY_STATUS.join(", ")}.`);
  if (e.currency && e.currency !== "KES") p.push("Only KES payments are accepted.");
  return p;
}
export function paymentSignatureOk(
  secret: string,
  rawBody: string,
  header: string | undefined,
): boolean {
  if (!secret || !header) return false;
  const h = header.replace(/^sha256=/, "");
  return safeEqualHex(h, hmacHex(secret, rawBody));
}
export type InvoiceFacts = { amountDue: number; amountPaid: number; status: string };
export function paymentOutcome(
  inv: InvoiceFacts | null,
  e: PayEvent,
  alreadyPosted: boolean,
): {
  action: "post" | "reverse" | "ignore" | "hold";
  note: string;
  newPaid?: number;
  newStatus?: string;
} {
  if (e.status === "pending")
    return { action: "ignore", note: "Payment still pending at the provider." };
  if (e.status === "failed")
    return { action: "ignore", note: "Payment failed at the provider; nothing posted." };
  if (!inv)
    return {
      action: "hold",
      note: "No invoice matches this reference; held for the finance office.",
    };
  if (e.status === "reversed") {
    if (!alreadyPosted)
      return { action: "ignore", note: "Reversal for a payment that was never posted." };
    const paid = Math.max(0, round2(inv.amountPaid - e.amount));
    return {
      action: "reverse",
      note: "Reversal posted.",
      newPaid: paid,
      newStatus: invoiceStatus(inv.amountDue, paid),
    };
  }
  if (alreadyPosted) return { action: "ignore", note: "This payment was already posted." };
  const paid = round2(inv.amountPaid + e.amount);
  if (paid > inv.amountDue + 0.009)
    return {
      action: "hold",
      note: `Overpayment of ${round2(paid - inv.amountDue)}; held for the finance office.`,
    };
  return {
    action: "post",
    note: "Payment posted.",
    newPaid: paid,
    newStatus: invoiceStatus(inv.amountDue, paid),
  };
}
export const round2 = (n: number) => Math.round(n * 100) / 100;
export const invoiceStatus = (due: number, paid: number) =>
  paid >= due - 0.009 ? "paid" : paid > 0 ? "partial" : "unpaid";

/* ---------- INTG022 calendar apps ---------- */
export const CAL_PROVIDERS = ["google", "outlook", "apple", "other"] as const;
export function calendarLinks(
  provider: string,
  feedUrl: string,
): { subscribeUrl: string; webcal: string; steps: string[] } {
  const webcal = feedUrl.replace(/^https?:\/\//, "webcal://");
  const steps: Record<string, string[]> = {
    google: [
      "Open Google Calendar on a computer.",
      "Next to Other calendars choose + then From URL.",
      "Paste the link and choose Add calendar. Google refreshes it every few hours.",
    ],
    outlook: [
      "Open Outlook calendar and choose Add calendar, then Subscribe from web.",
      "Paste the link, name the calendar and import.",
      "Outlook refreshes it about every 3 hours.",
    ],
    apple: [
      "Open Calendar and choose File, then New Calendar Subscription.",
      "Paste the link and choose Subscribe.",
      "Set Auto-refresh to every hour.",
    ],
    other: ["Find Subscribe to calendar or Add from URL in your calendar app.", "Paste the link."],
  };
  const subscribeUrl =
    provider === "google"
      ? `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`
      : provider === "outlook"
        ? `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(feedUrl)}&name=${encodeURIComponent("College timetable")}`
        : webcal;
  return { subscribeUrl, webcal, steps: steps[provider] ?? steps.other };
}
export const feedUrlFor = (base: string, path: string) => `${base.replace(/\/+$/, "")}${path}`;

/* ---------- INTG023 document storage (S3-compatible, Signature V4 query presign) ---------- */
export const DOC_OWNERS = ["course", "assignment", "student", "institution"] as const;
export const DOC_ALLOWED_MIME = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "text/plain",
  "text/csv",
  "application/zip",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
];
export function uploadProblems(
  f: { fileName: string; mimeType: string; bytes: number; ownerType: string },
  maxBytes = 25 * 1024 * 1024,
): string[] {
  const p: string[] = [];
  if (!(DOC_OWNERS as readonly string[]).includes(f.ownerType)) p.push("Unknown owner type.");
  if (!f.fileName.trim() || /[\\/\u0000]/.test(f.fileName))
    p.push("File name is empty or contains a path.");
  if (/\.(exe|bat|cmd|sh|js|jar|msi|scr|com|vbs|ps1|html?|svg)$/i.test(f.fileName))
    p.push("This file type is not allowed.");
  if (!DOC_ALLOWED_MIME.includes(f.mimeType)) p.push(`File type ${f.mimeType} is not accepted.`);
  if (!Number.isInteger(f.bytes) || f.bytes <= 0) p.push("The file is empty.");
  else if (f.bytes > maxBytes)
    p.push(`The file is larger than ${Math.round(maxBytes / 1048576)} MB.`);
  return p;
}
export const safeName = (n: string) =>
  n
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 80) || "file";
export const objectKeyFor = (o: {
  ownerType: string;
  ownerRef: string;
  fileName: string;
  nonce: string;
  now: Date;
}) =>
  `${o.ownerType}/${safeName(o.ownerRef)}/${o.now.toISOString().slice(0, 10)}/${o.nonce}-${safeName(o.fileName)}`;
const enc = (s: string) =>
  encodeURIComponent(s).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
export function presignUrl(o: {
  method: "GET" | "PUT" | "DELETE";
  host: string;
  path: string;
  region: string;
  accessKey: string;
  secretKey: string;
  now: Date;
  expires: number;
  protocol?: string;
}): string {
  const amz = o.now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
  const date = amz.slice(0, 8);
  const scope = `${date}/${o.region}/s3/aws4_request`;
  const q: [string, string][] = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${o.accessKey}/${scope}`],
    ["X-Amz-Date", amz],
    ["X-Amz-Expires", String(o.expires)],
    ["X-Amz-SignedHeaders", "host"],
  ];
  const cq = q
    .map(([k, v]) => [enc(k), enc(v)] as const)
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const cpath = o.path.split("/").map(enc).join("/");
  const canonical = [o.method, cpath, cq, `host:${o.host}\n`, "host", "UNSIGNED-PAYLOAD"].join(
    "\n",
  );
  const toSign = ["AWS4-HMAC-SHA256", amz, scope, sha256(canonical)].join("\n");
  const h = (k: Buffer | string, s: string) => createHmac("sha256", k).update(s).digest();
  const key = h(h(h(h(`AWS4${o.secretKey}`, date), o.region), "s3"), "aws4_request");
  return `${o.protocol ?? "https"}://${o.host}${cpath}?${cq}&X-Amz-Signature=${createHmac("sha256", key).update(toSign).digest("hex")}`;
}
export const clampExpiry = (secs: number | undefined) =>
  Math.min(Math.max(Math.trunc(secs ?? 300), 30), 3600);

/* ---------- INTG024 video hosting ---------- */
export type VideoRef = {
  provider: "youtube" | "vimeo" | "stream";
  videoId: string;
  embedUrl: string;
  canonicalUrl: string;
  privacy: "public" | "privacy-enhanced" | "unlisted";
};
export function parseVideoUrl(raw: string): VideoRef | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.replace(/^www\./, "").toLowerCase();
  if (
    host === "youtu.be" ||
    host === "youtube.com" ||
    host === "m.youtube.com" ||
    host === "youtube-nocookie.com"
  ) {
    let id = host === "youtu.be" ? u.pathname.slice(1) : (u.searchParams.get("v") ?? "");
    const m = /^\/(?:embed|shorts|live)\/([\w-]{11})/.exec(u.pathname);
    if (m) id = m[1];
    if (!/^[\w-]{11}$/.test(id)) return null;
    return {
      provider: "youtube",
      videoId: id,
      embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1`,
      canonicalUrl: `https://www.youtube.com/watch?v=${id}`,
      privacy: "privacy-enhanced",
    };
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const m = /^\/(?:video\/)?(\d{6,12})(?:\/([0-9a-f]{8,20}))?/.exec(u.pathname);
    if (!m) return null;
    const h = m[2] ?? u.searchParams.get("h");
    return {
      provider: "vimeo",
      videoId: m[1],
      embedUrl: `https://player.vimeo.com/video/${m[1]}${h ? `?h=${h}&dnt=1` : "?dnt=1"}`,
      canonicalUrl: `https://vimeo.com/${m[1]}${h ? `/${h}` : ""}`,
      privacy: h ? "unlisted" : "public",
    };
  }
  if (host === "web.microsoftstream.com" || host.endsWith(".sharepoint.com")) {
    const id = u.searchParams.get("id") ?? u.pathname.split("/").filter(Boolean).pop() ?? "";
    if (!/^[\w%.-]{6,200}$/.test(id)) return null;
    return {
      provider: "stream",
      videoId: id.slice(0, 120),
      embedUrl: raw.trim(),
      canonicalUrl: raw.trim(),
      privacy: "unlisted",
    };
  }
  return null;
}
export const videoProblems = (title: string, ref: VideoRef | null) => {
  const p: string[] = [];
  if (!ref) p.push("Only YouTube, Vimeo and Microsoft Stream https links are supported.");
  if (title.trim().length < 2) p.push("Give the video a title.");
  return p;
};

/* ---------- INTG026 helpdesk ---------- */
export const HELPDESK_CATEGORIES = [
  "account",
  "course",
  "assessment",
  "payment",
  "technical",
  "other",
] as const;
export function redact(text: string): string {
  return text
    .replace(/\b(?:\d[ -]?){11,18}\d\b/g, "[number removed]")
    .replace(/(?:\+?254|\b0)[17]\d{8}\b/g, "[phone removed]")
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[email removed]")
    .replace(/\b(password|pin|otp|passcode)\s*(?:is|:|=)\s*\S+/gi, "$1: [removed]")
    .replace(
      /\b\d{7,8}\b(?=.*\b(?:id|national)\b)|\b(?:id|national id)\s*(?:no\.?|number)?\s*[:#]?\s*\d{6,9}\b/gi,
      "[id removed]",
    );
}
export function ticketProblems(t: { category: string; subject: string; body: string }): string[] {
  const p: string[] = [];
  if (!(HELPDESK_CATEGORIES as readonly string[]).includes(t.category))
    p.push(`category must be one of ${HELPDESK_CATEGORIES.join(", ")}.`);
  if (t.subject.trim().length < 5) p.push("Subject needs at least 5 characters.");
  if (t.subject.length > 140) p.push("Subject is limited to 140 characters.");
  if (t.body.trim().length < 15) p.push("Describe the problem in at least 15 characters.");
  if (t.body.length > 5000) p.push("Description is limited to 5000 characters.");
  return p;
}
export const ticketPriority = (category: string, body: string) =>
  /\b(exam|deadline|locked out|cannot submit|can't submit)\b/i.test(body) ||
  category === "assessment"
    ? "high"
    : category === "payment"
      ? "normal"
      : "low";
export const localRefOf = (n: number, now = new Date()) =>
  `HD-${now.getUTCFullYear()}-${String(n).padStart(5, "0")}`;

/* ---------- INTG035 spreadsheets ---------- */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    cur = "",
    q = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = false;
      } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(cur);
      cur = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cur);
      cur = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}
export function csvToObjects(text: string): { header: string[]; rows: Record<string, string>[] } {
  const t = parseCsv(text);
  if (!t.length) return { header: [], rows: [] };
  const header = t[0].map((h) => h.trim().toLowerCase());
  return {
    header,
    rows: t.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? "").trim()]))),
  };
}
export const SHEET_IMPORTS: Record<string, { columns: string[]; required: string[] }> = {
  "calendar-events": {
    columns: ["title", "type", "startdate", "enddate", "description"],
    required: ["title", "type", "startdate", "enddate"],
  },
  terms: {
    columns: ["programmeid", "semesternumber", "academicyear", "startdate", "enddate"],
    required: ["programmeid", "semesternumber", "academicyear", "startdate", "enddate"],
  },
};
export const SHEET_EXPORTS: Record<string, { columns: string[]; roles: string[] }> = {
  "calendar-events": {
    columns: ["title", "type", "startDate", "endDate", "description"],
    roles: ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "ICT_ADMIN"],
  },
  terms: {
    columns: ["programmeId", "semesterNumber", "academicYear", "startDate", "endDate", "isActive"],
    roles: ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "ICT_ADMIN"],
  },
  timetable: {
    columns: ["externalId", "courseCode", "title", "kind", "venue", "startsAt", "endsAt"],
    roles: ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "ICT_ADMIN", "PROGRAMME_COORDINATOR"],
  },
};
export const EVENT_TYPES = [
  "term",
  "holiday",
  "registration_window",
  "exam_period",
  "other",
] as const;
export function headerProblems(entity: string, header: string[]): string[] {
  const spec = SHEET_IMPORTS[entity];
  if (!spec) return [`Unknown sheet "${entity}".`];
  const p = spec.required.filter((c) => !header.includes(c)).map((c) => `Missing column "${c}".`);
  for (const h of header) if (!spec.columns.includes(h)) p.push(`Unknown column "${h}".`);
  return p;
}
export function eventRowProblems(r: Record<string, string>): string[] {
  const p: string[] = [];
  if (r.title.length < 2) p.push("title is empty.");
  if (!(EVENT_TYPES as readonly string[]).includes(r.type))
    p.push(`type must be one of ${EVENT_TYPES.join(", ")}.`);
  const a = d(r.startdate),
    b = d(r.enddate);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime()))
    p.push("dates must be valid (YYYY-MM-DD).");
  else if (b < a) p.push("enddate is before startdate.");
  return p;
}
export const MAX_SHEET_ROWS = 2000;
/** Spreadsheet programs run text starting with = + - @ as a formula; exported cells are neutralised. */
export const safeCell = (v: unknown) => {
  const s = v instanceof Date ? v.toISOString() : v == null ? "" : String(v);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
};

/* ---------- INTG043 failure alerts ---------- */
export type FailState = { consecutive: number; lastAlertAt: Date | null; openSince: Date | null };
export type AlertRule = { threshold: number; cooldownMin: number; enabled: boolean };
export function alertDecision(
  s: FailState,
  r: AlertRule,
  now = new Date(),
): { alert: boolean; reason: string } {
  if (!r.enabled) return { alert: false, reason: "Alerts are switched off for this integration." };
  if (s.consecutive < r.threshold)
    return { alert: false, reason: `${s.consecutive} of ${r.threshold} failures so far.` };
  if (s.lastAlertAt && now.getTime() - s.lastAlertAt.getTime() < r.cooldownMin * 60_000)
    return { alert: false, reason: "An alert was sent recently." };
  return { alert: true, reason: `${s.consecutive} failures in a row.` };
}
export const alertRuleProblems = (r: {
  threshold: number;
  cooldownMin: number;
  notifyRoles: string[];
}) => {
  const p: string[] = [];
  if (!Number.isInteger(r.threshold) || r.threshold < 1 || r.threshold > 50)
    p.push("threshold must be 1 to 50.");
  if (!Number.isInteger(r.cooldownMin) || r.cooldownMin < 5 || r.cooldownMin > 1440)
    p.push("cooldown must be 5 to 1440 minutes.");
  if (!r.notifyRoles.length) p.push("Choose at least one role to notify.");
  return p;
};
export const trimError = (e: unknown) =>
  String((e as Error)?.message ?? e)
    .replace(/[\r\n]+/g, " ")
    .replace(/(key|token|secret|password)=\S+/gi, "$1=[removed]")
    .slice(0, 300);

/* ---------- INTG049 test environments ---------- */
export const TEST_PROVIDERS = [
  "sms",
  "push",
  "email",
  "payment",
  "sso",
  "helpdesk",
  "storage",
  "video",
  "sis",
] as const;
export function testEnvProblems(e: { name: string; days: number; mode: string }): string[] {
  const p: string[] = [];
  if (e.name.trim().length < 3) p.push("Name the test environment.");
  if (!["fake", "sandbox"].includes(e.mode)) p.push("mode must be fake or sandbox.");
  if (!Number.isInteger(e.days) || e.days < 1 || e.days > 30)
    p.push("An environment lasts 1 to 30 days.");
  return p;
}
/** Deterministic answers from the fake providers so a run is repeatable. */
export function fakeProvider(provider: string, input: string): { ok: boolean; detail: string } {
  const h = sha256(`${provider}:${input}`);
  const fails = input.includes("FAIL");
  if (fails) return { ok: false, detail: `${provider} fake: simulated failure for "${input}".` };
  const t: Record<string, string> = {
    sms: `queued fake-sms-${h.slice(0, 8)}`,
    push: `delivered fake-push-${h.slice(0, 8)}`,
    email: `accepted fake-mail-${h.slice(0, 8)}`,
    payment: `status success ref FAKE${h.slice(0, 8).toUpperCase()}`,
    sso: `subject fake-sub-${h.slice(0, 8)}`,
    helpdesk: `ticket FAKE-${h.slice(0, 6).toUpperCase()}`,
    storage: `stored fake-object-${h.slice(0, 8)}`,
    video: `playable fake-video-${h.slice(0, 8)}`,
    sis: `accepted fake-sis-${h.slice(0, 8)}`,
  };
  return { ok: true, detail: t[provider] ?? "ok" };
}
