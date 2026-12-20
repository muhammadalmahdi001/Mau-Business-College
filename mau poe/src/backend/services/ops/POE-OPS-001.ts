import {
  conflict,
  invalid,
  defineService,
  ensure,
  forbidden,
  needRt,
  notFound,
} from "../../core/service";
import { C } from "../../runtime/collections";
import type { PortfolioDoc } from "../../runtime/domain";
export interface ExportJobDoc {
  id: string;
  portfolioId: string;
  requestedBy: string;
  requestedAt: string;
  template: string;
  status: "queued" | "running" | "done" | "failed";
  jobId?: string;
  progress?: { done: number; total: number };
  /** Version of the export template used, and a copy of what it said, so a later edit cannot change what an old export contained. */ templateVersionId?: string;
  templateSnapshot?: Record<string, any>;
  blobKey?: string;
  sha256?: string;
  sizeBytes?: number;
  error?: string;
  completedAt?: string;
  expiresAt?: string;
}
type In =
  | { op: "request"; portfolioId: string; template?: string }
  | { op: "status"; exportId: string }
  | { op: "list"; portfolioId?: string };
/**
 * Large exports never run inside the request: `request` checks the caller may export this portfolio, creates a durable export record and
 * enqueues a job (idempotent per portfolio+template while one is already in flight). The job type `service:POE-OPS-001` re-enters this
 * service with op `run` through the worker. Progress is written as evidence files are streamed into the package (OPS-005).
 */
export default defineService<In | { op: "run"; exportId: string }, any>(
  {
    code: "POE-OPS-001",
    name: "Support asynchronous processing of large portfolio exports",
    roles: [
      "student",
      "registrar",
      "programme_coordinator",
      "internal_verifier",
      "external_verifier",
      "qa_officer",
      "institution_admin",
      "system_admin",
    ],
  },
  async (i, ctx) => {
    const rt = needRt(ctx);
    const now = ctx.now().toISOString();
    if (i.op === "list")
      return {
        exports: rt.store
          .list<ExportJobDoc>(
            C.exportJobs,
            (e) =>
              (!i.portfolioId || e.portfolioId === i.portfolioId) &&
              (e.requestedBy === ctx.actor.id || ctx.actor.roles.some((r) => r !== "student")),
          )
          .map((x) => x.doc)
          .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))
          .slice(0, 100),
      };
    if (i.op === "status") {
      const e = rt.store.get<ExportJobDoc>(C.exportJobs, i.exportId);
      if (!e) throw notFound("export not found");
      if (e.requestedBy !== ctx.actor.id && !ctx.actor.roles.some((r) => r !== "student"))
        throw forbidden("not your export");
      return { export: e, job: e.jobId ? rt.queue.get(e.jobId)?.status : undefined };
    }
    if (i.op === "request") {
      const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
      if (!p) throw notFound("portfolio not found");
      const own = p.learnerId === ctx.actor.id;
      if (!own && ctx.actor.roles.every((r) => r === "student"))
        throw forbidden("you can only export your own portfolio");
      const tpl = i.template ?? "default";
      let tplSnap: { versionId: string; content: Record<string, any> } | undefined;
      if (tpl !== "default") {
        const live = rt.settings?.resolve<Record<string, any>>("export_template", tpl);
        if (!live || live.scope !== tpl)
          throw invalid(`export template '${tpl}' is not available; ask your administrator`);
        const staff = ctx.actor.roles.some((r) => r !== "student");
        if (!staff && live.content.recipientKind !== "learner")
          throw forbidden("that export template is not for learners");
        tplSnap = { versionId: live.versionId, content: live.content };
      }
      const dup = rt.store.list<ExportJobDoc>(
        C.exportJobs,
        (e) =>
          e.portfolioId === p.id && e.template === tpl && ["queued", "running"].includes(e.status),
      )[0];
      if (dup) return { exportId: dup.id, status: dup.doc.status, deduplicated: true };
      const id = `X-${String(rt.store.nextSeq("export.seq")).padStart(6, "0")}`;
      const job = rt.queue.enqueue({
        type: "service:POE-OPS-001",
        input: { op: "run", exportId: id },
        actor: { id: "system:automation", roles: ["system_admin"] },
        key: `export:${p.id}:${tpl}:${id}`,
        priority: 5,
        maxAttempts: 3,
      });
      const doc: ExportJobDoc = {
        id,
        portfolioId: p.id,
        requestedBy: ctx.actor.id,
        requestedAt: now,
        template: tpl,
        status: "queued",
        jobId: job.id,
        templateVersionId: tplSnap?.versionId,
        templateSnapshot: tplSnap?.content,
      };
      rt.store.put(C.exportJobs, id, doc);
      rt.audit({
        actor: ctx.actor.id,
        action: "export.requested",
        entity: "portfolio",
        entityId: p.id,
        data: { exportId: id },
      });
      return { exportId: id, status: "queued", jobId: job.id };
    }
    ensure(ctx.actor.roles.includes("system_admin"), "only the worker runs exports");
    const e = rt.store.get<ExportJobDoc>(C.exportJobs, i.exportId);
    if (!e) throw notFound("export not found");
    if (e.status === "done") return { alreadyDone: true, blobKey: e.blobKey };
    rt.store.put(C.exportJobs, e.id, { ...e, status: "running" });
    try {
      const out = await rt.call<{
        blobKey: string;
        sha256: string;
        sizeBytes: number;
        files: number;
      }>(
        "POE-OPS-005",
        { op: "package", portfolioId: e.portfolioId, exportId: e.id, template: e.templateSnapshot },
        { id: "system:automation", roles: ["system_admin"] },
      );
      const done: ExportJobDoc = {
        ...e,
        status: "done",
        blobKey: out.blobKey,
        sha256: out.sha256,
        sizeBytes: out.sizeBytes,
        completedAt: ctx.now().toISOString(),
        expiresAt: new Date(ctx.now().getTime() + 7 * 86400000).toISOString(),
        progress: { done: out.files, total: out.files },
      };
      rt.store.put(C.exportJobs, e.id, done);
      rt.bus.publish(
        "export.completed",
        { exportId: e.id, portfolioId: e.portfolioId, userId: e.requestedBy, sha256: out.sha256 },
        { actor: "system:automation", entity: { kind: "export", id: e.id } },
      );
      return { done: true, sha256: out.sha256 };
    } catch (err: any) {
      rt.store.put(C.exportJobs, e.id, {
        ...e,
        status: "failed",
        error: String(err?.message ?? err).slice(0, 300),
      });
      rt.bus.publish("export.failed", {
        exportId: e.id,
        portfolioId: e.portfolioId,
        userId: e.requestedBy,
        error: String(err?.message ?? err).slice(0, 200),
      });
      throw err;
    }
  },
);
