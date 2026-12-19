// B6 ALU-008 contact preferences and EMP-011 data-sharing notices. Pure (no database).
export const DAY = 86_400_000;
export const TOPICS = [
  { id: "newsletter", label: "College newsletter", default: true },
  { id: "event", label: "Events and reunions", default: true },
  { id: "opportunity", label: "Jobs and opportunities", default: true },
  { id: "survey", label: "Surveys and tracer studies", default: true },
  { id: "fundraising", label: "Fundraising and giving", default: false },
] as const;
export const FREQUENCIES = [
  { id: "immediate", label: "As they are sent" },
  { id: "weekly", label: "One weekly digest" },
  { id: "monthly", label: "One monthly digest" },
] as const;
export const PURPOSES = [
  "newsletter",
  "event",
  "opportunity",
  "survey",
  "fundraising",
  "service_notice",
] as const;

export type Pref = {
  email: boolean;
  sms: boolean;
  inApp: boolean;
  topics: Record<string, boolean>;
  frequency: string;
  pausedUntil: Date | null;
};
export const defaultPref = (): Pref => ({
  email: true,
  sms: false,
  inApp: true,
  topics: Object.fromEntries(TOPICS.map((t) => [t.id, t.default])),
  frequency: "immediate",
  pausedUntil: null,
});

export function normalise(raw: Partial<Pref> | null | undefined): Pref {
  const d = defaultPref();
  if (!raw) return d;
  const topics = { ...d.topics };
  for (const t of TOPICS)
    if (typeof raw.topics?.[t.id] === "boolean") topics[t.id] = raw.topics[t.id];
  return {
    email: raw.email ?? d.email,
    sms: raw.sms ?? d.sms,
    inApp: raw.inApp ?? d.inApp,
    topics,
    frequency: raw.frequency ?? d.frequency,
    pausedUntil: raw.pausedUntil ?? null,
  };
}
export function prefProblem(p: Pref, now: Date): string | null {
  if (!FREQUENCIES.some((f) => f.id === p.frequency))
    return "Choose how often you want to hear from us.";
  if (p.pausedUntil) {
    if (Number.isNaN(p.pausedUntil.getTime())) return "Choose a valid date to pause until.";
    if (p.pausedUntil.getTime() > now.getTime() + 180 * DAY)
      return "You can pause for at most 180 days at a time.";
  }
  return null;
}
/** If every channel is off nothing optional can reach the person, so every optional topic is switched off with it. */
export function tidy(p: Pref): Pref {
  if (!p.email && !p.sms && !p.inApp)
    return { ...p, topics: Object.fromEntries(Object.keys(p.topics).map((k) => [k, false])) };
  return p;
}
export type Decision = {
  allow: boolean;
  reason: "ok" | "service" | "opted_out" | "quiet_period" | "no_channel";
};
/** Service notices (an exam clash, a corrected record) always arrive in the portal; every other purpose respects the person's choices. */
export function decide(pref: Pref | null, purpose: string, now: Date): Decision {
  if (purpose === "service_notice") return { allow: true, reason: "service" };
  const p = normalise(pref);
  if (p.pausedUntil && p.pausedUntil.getTime() > now.getTime())
    return { allow: false, reason: "quiet_period" };
  if (!p.email && !p.sms && !p.inApp) return { allow: false, reason: "no_channel" };
  if (!p.topics[purpose]) return { allow: false, reason: "opted_out" };
  return { allow: true, reason: "ok" };
}
export function channelsOf(p: Pref): string[] {
  return [p.inApp && "in_app", p.email && "email", p.sms && "sms"].filter((x): x is string => !!x);
}
/** Counts opt-outs without exposing who. Cells under `min` are hidden. */
export function coverage(prefs: Pref[], total: number, min = 5) {
  const topics = TOPICS.map((t) => {
    const out = prefs.filter((p) => !p.topics[t.id]).length;
    return {
      id: t.id,
      label: t.label,
      optedOut: out >= min ? out : null,
      suppressed: out > 0 && out < min,
    };
  });
  return {
    total,
    recorded: prefs.length,
    notRecorded: total - prefs.length,
    paused: prefs.filter((p) => p.pausedUntil && p.pausedUntil.getTime() > Date.now()).length,
    smsOn: prefs.filter((p) => p.sms).length,
    topics,
  };
}

// ---- EMP-011 data-sharing notices
export const CATEGORIES = [
  {
    id: "contact",
    label: "Contact details",
    why: "So the employer can reach the trainee about start time and logistics.",
    needsStarted: false,
  },
  {
    id: "programme",
    label: "Programme and level",
    why: "So tasks match what the trainee has studied.",
    needsStarted: false,
  },
  {
    id: "attendance",
    label: "Attendance at the workplace",
    why: "Days present and absent during the placement.",
    needsStarted: true,
  },
  {
    id: "logbook",
    label: "Weekly logbook entries",
    why: "So the supervisor can sign off the trainee's weekly record.",
    needsStarted: true,
  },
  {
    id: "assessment",
    label: "Workplace competency assessment",
    why: "So the supervisor can rate competencies observed.",
    needsStarted: true,
  },
  {
    id: "conduct",
    label: "Incidents involving the trainee",
    why: "Only incidents that happened at the workplace.",
    needsStarted: true,
  },
] as const;
export const NEVER_SHARED = [
  "Academic results",
  "Fee balance",
  "Health or counselling information",
  "Home address",
  "Identity document numbers",
];
export type NoticeCat = { id: string; label: string; why: string };
export function noticeProblem(n: {
  title: string;
  body: string;
  categories: NoticeCat[];
}): string | null {
  if (n.title.trim().length < 8) return "Give the notice a title of at least 8 characters.";
  if (n.body.trim().length < 200)
    return "The notice must explain, in at least 200 characters, what is shared, why, for how long and the person's rights.";
  if (!n.categories.length) return "Choose at least one category of information.";
  const known = new Set(CATEGORIES.map((c) => c.id as string));
  for (const c of n.categories) {
    if (!known.has(c.id)) return `"${c.id}" is not a category the college can share.`;
    if (c.why.trim().length < 10) return `Say why "${c.label}" is shared.`;
  }
  if (new Set(n.categories.map((c) => c.id)).size !== n.categories.length)
    return "A category is listed twice.";
  return null;
}
export const NOTICE_FIELDS_NEEDED = 200;
export function authProblem(
  a: { categories: string[]; expiresAt: Date },
  notice: { categories: NoticeCat[] },
  pl: { startDate: Date; endDate: Date; status: string },
  now: Date,
): string | null {
  if (!a.categories.length) return "Choose at least one category to share.";
  const allowed = new Set(notice.categories.map((c) => c.id));
  for (const id of a.categories)
    if (!allowed.has(id)) return `"${id}" is not in the notice the employer accepted.`;
  if (pl.status === "terminated") return "A terminated placement cannot have new sharing.";
  const started =
    pl.status === "active" || pl.status === "completed" || pl.startDate.getTime() <= now.getTime();
  for (const id of a.categories) {
    const c = CATEGORIES.find((x) => x.id === id);
    if (c?.needsStarted && !started)
      return `"${c.label}" can only be shared once the placement has started.`;
  }
  const latest = pl.endDate.getTime() + 30 * DAY;
  if (Number.isNaN(a.expiresAt.getTime())) return "Choose when the sharing ends.";
  if (a.expiresAt.getTime() <= now.getTime()) return "The sharing must end in the future.";
  if (a.expiresAt.getTime() > latest)
    return "Sharing cannot run more than 30 days past the end of the placement.";
  return null;
}
export const defaultExpiry = (end: Date) => new Date(end.getTime() + 14 * DAY);
export function allowedNow(
  auths: { categories: string[]; expiresAt: Date; revokedAt: Date | null }[],
  category: string,
  now: Date,
): boolean {
  return auths.some(
    (a) => !a.revokedAt && a.expiresAt.getTime() > now.getTime() && a.categories.includes(category),
  );
}
