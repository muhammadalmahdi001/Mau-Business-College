import { createHash } from "node:crypto";
import { defineService, ensure, needRt, PoeError } from "../../core/service";
import { C, C3 } from "../../runtime/collections";
import { callIntegration } from "../../runtime/integration";
import type { DecisionDoc, PersonDoc, PortfolioDoc } from "../../runtime/domain";
export interface GradePost {
  id: string;
  portfolioId: string;
  learnerId: string;
  registrationNo: string | null;
  unitId: string | null;
  outcome: string;
  decisionIds: string[];
  payloadSha256: string;
  status: "pending" | "sent" | "failed" | "dead";
  attempts: number;
  nextAttemptAt: string;
  lastError?: string;
  sentAt?: string;
  remoteRef?: string;
}
type In =
  | { op: "enqueue" }
  | { op: "flush"; max?: number }
  | { op: "status" }
  | { op: "requeue"; id: string };
const backoffSec = (n: number) => Math.min(6 * 3600, 60 * 2 ** Math.min(n, 8));
/**
 * Gradebook integration (outbound). Posts only APPROVED outcomes: a decision is eligible when its portfolio is verified or archived (never provisional), and each (portfolio, unit) is posted
 * once per distinct outcome — a corrected decision produces a new post that supersedes the old. Each post has an Idempotency-Key equal to its payload hash, so a retry after a timeout can never create
 * a second grade. Failures back off exponentially; after 8 attempts the post is dead-lettered for a person. Code is complete; it has been exercised only against a mock gradebook, not the real one.
 */
export default defineService<In, any>(
  {
    code: "POE-INT-005",
    name: "Integrate with the gradebook",
    roles: ["system_admin", "institution_admin", "registrar"],
  },
  async (i, ctx) => {
    const rt = needRt(ctx);
    const col = "integration.gradebook";
    const now = ctx.now().toISOString();
    const posts = () => rt.store.list<GradePost>(col).map((x) => x.doc);
    if (i.op === "status") {
      const p = posts();
      return {
        pending: p.filter((x) => x.status === "pending").length,
        failed: p.filter((x) => x.status === "failed").length,
        dead: p.filter((x) => x.status === "dead").length,
        sent: p.filter((x) => x.status === "sent").length,
      };
    }
    if (i.op === "requeue") {
      const p = rt.store.get<GradePost>(col, i.id);
      ensure(
        !!p && ["dead", "failed"].includes(p!.status),
        "only failed or dead posts can be requeued",
      );
      rt.store.put(col, p!.id, { ...p!, status: "pending", attempts: 0, nextAttemptAt: now });
      return { requeued: true };
    }
    if (i.op === "enqueue") {
      const ports = new Map(
        rt.store
          .list<PortfolioDoc>(C.portfolio, (p) => ["verified", "archived"].includes(p.state))
          .map((x) => [x.id, x.doc]),
      );
      const ds = rt.store
        .list<DecisionDoc>(C.decision, (d) => d.status === "final" && ports.has(d.portfolioId))
        .map((x) => x.doc);
      const by = new Map<string, DecisionDoc[]>();
      for (const d of ds) {
        const k = `${d.portfolioId}|${d.unitId ?? ""}`;
        (by.get(k) ?? by.set(k, []).get(k)!).push(d);
      }
      let created = 0;
      for (const [, list] of by) {
        const p = ports.get(list[0].portfolioId)!;
        const person = rt.store.get<PersonDoc>(C.person, p.learnerId);
        const unitId = list[0].unitId ?? null;
        const outcome = list.every((d) => /^competent$/i.test(d.outcome))
          ? "competent"
          : list.some((d) => /^not.?yet/i.test(d.outcome))
            ? "not_yet_competent"
            : "incomplete";
        const payload = {
          portfolioId: p.id,
          registrationNo: person?.registrationNo ?? p.registrationNo ?? null,
          unitId,
          outcome,
          decisions: list.map((d) => d.id).sort(),
        };
        const sha = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
        const id = `GP-${sha.slice(0, 16)}`;
        if (rt.store.version(col, id)) continue;
        rt.store.put(col, id, {
          id,
          portfolioId: p.id,
          learnerId: p.learnerId,
          registrationNo: payload.registrationNo,
          unitId,
          outcome,
          decisionIds: payload.decisions,
          payloadSha256: sha,
          status: "pending",
          attempts: 0,
          nextAttemptAt: now,
        } satisfies GradePost);
        created++;
      }
      return { enqueued: created };
    }
    {
      const k = rt.store.get<{ status: string; problems: string[] }>(
        C3.gradebookContract,
        "current",
      );
      if (k && (k.status === "mismatch" || k.status === "unreachable"))
        throw new PoeError(
          "CONTRACT_NOT_VERIFIED",
          `grade posting is held: the gradebook contract is ${k.status}${k.problems[0] ? ` (${k.problems[0]})` : ""}; fix it and verify again (POE-DEC-013)`,
          409,
        );
    } // no contract recorded = the original behaviour
    const due = posts()
      .filter((p) => ["pending", "failed"].includes(p.status) && p.nextAttemptAt <= now)
      .sort((a, b) => a.nextAttemptAt.localeCompare(b.nextAttemptAt))
      .slice(0, Math.min(i.max ?? 25, 100));
    let sent = 0,
      failed = 0,
      dead = 0;
    for (const p of due) {
      ensure(!!p.registrationNo, `post ${p.id} has no registration number; fix the learner record`);
      const r = await callIntegration<{ id?: string }>(rt, "gradebook", {
        method: "POST",
        path: "grades",
        idempotencyKey: p.payloadSha256,
        body: {
          registrationNo: p.registrationNo,
          unit: p.unitId,
          outcome: p.outcome,
          portfolio: p.portfolioId,
          source: "poe",
          reference: p.id,
        },
      });
      if (r.ok || r.status === 409) {
        rt.store.put(col, p.id, {
          ...p,
          status: "sent",
          sentAt: now,
          remoteRef: r.body?.id,
          attempts: p.attempts + 1,
          lastError: undefined,
        });
        sent++;
        rt.bus.publish("gradebook.posted", {
          postId: p.id,
          portfolioId: p.portfolioId,
          learnerId: p.learnerId,
        });
      } else {
        const permanent = r.status >= 400 && r.status < 500 && ![408, 425, 429].includes(r.status);
        const attempts = p.attempts + 1;
        const isDead = permanent || attempts >= 8;
        rt.store.put(col, p.id, {
          ...p,
          status: isDead ? "dead" : "failed",
          attempts,
          lastError: r.error,
          nextAttemptAt: new Date(
            ctx.now().getTime() + (r.retryAfterSec ?? backoffSec(attempts)) * 1000,
          ).toISOString(),
        });
        if (isDead) {
          dead++;
          rt.bus.publish("gradebook.dead", { postId: p.id });
        } else failed++;
      }
    }
    return { attempted: due.length, sent, failed, dead };
  },
);
