// A10 (STU027) — learning-support requests. The student screen could raise a ticket but never saw it again: no list, no
// status, no way to rate the answer, and no way to say it was a learning-support request about one course. There is no
// category column (and no migration this batch), so the category is carried as a "[Label]" prefix on the subject and
// read back here — one place, so it cannot drift between the route and the screen.
export const SUPPORT_CATEGORIES = {
  learning_support: "Learning support",
  technical: "Technical problem",
  academic_appeal: "Academic appeal",
  other: "Other",
} as const;
export type SupportCategory = keyof typeof SUPPORT_CATEGORIES;
export const isSupportCategory = (v: unknown): v is SupportCategory =>
  typeof v === "string" && v in SUPPORT_CATEGORIES;

const STATUS_LABEL: Record<string, string> = {
  open: "Received",
  in_progress: "Being looked at",
  escalated: "Escalated",
  resolved: "Resolved",
};

/** What gets stored. The subject keeps within the 200-character limit even with the prefix. */
export function composeTicket(i: {
  category?: SupportCategory;
  subject: string;
  body: string;
  courseTitle?: string | null;
}) {
  const category = i.category ?? "other";
  const prefix = `[${SUPPORT_CATEGORIES[category]}] `;
  const subject = (prefix + i.subject.trim()).slice(0, 200);
  const body = (i.courseTitle ? `Course: ${i.courseTitle}\n\n` : "") + i.body.trim();
  return { subject, body: body.slice(0, 5000), category };
}

export function splitSubject(stored: string): { category: SupportCategory; subject: string } {
  for (const [key, label] of Object.entries(SUPPORT_CATEGORIES)) {
    const prefix = `[${label}] `;
    if (stored.startsWith(prefix))
      return { category: key as SupportCategory, subject: stored.slice(prefix.length) };
  }
  return { category: "other", subject: stored };
}

/** Students may flag low/normal/high; "urgent" is a staff decision, so it is stored as high. */
export const studentPriority = (p?: string): "low" | "normal" | "high" =>
  p === "urgent" || p === "high" ? "high" : p === "low" ? "low" : "normal";

type TicketRow = {
  id: string;
  subject: string;
  status: string;
  priority: string;
  createdAt: Date;
  resolvedAt: Date | null;
  rating: number | null;
};

/** The student's view of one ticket: no assignee, no AI-handling flag, no other person's id. */
export function studentTicketView(t: TicketRow) {
  const { category, subject } = splitSubject(t.subject);
  return {
    id: t.id,
    category,
    categoryLabel: SUPPORT_CATEGORIES[category],
    subject,
    status: t.status,
    statusLabel: STATUS_LABEL[t.status] ?? "Received",
    priority: t.priority,
    createdAt: t.createdAt,
    resolvedAt: t.resolvedAt,
    rating: t.rating,
    canRate: t.status === "resolved" && t.rating === null,
  };
}

/** Raising tickets without limit lets one account bury the helpdesk. */
export const MAX_OPEN_TICKETS = 10;
export const tooManyOpen = (openCount: number) => openCount >= MAX_OPEN_TICKETS;
