// A35 — pure rules for the communications cluster (COM002–COM035). No prisma import.
const MIN = 60_000,
  HOUR = 3_600_000,
  DAY = 86_400_000;
export const CHANNELS = ["in_app", "email", "sms", "push"] as const;
export type Channel = (typeof CHANNELS)[number];
export const PRIORITIES = ["normal", "urgent"] as const;
export const CATEGORIES = [
  "fees",
  "logbook",
  "announcement",
  "academic",
  "security",
  "exam",
  "live_class",
  "feedback",
  "enrolment",
  "content",
  "system",
] as const;
/** Categories that always reach the person on in-app, whatever they muted: account security and fee/academic-status facts. */
export const ESSENTIAL: readonly string[] = ["security", "enrolment"];
export const LANGS = ["en", "sw", "fr"] as const;

// ============================================================ templates (COM022)
const PH = /\{([a-zA-Z][a-zA-Z0-9_]*)\}/g;
export const placeholdersIn = (s: string): string[] => [
  ...new Set([...s.matchAll(PH)].map((m) => m[1])),
];
export function templateProblem(t: {
  key: string;
  language: string;
  channel: string;
  subject?: string | null;
  body: string;
  placeholders: string[];
}): string | null {
  if (!/^[a-z][a-z0-9_.-]{2,60}$/.test(t.key))
    return "A template key is lowercase letters, digits, dots, dashes or underscores (3–61 characters).";
  if (!(LANGS as readonly string[]).includes(t.language))
    return `Language must be one of: ${LANGS.join(", ")}.`;
  if (!(CHANNELS as readonly string[]).includes(t.channel))
    return `Channel must be one of: ${CHANNELS.join(", ")}.`;
  if (t.body.trim().length < 3) return "Write the message body.";
  if (t.body.length > (t.channel === "sms" ? 320 : 5000))
    return t.channel === "sms"
      ? "An SMS template can be at most 320 characters."
      : "A template can be at most 5000 characters.";
  if (t.channel === "email" && (t.subject ?? "").trim().length < 3)
    return "An email template needs a subject.";
  const used = new Set([...placeholdersIn(t.body), ...placeholdersIn(t.subject ?? "")]);
  const declared = new Set(t.placeholders);
  const undeclared = [...used].filter((u) => !declared.has(u));
  if (undeclared.length) return `Declare the placeholder(s): ${undeclared.join(", ")}.`;
  const unused = [...declared].filter((d) => !used.has(d));
  if (unused.length) return `Placeholder(s) declared but not used: ${unused.join(", ")}.`;
  return null;
}
/** Fills placeholders; a missing value is an error, never a silent blank. HTML-looking values are neutralised for email. */
export function renderTemplate(
  t: { subject?: string | null; body: string; placeholders: string[] },
  vars: Record<string, string | number>,
): { subject: string | null; body: string; missing: string[] } {
  const missing = t.placeholders.filter(
    (p) => vars[p] === undefined || vars[p] === null || String(vars[p]).trim() === "",
  );
  const fill = (s: string) =>
    s.replace(PH, (_m, k) =>
      vars[k] === undefined ? `{${k}}` : String(vars[k]).replace(/[<>]/g, ""),
    );
  return { subject: t.subject ? fill(t.subject) : null, body: fill(t.body), missing };
}
export function pickTemplate<T extends { language: string; channel: string; active: boolean }>(
  list: T[],
  language: string,
  channel: string,
): T | null {
  const ok = list.filter((x) => x.active && x.channel === channel);
  return ok.find((x) => x.language === language) ?? ok.find((x) => x.language === "en") ?? null;
}

// ============================================================ delivery status machine (COM023/024)
export const STATUSES = [
  "queued",
  "deferred",
  "sending",
  "sent",
  "failed",
  "dead",
  "bounced",
  "suppressed",
  "cancelled",
] as const;
export type Status = (typeof STATUSES)[number];
const NEXT: Record<Status, Status[]> = {
  queued: ["sending", "deferred", "suppressed", "cancelled", "sent", "failed"],
  deferred: ["queued", "cancelled", "sending"],
  sending: ["sent", "failed", "bounced"],
  sent: ["bounced"],
  failed: ["sending", "dead", "cancelled", "queued"],
  dead: [],
  bounced: [],
  suppressed: [],
  cancelled: [],
};
export const canMove = (from: string, to: string) => !!NEXT[from as Status]?.includes(to as Status);
export const MAX_ATTEMPTS = 5;
/** 5 min, 10, 20, 40, 80 … capped at 6 h. */
export const backoffMs = (attempts: number) =>
  Math.min(6 * HOUR, 5 * MIN * 2 ** Math.max(0, attempts - 1));
export function afterFailure(
  attempts: number,
  kind: FailureKind,
  now: Date,
): { status: Status; nextAttemptAt: Date | null } {
  if (kind === "bounce" || kind === "invalid") return { status: "bounced", nextAttemptAt: null };
  if (attempts >= MAX_ATTEMPTS) return { status: "dead", nextAttemptAt: null };
  return { status: "failed", nextAttemptAt: new Date(now.getTime() + backoffMs(attempts)) };
}
export const retryDue = (
  d: { status: string; nextAttemptAt: Date | null; attempts: number },
  now: Date,
) =>
  d.status === "failed" &&
  d.attempts < MAX_ATTEMPTS &&
  !!d.nextAttemptAt &&
  d.nextAttemptAt.getTime() <= now.getTime();
export function deliveryStats(rows: { status: string; channel: string }[]) {
  const by: Record<string, Record<string, number>> = {};
  for (const r of rows) {
    by[r.channel] ??= {};
    by[r.channel][r.status] = (by[r.channel][r.status] ?? 0) + 1;
  }
  const sent = rows.filter((r) => r.status === "sent").length,
    bad = rows.filter((r) => ["failed", "dead", "bounced"].includes(r.status)).length;
  return {
    total: rows.length,
    byChannel: by,
    sent,
    problems: bad,
    successRatePct: rows.length ? Math.round((sent / rows.length) * 100) : null,
  };
}

// ============================================================ failure classification and bounces (COM031)
export type FailureKind = "bounce" | "invalid" | "transient";
export function classifyFailure(reason: string | null | undefined): FailureKind {
  const r = (reason ?? "").toLowerCase();
  if (
    /(mailbox (full|unavailable|not found)|user unknown|no such user|does not exist|550|551|553|undeliverable|hard bounce|account (disabled|suspended)|blacklist|blocked|unsubscribed|stopped)/.test(
      r,
    )
  )
    return "bounce";
  if (/(invalid (phone|number|address|email)|not a valid|malformed)/.test(r)) return "invalid";
  return "transient";
}
export const addressKey = (channel: string, address: string) =>
  channel === "email" ? address.trim().toLowerCase() : address.replace(/[\s()-]/g, "");
export function suppressionBlock(
  suppressed: { channel: string; address: string; liftedAt: Date | null }[],
  channel: string,
  address: string | null,
): string | null {
  if (!address) return null;
  const k = addressKey(channel, address);
  return suppressed.some(
    (s) => s.channel === channel && addressKey(channel, s.address) === k && !s.liftedAt,
  )
    ? "This address bounced earlier and is suppressed."
    : null;
}
export const bounceWebhookOk = (given: string | undefined, expected: string | undefined) =>
  !!expected && expected.length >= 16 && given === expected;

// ============================================================ deduplication (COM025)
export const DEDUPE_WINDOW_MIN = 60;
export const dedupeKeyOf = (userId: string, channel: string, category: string, ref: string) =>
  `${userId}|${channel}|${category}|${ref}`.slice(0, 300);
export const isDuplicate = (priorSentAt: Date[], now: Date, windowMin = DEDUPE_WINDOW_MIN) =>
  priorSentAt.some((t) => now.getTime() - t.getTime() < windowMin * MIN);
export function contentRef(title: string, body: string) {
  let h = 5381;
  const s = `${title}\u0000${body}`;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

// ============================================================ quiet hours (COM029)
export type Quiet = {
  enabled: boolean;
  startHour: number;
  endHour: number;
  utcOffsetMinutes: number;
};
export const DEFAULT_QUIET: Quiet = {
  enabled: true,
  startHour: 22,
  endHour: 6,
  utcOffsetMinutes: 180,
};
export function quietProblem(q: Quiet): string | null {
  if (![q.startHour, q.endHour].every((h) => Number.isInteger(h) && h >= 0 && h <= 23))
    return "Hours are whole numbers from 0 to 23.";
  if (q.startHour === q.endHour) return "Quiet hours can't start and end at the same hour.";
  if (
    !Number.isInteger(q.utcOffsetMinutes) ||
    q.utcOffsetMinutes < -720 ||
    q.utcOffsetMinutes > 840
  )
    return "Time zone offset must be between -12:00 and +14:00.";
  return null;
}
const localHour = (now: Date, off: number) => new Date(now.getTime() + off * MIN).getUTCHours();
export function inQuietHours(now: Date, q: Quiet): boolean {
  if (!q.enabled) return false;
  const h = localHour(now, q.utcOffsetMinutes);
  return q.startHour > q.endHour
    ? h >= q.startHour || h < q.endHour
    : h >= q.startHour && h < q.endHour;
}
/** The next moment quiet hours end (UTC), for deferral. */
export function quietEnd(now: Date, q: Quiet): Date {
  const local = new Date(now.getTime() + q.utcOffsetMinutes * MIN);
  const end = new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), q.endHour, 0, 0),
  );
  if (end.getTime() <= local.getTime()) end.setUTCDate(end.getUTCDate() + 1);
  return new Date(end.getTime() - q.utcOffsetMinutes * MIN);
}

// ============================================================ consent and the per-channel decision (COM035, COM028)
export type Consent = { channel: string; category: string; granted: boolean; createdAt: Date };
/** Latest record wins; a category-specific record beats a channel-wide ("*") one. No record = default by channel. */
export function consentFor(records: Consent[], channel: string, category: string): boolean | null {
  const latest = (cat: string) =>
    records
      .filter((r) => r.channel === channel && r.category === cat)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  const specific = latest(category);
  if (specific) return specific.granted;
  const wide = latest("*");
  return wide ? wide.granted : null;
}
export type Pref = { inApp: boolean; email: boolean; sms: boolean; mutedCategories: string[] };
export type Decision = {
  send: boolean;
  defer: boolean;
  deferUntil: Date | null;
  reason: string | null;
};
/**
 * One decision for one channel. Consent withdrawn is final (even for urgent). Urgent overrides quiet hours and muted categories (but not consent
 * and not a bounced address). Essential categories always reach in-app. Email/SMS/push are never sent without a positive default or recorded consent.
 */
export function decideChannel(i: {
  channel: string;
  category: string;
  priority: string;
  pref: Pref | null;
  consent: Consent[];
  quiet: Quiet;
  now: Date;
  suppressed: boolean;
  hasAddress: boolean;
}): Decision {
  const no = (reason: string): Decision => ({
    send: false,
    defer: false,
    deferUntil: null,
    reason,
  });
  const urgent = i.priority === "urgent";
  const c = consentFor(i.consent, i.channel, i.category);
  if (c === false) return no("The person withdrew consent for this channel.");
  if (i.suppressed) return no("This address bounced earlier and is suppressed.");
  if (i.channel !== "in_app" && !i.hasAddress)
    return no(
      i.channel === "sms"
        ? "No phone number on file."
        : i.channel === "push"
          ? "No device is registered for push."
          : "No email address on file.",
    );
  const defaultOn =
    i.channel === "in_app"
      ? (i.pref?.inApp ?? true)
      : i.channel === "email"
        ? (i.pref?.email ?? true)
        : i.channel === "sms"
          ? (i.pref?.sms ?? false)
          : c === true;
  if (c !== true && !defaultOn && !(urgent && i.channel === "in_app"))
    return no(`The person switched ${i.channel.replace("_", "-")} off.`);
  const muted = (i.pref?.mutedCategories ?? []).includes(i.category);
  if (muted && !urgent && !ESSENTIAL.includes(i.category))
    return no("The person muted this category.");
  if (i.channel !== "in_app" && !urgent && inQuietHours(i.now, i.quiet))
    return {
      send: false,
      defer: true,
      deferUntil: quietEnd(i.now, i.quiet),
      reason: "Quiet hours: held until they end.",
    };
  return { send: true, defer: false, deferUntil: null, reason: null };
}
export function consentProblem(channel: string, category: string): string | null {
  if (!(CHANNELS as readonly string[]).includes(channel) || channel === "in_app")
    return "Consent applies to email, sms or push.";
  if (category !== "*" && !(CATEGORIES as readonly string[]).includes(category))
    return `Category must be * or one of: ${CATEGORIES.join(", ")}.`;
  return null;
}
export function currentConsent(records: Consent[]) {
  const keys = new Set(records.map((r) => `${r.channel}|${r.category}`));
  const out: { channel: string; category: string; granted: boolean; since: Date }[] = [];
  for (const k of keys) {
    const [channel, category] = k.split("|");
    const r = records
      .filter((x) => x.channel === channel && x.category === category)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
    out.push({ channel, category, granted: r.granted, since: r.createdAt });
  }
  return out.sort(
    (a, b) => a.channel.localeCompare(b.channel) || a.category.localeCompare(b.category),
  );
}

// ============================================================ urgent classification (COM028)
export const URGENT_ROLES = [
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "EXAMINATION_OFFICER",
  "TRAINER",
  "SAFETY_OFFICER",
];
export function urgentProblem(role: string, text: string): string | null {
  if (!URGENT_ROLES.includes(role)) return "Your role can't mark a message urgent.";
  if (text.trim().length < 15)
    return "An urgent message must say what is needed (at least 15 characters).";
  return null;
}
const URGENT_WORDS =
  /\b(cancelled|postponed|evacuat|emergency|immediately|deadline today|urgent|closed today|venue changed|exam (moved|rescheduled)|safety)\b/i;
/** A suggestion for the author, never a silent upgrade. */
export const suggestUrgent = (title: string, body: string) => URGENT_WORDS.test(`${title} ${body}`);
export const priorityOfImportance = (importance: string): "normal" | "urgent" =>
  importance === "urgent" ? "urgent" : "normal";

// ============================================================ audiences, bulk approval, groups (COM009/COM034)
export const BULK_APPROVAL_THRESHOLD = 50;
export const bulkNeedsApproval = (recipients: number, channels: string[]) =>
  recipients >= BULK_APPROVAL_THRESHOLD || (recipients >= 20 && channels.some((c) => c === "sms"));
export function bulkProblem(i: {
  title: string;
  body: string;
  recipients: number;
  channels: string[];
  priority: string;
}): string | null {
  if (i.title.trim().length < 3 || i.title.length > 120)
    return "Give the message a title of 3–120 characters.";
  if (i.body.trim().length < 5) return "Write the message.";
  if (i.body.length > 4000) return "A message can be at most 4000 characters.";
  if (!i.channels.length || i.channels.some((c) => !(CHANNELS as readonly string[]).includes(c)))
    return `Choose channels from: ${CHANNELS.join(", ")}.`;
  if (i.channels.includes("sms") && i.body.length > 320)
    return "An SMS can be at most 320 characters.";
  if (!i.recipients) return "That audience has no active recipients.";
  return null;
}
export function approvalProblem(
  requesterId: string,
  approverId: string,
  approverRole: string,
  status: string,
): string | null {
  if (status !== "pending_approval") return `This request is already ${status.replace("_", " ")}.`;
  if (requesterId === approverId)
    return "A second person must approve a bulk message; you can't approve your own.";
  if (
    !["PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "SUPER_ADMIN", "ICT_ADMIN"].includes(
      approverRole,
    )
  )
    return "Only the principal, registrar or an administrator can approve bulk messages.";
  return null;
}
/** Who may message which audience. Trainers: only their own course's learners. Students and applicants: nobody. */
export function groupSendProblem(
  role: string,
  audienceKind: string,
  ownsCourse: boolean,
): string | null {
  if (["STUDENT", "APPLICANT", "ALUMNUS", "EMPLOYER"].includes(role))
    return "Your role can't send group messages.";
  if (role === "TRAINER" || role === "PROGRAMME_COORDINATOR")
    return audienceKind === "course" && ownsCourse
      ? null
      : "You can message only the learners of a course you teach.";
  if (
    [
      "REGISTRAR",
      "PRINCIPAL",
      "DEPUTY_PRINCIPAL",
      "SUPER_ADMIN",
      "ICT_ADMIN",
      "ADMISSIONS_OFFICER",
      "DEPARTMENT_HEAD",
    ].includes(role)
  )
    return null;
  return "Your role can't send group messages.";
}

// ============================================================ scheduled sends (COM010)
export function scheduleRunProblem(runAt: Date, now: Date): string | null {
  if (Number.isNaN(runAt.getTime())) return "That date is not valid.";
  if (runAt.getTime() < now.getTime() + MIN) return "Schedule at least a minute ahead.";
  if (runAt.getTime() - now.getTime() > 180 * DAY)
    return "A message can be scheduled at most 180 days ahead.";
  return null;
}
export const scheduledDue = <T extends { status: string; runAt: Date }>(rows: T[], now: Date) =>
  rows.filter((r) => r.status === "pending" && r.runAt.getTime() <= now.getTime());

// ============================================================ escalation (COM032)
export const ESCALATE_AFTER_HOURS = 4;
export const escalationDue = (
  d: {
    priority: string;
    status: string;
    channel: string;
    createdAt: Date;
    escalatedAt: Date | null;
  },
  readAt: Date | null,
  now: Date,
  afterHours = ESCALATE_AFTER_HOURS,
) =>
  d.priority === "urgent" &&
  d.status === "sent" &&
  !d.escalatedAt &&
  !readAt &&
  now.getTime() - d.createdAt.getTime() >= afterHours * HOUR;
export const escalationRoles = (recipientRole: string): string[] =>
  recipientRole === "STUDENT"
    ? ["PROGRAMME_COORDINATOR", "REGISTRAR"]
    : recipientRole === "TRAINER"
      ? ["DEPARTMENT_HEAD", "PRINCIPAL"]
      : ["PRINCIPAL", "SUPER_ADMIN"];

// ============================================================ event notices (COM012/014–019), three languages
type Copy = { title: string; body: string };
const EV: Record<string, Record<string, (v: Record<string, string>) => Copy>> = {
  en: {
    exam: (v) => ({
      title: `Exam reminder: ${v.title}`,
      body: `${v.title} starts ${v.when}. Check your admit card and arrive early.`,
    }),
    live: (v) => ({
      title: `Live class soon: ${v.title}`,
      body: `${v.title} starts ${v.when}. The join button opens 10 minutes before.`,
    }),
    feedback: (v) => ({
      title: `Feedback available: ${v.title}`,
      body: "You can now read your feedback and review your answers.",
    }),
    grade: (v) => ({
      title: `Results published: ${v.title}`,
      body: `Your results for ${v.title} are now available.`,
    }),
    content: (v) => ({
      title: `Updated: ${v.title}`,
      body: `${v.title} has new or changed content in ${v.course}.`,
    }),
    enrolment: (v) => ({
      title: `Enrolment: ${v.title}`,
      body: v.detail ?? "Your enrolment status changed.",
    }),
    access: (v) => ({
      title: `Account access: ${v.title}`,
      body: v.detail ?? "Access to your account changed.",
    }),
  },
  sw: {
    exam: (v) => ({
      title: `Kumbusho la mtihani: ${v.title}`,
      body: `${v.title} unaanza ${v.when}. Angalia kadi yako ya mtihani na ufike mapema.`,
    }),
    live: (v) => ({
      title: `Darasa la moja kwa moja linakaribia: ${v.title}`,
      body: `${v.title} linaanza ${v.when}. Kitufe cha kujiunga hufunguka dakika 10 kabla.`,
    }),
    feedback: (v) => ({
      title: `Maoni yapo: ${v.title}`,
      body: "Sasa unaweza kusoma maoni yako na kupitia majibu yako.",
    }),
    grade: (v) => ({
      title: `Matokeo yametolewa: ${v.title}`,
      body: `Matokeo yako ya ${v.title} yanapatikana sasa.`,
    }),
    content: (v) => ({
      title: `Imesasishwa: ${v.title}`,
      body: `${v.title} ina maudhui mapya katika ${v.course}.`,
    }),
    enrolment: (v) => ({
      title: `Usajili: ${v.title}`,
      body: v.detail ?? "Hali ya usajili wako imebadilika.",
    }),
    access: (v) => ({
      title: `Ufikiaji wa akaunti: ${v.title}`,
      body: v.detail ?? "Ufikiaji wa akaunti yako umebadilika.",
    }),
  },
  fr: {
    exam: (v) => ({
      title: `Rappel d'examen : ${v.title}`,
      body: `${v.title} commence ${v.when}. Vérifiez votre carte d'admission et arrivez tôt.`,
    }),
    live: (v) => ({
      title: `Cours en direct bientôt : ${v.title}`,
      body: `${v.title} commence ${v.when}. Le bouton de connexion s'ouvre 10 minutes avant.`,
    }),
    feedback: (v) => ({
      title: `Retour disponible : ${v.title}`,
      body: "Vous pouvez lire votre retour et revoir vos réponses.",
    }),
    grade: (v) => ({
      title: `Résultats publiés : ${v.title}`,
      body: `Vos résultats pour ${v.title} sont disponibles.`,
    }),
    content: (v) => ({
      title: `Mis à jour : ${v.title}`,
      body: `${v.title} a du contenu nouveau ou modifié dans ${v.course}.`,
    }),
    enrolment: (v) => ({
      title: `Inscription : ${v.title}`,
      body: v.detail ?? "Le statut de votre inscription a changé.",
    }),
    access: (v) => ({
      title: `Accès au compte : ${v.title}`,
      body: v.detail ?? "L'accès à votre compte a changé.",
    }),
  },
};
export const EVENT_KINDS = [
  "exam",
  "live",
  "feedback",
  "grade",
  "content",
  "enrolment",
  "access",
] as const;
export function eventNotice(kind: string, lang: string, vars: Record<string, string>): Copy {
  const l = EV[(LANGS as readonly string[]).includes(lang) ? lang : "en"];
  const f = l[kind];
  if (!f) throw new Error(`Unknown event ${kind}`);
  return f({ course: "", when: "", ...vars });
}
export const categoryOfEvent = (kind: string) =>
  (
    ({
      exam: "exam",
      live: "live_class",
      feedback: "feedback",
      grade: "academic",
      content: "content",
      enrolment: "enrolment",
      access: "security",
    }) as Record<string, string>
  )[kind] ?? "system";
/** The reminder offsets (minutes before) for live classes: one hour and ten minutes; the nearer one replaces the farther when both are overdue. */
export const LIVE_OFFSETS = [60, 10] as const;
export function dueLiveOffsets(startsAt: Date, now: Date, sent: number[]): number[] {
  const mins = (startsAt.getTime() - now.getTime()) / MIN;
  if (mins <= 0) return [];
  const fits = LIVE_OFFSETS.filter((o) => mins <= o);
  if (!fits.length) return [];
  const target = Math.min(...fits);
  return sent.includes(target) ? [] : [target];
}
export const whenLabel = (startsAt: Date, now: Date) => {
  const m = Math.round((startsAt.getTime() - now.getTime()) / MIN);
  return m >= 90 ? `in about ${Math.round(m / 60)} hours` : m >= 2 ? `in ${m} minutes` : "now";
};

// ============================================================ channel adapters (COM002–COM004)
export const normaliseKenyanPhone = (raw: string): string | null => {
  const d = raw.replace(/[\s()-]/g, "");
  if (/^\+\d{9,15}$/.test(d)) return d;
  if (/^254\d{9}$/.test(d)) return `+${d}`;
  if (/^0[17]\d{8}$/.test(d)) return `+254${d.slice(1)}`;
  if (/^[17]\d{8}$/.test(d)) return `+254${d}`;
  return null;
};
export const smsSegments = (text: string) =>
  text.length <= 160 ? 1 : Math.ceil(text.length / 153);
export const emailProblem = (to: string, subject: string, body: string) =>
  !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)
    ? "That email address is not valid."
    : subject.trim().length < 1 || /[\r\n]/.test(subject)
      ? "The subject must be one line."
      : body.trim().length < 1
        ? "The message is empty."
        : null;
export function pushPayload(title: string, body: string, url?: string) {
  return JSON.stringify({
    title: title.slice(0, 80),
    body: body.slice(0, 180),
    url: url && url.startsWith("/") ? url : undefined,
  });
}
export const pushSubscriptionProblem = (s: {
  endpoint: string;
  p256dh: string;
  authKey: string;
}) =>
  !/^https:\/\//.test(s.endpoint)
    ? "A push endpoint must be an https address."
    : s.p256dh.length < 20 || s.authKey.length < 8
      ? "The subscription keys look incomplete."
      : null;
