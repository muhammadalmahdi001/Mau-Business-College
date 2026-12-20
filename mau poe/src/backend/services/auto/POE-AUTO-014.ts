import { defineService, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import {
  queueNotification,
  type PortfolioDoc,
  type ReviewDoc,
  type StaffDoc,
} from "../../runtime/domain";

export interface Digest {
  staffId: string;
  openReviews: number;
  overdue: number;
  dueWithin2Days: number;
  samplesPending: number;
  oldest: Array<{ portfolioId: string; dueAt: string; overdueDays: number }>;
}

/** One digest per assessor/verifier per day instead of many pings. Empty digests are not sent. */
export default defineService<
  { date?: string },
  { digests: Digest[]; queued: number; skippedEmpty: number }
>(
  {
    code: "POE-AUTO-014",
    name: "Build the daily pending-work digest per assessor and verifier",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  ({ date }, ctx) => {
    const rt = needRt(ctx);
    const day = date ?? ctx.now().toISOString().slice(0, 10);
    const nowMs = ctx.now().getTime();
    const reviews = rt.store
      .list<ReviewDoc>(C.review, (r) => r.status === "open")
      .map((r) => r.doc);
    const samples = rt.store
      .list<{
        verifierId: string | null;
        status: string;
      }>("poe.sample", (s) => s.status === "pending")
      .map((s) => s.doc);
    const digests: Digest[] = [];
    let queued = 0,
      empty = 0;
    for (const { doc: s } of rt.store.list<StaffDoc>(
      C.staff,
      (x) =>
        x.active &&
        (x.roles.includes("internal_assessor") ||
          x.roles.includes("internal_verifier") ||
          x.roles.includes("rpl_assessor")),
    )) {
      const mine = reviews.filter((r) => r.assessorId === s.id);
      const pending = samples.filter((x) => x.verifierId === s.id).length;
      if (!mine.length && !pending) {
        empty++;
        continue;
      }
      const overdue = mine.filter((r) => Date.parse(r.dueAt) < nowMs);
      const soon = mine.filter((r) => {
        const d = Date.parse(r.dueAt) - nowMs;
        return d >= 0 && d <= 2 * 86400000;
      });
      const oldest = [...mine]
        .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
        .slice(0, 5)
        .map((r) => ({
          portfolioId: r.portfolioId,
          dueAt: r.dueAt,
          overdueDays: Math.max(0, Math.floor((nowMs - Date.parse(r.dueAt)) / 86400000)),
        }));
      const d: Digest = {
        staffId: s.id,
        openReviews: mine.length,
        overdue: overdue.length,
        dueWithin2Days: soon.length,
        samplesPending: pending,
        oldest,
      };
      digests.push(d);
      const names = oldest.map((o) => `${o.portfolioId} (due ${o.dueAt.slice(0, 10)})`).join("; ");
      if (
        queueNotification(
          rt.store,
          {
            to: s.id,
            channel: "email",
            template: "digest.daily",
            vars: {
              open: String(d.openReviews),
              overdue: String(d.overdue),
              soon: String(d.dueWithin2Days),
              samples: String(d.samplesPending),
              oldest: names,
            },
            dedupeKey: `digest:${day}:${s.id}`,
          },
          ctx.now().toISOString(),
        ).queued
      )
        queued++;
    }
    void ({} as PortfolioDoc);
    return { digests, queued, skippedEmpty: empty };
  },
);
