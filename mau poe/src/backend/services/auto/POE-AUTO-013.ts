import { defineService, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import {
  DAY_MS,
  queueNotification,
  type EvidenceDoc,
  type PortfolioDoc,
} from "../../runtime/domain";

/** Evidence that stops counting once its validity date passes (certificates, licences, currency-limited records). Marks it expired, warns before it happens, and tells the people affected. */
export default defineService<
  { warnDays?: number },
  {
    expired: Array<{ evidenceId: string; portfolioId: string; validUntil: string }>;
    warned: Array<{ evidenceId: string; daysLeft: number }>;
    assessorsNotified: number;
  }
>(
  {
    code: "POE-AUTO-013",
    name: "Expire time-limited evidence automatically",
    roles: ["system_admin", "institution_admin", "programme_coordinator"],
  },
  ({ warnDays = 30 }, ctx) => {
    const rt = needRt(ctx);
    const nowMs = ctx.now().getTime();
    const nowIso = ctx.now().toISOString();
    const expired: Array<{ evidenceId: string; portfolioId: string; validUntil: string }> = [];
    const warned: Array<{ evidenceId: string; daysLeft: number }> = [];
    let notified = 0;
    for (const { id, doc: e } of rt.store.list<EvidenceDoc>(
      C.evidence,
      (x) => !!x.validUntil && ["accepted", "submitted"].includes(x.status),
    )) {
      const until = Date.parse(e.validUntil!);
      if (!Number.isFinite(until)) continue;
      if (until < nowMs) {
        rt.store.put(C.evidence, id, { ...e, status: "expired" });
        expired.push({ evidenceId: id, portfolioId: e.portfolioId, validUntil: e.validUntil! });
        rt.bus.publish("evidence.expired", {
          evidenceId: id,
          portfolioId: e.portfolioId,
          learnerId: e.learnerId,
        });
        queueNotification(
          rt.store,
          {
            to: e.learnerId,
            channel: "email",
            template: "evidence.expired",
            vars: { title: e.title, validUntil: e.validUntil! },
            dedupeKey: `expired:${id}`,
          },
          nowIso,
        );
        const p = rt.store.get<PortfolioDoc>(C.portfolio, e.portfolioId);
        if (
          p?.assessorId &&
          ["submitted", "under_review"].includes(p.state) &&
          queueNotification(
            rt.store,
            {
              to: p.assessorId,
              channel: "email",
              template: "evidence.expired_assessor",
              vars: { title: e.title, portfolioId: p.id },
              dedupeKey: `expired-a:${id}`,
            },
            nowIso,
          ).queued
        )
          notified++;
        rt.store.delete("poe.readiness", e.portfolioId); // coverage changed: force a fresh readiness check
      } else {
        const left = Math.ceil((until - nowMs) / DAY_MS);
        if (
          left <= warnDays &&
          queueNotification(
            rt.store,
            {
              to: e.learnerId,
              channel: "email",
              template: "evidence.expiring",
              vars: { title: e.title, daysLeft: String(left) },
              dedupeKey: `expiring:${id}:${warnDays >= left && left > 7 ? "m" : "w"}`,
            },
            nowIso,
          ).queued
        )
          warned.push({ evidenceId: id, daysLeft: left });
      }
    }
    return { expired, warned, assessorsNotified: notified };
  },
);
