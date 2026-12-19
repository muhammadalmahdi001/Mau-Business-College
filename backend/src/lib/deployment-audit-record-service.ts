// A41 REL013 — deployment audit records. An append-only log where each row stores the hash of the one before it (sequence number, actor, action, release, environment, detail, time). `append` adds a row (retrying on a sequence clash); `verify` recomputes the chain and reports the first row that was altered or is missing; `list` filters by release or environment. Nothing in this service updates or deletes a row.
import { prisma } from "./prisma.js";
import { GENESIS, chainHash, verifyChain } from "./a41-rel-rules.js";
import { mustBeRole, pageOf, type Actor } from "./a41-kit.js";
const READ = ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "QA_OFFICER", "PRINCIPAL"];
export async function append(
  actorId: string | null,
  action: string,
  o: {
    releaseId?: string | null;
    environment?: string | null;
    detail?: Record<string, unknown>;
  } = {},
) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const last = await prisma.deploymentAuditEntry.findFirst({ orderBy: { seq: "desc" } }),
      seq = (last?.seq ?? 0) + 1,
      createdAt = new Date(),
      e = {
        seq,
        actorId,
        action,
        releaseId: o.releaseId ?? null,
        environment: o.environment ?? null,
        detail: o.detail ?? {},
        createdAt,
      };
    try {
      return await prisma.deploymentAuditEntry.create({
        data: {
          ...e,
          detail: e.detail as object,
          prevHash: last?.hash ?? GENESIS,
          hash: chainHash(last?.hash ?? GENESIS, e),
        },
      });
    } catch {
      /* another writer took this sequence number; read again */
    }
  }
  throw Object.assign(new Error("Could not write the deployment audit record."), { status: 503 });
}
export async function verify(actor: Actor) {
  mustBeRole(actor, READ);
  const rows = await prisma.deploymentAuditEntry.findMany({
    orderBy: { seq: "asc" },
    take: 100000,
  });
  return verifyChain(rows);
}
export async function list(
  actor: Actor,
  o: { releaseId?: string; environment?: string; page?: number },
) {
  mustBeRole(actor, READ);
  const pg = pageOf(o.page, 50, 100),
    where = {
      ...(o.releaseId ? { releaseId: o.releaseId } : {}),
      ...(o.environment ? { environment: o.environment } : {}),
    };
  const [total, rows] = await Promise.all([
    prisma.deploymentAuditEntry.count({ where }),
    prisma.deploymentAuditEntry.findMany({
      where,
      orderBy: { seq: "desc" },
      skip: pg.skip,
      take: pg.take,
    }),
  ]);
  return { total, page: pg.page, rows };
}
