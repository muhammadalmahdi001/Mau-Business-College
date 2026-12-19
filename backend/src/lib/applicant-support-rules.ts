// B2 APP-012 — applicant support requests. Pure.
export const SUPPORT_CATEGORIES = [
  { id: "documents", label: "Uploading documents" },
  { id: "status", label: "Where is my application?" },
  { id: "offer", label: "My offer of admission" },
  { id: "fees", label: "Fees and payment" },
  { id: "account", label: "My account or password" },
  { id: "other", label: "Something else" },
];
export const FIRST_RESPONSE_HOURS = 48;

export function slaState(input: {
  createdAt: Date;
  firstResponseAt: Date | null;
  status: string;
  now: Date;
}): { state: "met" | "ok" | "due_soon" | "breached"; hoursLeft: number } {
  const due = input.createdAt.getTime() + FIRST_RESPONSE_HOURS * 3_600_000;
  const hoursLeft = Math.floor((due - input.now.getTime()) / 3_600_000);
  if (input.firstResponseAt)
    return { state: input.firstResponseAt.getTime() <= due ? "met" : "breached", hoursLeft };
  if (hoursLeft < 0) return { state: "breached", hoursLeft };
  return { state: hoursLeft <= 8 ? "due_soon" : "ok", hoursLeft };
}

export function newRequestProblem(category: string, subject: string, body: string): string | null {
  if (!SUPPORT_CATEGORIES.some((c) => c.id === category))
    return "Choose what your question is about.";
  if (subject.trim().length < 4) return "Give your question a short title.";
  if (body.trim().length < 10) return "Describe the problem in at least 10 characters.";
  return null;
}

export function replyProblem(status: string, body: string): string | null {
  if (status === "closed") return "This request is closed. Start a new one.";
  if (body.trim().length < 2) return "Type your message.";
  return null;
}

/** Status after a message: staff reply -> answered; applicant reply -> open again. */
export const statusAfterMessage = (fromStaff: boolean, firstResponse: boolean) =>
  fromStaff ? (firstResponse ? "in_progress" : "answered") : "open";
