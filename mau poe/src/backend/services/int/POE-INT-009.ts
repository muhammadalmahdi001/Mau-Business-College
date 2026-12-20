import { defineService, needRt, PoeError } from "../../core/service";
import { C } from "../../runtime/collections";
import type { PersonDoc, PortfolioDoc } from "../../runtime/domain";
import { callIntegration } from "../../runtime/integration";
import { findLink, putLink } from "../../runtime/integration";
import { createHash } from "node:crypto";
/**
 * Virtual Business Lab integration. Pulls a learner's completed lab activities (simulation sessions, business tasks, scores, artefact links) and registers each as a CANDIDATE evidence record marked `simulated: true` with
 * source 'vbl', status 'submitted', pointing at the lab record (no file copied). Simulated evidence is never presented as workplace performance (REF-014 / QUAL-001 respect the flag). Matching is by registration number;
 * each lab activity id is stored as a source link so it is imported once (INT-015/023). Verified only against a mock lab API.
 */
export default defineService<
  { portfolioId?: string; since?: string },
  { created: number; unchanged: number; skipped: Array<{ activityId: string; reason: string }> }
>(
  {
    code: "POE-INT-009",
    name: "Integrate with the Virtual Business Lab",
    roles: ["system_admin", "institution_admin", "programme_coordinator", "trainer"],
  },
  async (i, ctx) => {
    const rt = needRt(ctx);
    const now = ctx.now().toISOString();
    const ports = rt.store
      .list<PortfolioDoc>(
        C.portfolio,
        (p) =>
          (!i.portfolioId || p.id === i.portfolioId) &&
          ["draft", "active", "returned"].includes(p.state),
      )
      .map((x) => x.doc);
    let created = 0,
      unchanged = 0;
    const skipped: Array<{ activityId: string; reason: string }> = [];
    for (const p of ports) {
      const person = rt.store.get<PersonDoc>(C.person, p.learnerId);
      const reg = person?.registrationNo ?? p.registrationNo;
      if (!reg) continue;
      const r = await callIntegration<any>(rt, "vbl", {
        path: "activities",
        query: { registrationNo: reg, since: i.since, status: "completed" },
      });
      if (!r.ok) throw new PoeError("SYNC_FAILED", `VBL: ${r.error ?? r.status}`, 502);
      const items: any[] = Array.isArray(r.body) ? r.body : (r.body?.items ?? []);
      for (const a of items) {
        const aid = String(a.id ?? "");
        if (!aid) {
          skipped.push({ activityId: "(none)", reason: "no id" });
          continue;
        }
        const h = createHash("sha256")
          .update(JSON.stringify([a.title, a.completedAt, a.score]))
          .digest("hex");
        const link = findLink(rt, "vbl", "activity", aid);
        if (link) {
          putLink(rt, { ...link, lastSeenAt: now });
          unchanged++;
          continue;
        }
        if (!a.title || !a.completedAt) {
          skipped.push({ activityId: aid, reason: "missing title or completion date" });
          continue;
        }
        if (Number.isNaN(Date.parse(String(a.completedAt)))) {
          skipped.push({ activityId: aid, reason: "completion date is not a valid date" });
          continue;
        }
        const id = `E-${String(rt.store.nextSeq("evidence.seq")).padStart(7, "0")}`;
        rt.store.put(C.evidence, id, {
          id,
          portfolioId: p.id,
          learnerId: p.learnerId,
          title: String(a.title).slice(0, 200),
          kind: "simulation",
          mime: "application/x-vbl-record",
          sizeBytes: 0,
          sha256: h,
          collectedAt: new Date(a.completedAt).toISOString(),
          submittedAt: now,
          status: "submitted",
          source: "vbl" as never,
          simulated: true,
          tags: ["vbl"],
          criterionIds: Array.isArray(a.criterionIds) ? a.criterionIds.map(String) : [],
          version: 1,
          meta: { score: a.score ?? null, labUrl: a.url ?? null, lab: "vbl", activityId: aid },
        } as never);
        putLink(rt, {
          source: "vbl",
          entity: "activity",
          sourceId: aid,
          localId: id,
          firstSeenAt: now,
          lastSeenAt: now,
          sourceHash: h,
        });
        rt.bus.publish(
          "evidence.accepted",
          { evidenceId: id, portfolioId: p.id, learnerId: p.learnerId, kind: "simulation" },
          { entity: { kind: "evidence", id } },
        );
        created++;
      }
    }
    return { created, unchanged, skipped };
  },
);
