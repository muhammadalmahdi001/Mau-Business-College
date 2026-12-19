// A39 ONB — pure rules for onboarding, tutorials and the help centre. `now` is always passed in; nothing here touches the database.
import { lineDiff } from "./a39-bkp-rules.js";
export { lineDiff };
export const ARTICLE_KINDS = [
  "tutorial",
  "guide",
  "policy_page",
  "video",
  "download",
  "troubleshooting",
] as const;
export type ArticleKind = (typeof ARTICLE_KINDS)[number];
export const AUDIENCES = ["STUDENT", "TRAINER", "ADMIN", "ALL"] as const;
const ADMIN_ROLES = [
  "SUPER_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
  "FINANCE_OFFICER",
  "ACCOUNTANT",
  "HR_OFFICER",
  "QA_OFFICER",
  "ICT_ADMIN",
  "LIBRARIAN",
  "ADMISSIONS_OFFICER",
  "EXAMINATION_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "COUNSELLOR",
  "CAREER_OFFICER",
  "ATTACHMENT_OFFICER",
  "BOARD_MEMBER",
  "AUDITOR",
];
export const audienceOf = (role: string): "STUDENT" | "TRAINER" | "ADMIN" | "OTHER" =>
  role === "STUDENT"
    ? "STUDENT"
    : role === "TRAINER"
      ? "TRAINER"
      : ADMIN_ROLES.includes(role)
        ? "ADMIN"
        : "OTHER";
export const visibleTo = (a: { audience: string[] }, role: string) =>
  !a.audience.length ||
  a.audience.includes("ALL") ||
  a.audience.includes(audienceOf(role)) ||
  a.audience.includes(role);

export type ArticleInput = {
  slug: string;
  kind: string;
  title: string;
  summary: string;
  body: string;
  steps?: string[];
  audience?: string[];
  mediaUrl?: string | null;
  mediaAssetId?: string | null;
  durationSec?: number | null;
  transcript?: string | null;
  format?: string | null;
};
export function articleProblem(a: ArticleInput): string | null {
  if (!/^[a-z0-9][a-z0-9-]{2,59}$/.test(a.slug))
    return "Slug: 3-60 lowercase letters, digits and hyphens.";
  if (!(ARTICLE_KINDS as readonly string[]).includes(a.kind))
    return `Kind is one of ${ARTICLE_KINDS.join(", ")}.`;
  if (a.title.trim().length < 5) return "Give the article a title (5+ characters).";
  if (a.summary.trim().length < 10) return "Write a one-sentence summary.";
  if (a.body.trim().length < 30) return "The article needs some text (30+ characters).";
  for (const r of a.audience ?? [])
    if (!(AUDIENCES as readonly string[]).includes(r) && !ADMIN_ROLES.includes(r))
      return `Unknown audience "${r}".`;
  if ((a.kind === "tutorial" || a.kind === "troubleshooting") && (a.steps?.length ?? 0) < 3)
    return "A tutorial needs at least three steps.";
  if ((a.steps ?? []).some((s) => s.trim().length < 5)) return "Each step needs a sentence.";
  if (a.kind === "video") {
    if (!a.mediaUrl && !a.mediaAssetId) return "Add the video address or choose an uploaded video.";
    if (!a.durationSec || a.durationSec < 1 || a.durationSec > 3600)
      return "Give the video length (1 second to 1 hour).";
    if ((a.transcript ?? "").trim().length < 50)
      return "A video needs a transcript (50+ characters) so every learner can use it.";
  }
  if (a.kind === "download") {
    if (!a.mediaUrl && !a.mediaAssetId) return "Add the file address or choose an uploaded file.";
    if (!["pdf", "docx", "xlsx", "pptx", "txt", "md"].includes(a.format ?? ""))
      return "Format is pdf, docx, xlsx, pptx, txt or md.";
  }
  if (a.mediaUrl && !/^https?:\/\/|^\/api\/media\//.test(a.mediaUrl))
    return "The address must start with http(s):// or /api/media/.";
  return null;
}
export const progressPct = (stepsDone: number[], total: number) =>
  total ? Math.min(100, Math.round((new Set(stepsDone).size / total) * 100)) : 0;
export const markStep = (
  stepsDone: number[],
  index: number,
  total: number,
  done = true,
): number[] => {
  if (!Number.isInteger(index) || index < 0 || index >= total) throw new Error("No such step.");
  const s = new Set(stepsDone);
  done ? s.add(index) : s.delete(index);
  return [...s].sort((a, b) => a - b);
};
export const isDone = (stepsDone: number[], total: number) =>
  total > 0 && new Set(stepsDone).size >= total;
export const nextStepIndex = (stepsDone: number[], total: number) => {
  const s = new Set(stepsDone);
  for (let i = 0; i < total; i++) if (!s.has(i)) return i;
  return null;
};

/** ONB015: ranked help search. */
export function tokens(q: string): string[] {
  return [
    ...new Set(
      q
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter(
          (t) =>
            t.length > 1 &&
            ![
              "the",
              "and",
              "how",
              "can",
              "for",
              "with",
              "you",
              "are",
              "what",
              "does",
              "this",
              "that",
            ].includes(t),
        ),
    ),
  ];
}
export function scoreText(
  q: string,
  f: { title?: string; summary?: string; body?: string; extra?: string },
): number {
  const ts = tokens(q);
  if (!ts.length) return 0;
  let s = 0;
  const t = (f.title ?? "").toLowerCase(),
    m = (f.summary ?? "").toLowerCase(),
    b = (f.body ?? "").toLowerCase(),
    x = (f.extra ?? "").toLowerCase();
  for (const w of ts) {
    if (t.includes(w)) s += 5;
    if (m.includes(w)) s += 3;
    if (x.includes(w)) s += 2;
    if (b.includes(w)) s += 1;
  }
  if (t.includes(q.toLowerCase().trim()) && q.trim().length > 3) s += 6;
  return s;
}
export const snippet = (body: string, q: string, len = 140) => {
  const ts = tokens(q),
    low = body.toLowerCase();
  const at = Math.min(...ts.map((w) => low.indexOf(w)).filter((i) => i >= 0), body.length);
  const from = Math.max(0, at === body.length ? 0 : at - 30);
  return (
    (from ? "…" : "") + body.slice(from, from + len).trim() + (from + len < body.length ? "…" : "")
  );
};

/** ONB001-003/021: checklists. */
export type TemplateItem = {
  key: string;
  title: string;
  detail: string;
  required: boolean;
  helpSlug?: string;
};
export const templateProblem = (items: TemplateItem[]): string | null => {
  if (items.length < 3 || items.length > 30) return "A checklist has 3 to 30 items.";
  const keys = new Set<string>();
  for (const i of items) {
    if (!/^[a-z0-9_]{2,40}$/.test(i.key))
      return `Item key "${i.key}": lowercase letters, digits and _.`;
    if (keys.has(i.key)) return `Item key "${i.key}" is used twice.`;
    keys.add(i.key);
    if (i.title.trim().length < 5) return `Item ${i.key}: give it a title.`;
  }
  return items.some((i) => i.required) ? null : "At least one item must be required.";
};
export function checklistState(items: TemplateItem[], done: string[]) {
  const have = new Set(done),
    req = items.filter((i) => i.required),
    reqDone = req.filter((i) => have.has(i.key)).length,
    all = items.filter((i) => have.has(i.key)).length;
  return {
    total: items.length,
    done: all,
    requiredTotal: req.length,
    requiredDone: reqDone,
    pct: items.length ? Math.round((all / items.length) * 100) : 0,
    complete: reqDone === req.length && req.length > 0,
    next: items.find((i) => !have.has(i.key)) ?? null,
  };
}
export const stalledChecklist = (
  c: { startedAt: Date; completedAt: Date | null; lastNudgedAt: Date | null },
  now: Date,
  afterDays = 7,
) =>
  !c.completedAt &&
  now.getTime() - c.startedAt.getTime() > afterDays * 86_400_000 &&
  (!c.lastNudgedAt || now.getTime() - c.lastNudgedAt.getTime() > 7 * 86_400_000);
export const tickProblem = (items: TemplateItem[], key: string) =>
  items.some((i) => i.key === key) ? null : "That item is not on this checklist.";

/** ONB004: first login. */
export const FIRST_LOGIN_WINDOW_DAYS = 14;
export const showFirstLogin = (
  u: { createdAt: Date; lastLoginAt: Date | null },
  st: { dismissedAt: Date | null } | null,
  now: Date,
) =>
  !st?.dismissedAt && now.getTime() - u.createdAt.getTime() <= FIRST_LOGIN_WINDOW_DAYS * 86_400_000;

/** ONB019/020: review cycle. */
export const nextReviewFrom = (from: Date, days: number) =>
  new Date(from.getTime() + days * 86_400_000);
export const reviewProblem = (days: number) =>
  !Number.isInteger(days) || days < 30 || days > 730 ? "Review every 30 to 730 days." : null;
export const reviewState = (nextReviewAt: Date | null, now: Date) => {
  if (!nextReviewAt) return { state: "unscheduled" as const, days: 0 };
  const d = Math.ceil((nextReviewAt.getTime() - now.getTime()) / 86_400_000);
  return d < 0
    ? { state: "overdue" as const, days: -d }
    : d <= 14
      ? { state: "due_soon" as const, days: d }
      : { state: "scheduled" as const, days: d };
};
export const versionNoteProblem = (note: string) =>
  note.trim().length < 5 ? "Say what changed (5+ characters)." : null;

/** ONB022: escalation routes. EAT = UTC+3. */
export const helpdeskOpen = (now: Date) => {
  const eat = new Date(now.getTime() + 3 * 3_600_000),
    day = eat.getUTCDay(),
    h = eat.getUTCHours() + eat.getUTCMinutes() / 60;
  return day >= 1 && day <= 5 && h >= 8 && h < 17;
};
export type Route = { key: string; label: string; when: string; available: boolean };
export function escalationRoutes(
  c: { audience: string; category?: string | null },
  now: Date,
): Route[] {
  const open = helpdeskOpen(now),
    out: Route[] = [
      {
        key: "ticket",
        label: "Open a support ticket",
        when: "Any time. A person will reply during working hours.",
        available: true,
      },
    ];
  if (c.audience === "STUDENT") {
    if (c.category === "wellbeing")
      out.push({
        key: "counsellor",
        label: "Talk to a counsellor",
        when: "Counselling office, weekdays 8:00-17:00.",
        available: open,
      });
    else
      out.push({
        key: "trainer",
        label: "Ask your trainer",
        when: "Use course messages for questions about content.",
        available: true,
      });
  }
  if (c.category === "technical" || c.audience !== "STUDENT")
    out.push({
      key: "ict",
      label: "Contact the ICT helpdesk",
      when: open ? "The helpdesk is open now." : "The helpdesk opens weekdays at 8:00 (EAT).",
      available: open,
    });
  if (c.category === "accessibility")
    out.push({
      key: "accessibility",
      label: "Request an accommodation",
      when: "Use Accessibility settings or tell your registrar.",
      available: true,
    });
  return out;
}
export const prefillTicket = (
  a: { slug?: string | null; title?: string | null },
  category: string | null | undefined,
) => ({
  subject: a.title ? `Help with: ${a.title}`.slice(0, 120) : "I need help",
  body: `${a.title ? `I was reading "${a.title}" (${a.slug}) and I am still stuck.\n\n` : ""}What I tried:\n\nWhat happened:\n`,
  category: category ?? "technical",
});

/** ONB014/016: FAQ ordering by role, and role help feed. */
export const FAQ_CATEGORY_ROLES: Record<string, string[]> = {
  general: ["STUDENT", "TRAINER", "ADMIN"],
  technical: ["STUDENT", "TRAINER", "ADMIN"],
  academic: ["STUDENT", "TRAINER"],
  fees: ["STUDENT"],
  assessment: ["STUDENT", "TRAINER"],
  admin: ["ADMIN"],
  wellbeing: ["STUDENT"],
};
export const faqRelevant = (category: string, role: string) => {
  const a = audienceOf(role);
  const who = FAQ_CATEGORY_ROLES[category];
  return !who || who.includes(a);
};
export function feedFor(
  role: string,
  articles: {
    slug: string;
    kind: string;
    title: string;
    summary: string;
    audience: string[];
    updatedAt: Date;
    pinned?: boolean;
  }[],
  progressBySlug: Record<string, number>,
) {
  const mine = articles.filter((a) => visibleTo(a, role));
  const order: Record<string, number> = {
    tutorial: 0,
    guide: 1,
    video: 2,
    download: 3,
    policy_page: 4,
    troubleshooting: 5,
  };
  return {
    start: mine
      .filter((a) => a.kind === "tutorial" && (progressBySlug[a.slug] ?? 0) < 100)
      .slice(0, 3),
    continueLearning: mine.filter(
      (a) => (progressBySlug[a.slug] ?? 0) > 0 && (progressBySlug[a.slug] ?? 0) < 100,
    ),
    all: [...mine].sort(
      (a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9) || a.title.localeCompare(b.title),
    ),
  };
}
