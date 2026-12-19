// A37 DATA019 — partial-import handling. Each import carries a policy: "skip_bad" (import the good rows, report the rest — the old behaviour) or
// "abort_on_error" (write nothing if any row has a problem). Whatever did not import is kept (original columns + the problem) so it can be downloaded as a
// fix-and-resubmit file, and the session records what was created so the import can be rolled back.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import {
  policyProblem,
  resumeCsv,
  resumeProblem,
  type Outcome,
  type Policy,
  POLICIES,
} from "./a37-data-rules.js";
import type { Created } from "./import-kit-37.js";
import type { Change } from "./a37-data-rules.js";
import { ROLLBACKABLE } from "./a37-data-rules.js";
export const parsePolicy = (v: unknown): Policy =>
  POLICIES.includes(v as Policy) ? (v as Policy) : "skip_bad";
/** Called before anything is written: refuses an all-or-nothing import that has problem rows. */
export function gate(policy: Policy, problemRows: number) {
  const p = policyProblem(policy, problemRows);
  if (p) fail(422, p);
}
export async function recordOutcome(
  actor: { id: string },
  o: {
    sessionId: string;
    entity: string;
    policy: Policy;
    sensitive: boolean;
    headers: string[];
    failed: Outcome[];
    createdIds: Created[];
    changes?: Change[];
    approval?: { approvedById: string; approvedAt: Date } | null;
  },
) {
  const data = {
    entity: o.entity,
    policy: o.policy,
    sensitive: o.sensitive,
    headers: o.headers as never,
    failedRows: o.failed as never,
    createdIds: o.createdIds as never,
    status: "committed",
    committedAt: new Date(),
  };
  await prisma.importSessionMeta.upsert({
    where: { sessionId: o.sessionId },
    create: {
      sessionId: o.sessionId,
      requestedById: actor.id,
      ...data,
      ...(o.approval ? { approvalStatus: "approved", ...o.approval } : {}),
    },
    update: { ...data, stagedCsv: null },
  });
  if (o.changes?.length)
    await prisma.importChange.createMany({
      data: o.changes.map((c) => ({
        sessionId: o.sessionId,
        userId: c.userId ?? "",
        email: c.email,
        field: c.field,
        before: c.before,
        after: c.after,
      })),
    });
}
export async function failedRowsCsv(
  actor: { id: string; role: string },
  sessionId: string,
): Promise<{ csv: string; rows: number }> {
  const m =
    (await prisma.importSessionMeta.findUnique({ where: { sessionId } })) ??
    fail(404, "No record of this import.");
  const failed = (m.failedRows as unknown as Outcome[]) ?? [];
  const bad = resumeProblem(m.status, failed.length);
  if (bad) fail(409, bad);
  return { csv: resumeCsv((m.headers as unknown as string[]) ?? [], failed), rows: failed.length };
}
export async function describe(sessionId: string) {
  const m =
    (await prisma.importSessionMeta.findUnique({ where: { sessionId } })) ??
    fail(404, "No record of this import.");
  const failed = (m.failedRows as unknown as Outcome[]) ?? [],
    created = (m.createdIds as unknown as Created[]) ?? [];
  return {
    sessionId,
    entity: m.entity,
    policy: m.policy,
    status: m.status,
    approvalStatus: m.approvalStatus,
    failedRows: failed.length,
    created: created.length,
    canResume: failed.length > 0 && m.status === "committed",
    canRollback: ROLLBACKABLE[m.entity] === true && created.length > 0 && m.status === "committed",
    committedAt: m.committedAt,
  };
}
