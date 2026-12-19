// B6 messaging rules: ALU-006 alumni communications, EMP-009 employer communication. Pure (no database).
export const DAY = 86_400_000;
export const AUDIENCES = [
  { id: "alumni", label: "Alumni" },
  { id: "employers", label: "Employers" },
] as const;
export const PURPOSES = [
  { id: "newsletter", label: "Newsletter", needsApproval: false },
  { id: "event", label: "Event or reunion", needsApproval: false },
  { id: "opportunity", label: "Job or opportunity", needsApproval: false },
  { id: "survey", label: "Survey invitation", needsApproval: false },
  { id: "fundraising", label: "Fundraising or giving", needsApproval: true },
  { id: "service_notice", label: "Service notice (ignores opt-outs)", needsApproval: true },
] as const;
/** A broadcast to this many people or more needs a second person's approval whatever its purpose. */
export const APPROVAL_FROM = 50;
export type Segment = { graduationYears?: number[]; programmeIds?: string[]; sectors?: string[] };

const PHONE = /(?:\+?254|0)[\s-]?[17](?:[\s-]?\d){8}/;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
export function personalDataIn(text: string): string[] {
  const out: string[] = [];
  if (PHONE.test(text)) out.push("a phone number");
  if (EMAIL.test(text)) out.push("an email address");
  return out;
}
export function broadcastProblem(b: {
  audience: string;
  purpose: string;
  subject: string;
  body: string;
  segment: Segment;
}): string | null {
  if (!AUDIENCES.some((a) => a.id === b.audience)) return "Choose who the message is for.";
  if (!PURPOSES.some((p) => p.id === b.purpose)) return "Choose what the message is about.";
  if (b.audience === "employers" && ["fundraising", "survey"].includes(b.purpose))
    return "Employers are not sent fundraising appeals or alumni surveys.";
  if (b.subject.trim().length < 8 || b.subject.trim().length > 120)
    return "The subject must be 8 to 120 characters.";
  if (b.body.trim().length < 40) return "Write the message in at least 40 characters.";
  if (b.body.length > 5000) return "Keep the message under 5000 characters.";
  const pd = personalDataIn(`${b.subject}\n${b.body}`);
  if (pd.length)
    return `A broadcast must not contain ${pd.join(" or ")}: it is sent to many people. Point them to the portal instead.`;
  const years = b.segment.graduationYears ?? [];
  if (years.some((y) => !Number.isInteger(y) || y < 1990 || y > new Date().getUTCFullYear()))
    return "A graduation year is outside the possible range.";
  if (b.audience === "employers" && (years.length || (b.segment.programmeIds ?? []).length))
    return "Employers are chosen by sector, not graduation year or programme.";
  if (b.audience === "alumni" && (b.segment.sectors ?? []).length)
    return "Alumni are chosen by graduation year and programme, not sector.";
  return null;
}
export const needsApproval = (purpose: string, recipients: number) =>
  !!PURPOSES.find((p) => p.id === purpose)?.needsApproval || recipients >= APPROVAL_FROM;
const FLOW: Record<string, string[]> = {
  draft: ["pending_approval", "approved", "cancelled"],
  pending_approval: ["approved", "draft", "cancelled"],
  approved: ["sent", "cancelled"],
  sent: [],
  cancelled: [],
};
export const canMove = (from: string, to: string) => (FLOW[from] ?? []).includes(to);
export function approvalProblem(
  role: string,
  purpose: string,
  creatorId: string,
  actorId: string,
): string | null {
  if (creatorId === actorId && role !== "SUPER_ADMIN")
    return "You wrote this message; someone else must approve it.";
  if (
    purpose === "service_notice" &&
    !["PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR", "SUPER_ADMIN"].includes(role)
  )
    return "Only the Principal, Deputy Principal or Registrar can approve a service notice.";
  return null;
}
export const broadcastCode = (n: number, now: Date) =>
  `BC-${now.getUTCFullYear()}-${String(n).padStart(3, "0")}`;
export const threadCode = (n: number, now: Date) =>
  `EMP-${now.getUTCFullYear()}-${String(n).padStart(3, "0")}`;
export function threadProblem(t: { subject: string; body: string }): string | null {
  if (t.subject.trim().length < 8)
    return "Give the conversation a subject of at least 8 characters.";
  if (t.body.trim().length < 20) return "Write your first message in at least 20 characters.";
  return messageProblem(t.body);
}
export function messageProblem(body: string): string | null {
  if (body.trim().length < 2) return "Write a message.";
  if (body.length > 4000) return "Keep a message under 4000 characters.";
  return null;
}
/** How long a conversation has waited for the college to reply; anything over three working days is flagged. */
export function replyClock(
  lastSide: string | null,
  lastAt: Date,
  status: string,
  now: Date,
): { waiting: boolean; days: number; late: boolean } {
  if (status !== "open" || lastSide !== "employer") return { waiting: false, days: 0, late: false };
  let d = 0;
  const cur = new Date(lastAt);
  while (cur.getTime() < now.getTime() - DAY / 2) {
    cur.setTime(cur.getTime() + DAY);
    const wd = cur.getUTCDay();
    if (wd !== 0 && wd !== 6) d++;
  }
  return { waiting: true, days: d, late: d > 3 };
}
