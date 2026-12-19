// B2 ADS-006 / APP-005 — missing-information requests. Pure.
export type ItemLite = { status: string; kind: string };
export const ITEM_KINDS = ["document", "field", "clarification"] as const;

export function requestStatusFromItems(items: ItemLite[]): "open" | "answered" {
  const waiting = items.some((i) => i.status === "open" || i.status === "rejected");
  return waiting ? "open" : "answered";
}

export function canClose(items: ItemLite[]): string | null {
  if (items.some((i) => i.status === "open")) return "Some items have not been answered yet.";
  if (items.some((i) => i.status === "answered"))
    return "Review every answer first: accept it or ask again.";
  return null;
}

export function validateNewRequest(
  items: { kind: string; label: string }[],
  dueAt: Date | null,
  now: Date,
): string | null {
  if (items.length === 0) return "List at least one thing you need from the applicant.";
  if (items.length > 12) return "Ask for at most 12 things in one request.";
  for (const it of items) {
    if (!(ITEM_KINDS as readonly string[]).includes(it.kind))
      return "Each item must be a document, a detail or a clarification.";
    if (it.label.trim().length < 3) return "Each item needs a clear label.";
  }
  if (dueAt && dueAt.getTime() <= now.getTime()) return "The due date must be in the future.";
  return null;
}

export function answerProblem(
  item: { kind: string; status: string },
  answer: { response?: string | null; documentId?: string | null },
): string | null {
  if (item.status === "accepted") return "This item was already accepted.";
  if (item.kind === "document" && !answer.documentId) return "Upload the document for this item.";
  if (item.kind !== "document" && (answer.response ?? "").trim().length < 2)
    return "Type your answer.";
  return null;
}

/** A reminder is due when the request is open, due within 2 days (or overdue) and was not reminded in the last 24 hours. */
export function reminderDue(input: {
  status: string;
  dueAt: Date | null;
  lastReminderAt: Date | null;
  now: Date;
}): boolean {
  if (input.status !== "open" || !input.dueAt) return false;
  const msLeft = input.dueAt.getTime() - input.now.getTime();
  if (msLeft > 2 * 86_400_000) return false;
  if (input.lastReminderAt && input.now.getTime() - input.lastReminderAt.getTime() < 86_400_000)
    return false;
  return true;
}

export const isOverdueRequest = (status: string, dueAt: Date | null, now: Date) =>
  status === "open" && !!dueAt && dueAt.getTime() < now.getTime();
