// A37 SUP — pure rules: ticket routing, conversation timeline, attachments and retention, feedback, FAQ, guided troubleshooting, chatbot answering and escalation,
// duplicate detection, ticket privacy, appointment requests, analytics. No database or express imports.
const DAY = 86_400_000,
  HOUR = 3_600_000;

/* ---- SUP005 routing ---- */
export type RouteRule = {
  id: string;
  category: string;
  keywords: string[];
  teamRole: string;
  assigneeUserId: string | null;
  priorityBoost: boolean;
  order: number;
  active: boolean;
};
export type Team = { userId: string; role: string; openLoad: number };
export const MAX_LOAD = 25;
export function routeTicket(
  rules: RouteRule[],
  t: { category: string; text: string },
  team: Team[],
): { assigneeId: string | null; ruleId: string | null; boost: boolean; reason: string } {
  const text = t.text.toLowerCase();
  for (const r of [...rules].filter((x) => x.active).sort((a, b) => a.order - b.order)) {
    if (r.category !== "*" && r.category !== t.category) continue;
    if (r.keywords.length && !r.keywords.some((k) => text.includes(k.toLowerCase()))) continue;
    if (r.assigneeUserId) {
      const m = team.find((x) => x.userId === r.assigneeUserId);
      if (m && m.openLoad < MAX_LOAD)
        return {
          assigneeId: m.userId,
          ruleId: r.id,
          boost: r.priorityBoost,
          reason: "named assignee",
        };
    }
    const pool = team
      .filter((x) => x.role === r.teamRole && x.openLoad < MAX_LOAD)
      .sort((a, b) => a.openLoad - b.openLoad || a.userId.localeCompare(b.userId));
    if (pool.length)
      return {
        assigneeId: pool[0].userId,
        ruleId: r.id,
        boost: r.priorityBoost,
        reason: `least loaded ${r.teamRole}`,
      };
  }
  return {
    assigneeId: null,
    ruleId: null,
    boost: false,
    reason: "no rule matched or every candidate is at capacity",
  };
}
export const routeRuleProblem = (r: {
  category: string;
  keywords: string[];
  teamRole: string;
  assigneeUserId?: string | null;
}) =>
  !["*", "learning_support", "technical", "academic_appeal", "other"].includes(r.category)
    ? "Category must be * or one of learning_support, technical, academic_appeal, other."
    : ![
          "COUNSELLOR",
          "REGISTRAR",
          "ICT_ADMIN",
          "TRAINER",
          "EXAMINATION_OFFICER",
          "FINANCE_OFFICER",
          "PROGRAMME_COORDINATOR",
        ].includes(r.teamRole)
      ? "Pick a support team role."
      : r.keywords.length > 12 || r.keywords.some((k) => k.trim().length < 3)
        ? "Up to 12 keywords of at least 3 letters."
        : null;

/* ---- SUP008 conversation history ---- */
export type TItem = {
  kind: "message" | "event" | "attachment" | "referral";
  at: Date;
  by: string;
  role?: string;
  text: string;
  internal?: boolean;
  id: string;
};
export function buildTimeline(parts: TItem[], viewer: "staff" | "raiser"): TItem[] {
  return parts
    .filter(
      (p) =>
        viewer === "staff" ||
        (!p.internal &&
          !(p.kind === "event" && /assigned|priority|internal/.test(p.text)) &&
          p.kind !== "referral"),
    )
    .sort((a, b) => a.at.getTime() - b.at.getTime() || a.id.localeCompare(b.id));
}
export const searchTimeline = (items: TItem[], q: string) => {
  const n = q.trim().toLowerCase();
  return n.length < 2 ? items : items.filter((i) => i.text.toLowerCase().includes(n));
};
export function pageTimeline(items: TItem[], after: string | null, size = 50) {
  const start = after ? items.findIndex((i) => i.id === after) + 1 : 0;
  const slice = items.slice(Math.max(0, start), Math.max(0, start) + size);
  return {
    items: slice,
    next: start + size < items.length ? (slice[slice.length - 1]?.id ?? null) : null,
    total: items.length,
  };
}
export function transcriptText(
  t: { id: string; subject: string; status: string; createdAt: Date },
  items: TItem[],
) {
  return [
    `Ticket ${t.id} — ${t.subject}`,
    `Status: ${t.status} · opened ${t.createdAt.toISOString().slice(0, 16).replace("T", " ")}`,
    "",
    ...items.map(
      (i) =>
        `[${i.at.toISOString().slice(0, 16).replace("T", " ")}] ${i.kind === "message" ? (i.role ?? "") : i.kind}: ${i.text}`,
    ),
  ].join("\n");
}

/* ---- SUP009 attachments / SUP034 retention ---- */
export const ATTACH_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "text/plain",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "image/webp",
];
export const BLOCKED_EXT = /\.(exe|bat|cmd|com|msi|js|jar|vbs|ps1|sh|scr|dll|apk|html?|svg)(\.|$)/i;
export const MAX_FILE = 10 * 1024 * 1024,
  MAX_TICKET_FILES = 10,
  MAX_TICKET_BYTES = 25 * 1024 * 1024;
export function attachmentProblem(
  f: { name: string; mimeType: string; sizeBytes: number },
  t: { count: number; bytes: number },
): string | null {
  if (BLOCKED_EXT.test(f.name)) return "This type of file cannot be attached for safety reasons.";
  if (!ATTACH_TYPES.includes(f.mimeType))
    return "Attach a PDF, image (PNG, JPEG, WebP), plain text, Word or Excel file.";
  if (f.sizeBytes <= 0) return "The file is empty.";
  if (f.sizeBytes > MAX_FILE) return "Each file can be at most 10 MB.";
  if (t.count >= MAX_TICKET_FILES) return `A ticket can have at most ${MAX_TICKET_FILES} files.`;
  if (t.bytes + f.sizeBytes > MAX_TICKET_BYTES) return "A ticket can hold at most 25 MB in total.";
  return null;
}
export const RETAIN_DAYS = { normal: 365, confidential: 180, minimum: 30, maximum: 365 * 7 };
export const retentionPolicyProblem = (normal: number, confidential: number) =>
  [normal, confidential].some(
    (d) => !Number.isInteger(d) || d < RETAIN_DAYS.minimum || d > RETAIN_DAYS.maximum,
  )
    ? `Retention must be ${RETAIN_DAYS.minimum} days to 7 years.`
    : confidential > normal
      ? "Confidential tickets must not be kept longer than ordinary ones."
      : null;
export const attachmentExpiry = (
  closedAt: Date,
  confidential: boolean,
  p: { normal: number; confidential: number },
) => new Date(closedAt.getTime() + (confidential ? p.confidential : p.normal) * DAY);
export const attachmentDue = (
  a: { retainUntil: Date | null; deletedAt: Date | null },
  ticketOpen: boolean,
  held: boolean,
  now: Date,
) => !a.deletedAt && !ticketOpen && !held && !!a.retainUntil && a.retainUntil <= now;

/* ---- SUP016 feedback ---- */
export const FEEDBACK_CHANNELS = [
  "ticket",
  "chatbot",
  "knowledge_base",
  "appointment",
  "troubleshooting",
] as const;
export const feedbackProblem = (f: { channel: string; score: number; comment: string }) =>
  !(FEEDBACK_CHANNELS as readonly string[]).includes(f.channel)
    ? "Unknown feedback channel."
    : !Number.isInteger(f.score) || f.score < 1 || f.score > 5
      ? "Score must be 1 to 5."
      : f.comment.length > 1000
        ? "Keep the comment under 1000 characters."
        : f.score <= 2 && f.comment.trim().length < 5
          ? "Tell us briefly what went wrong so we can fix it."
          : null;
export const needsFollowUp = (score: number) => score <= 2;
export function feedbackSummary(rows: { channel: string; score: number }[]) {
  const by: Record<string, { n: number; sum: number; low: number }> = {};
  for (const r of rows) {
    const b = (by[r.channel] ??= { n: 0, sum: 0, low: 0 });
    b.n++;
    b.sum += r.score;
    if (r.score <= 2) b.low++;
  }
  return Object.entries(by).map(([channel, b]) => ({
    channel,
    responses: b.n,
    average: +(b.sum / b.n).toFixed(2),
    lowPct: Math.round((b.low / b.n) * 100),
  }));
}

/* ---- SUP023 FAQ ---- */
const STOP = new Set([
  "the",
  "a",
  "an",
  "is",
  "are",
  "to",
  "of",
  "and",
  "or",
  "in",
  "on",
  "for",
  "my",
  "me",
  "i",
  "how",
  "do",
  "can",
  "what",
  "when",
  "where",
  "why",
  "it",
  "this",
  "that",
  "with",
  "be",
  "not",
  "am",
  "have",
  "has",
  "was",
  "will",
  "you",
  "your",
]);
export const tokenize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP.has(w));
export const stem = (w: string) =>
  w.length > 4 && /ies$/.test(w)
    ? `${w.slice(0, -3)}y`
    : /(ss|us|is)$/.test(w)
      ? w
      : w.length > 3 && w.endsWith("s")
        ? w.slice(0, -1)
        : w.length > 5 && w.endsWith("ing")
          ? w.slice(0, -3)
          : w.length > 4 && w.endsWith("ed")
            ? w.slice(0, -2)
            : w;
export const terms = (s: string) => tokenize(s).map(stem);
export const faqProblem = (f: { question: string; answer: string; category: string }) =>
  f.question.trim().length < 8 ||
  (!f.question.includes("?") && f.question.trim().split(" ").length < 3)
    ? "Write the question as learners would ask it."
    : f.answer.trim().length < 20
      ? "The answer needs at least a sentence or two."
      : !["general", "technical", "academic", "finance", "exams", "library", "enrolment"].includes(
            f.category,
          )
        ? "Choose a category."
        : null;
export function rankFaq<
  T extends {
    question: string;
    answer: string;
    helpful: number;
    notHelpful: number;
    pinned?: boolean;
  },
>(faqs: T[], query: string): (T & { score: number })[] {
  const q = new Set(terms(query));
  if (!q.size)
    return faqs
      .map((f) => ({ ...f, score: f.pinned ? 1 : 0 }))
      .sort((a, b) => b.score - a.score || b.helpful - b.notHelpful - (a.helpful - a.notHelpful));
  return faqs
    .map((f) => {
      const qs = new Set(terms(f.question)),
        as = new Set(terms(f.answer));
      let s = 0;
      for (const t of q) {
        if (qs.has(t)) s += 3;
        else if (as.has(t)) s += 1;
      }
      return { ...f, score: s + (f.helpful - f.notHelpful) * 0.05 };
    })
    .filter((f) => f.score >= 1)
    .sort((a, b) => b.score - a.score);
}
export function faqCandidates(subjects: string[], existing: string[], minCount = 3) {
  const clusters: { sample: string; n: number }[] = [];
  for (const s of subjects) {
    if (!terms(s).length) continue;
    const c = clusters.find((x) => similarity(x.sample, s) >= 0.4);
    if (c) c.n++;
    else clusters.push({ sample: s, n: 1 });
  }
  const have = existing.map((q) => new Set(terms(q)));
  return clusters
    .filter(
      (c) =>
        c.n >= minCount &&
        !have.some((h) => {
          const t = [...new Set(terms(c.sample))];
          return t.length > 0 && t.filter((w) => h.has(w)).length / t.length >= 0.6;
        }),
    )
    .sort((a, b) => b.n - a.n)
    .slice(0, 15)
    .map((c) => ({ sample: c.sample, count: c.n }));
}

/* ---- SUP024 guided troubleshooting ---- */
export type TNode = {
  id: string;
  type: "question" | "answer" | "escalate";
  text: string;
  options?: { label: string; next: string }[];
};
export function flowProblem(nodes: TNode[], startId: string): string | null {
  if (!nodes.length || nodes.length > 60) return "A flow needs 1 to 60 steps.";
  const by = new Map(nodes.map((n) => [n.id, n]));
  if (by.size !== nodes.length) return "Step ids must be unique.";
  if (!by.has(startId)) return "The start step does not exist.";
  for (const n of nodes) {
    if (n.text.trim().length < 5) return `Step ${n.id} needs text.`;
    if (n.type === "question") {
      if (!n.options || n.options.length < 2 || n.options.length > 6)
        return `Question ${n.id} needs 2 to 6 choices.`;
      for (const o of n.options)
        if (!by.has(o.next)) return `Choice "${o.label}" in ${n.id} points at a missing step.`;
    } else if (n.options?.length) return `${n.type} step ${n.id} cannot have choices.`;
  }
  const seen = new Set<string>(),
    stack = new Set<string>();
  let cycle = false;
  const dfs = (id: string) => {
    if (stack.has(id)) {
      cycle = true;
      return;
    }
    if (seen.has(id)) return;
    seen.add(id);
    stack.add(id);
    for (const o of by.get(id)!.options ?? []) dfs(o.next);
    stack.delete(id);
  };
  dfs(startId);
  if (cycle) return "The flow loops back on itself.";
  const orphan = nodes.find((n) => !seen.has(n.id));
  return orphan ? `Step ${orphan.id} can never be reached.` : null;
}
export function nextStep(nodes: TNode[], currentId: string, choice: number): TNode | null {
  const n = nodes.find((x) => x.id === currentId);
  if (!n || n.type !== "question") return null;
  const o = n.options?.[choice];
  return o ? (nodes.find((x) => x.id === o.next) ?? null) : null;
}
export const pathToTicketText = (nodes: TNode[], path: { id: string; choice?: number }[]) =>
  path
    .map((p) => {
      const n = nodes.find((x) => x.id === p.id);
      return n
        ? `${n.text}${n.type === "question" && p.choice !== undefined ? ` → ${n.options?.[p.choice]?.label ?? "?"}` : ""}`
        : "";
    })
    .filter(Boolean)
    .join("\n");

/* ---- SUP025 chatbot / SUP026 escalation ---- */
export type Doc = { id: string; title: string; body: string; kind: "faq" | "article" };
export const BOT_THRESHOLD = 0.34;
export function botAnswer(question: string, docs: Doc[]): { doc: Doc | null; confidence: number } {
  const q = terms(question);
  if (!q.length) return { doc: null, confidence: 0 };
  const qs = new Set(q);
  let best: Doc | null = null,
    bestScore = 0;
  for (const d of docs) {
    const t = new Set(terms(d.title)),
      b = new Set(terms(d.body));
    let s = 0;
    for (const w of qs) {
      if (t.has(w)) s += 2;
      else if (b.has(w)) s += 1;
    }
    const c = s / (qs.size * 2);
    if (c > bestScore) {
      bestScore = c;
      best = d;
    }
  }
  return { doc: bestScore >= BOT_THRESHOLD ? best : null, confidence: +bestScore.toFixed(2) };
}
export const wantsHuman = (t: string) =>
  /\b(human|agent|person|someone|staff|real person|speak to|talk to|call me|counsellor)\b/i.test(t);
export const CRISIS =
  /\b(suicide|kill myself|end my life|self.?harm|hurt myself|abuse|abused|harass|assault|rape|unsafe|threat)\b/i;
export function escalationDecision(s: {
  confidence: number;
  consecutiveMisses: number;
  text: string;
}): {
  escalate: boolean;
  reason: string;
  priority: "normal" | "high" | "urgent";
  category: string;
} {
  if (CRISIS.test(s.text))
    return {
      escalate: true,
      reason: "sensitive topic",
      priority: "urgent",
      category: "learning_support",
    };
  if (wantsHuman(s.text))
    return { escalate: true, reason: "asked for a person", priority: "normal", category: "other" };
  if (s.consecutiveMisses >= 2)
    return {
      escalate: true,
      reason: "the assistant could not find an answer twice",
      priority: "normal",
      category: "other",
    };
  return { escalate: false, reason: "", priority: "normal", category: "other" };
}
export const chatTranscript = (msgs: { role: string; body: string; at: Date }[]) =>
  msgs
    .map(
      (m) =>
        `${m.role === "user" ? "Learner" : m.role === "bot" ? "Assistant" : "Staff"}: ${m.body}`,
    )
    .join("\n");
export const chatMessageProblem = (t: string) =>
  t.trim().length < 2
    ? "Type your question."
    : t.length > 600
      ? "Keep each message under 600 characters."
      : null;

/* ---- SUP028 duplicate tickets ---- */
const grams = (s: string) => {
  const t = terms(s).join(" ");
  const g = new Set<string>();
  for (let i = 0; i < t.length - 2; i++) g.add(t.slice(i, i + 3));
  return g;
};
export function similarity(a: string, b: string): number {
  const x = grams(a),
    y = grams(b);
  if (!x.size || !y.size) return 0;
  let n = 0;
  for (const g of x) if (y.has(g)) n++;
  return n / (x.size + y.size - n);
}
export type Cand = {
  id: string;
  subject: string;
  body: string;
  raisedById: string;
  category: string;
  courseId: string | null;
  createdAt: Date;
  status: string;
};
export function duplicateCandidates(
  t: {
    subject: string;
    body: string;
    raisedById: string;
    category: string;
    courseId: string | null;
  },
  existing: Cand[],
  now: Date,
  windowDays = 14,
) {
  return existing
    .filter((e) => now.getTime() - e.createdAt.getTime() < windowDays * DAY)
    .map((e) => {
      const s = Math.max(
        similarity(t.subject, e.subject),
        similarity(`${t.subject} ${t.body}`, `${e.subject} ${e.body}`),
      );
      const same = e.raisedById === t.raisedById;
      const thr = same ? 0.5 : e.category === t.category && e.courseId === t.courseId ? 0.7 : 1.1;
      return {
        id: e.id,
        subject: e.subject,
        score: +s.toFixed(2),
        sameRaiser: same,
        status: e.status,
        ok: s >= thr,
      };
    })
    .filter((c) => c.ok)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
}
export const mergeProblem = (
  a: { id: string; status: string },
  b: { id: string; status: string },
) =>
  a.id === b.id
    ? "A ticket cannot be merged into itself."
    : a.status === "resolved" && b.status === "resolved"
      ? "Both tickets are already resolved."
      : null;

/* ---- SUP029 privacy ---- */
export const PRIVACY_ROLES = ["COUNSELLOR", "PRINCIPAL", "SUPER_ADMIN"];
export function canViewTicket(
  v: { role: string; userId: string },
  t: {
    raisedById: string;
    assignedToId: string | null;
    confidential: boolean;
    allowedUserIds: string[];
  },
): boolean {
  if (!t.confidential) return true;
  return (
    v.userId === t.raisedById ||
    v.userId === t.assignedToId ||
    t.allowedUserIds.includes(v.userId) ||
    PRIVACY_ROLES.includes(v.role)
  );
}
export const privacyProblem = (p: {
  confidential: boolean;
  allowedUserIds: string[];
  reason: string;
}) =>
  p.confidential && p.reason.trim().length < 5
    ? "Say why this ticket is confidential."
    : p.allowedUserIds.length > 10
      ? "Share a confidential ticket with at most 10 people."
      : null;
export const redactSubject = (s: string) => `${s.slice(0, 3)}… (confidential)`;
export const PRIVATE_CATEGORIES = ["learning_support"],
  PRIVATE_WORDS =
    /\b(abuse|harass|assault|pregnan|hiv\b|mental|depress|suicid|medical|disab|rape|violence)/i;
export const suggestConfidential = (category: string, text: string) =>
  PRIVATE_WORDS.test(text) ||
  (PRIVATE_CATEGORIES.includes(category) && /\b(personal|family|health|private)\b/i.test(text));

/* ---- SUP031 appointment requests ---- */
export const APPT_TOPICS: Record<string, string> = {
  academic_advice: "PROGRAMME_COORDINATOR",
  counselling: "COUNSELLOR",
  fees: "FINANCE_OFFICER",
  records: "REGISTRAR",
  exams: "EXAMINATION_OFFICER",
  technical: "ICT_ADMIN",
  career: "CAREER_OFFICER",
};
export function appointmentProblem(
  a: { topic: string; reason: string; options: Date[] },
  now: Date,
): string | null {
  if (!APPT_TOPICS[a.topic]) return `Topic must be one of ${Object.keys(APPT_TOPICS).join(", ")}.`;
  if (a.reason.trim().length < 10)
    return "Tell us briefly what you want to discuss (10+ characters).";
  if (!a.options.length || a.options.length > 3) return "Give one to three times that suit you.";
  for (const o of a.options) {
    if (o.getTime() < now.getTime() + 2 * HOUR) return "Choose a time at least two hours from now.";
    if (o.getTime() > now.getTime() + 30 * DAY) return "Choose a time within the next 30 days.";
    const h = (o.getUTCHours() + 3) % 24,
      d = new Date(o.getTime() + 3 * HOUR).getUTCDay();
    if (h < 8 || h >= 17 || d === 0 || d === 6)
      return "Appointments are on weekdays between 08:00 and 17:00.";
  }
  return null;
}
export const APPT_STATUS_MOVES: Record<string, string[]> = {
  requested: ["offered", "confirmed", "declined", "cancelled"],
  offered: ["confirmed", "declined", "cancelled"],
  confirmed: ["completed", "cancelled", "no_show"],
  declined: [],
  cancelled: [],
  completed: [],
  no_show: [],
};
export const apptMoveProblem = (from: string, to: string) =>
  APPT_STATUS_MOVES[from]?.includes(to)
    ? null
    : `An appointment that is ${from} cannot become ${to}.`;
export const offerProblem = (start: Date, end: Date, now: Date) =>
  start <= now
    ? "The offered time must be in the future."
    : end <= start
      ? "The end must be after the start."
      : end.getTime() - start.getTime() > 3 * HOUR
        ? "An appointment can last at most 3 hours."
        : null;
export const openRequestsProblem = (n: number) =>
  n >= 3
    ? "You already have three appointment requests waiting. Wait for a reply or cancel one."
    : null;

/* ---- SUP035 analytics ---- */
export const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b),
    m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
export type AT = {
  createdAt: Date;
  firstResponseAt: Date | null;
  resolvedAt: Date | null;
  status: string;
  priority: string;
  category: string;
  handledByAi: boolean;
};
export function supportMetrics(ts: AT[], slaHours: Record<string, number>, now: Date) {
  const hrs = (a: Date, b: Date) => (b.getTime() - a.getTime()) / HOUR;
  const fr = ts.filter((t) => t.firstResponseAt).map((t) => hrs(t.createdAt, t.firstResponseAt!)),
    rs = ts.filter((t) => t.resolvedAt).map((t) => hrs(t.createdAt, t.resolvedAt!));
  const breached = ts.filter((t) => {
    const lim = slaHours[t.priority] ?? 48;
    return (t.firstResponseAt ? hrs(t.createdAt, t.firstResponseAt) : hrs(t.createdAt, now)) > lim;
  }).length;
  const open = ts.filter((t) => t.status !== "resolved");
  const age = { under1d: 0, d1to3: 0, d3to7: 0, over7d: 0 };
  for (const t of open) {
    const d = (now.getTime() - t.createdAt.getTime()) / DAY;
    if (d < 1) age.under1d++;
    else if (d < 3) age.d1to3++;
    else if (d < 7) age.d3to7++;
    else age.over7d++;
  }
  const byCat: Record<string, number> = {};
  for (const t of ts) byCat[t.category] = (byCat[t.category] ?? 0) + 1;
  const byDay: Record<string, number> = {};
  for (const t of ts) {
    const k = t.createdAt.toISOString().slice(0, 10);
    byDay[k] = (byDay[k] ?? 0) + 1;
  }
  return {
    total: ts.length,
    open: open.length,
    medianFirstResponseHours: fr.length ? +median(fr)!.toFixed(1) : null,
    medianResolutionHours: rs.length ? +median(rs)!.toFixed(1) : null,
    slaBreachPct: ts.length ? Math.round((breached / ts.length) * 100) : 0,
    aging: age,
    byCategory: byCat,
    byDay,
    aiHandled: ts.filter((t) => t.handledByAi).length,
  };
}
export const deflectionRate = (
  chat: { escalated: number; total: number },
  runs: { resolved: number; total: number },
) => {
  const total = chat.total + runs.total;
  return total ? Math.round(((chat.total - chat.escalated + runs.resolved) / total) * 100) : 0;
};
