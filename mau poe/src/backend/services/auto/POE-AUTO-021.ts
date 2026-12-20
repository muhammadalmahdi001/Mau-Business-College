import { defineService, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import { type OutboxDoc, type PersonDoc, type StaffDoc } from "../../runtime/domain";
import { nextSendWindow } from "./POE-AUTO-005";
import { backoffMs } from "../../runtime/queue";

export const TEMPLATES: Record<string, { subject: string; body: string }> = {
  corrective_action_overdue: {
    subject: "Corrective action overdue ({daysLate} days): {action}",
    body: 'The corrective action "{action}" was due on {dueAt} and is {daysLate} days overdue (escalation level {level}). Please complete it or record why it cannot be completed.',
  },
  "review.assigned": {
    subject: "Portfolio {portfolioId} assigned to you",
    body: "You have been assigned portfolio {portfolioId} for assessment. Please complete the review by {dueAt}.",
  },
  "review.reminder": {
    subject: "Review of {portfolioId} is {pctUsed}% through its time limit",
    body: "Portfolio {portfolioId} is due {dueAt}. {pctUsed}% of the review time has been used.",
  },
  "review.overdue_supervisor": {
    subject: "Overdue review: {portfolioId}",
    body: "The review of {portfolioId} by {assessorId} has reached its time limit ({pctUsed}%). Please follow up.",
  },
  "review.overdue_coordinator": {
    subject: "Escalation: review of {portfolioId} is badly overdue",
    body: "The review of {portfolioId} by {assessorId} is at {pctUsed}% of its allowed time. Consider reassignment.",
  },
  "deadline.upcoming": {
    subject: "Portfolio {portfolioId} is due in {daysLeft} day(s)",
    body: "Your portfolio {portfolioId} is due on {dueAt}.",
  },
  "deadline.due_today": {
    subject: "Portfolio {portfolioId} is due today",
    body: "Your portfolio {portfolioId} is due today ({dueAt}).",
  },
  "deadline.overdue": {
    subject: "Portfolio {portfolioId} is overdue",
    body: "Portfolio {portfolioId} was due on {dueAt}. Please speak to your trainer about next steps.",
  },
  "portfolio.ready": {
    subject: "Your portfolio {portfolioId} is ready to submit",
    body: "All required checks for {portfolioId} now pass. You can submit when you are ready.",
  },
  "evidence.quarantined": {
    subject: 'We could not accept "{title}"',
    body: 'Our automatic file check could not accept "{title}" for portfolio {portfolioId}. This can happen with some files. Please try saving it again in a standard format or ask your trainer for help.',
  },
  "evidence.quarantined_qa": {
    subject: "Upload quarantined: {evidenceId}",
    body: "Evidence {evidenceId} from {learnerId} was quarantined. Reason: {reason}.",
  },
  "evidence.expired": {
    subject: '"{title}" has expired',
    body: 'The evidence "{title}" passed its validity date ({validUntil}) and no longer counts. Please upload a current version.',
  },
  "evidence.expiring": {
    subject: '"{title}" expires in {daysLeft} day(s)',
    body: 'The evidence "{title}" will expire in {daysLeft} day(s).',
  },
  "evidence.expired_assessor": {
    subject: "Evidence expired during review: {portfolioId}",
    body: '"{title}" in portfolio {portfolioId} has expired while under review.',
  },
  "digest.daily": {
    subject: "Your PoE work today: {open} open, {overdue} overdue",
    body: "Open reviews: {open}. Overdue: {overdue}. Due within 2 days: {soon}. Verification samples waiting: {samples}. Oldest: {oldest}.",
  },
  "nudge.learner": {
    subject: "Keep going with portfolio {portfolioId}",
    body: "There has been no activity on {portfolioId} for {idleDays} days. Add evidence when you can.",
  },
  "nudge.trainer": {
    subject: "Learner inactive: {portfolioId}",
    body: "Portfolio {portfolioId} has had no activity for {idleDays} days.",
  },
  "nudge.coordinator": {
    subject: "Portfolio inactive for {idleDays} days: {portfolioId}",
    body: "Portfolio {portfolioId} has been inactive for {idleDays} days.",
  },
  "accommodation.approved": {
    subject: "Your request for {option} was approved",
    body: 'Your request for "{option}" was approved. Open Accommodations in your portfolio to see what changed. {note}',
  },
  "accommodation.declined": {
    subject: "Your request for {option} was not approved",
    body: 'Your request for "{option}" was not approved. Reason: {note}. You can speak to your coordinator or ask again.',
  },
  "ops.job_dead": {
    subject: "Job failed permanently: {type}",
    body: 'Job {jobId} ({type}) failed as "{class}": {error}',
  },
};

/** Fills {placeholders}; a missing variable is an error (never ship "undefined" to a learner). Values are stripped of line breaks so they cannot inject mail headers. */
export function render(
  template: string,
  vars: Record<string, string>,
): { subject: string; body: string } {
  const t = TEMPLATES[template];
  if (!t) throw new Error(`unknown template '${template}'`);
  const fill = (s: string) =>
    s.replace(/\{(\w+)\}/g, (_, k) => {
      if (!(k in vars)) throw new Error(`template '${template}' needs variable '${k}'`);
      return String(vars[k]).replace(/[\r\n]+/g, " ");
    });
  return { subject: fill(t.subject), body: fill(t.body) };
}

/**
 * Drains the notification outbox through the configured delivery adapter. Honours quiet hours (21:00-07:00 Nairobi, urgent
 * messages excepted), caps each recipient at `perRecipientPerHour`, resolves contact details from the directory (no address =
 * suppressed with a reason, not silently dropped), and retries failures with backoff before marking them failed.
 */
export default defineService<
  {
    batch?: number;
    perRecipientPerHour?: number;
    maxAttempts?: number;
    quietFrom?: number;
    quietTo?: number;
  },
  { sent: number; deferred: number; suppressed: number; failed: number }
>(
  {
    code: "POE-AUTO-021",
    name: "Dispatch queued notifications with quiet hours and rate caps",
    roles: ["system_admin", "institution_admin"],
  },
  async (
    { batch = 100, perRecipientPerHour = 5, maxAttempts = 4, quietFrom = 21, quietTo = 7 },
    ctx,
  ) => {
    const rt = needRt(ctx);
    const nowMs = ctx.now().getTime();
    const nowIso = ctx.now().toISOString();
    const out = { sent: 0, deferred: 0, suppressed: 0, failed: 0 };
    const sentRecently = new Map<string, number>();
    for (const s of rt.store.list<{ to: string; at: string }>(
      C.sentLog,
      (x) => nowMs - Date.parse(x.at) < 3600_000,
    ))
      sentRecently.set(s.doc.to, (sentRecently.get(s.doc.to) ?? 0) + 1);
    const due = rt.store
      .list<OutboxDoc>(C.outbox, (n) => n.status === "pending" && n.sendAfter <= nowIso)
      .sort(
        (a, b) =>
          (a.doc.priority === "urgent" ? 0 : 1) - (b.doc.priority === "urgent" ? 0 : 1) ||
          a.doc.createdAt.localeCompare(b.doc.createdAt),
      )
      .slice(0, batch);
    for (const { id, doc: n } of due) {
      const quietUntil =
        n.priority === "urgent"
          ? nowMs
          : nextSendWindow(nowMs, quietFrom, quietTo, rt.config.tzOffsetMinutes, quietTo);
      if (quietUntil > nowMs) {
        rt.store.put(C.outbox, id, { ...n, sendAfter: new Date(quietUntil).toISOString() });
        out.deferred++;
        continue;
      }
      if ((sentRecently.get(n.to) ?? 0) >= perRecipientPerHour) {
        rt.store.put(C.outbox, id, { ...n, sendAfter: new Date(nowMs + 3600_000).toISOString() });
        out.deferred++;
        continue;
      }
      const person =
        rt.store.get<StaffDoc & PersonDoc>(C.staff, n.to) ??
        rt.store.get<PersonDoc>(C.person, n.to);
      if (n.channel === "inapp") {
        rt.store.put("notify.inapp", id, { ...n, status: "sent" });
        rt.store.put(C.outbox, id, { ...n, status: "sent", sentAt: nowIso });
        out.sent++;
        continue;
      }
      const address = n.channel === "email" ? person?.email : person?.phone;
      if (!address) {
        rt.store.put(C.outbox, id, {
          ...n,
          status: "suppressed",
          lastError: `no ${n.channel} address on file for ${n.to}`,
        });
        out.suppressed++;
        continue;
      }
      try {
        const msg = render(n.template, n.vars);
        await rt.notifier.send({
          channel: n.channel,
          to: address,
          subject: msg.subject,
          body: msg.body,
          dedupeKey: n.dedupeKey,
        });
        rt.store.put(C.outbox, id, {
          ...n,
          status: "sent",
          sentAt: nowIso,
          attempts: n.attempts + 1,
        });
        rt.store.put(C.sentLog, id, { to: n.to, at: nowIso, template: n.template });
        sentRecently.set(n.to, (sentRecently.get(n.to) ?? 0) + 1);
        out.sent++;
      } catch (e: any) {
        const attempts = n.attempts + 1;
        const dead =
          attempts >= maxAttempts || /unknown template|needs variable/.test(String(e?.message));
        rt.store.put(C.outbox, id, {
          ...n,
          attempts,
          status: dead ? "failed" : "pending",
          lastError: String(e?.message ?? e).slice(0, 300),
          sendAfter: dead
            ? n.sendAfter
            : new Date(nowMs + backoffMs(attempts, id, 60_000, 3600_000)).toISOString(),
        });
        if (dead) out.failed++;
        else out.deferred++;
      }
    }
    return out;
  },
);
