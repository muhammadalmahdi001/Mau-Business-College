// A45 AI099 — AI usage exports: the call log is exported as CSV or JSON with users replaced by a salted pseudonym, capped in size, limited to a year at a time, and recorded so every export is accountable.
import { prisma } from "./prisma.js";
import { EXPORT_COLUMNS, userRef, exportFilterProblem } from "./a45-ai-rules.js";
import {
  fail,
  audit,
  mustViewAi,
  getPolicy,
  setPolicy,
  bounded,
  type Actor,
} from "./a45-ai-kit.js";
import { randomBytes } from "node:crypto";

const saltOf = async (actor: Actor) => {
  let s = await getPolicy<string | null>("export_salt", null);
  if (!s) {
    s = randomBytes(12).toString("hex");
    await setPolicy(actor, "export_salt", s);
  }
  return s;
};
export async function build(
  actor: Actor,
  f: {
    from?: Date;
    to?: Date;
    courseId?: string;
    feature?: string;
    maxRows?: number;
    identified?: boolean;
  },
) {
  mustViewAi(actor);
  const bad = exportFilterProblem(f);
  if (bad) fail(400, bad);
  const identified = !!f.identified;
  if (identified && !["SUPER_ADMIN", "AUDITOR"].includes(actor.role))
    fail(403, "Only a super administrator or auditor may export identified usage.");
  const max = bounded(f.maxRows, 5000, 1, 20_000);
  const to = f.to ?? new Date();
  const from = f.from ?? new Date(to.getTime() - 30 * 86_400_000);
  const rows = await prisma.a45AiCallLog.findMany({
    where: {
      createdAt: { gte: from, lte: to },
      ...(f.courseId ? { courseId: f.courseId } : {}),
      ...(f.feature ? { feature: f.feature } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: max + 1,
  });
  const truncated = rows.length > max;
  const use = rows.slice(0, max);
  const salt = await saltOf(actor);
  const table = {
    title: "AI usage",
    generatedAt: new Date(),
    columns: EXPORT_COLUMNS,
    rows: use.map((r) => ({
      createdAt: r.createdAt.toISOString(),
      userRef: identified ? r.userId : userRef(r.userId, salt),
      role: r.role,
      feature: r.feature,
      courseId: r.courseId ?? "",
      modelId: r.modelId,
      outcome: r.outcome,
      promptTokens: r.promptTokens,
      responseTokens: r.responseTokens,
      cost: r.costEstimate ?? "",
    })),
  };
  const rec = await prisma.a45AiExport.create({
    data: {
      requestedById: actor.id,
      filters: JSON.parse(
        JSON.stringify({
          from,
          to,
          courseId: f.courseId ?? null,
          feature: f.feature ?? null,
          identified,
        }),
      ),
      rowCount: use.length,
      format: "table",
    },
  });
  await audit(actor.id, "ai.usage.export", "A45AiExport", rec.id, { rows: use.length, identified });
  return { table, rowCount: use.length, truncated, exportId: rec.id };
}
export async function history(actor: Actor, limit = 50) {
  mustViewAi(actor);
  return prisma.a45AiExport.findMany({
    orderBy: { createdAt: "desc" },
    take: bounded(limit, 50, 1, 200),
  });
}
