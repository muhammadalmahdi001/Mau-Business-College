// A44 COL — pure rules for discussion topics, posts, reports, guidelines, groups, contributions, brainstorming and team activities. No database here.
import { createHash } from "node:crypto";

/* ---------- COL002/003 topics and prompts ---------- */
export const TOPIC_KINDS = ["topic", "prompt", "announcement", "q_and_a"] as const;
export function topicProblems(
  t: { title: string; kind?: string; prompt?: string | null; dueAt?: Date | null },
  now = new Date(),
): string[] {
  const p: string[] = [];
  const title = (t.title ?? "").trim();
  if (title.length < 3 || title.length > 140)
    p.push("Give the topic a title of 3 to 140 characters.");
  if (t.kind && !(TOPIC_KINDS as readonly string[]).includes(t.kind)) p.push("Unknown topic type.");
  if (t.kind === "prompt" && (t.prompt ?? "").trim().length < 20)
    p.push("A discussion prompt needs at least 20 characters so learners know what to answer.");
  if ((t.prompt ?? "").length > 8000) p.push("The prompt is longer than 8000 characters.");
  if (t.dueAt && t.dueAt.getTime() < now.getTime() - 60_000) p.push("The due date is in the past.");
  return p;
}
/** Prompts are written to say what to do, what to cite and how long to write; this scores how complete one is. */
export function promptQuality(prompt: string): { score: number; hints: string[] } {
  const hints: string[] = [];
  let score = 0;
  const s = prompt.toLowerCase();
  if (prompt.trim().length >= 80) score += 25;
  else hints.push("Add more detail: aim for at least 80 characters.");
  if (/\?|discuss|explain|compare|evaluate|describe|argue|reflect/.test(s)) score += 25;
  else
    hints.push("Ask a question or use a task word such as discuss, explain, compare or evaluate.");
  if (/\b\d+\s*(words|sentences|paragraphs)\b|\bat least\b|\bno more than\b/.test(s)) score += 25;
  else hints.push("Say how long a good answer should be.");
  if (
    /\bby\b.*\b(mon|tue|wed|thu|fri|sat|sun|\d{1,2}[\/-]\d{1,2})|\bdue\b|\bdeadline\b/.test(s) ||
    /reply to|respond to .* peer|at least \d+ (replies|responses)/.test(s)
  )
    score += 25;
  else hints.push("Say when to post, and whether to reply to peers.");
  return { score, hints };
}

/* ---------- COL013 restricted access ---------- */
export type Audience = { userId: string; role: string; groups: string[]; groupIds: string[] };
/** Entries in `restrictedTo` are `role:TRAINER`, `group:<id>`, `programme:<id>`, `user:<id>`. Empty = open to the course. */
export function canEnter(restricted: string[], who: Audience): { ok: boolean; reason?: string } {
  if (!restricted.length) return { ok: true };
  if (who.role !== "STUDENT" && who.role !== "TRAINER") return { ok: true };
  for (const r of restricted) {
    const [kind, val] = r.split(":", 2);
    if (kind === "role" && who.role === val) return { ok: true };
    if (kind === "user" && who.userId === val) return { ok: true };
    if (kind === "group" && who.groupIds.includes(val)) return { ok: true };
    if (kind === "programme" && who.groups.includes(val)) return { ok: true };
  }
  return { ok: false, reason: "This discussion is limited to selected groups." };
}
export function restrictionProblems(entries: string[]): string[] {
  const p: string[] = [];
  if (entries.length > 50) p.push("At most 50 restrictions per topic.");
  for (const e of entries) {
    if (!/^(role|group|programme|user):[\w-]{1,60}$/.test(e))
      p.push(`"${e}" is not a valid restriction. Use role:, group:, programme: or user:.`);
  }
  return p;
}

/* ---------- COL014 anonymous posting ---------- */
export const ANON_MODES = ["off", "optional", "required"] as const;
const ADJ = [
  "Amber",
  "Blue",
  "Calm",
  "Daring",
  "Eager",
  "Fair",
  "Gentle",
  "Honest",
  "Keen",
  "Lively",
  "Noble",
  "Quick",
  "Rustic",
  "Sunny",
  "Wise",
  "Zesty",
];
const NOUN = [
  "Acacia",
  "Baobab",
  "Cheetah",
  "Dikdik",
  "Eland",
  "Flamingo",
  "Giraffe",
  "Hornbill",
  "Ibis",
  "Jackal",
  "Kudu",
  "Lion",
  "Mamba",
  "Nyala",
  "Oryx",
  "Pangolin",
];
/** Stable alias for a person inside one topic: same person, same alias; different topics give different aliases; the alias cannot be reversed without the secret. */
export function aliasFor(userId: string, topicId: string, secret: string): string {
  const h = createHash("sha256").update(`${secret}|${topicId}|${userId}`).digest();
  return `${ADJ[h[0] % ADJ.length]} ${NOUN[h[1] % NOUN.length]} ${100 + (h[2] % 900)}`;
}
export function mayPostAnonymously(
  mode: string,
  wants: boolean,
): { ok: boolean; anonymous: boolean; reason?: string } {
  if (mode === "off")
    return wants
      ? { ok: false, anonymous: false, reason: "This topic does not allow anonymous posts." }
      : { ok: true, anonymous: false };
  if (mode === "required") return { ok: true, anonymous: true };
  return { ok: true, anonymous: wants };
}
export const mayUnmask = (role: string) =>
  [
    "SUPER_ADMIN",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "DEPARTMENT_HEAD",
    "PROGRAMME_COORDINATOR",
    "QA_OFFICER",
  ].includes(role);

/* ---------- COL006 attachments ---------- */
export const ATTACH = {
  maxBytes: 15 * 1_048_576,
  maxPerPost: 5,
  types: [
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/webp",
    "text/plain",
    "text/csv",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/zip",
  ],
};
const EXT_FOR: Record<string, string[]> = {
  "application/pdf": ["pdf"],
  "image/png": ["png"],
  "image/jpeg": ["jpg", "jpeg"],
  "image/webp": ["webp"],
  "text/plain": ["txt", "md"],
  "text/csv": ["csv"],
  "application/zip": ["zip"],
};
const DANGEROUS = /\.(exe|bat|cmd|com|scr|msi|js|vbs|jar|sh|ps1|dll|apk)(\.|$)/i;
export function attachmentProblems(
  a: { fileName: string; mimeType: string; bytes: number },
  already: number,
): string[] {
  const p: string[] = [];
  if (already >= ATTACH.maxPerPost) p.push(`A post can carry at most ${ATTACH.maxPerPost} files.`);
  if (!a.fileName || a.fileName.length > 160 || /[\\/\u0000]/.test(a.fileName))
    p.push("The file name is empty, too long or contains path characters.");
  if (DANGEROUS.test(a.fileName)) p.push("Programs and scripts cannot be attached.");
  if (!ATTACH.types.includes(a.mimeType))
    p.push("This file type is not allowed. Use PDF, images, text, CSV, Office files or ZIP.");
  const ext = a.fileName.split(".").pop()?.toLowerCase() ?? "";
  const want = EXT_FOR[a.mimeType];
  if (want && !want.includes(ext)) p.push("The file extension does not match its type.");
  if (!(a.bytes > 0) || a.bytes > ATTACH.maxBytes)
    p.push(`Files must be between 1 byte and ${ATTACH.maxBytes / 1_048_576} MB.`);
  return p;
}

/* ---------- COL008 notifications ---------- */
export const SUB_MODES = ["all", "digest", "mentions", "off"] as const;
export function shouldNotify(
  mode: string,
  ev: { isReplyToMe: boolean; mentionsMe: boolean; isMine: boolean; topicLocked?: boolean },
): "now" | "digest" | "skip" {
  if (ev.isMine || mode === "off") return "skip";
  if (mode === "all") return "now";
  if (mode === "mentions") return ev.mentionsMe || ev.isReplyToMe ? "now" : "skip";
  return ev.mentionsMe ? "now" : "digest";
}
export const mentionsOf = (body: string): string[] =>
  [
    ...new Set([...body.matchAll(/(?:^|\s)@([a-z0-9._-]{2,40})/gi)].map((m) => m[1].toLowerCase())),
  ].slice(0, 20);
export function digestText(topicTitle: string, posts: { alias: string; body: string; at: Date }[]) {
  const top = posts
    .slice(0, 5)
    .map((p) => `${p.alias}: ${p.body.replace(/\s+/g, " ").slice(0, 90)}`);
  return {
    title: `${posts.length} new post${posts.length === 1 ? "" : "s"} in ${topicTitle}`,
    body: top.join("\n") + (posts.length > 5 ? `\n…and ${posts.length - 5} more.` : ""),
  };
}

/* ---------- COL009 search ---------- */
export const tokens = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .match(/[a-z0-9]{2,}/g) ?? [];
const STOP = new Set([
  "the",
  "and",
  "for",
  "are",
  "but",
  "not",
  "you",
  "all",
  "any",
  "can",
  "had",
  "her",
  "was",
  "one",
  "our",
  "out",
  "has",
  "have",
  "with",
  "this",
  "that",
  "from",
  "they",
  "will",
  "what",
  "when",
  "your",
]);
export function searchScore(
  query: string,
  text: string,
  ageDays: number,
  titleHit = false,
): number {
  const q = tokens(query).filter((t) => !STOP.has(t));
  if (!q.length) return 0;
  const words = tokens(text);
  if (!words.length) return 0;
  const freq = new Map<string, number>();
  for (const w of words) freq.set(w, (freq.get(w) ?? 0) + 1);
  let hit = 0;
  for (const t of q) {
    const exact = freq.get(t) ?? 0;
    const prefix = exact ? 0 : [...freq.keys()].some((k) => k.startsWith(t)) ? 0.5 : 0;
    hit += exact ? 1 + Math.log2(exact) : prefix;
  }
  if (hit === 0) return 0;
  const cover = hit / q.length;
  return Math.round((cover * 100 + (titleHit ? 20 : 0)) * Math.exp(-ageDays / 365) * 100) / 100;
}
export function snippet(text: string, query: string, width = 140): string {
  const flat = text.replace(/\s+/g, " ");
  const q = tokens(query)[0];
  const i = q ? flat.toLowerCase().indexOf(q) : -1;
  if (i < 0) return flat.slice(0, width);
  const start = Math.max(0, i - 40);
  return (
    (start ? "…" : "") + flat.slice(start, start + width) + (start + width < flat.length ? "…" : "")
  );
}

/* ---------- COL010/011/029/030 moderation, reports, escalation ---------- */
export const MOD_ACTIONS = [
  "hide",
  "unhide",
  "lock_topic",
  "unlock_topic",
  "pin",
  "unpin",
  "warn",
  "remove",
] as const;
export const REPORT_CATEGORIES = [
  "spam",
  "off_topic",
  "abuse",
  "harassment",
  "hate",
  "threat",
  "privacy",
  "cheating",
  "other",
] as const;
export const SEVERITY = ["low", "normal", "high", "critical"] as const;
export function severityFor(category: string, detail: string): (typeof SEVERITY)[number] {
  if (category === "threat") return "critical";
  const s = detail.toLowerCase();
  if (/\b(kill|hurt myself|suicide|weapon|stalk|follow(ed|ing) me|nude|blackmail)\b/.test(s))
    return "critical";
  if (
    category === "harassment" ||
    category === "hate" ||
    /\b(slur|bully|bullying|harass|threaten)\b/.test(s)
  )
    return "high";
  if (category === "abuse" || category === "privacy" || category === "cheating") return "normal";
  return category === "spam" || category === "off_topic" ? "low" : "normal";
}
export function reportProblems(r: { category: string; detail: string }): string[] {
  const p: string[] = [];
  if (!(REPORT_CATEGORIES as readonly string[]).includes(r.category))
    p.push("Choose a report category.");
  if ((r.detail ?? "").trim().length < 10) p.push("Say what happened in at least 10 characters.");
  if ((r.detail ?? "").length > 4000) p.push("Keep the report under 4000 characters.");
  return p;
}
/** Who handles a report at each level; each level has a response target in hours. */
export const LADDER = [
  { level: 0, roles: ["TRAINER"], hours: 48 },
  { level: 1, roles: ["DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"], hours: 24 },
  { level: 2, roles: ["PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER"], hours: 8 },
  { level: 3, roles: ["SUPER_ADMIN", "PRINCIPAL"], hours: 2 },
] as const;
export const startLevel = (sev: string) => (sev === "critical" ? 3 : sev === "high" ? 2 : 0);
export function escalationDue(
  r: { severity: string; status: string; createdAt: Date; escalatedAt: Date | null; level: number },
  now = new Date(),
): { due: boolean; nextLevel: number; overdueHours: number } {
  if (r.status === "resolved" || r.status === "dismissed" || r.level >= 3)
    return { due: false, nextLevel: r.level, overdueHours: 0 };
  const since = (r.escalatedAt ?? r.createdAt).getTime();
  const target = LADDER[r.level].hours;
  const gone = (now.getTime() - since) / 3_600_000;
  return {
    due: gone >= target,
    nextLevel: Math.min(3, r.level + 1),
    overdueHours: Math.max(0, Math.round((gone - target) * 10) / 10),
  };
}
export const mayHandle = (level: number, role: string) =>
  role === "SUPER_ADMIN" ||
  LADDER.slice(level).some((l) => (l.roles as readonly string[]).includes(role));
export function reportTransition(from: string, to: string): boolean {
  const ok: Record<string, string[]> = {
    open: ["in_review", "resolved", "dismissed", "escalated"],
    in_review: ["resolved", "dismissed", "escalated"],
    escalated: ["in_review", "resolved", "dismissed"],
    resolved: [],
    dismissed: [],
  };
  return !!ok[from]?.includes(to);
}
export function harassmentPattern(
  prior: { subjectId: string; createdAt: Date }[],
  subjectId: string,
  now = new Date(),
  days = 30,
) {
  const n = prior.filter(
    (p) => p.subjectId === subjectId && now.getTime() - p.createdAt.getTime() < days * 86_400_000,
  ).length;
  return { repeat: n >= 2, count: n + 1 };
}

/* ---------- COL012 edit history ---------- */
export function lineDiff(a: string, b: string): { added: string[]; removed: string[] } {
  const A = a
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean),
    B = b
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
  const sa = new Set(A),
    sb = new Set(B);
  return { added: B.filter((x) => !sa.has(x)), removed: A.filter((x) => !sb.has(x)) };
}
export const EDIT_WINDOW_MIN = 30;
export function mayEditPost(
  p: { authorId: string; createdAt: Date; locked: boolean },
  actorId: string,
  role: string,
  now = new Date(),
): { ok: boolean; reason?: string } {
  if (p.locked) return { ok: false, reason: "The topic is locked." };
  if (["SUPER_ADMIN", "PRINCIPAL"].includes(role)) return { ok: true };
  if (p.authorId !== actorId) return { ok: false, reason: "Only the author can edit a post." };
  return now.getTime() - p.createdAt.getTime() > EDIT_WINDOW_MIN * 60_000
    ? { ok: false, reason: `Posts can be edited for ${EDIT_WINDOW_MIN} minutes.` }
    : { ok: true };
}

/* ---------- COL015/016/025 grading, rubrics, peer feedback ---------- */
export type Criterion = { key: string; label: string; max: number; weight?: number };
export function rubricProblems(c: Criterion[]): string[] {
  const p: string[] = [];
  if (!c.length) p.push("A rubric needs at least one criterion.");
  if (c.length > 12) p.push("Use at most 12 criteria.");
  const seen = new Set<string>();
  for (const x of c) {
    if (!/^[a-z0-9_]{1,30}$/.test(x.key))
      p.push(`Criterion key "${x.key}" must be lower-case letters, digits or underscore.`);
    if (seen.has(x.key)) p.push(`Criterion "${x.key}" is repeated.`);
    seen.add(x.key);
    if (!x.label?.trim()) p.push(`Criterion "${x.key}" needs a label.`);
    if (!(x.max > 0) || x.max > 100) p.push(`Criterion "${x.key}" needs a maximum from 1 to 100.`);
    if (x.weight != null && !(x.weight > 0 && x.weight <= 10))
      p.push(`Criterion "${x.key}" weight must be above 0 and at most 10.`);
  }
  return p;
}
export function rubricScore(
  c: Criterion[],
  scores: Record<string, number>,
  gradeMax: number,
): { total: number; percent: number; missing: string[]; over: string[] } {
  const missing = c.filter((x) => scores[x.key] == null).map((x) => x.key);
  const over = c
    .filter((x) => scores[x.key] != null && (scores[x.key] < 0 || scores[x.key] > x.max))
    .map((x) => x.key);
  const wsum = c.reduce((s, x) => s + (x.weight ?? 1), 0) || 1;
  const frac =
    c.reduce(
      (s, x) => s + (Math.min(Math.max(scores[x.key] ?? 0, 0), x.max) / x.max) * (x.weight ?? 1),
      0,
    ) / wsum;
  return {
    total: Math.round(frac * gradeMax * 100) / 100,
    percent: Math.round(frac * 1000) / 10,
    missing,
    over,
  };
}
/** A learner's discussion mark from participation when no rubric is used: posts and replies count, short posts do not. */
export function participationMark(
  posts: { body: string; isReply: boolean }[],
  opts: { minPosts: number; minReplies: number; minWords: number },
  gradeMax: number,
) {
  const good = posts.filter((p) => tokens(p.body).length >= opts.minWords);
  const mainPosts = good.filter((p) => !p.isReply).length,
    replies = good.filter((p) => p.isReply).length;
  const frac =
    (Math.min(mainPosts / Math.max(opts.minPosts, 1), 1) +
      Math.min(replies / Math.max(opts.minReplies, 1), 1)) /
    2;
  return { mainPosts, replies, suggested: Math.round(frac * gradeMax * 10) / 10 };
}
export function peerTotals(
  c: Criterion[],
  rows: { reviewerId: string; scores: Record<string, number> }[],
) {
  const per = c.map((x) => {
    const v = rows.map((r) => r.scores[x.key]).filter((n) => typeof n === "number");
    return {
      key: x.key,
      label: x.label,
      avg: v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 : null,
      n: v.length,
      max: x.max,
    };
  });
  const r = rubricScore(
    c,
    Object.fromEntries(per.filter((p) => p.avg != null).map((p) => [p.key, p.avg as number])),
    100,
  );
  return { per, percent: r.percent, reviews: rows.length };
}
export const mayReviewPeer = (reviewerId: string, revieweeId: string) => reviewerId !== revieweeId;

/* ---------- COL017 peer interaction analytics ---------- */
export function interactionStats(
  posts: { id: string; authorId: string; parentId: string | null }[],
  members: string[],
) {
  const byId = new Map(posts.map((p) => [p.id, p]));
  const edges = new Map<string, number>();
  const posted = new Map<string, number>(),
    received = new Map<string, number>();
  for (const p of posts) {
    posted.set(p.authorId, (posted.get(p.authorId) ?? 0) + 1);
    const par = p.parentId ? byId.get(p.parentId) : null;
    if (par && par.authorId !== p.authorId) {
      edges.set(
        `${p.authorId}>${par.authorId}`,
        (edges.get(`${p.authorId}>${par.authorId}`) ?? 0) + 1,
      );
      received.set(par.authorId, (received.get(par.authorId) ?? 0) + 1);
    }
  }
  const rows = members.map((u) => ({
    userId: u,
    posts: posted.get(u) ?? 0,
    repliesReceived: received.get(u) ?? 0,
    repliesGiven: [...edges.entries()]
      .filter(([k]) => k.startsWith(`${u}>`))
      .reduce((s, [, n]) => s + n, 0),
  }));
  const counts = rows.map((r) => r.posts).sort((a, b) => a - b);
  const n = counts.length,
    sum = counts.reduce((a, b) => a + b, 0);
  const gini =
    n && sum
      ? Math.round(
          ((2 * counts.reduce((s, c, i) => s + c * (i + 1), 0)) / (n * sum) - (n + 1) / n) * 1000,
        ) / 1000
      : 0;
  const isolated = rows
    .filter((r) => r.posts === 0 || (r.repliesGiven === 0 && r.repliesReceived === 0))
    .map((r) => r.userId);
  return {
    rows,
    gini,
    isolated,
    density:
      members.length > 1
        ? Math.round((edges.size / (members.length * (members.length - 1))) * 1000) / 1000
        : 0,
    reciprocal: [...edges.keys()].filter((k) => {
      const [a, b] = k.split(">");
      return a < b && edges.has(`${b}>${a}`);
    }).length,
  };
}

/* ---------- COL028/031 guidelines ---------- */
export const DEFAULT_GUIDELINES = [
  "Be respectful: disagree with ideas, not people.",
  "Stay on topic and cite your sources.",
  "Do not share other people's personal information.",
  "No harassment, hate speech, threats or sexual content.",
  "Do not post exam answers or help others cheat.",
  "Report problems with the Report button instead of replying in anger.",
];
export function guidelineProblems(g: { title: string; body: string }): string[] {
  const p: string[] = [];
  if (g.title.trim().length < 3) p.push("Give the guidelines a title.");
  if (g.body.trim().length < 40) p.push("Guidelines need at least 40 characters of text.");
  if (g.body.length > 20_000) p.push("Guidelines are too long (20000 characters maximum).");
  return p;
}
export const acknowledgementStatus = (version: number, acked: { version: number }[]) =>
  acked.some((a) => a.version === version) ? "current" : acked.length ? "outdated" : "never";

/* ---------- COL032 retention ---------- */
export const RETENTION_ACTIONS = ["archive", "anonymise", "delete"] as const;
export function retentionDue(
  t: {
    retentionDays: number | null;
    retentionAction: string;
    lastPostAt: Date | null;
    createdAt: Date;
    archivedAt: Date | null;
    legalHold?: boolean;
  },
  now = new Date(),
): { due: boolean; action: string; reason: string } {
  if (t.legalHold) return { due: false, action: "none", reason: "Legal hold." };
  if (!t.retentionDays || t.archivedAt)
    return {
      due: false,
      action: "none",
      reason: t.archivedAt ? "Already archived." : "No retention period set.",
    };
  const last = (t.lastPostAt ?? t.createdAt).getTime();
  const age = (now.getTime() - last) / 86_400_000;
  return age >= t.retentionDays
    ? {
        due: true,
        action: t.retentionAction,
        reason: `Quiet for ${Math.floor(age)} days (limit ${t.retentionDays}).`,
      }
    : { due: false, action: "none", reason: `${Math.ceil(t.retentionDays - age)} days left.` };
}
export const retentionProblems = (days: number | null, action: string) => {
  const p: string[] = [];
  if (days != null && (days < 30 || days > 3650))
    p.push("Retention must be between 30 and 3650 days.");
  if (!(RETENTION_ACTIONS as readonly string[]).includes(action))
    p.push("Action must be archive, anonymise or delete.");
  return p;
};

/* ---------- COL018-020 groups ---------- */
export const GROUP_KINDS = ["group", "study", "project", "team", "brainstorm"] as const;
export const GROUP_ROLES = ["member", "lead", "scribe"] as const;
export function groupProblems(g: { name: string; kind: string; maxMembers: number }): string[] {
  const p: string[] = [];
  if (g.name.trim().length < 2 || g.name.length > 80) p.push("Group names are 2 to 80 characters.");
  if (!(GROUP_KINDS as readonly string[]).includes(g.kind)) p.push("Unknown group type.");
  if (g.maxMembers < 2 || g.maxMembers > 60) p.push("A group holds 2 to 60 members.");
  return p;
}
export function joinDecision(
  g: { status: string; maxMembers: number },
  activeCount: number,
  alreadyIn: boolean,
  inSameKind: boolean,
  oneGroupPerKind: boolean,
): { ok: boolean; reason?: string } {
  if (alreadyIn) return { ok: false, reason: "You are already in this group." };
  if (g.status !== "open")
    return {
      ok: false,
      reason:
        g.status === "archived"
          ? "This group is archived."
          : "This group is closed to new members.",
    };
  if (activeCount >= g.maxMembers) return { ok: false, reason: "The group is full." };
  if (oneGroupPerKind && inSameKind)
    return { ok: false, reason: "You are already in a group of this kind in this course." };
  return { ok: true };
}
export function leaveDecision(
  role: string,
  activeLeads: number,
  activeCount: number,
): { ok: boolean; reason?: string; promote: boolean } {
  if (role === "lead" && activeLeads <= 1 && activeCount > 1) return { ok: true, promote: true };
  return { ok: true, promote: false };
}
/** Splits learners into balanced groups: sizes differ by at most one; the order is shuffled by a seed so it can be repeated. */
export function autoGroups(userIds: string[], size: number, seed: string): string[][] {
  if (size < 2) return [];
  const ids = [...userIds].sort((a, b) =>
    createHash("md5")
      .update(seed + a)
      .digest("hex")
      .localeCompare(
        createHash("md5")
          .update(seed + b)
          .digest("hex"),
      ),
  );
  const n = Math.max(1, Math.round(ids.length / size));
  const out: string[][] = Array.from({ length: n }, () => []);
  ids.forEach((u, i) => out[i % n].push(u));
  return out.filter((g) => g.length);
}
export const groupHealth = (activeCount: number, posts7d: number, contributors7d: number) =>
  activeCount === 0
    ? "empty"
    : posts7d === 0
      ? "quiet"
      : contributors7d / activeCount < 0.5
        ? "uneven"
        : "active";

/* ---------- COL021/026 contributions and group assignments ---------- */
export const CONTRIB_WEIGHTS: Record<string, number> = {
  post: 1,
  reply: 1,
  document_edit: 2,
  task_done: 3,
  idea: 1,
  file: 2,
  review: 2,
  meeting: 1,
};
export function contributionShares(
  rows: { userId: string; kind: string; units: number }[],
  members: string[],
): { userId: string; points: number; share: number }[] {
  const pts = new Map<string, number>(members.map((m) => [m, 0]));
  for (const r of rows)
    if (pts.has(r.userId))
      pts.set(
        r.userId,
        (pts.get(r.userId) ?? 0) + (CONTRIB_WEIGHTS[r.kind] ?? 1) * Math.max(r.units, 0),
      );
  const total = [...pts.values()].reduce((a, b) => a + b, 0);
  return [...pts.entries()]
    .map(([userId, points]) => ({
      userId,
      points,
      share: total
        ? Math.round((points / total) * 1000) / 10
        : Math.round(1000 / Math.max(members.length, 1)) / 10,
    }))
    .sort((a, b) => b.points - a.points);
}
/** Free-rider flags: a member whose share is less than a third of the fair share. */
export const freeRiders = (shares: { userId: string; share: number }[]) => {
  const fair = 100 / Math.max(shares.length, 1);
  return shares.filter((s) => s.share < fair / 3).map((s) => s.userId);
};
export function sharedMark(
  groupMark: number,
  shares: { userId: string; share: number }[],
  mode: "equal" | "weighted",
  floor = 0.5,
) {
  const fair = 100 / Math.max(shares.length, 1);
  return shares.map((s) => ({
    userId: s.userId,
    mark:
      Math.round(
        (mode === "equal"
          ? groupMark
          : Math.min(100, groupMark * Math.min(1.15, Math.max(floor, s.share / fair)))) * 10,
      ) / 10,
  }));
}
export function submissionDecision(
  g: { status: string },
  member: boolean,
  linked: boolean,
  alreadySubmitted: boolean,
  dueAt: Date | null,
  now = new Date(),
): { ok: boolean; reason?: string; late: boolean } {
  const late = !!dueAt && now > dueAt;
  if (!member) return { ok: false, reason: "Only group members can submit for the group.", late };
  if (g.status === "archived") return { ok: false, reason: "The group is archived.", late };
  if (!linked) return { ok: false, reason: "This group is not linked to the assignment.", late };
  if (alreadySubmitted) return { ok: false, reason: "The group has already submitted.", late };
  return { ok: true, late };
}

/* ---------- COL022/023 workspaces and shared documents ---------- */
export const WORK_KINDS = ["task", "note", "link", "document", "milestone"] as const;
export const TASK_FLOW: Record<string, string[]> = {
  todo: ["doing", "blocked", "done"],
  doing: ["todo", "blocked", "done"],
  blocked: ["todo", "doing"],
  done: ["doing"],
};
export const taskMove = (from: string, to: string) => !!TASK_FLOW[from]?.includes(to);
const DOC_HOSTS = [
  "docs.google.com",
  "drive.google.com",
  "onedrive.live.com",
  "1drv.ms",
  "office.com",
  "sharepoint.com",
  "notion.so",
  "miro.com",
  "padlet.com",
  "figma.com",
  "canva.com",
  "github.com",
];
export function sharedDocProblems(url: string): string[] {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return ["Shared documents must use https."];
    const host = u.hostname.toLowerCase();
    if (!DOC_HOSTS.some((h) => host === h || host.endsWith("." + h)))
      return ["This site is not on the approved list for shared documents."];
    return [];
  } catch {
    return ["That is not a valid web address."];
  }
}
export const workspaceProgress = (items: { kind: string; status: string }[]) => {
  const t = items.filter((i) => i.kind === "task");
  const done = t.filter((i) => i.status === "done").length;
  return {
    tasks: t.length,
    done,
    percent: t.length ? Math.round((done / t.length) * 100) : 0,
    blocked: t.filter((i) => i.status === "blocked").length,
  };
};
export function workItemProblems(i: {
  kind: string;
  title: string;
  url?: string | null;
  dueAt?: Date | null;
}): string[] {
  const p: string[] = [];
  if (!(WORK_KINDS as readonly string[]).includes(i.kind)) p.push("Unknown workspace item type.");
  if (i.title.trim().length < 2 || i.title.length > 160) p.push("Titles are 2 to 160 characters.");
  if ((i.kind === "link" || i.kind === "document") && !i.url)
    p.push("Links and documents need a web address.");
  if (i.url && i.kind === "document") p.push(...sharedDocProblems(i.url));
  return p;
}

/* ---------- COL027 exports ---------- */
export const csvSafe = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
};

/* ---------- COL033 team-based learning ---------- */
export const TBL_PHASES = ["individual_readiness", "team_readiness", "application"] as const;
export function tblPhaseProblems(
  phases: { key: string; title: string; weight: number }[],
): string[] {
  const p: string[] = [];
  if (!phases.length) p.push("Add at least one phase.");
  const w = phases.reduce((s, x) => s + x.weight, 0);
  if (phases.length && Math.abs(w - 100) > 0.01)
    p.push(`Phase weights must add up to 100 (now ${w}).`);
  const keys = new Set(phases.map((x) => x.key));
  if (keys.size !== phases.length) p.push("Phase keys must be different.");
  return p;
}
export function tblResult(
  phases: { key: string; weight: number }[],
  scores: { phase: string; userId: string | null; groupId: string; score: number }[],
  userId: string,
  groupId: string,
) {
  const parts = phases.map((ph) => {
    const mine = scores.filter(
      (s) =>
        s.phase === ph.key && (s.userId === userId || (s.userId == null && s.groupId === groupId)),
    );
    const v = mine.length ? mine[mine.length - 1].score : null;
    return { phase: ph.key, weight: ph.weight, score: v };
  });
  const got = parts.filter((p) => p.score != null);
  const wsum = got.reduce((s, p) => s + p.weight, 0);
  const total = wsum
    ? Math.round((got.reduce((s, p) => s + (p.score as number) * p.weight, 0) / wsum) * 10) / 10
    : null;
  return { parts, total, complete: got.length === phases.length };
}
export const teamGain = (individualAvg: number, teamScore: number) => ({
  gain: Math.round((teamScore - individualAvg) * 10) / 10,
  teamBeatIndividuals: teamScore > individualAvg,
});

/* ---------- COL034 brainstorming ---------- */
export function clusterIdeas(
  ideas: { id: string; text: string }[],
  minShared = 2,
): { label: string; ids: string[] }[] {
  const toks = new Map(
    ideas.map((i) => [i.id, new Set(tokens(i.text).filter((t) => !STOP.has(t) && t.length > 3))]),
  );
  const used = new Set<string>();
  const out: { label: string; ids: string[] }[] = [];
  for (const a of ideas) {
    if (used.has(a.id)) continue;
    const grp = [a.id];
    const shared = new Map<string, number>();
    for (const b of ideas) {
      if (b.id === a.id || used.has(b.id)) continue;
      const common = [...toks.get(a.id)!].filter((t) => toks.get(b.id)!.has(t));
      if (common.length >= minShared) {
        grp.push(b.id);
        for (const c of common) shared.set(c, (shared.get(c) ?? 0) + 1);
      }
    }
    if (grp.length > 1) {
      grp.forEach((g) => used.add(g));
      out.push({
        label:
          [...shared.entries()]
            .sort((x, y) => y[1] - x[1])
            .slice(0, 2)
            .map(([w]) => w)
            .join(" / ") || "related",
        ids: grp,
      });
    }
  }
  const rest = ideas.filter((i) => !used.has(i.id)).map((i) => i.id);
  if (rest.length) out.push({ label: "other ideas", ids: rest });
  return out;
}
export const rankIdeas = <T extends { votes: number; createdAt: Date }>(a: T[]) =>
  [...a].sort((x, y) => y.votes - x.votes || x.createdAt.getTime() - y.createdAt.getTime());
export const ideaProblems = (t: string) =>
  t.trim().length < 3
    ? ["An idea needs at least 3 characters."]
    : t.length > 500
      ? ["Keep ideas under 500 characters."]
      : [];

/* ---------- COL035 archival ---------- */
export function archiveDecision(
  g: { status: string; kind: string },
  role: string,
  openTasks: number,
  force: boolean,
): { ok: boolean; reason?: string; warnings: string[] } {
  const warnings: string[] = [];
  if (g.status === "archived") return { ok: false, reason: "Already archived.", warnings };
  if (openTasks > 0) {
    if (!force)
      return {
        ok: false,
        reason: `${openTasks} tasks are still open. Close them or archive with force.`,
        warnings,
      };
    warnings.push(`${openTasks} open tasks were left open.`);
  }
  return { ok: true, warnings };
}
export const archiveManifest = (
  g: { name: string; kind: string; createdAt: Date },
  counts: { members: number; posts: number; items: number; ideas: number; contributions: number },
  at = new Date(),
) => ({
  name: g.name,
  kind: g.kind,
  createdAt: g.createdAt.toISOString(),
  archivedAt: at.toISOString(),
  counts,
  readOnly: true,
});
