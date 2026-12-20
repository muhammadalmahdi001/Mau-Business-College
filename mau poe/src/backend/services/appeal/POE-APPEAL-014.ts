import { createHash } from "node:crypto";
import {
  conflict,
  defineService,
  ensure,
  forbidden,
  needRt,
  notFound,
  PoeError,
} from "../../core/service";
import { callIntegration, loadIntegration } from "../../runtime/integration";
import { C, C3 } from "../../runtime/collections";
import type { PortfolioDoc } from "../../runtime/domain";

export type ComplaintCategory =
  | "assessment_process"
  | "staff_conduct"
  | "facilities_or_access"
  | "data_or_privacy"
  | "other";
export interface Complaint {
  id: string;
  learnerId: string;
  portfolioId?: string;
  category: ComplaintCategory;
  summary: string;
  raisedBy: string;
  raisedAt: string;
  status: "pending" | "handed_over" | "failed" | "closed_by_host";
  attempts: number;
  nextAttemptAt: string;
  lastError?: string;
  remoteRef?: string;
  handedOverAt?: string;
  hostStatus?: string;
  payloadSha256: string;
}
type In =
  | {
      op: "raise";
      learnerId?: string;
      portfolioId?: string;
      category: ComplaintCategory;
      summary: string;
    }
  | { op: "flush"; max?: number }
  | { op: "refresh"; id: string }
  | { op: "status"; id?: string };
const CATS: ComplaintCategory[] = [
  "assessment_process",
  "staff_conduct",
  "facilities_or_access",
  "data_or_privacy",
  "other",
];
const backoff = (n: number) => Math.min(6 * 3600, 60 * 2 ** Math.min(n, 8));
/**
 * Complaint-handling integration. A complaint is raised here (by the learner, or by a trainer or coordinator on their behalf), kept
 * safely until it has been handed to the college's complaint system (integration 'complaints': POST /complaints, GET /complaints/{id})
 * and followed afterwards so the learner can see where it stands. It is NOT an assessment appeal: a complaint about a result is
 * pointed to the appeals process (POE-APPEAL-001) instead of being handed over as a complaint. The hand-over carries the least
 * personal data needed (registration number, category, the learner's own words, the portfolio id) and never evidence files or
 * assessor rationales; it is idempotent (the same complaint cannot create two cases); failures retry with back-off and are dead-lettered
 * after 8 tries for a person. Written against a mock complaint system; not yet run against the college's own, so black.
 */
export default defineService<In, any>(
  {
    code: "POE-APPEAL-014",
    name: "Support complaint-handling integration",
    roles: [
      "student",
      "trainer",
      "programme_coordinator",
      "registrar",
      "institution_admin",
      "system_admin",
      "qa_officer",
    ],
  },
  async (i, ctx) => {
    const rt = needRt(ctx);
    const now = ctx.now().toISOString();
    const all = () => rt.store.list<Complaint>(C3.complaints).map((x) => x.doc);
    const staff = ctx.actor.roles.some((r) => r !== "student");
    if (i.op === "status") {
      if (i.id) {
        const c = rt.store.get<Complaint>(C3.complaints, i.id);
        if (!c) throw notFound("complaint not found");
        if (!staff && c.learnerId !== ctx.actor.id) throw forbidden("not your complaint");
        return { complaint: c };
      }
      const mine = all().filter((c) => staff || c.learnerId === ctx.actor.id);
      return {
        complaints: mine,
        pending: mine.filter((c) => c.status === "pending").length,
        failed: mine.filter((c) => c.status === "failed").length,
      };
    }
    if (i.op === "raise") {
      const learnerId = i.learnerId ?? ctx.actor.id;
      if (!staff && learnerId !== ctx.actor.id)
        throw forbidden("you can raise a complaint only for yourself");
      ensure(CATS.includes(i.category), `category must be one of ${CATS.join(", ")}`);
      const summary = i.summary.trim();
      ensure(
        summary.length >= 20 && summary.length <= 2000,
        "describe the complaint in 20 to 2000 characters",
      );
      if (i.portfolioId) {
        const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
        if (!p) throw notFound("portfolio not found");
        ensure(p.learnerId === learnerId, "that portfolio belongs to a different learner");
      }
      if (
        i.category === "assessment_process" &&
        /\b(appeal|grade|mark|result|outcome|decision|not yet competent|unfair(ly)? (marked|assessed))\b/i.test(
          summary,
        )
      )
        throw new PoeError(
          "USE_APPEALS_PROCESS",
          "a complaint about an assessment result is an appeal: use the appeals process (POE-APPEAL-001) so it is decided under the appeal rules",
          422,
        );
      const person = rt.store.get<{ registrationNo?: string }>(C.person, learnerId);
      const registrationNo =
        person?.registrationNo ??
        (i.portfolioId
          ? rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId)?.registrationNo
          : undefined);
      const payload = {
        registrationNo: registrationNo ?? null,
        category: i.category,
        summary,
        portfolioId: i.portfolioId ?? null,
        raisedAt: now,
        raisedByRole: staff ? "staff" : "learner",
      };
      const sha = createHash("sha256")
        .update(JSON.stringify([learnerId, payload.category, summary, payload.portfolioId]))
        .digest("hex");
      const id = `CMP-${sha.slice(0, 12)}`;
      const dup = rt.store.get<Complaint>(C3.complaints, id);
      if (dup) return { complaint: dup, duplicate: true };
      const c: Complaint = {
        id,
        learnerId,
        portfolioId: i.portfolioId,
        category: i.category,
        summary,
        raisedBy: ctx.actor.id,
        raisedAt: now,
        status: "pending",
        attempts: 0,
        nextAttemptAt: now,
        payloadSha256: sha,
      };
      rt.store.put(C3.complaints, id, c);
      rt.audit({
        actor: ctx.actor.id,
        action: "complaint.raised",
        entity: "complaint",
        entityId: id,
        data: { category: i.category, portfolioId: i.portfolioId },
      });
      rt.bus.publish(
        "complaint.raised",
        { complaintId: id, learnerId, category: i.category },
        { actor: ctx.actor.id },
      );
      return { complaint: c, duplicate: false };
    }
    ensure(
      ctx.actor.roles.some((r) =>
        [
          "registrar",
          "institution_admin",
          "system_admin",
          "qa_officer",
          "programme_coordinator",
        ].includes(r),
      ),
      "only staff can hand complaints over or refresh them",
    );
    if (i.op === "refresh") {
      const c = rt.store.get<Complaint>(C3.complaints, i.id);
      if (!c) throw notFound("complaint not found");
      if (!c.remoteRef) throw conflict("this complaint has not been handed over yet");
      loadIntegration(rt, "complaints");
      const r = await callIntegration<{ status?: string }>(rt, "complaints", {
        path: `complaints/${encodeURIComponent(c.remoteRef)}`,
      });
      if (!r.ok)
        throw new PoeError("SYNC_FAILED", `the complaint system answered HTTP ${r.status}`, 502);
      const st = String(r.body?.status ?? "").slice(0, 60);
      const u: Complaint = {
        ...c,
        hostStatus: st,
        status: /^(closed|resolved|withdrawn)$/i.test(st) ? "closed_by_host" : c.status,
      };
      rt.store.put(C3.complaints, c.id, u);
      if (u.status === "closed_by_host" && c.status !== "closed_by_host")
        rt.bus.publish("complaint.closed", { complaintId: c.id, learnerId: c.learnerId });
      return { complaint: u };
    }
    loadIntegration(rt, "complaints");
    const due = all()
      .filter((c) => ["pending", "failed"].includes(c.status) && c.nextAttemptAt <= now)
      .sort((a, b) => a.raisedAt.localeCompare(b.raisedAt))
      .slice(0, Math.min(i.max ?? 25, 100));
    let handedOver = 0,
      failed = 0,
      dead = 0;
    for (const c of due) {
      const person = rt.store.get<{ registrationNo?: string }>(C.person, c.learnerId);
      const r = await callIntegration<{ id?: string; reference?: string }>(rt, "complaints", {
        method: "POST",
        path: "complaints",
        idempotencyKey: c.payloadSha256,
        body: {
          registrationNo: person?.registrationNo ?? null,
          category: c.category,
          summary: c.summary,
          portfolioId: c.portfolioId ?? null,
          raisedAt: c.raisedAt,
          source: "poe",
          reference: c.id,
        },
      });
      if (r.ok || r.status === 409) {
        rt.store.put(C3.complaints, c.id, {
          ...c,
          status: "handed_over",
          handedOverAt: now,
          attempts: c.attempts + 1,
          remoteRef: String(r.body?.id ?? r.body?.reference ?? c.id),
          lastError: undefined,
        });
        handedOver++;
        rt.bus.publish("complaint.handed_over", { complaintId: c.id, learnerId: c.learnerId });
        rt.audit({
          actor: ctx.actor.id,
          action: "complaint.handed_over",
          entity: "complaint",
          entityId: c.id,
        });
      } else {
        const attempts = c.attempts + 1;
        const perm = r.status >= 400 && r.status < 500 && ![408, 425, 429].includes(r.status);
        const isDead = perm || attempts >= 8;
        rt.store.put(C3.complaints, c.id, {
          ...c,
          status: "failed",
          attempts,
          lastError: r.error ?? `HTTP ${r.status}`,
          nextAttemptAt: isDead
            ? "9999-12-31T00:00:00.000Z"
            : new Date(
                ctx.now().getTime() + (r.retryAfterSec ?? backoff(attempts)) * 1000,
              ).toISOString(),
        });
        if (isDead) {
          dead++;
          rt.bus.publish("complaint.dead", { complaintId: c.id });
        } else failed++;
      }
    }
    return { attempted: due.length, handedOver, failed, dead };
  },
);
