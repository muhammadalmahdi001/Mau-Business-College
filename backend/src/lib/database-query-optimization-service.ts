// A39 PERF003 — database query optimisation. Reads the Prisma data model, lists the fields that are normally filtered on (foreign keys, status, dates, keys) but have no index, and ranks models by the slow queries recorded in SlowQueryLog. The output is advice for a developer; no index is created automatically. Falls back to parsing prisma/schema.prisma when the generated client does not expose the model.
import fs from "node:fs";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import {
  parseSchemaModels,
  unindexedCandidates,
  worstModels,
  type ModelInfo,
} from "./a39-perf-rules.js";
const READ = ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR"];
export function loadModels(): ModelInfo[] {
  try {
    const dm = (
      Prisma as unknown as {
        dmmf?: {
          datamodel: {
            models: {
              name: string;
              fields: { name: string; kind: string; isId: boolean; isUnique: boolean }[];
              primaryKey: { fields: string[] } | null;
              uniqueFields: string[][];
            }[];
          };
        };
      }
    ).dmmf?.datamodel;
    if (dm?.models?.length)
      return dm.models.map((m) => ({
        name: m.name,
        fields: m.fields.filter((f) => f.kind !== "object").map((f) => f.name),
        indexed: [],
        ids: m.fields.filter((f) => f.isId).map((f) => f.name),
        uniques: [...m.uniqueFields, ...m.fields.filter((f) => f.isUnique).map((f) => [f.name])],
      }));
  } catch {
    /* fall through */
  }
  for (const p of [
    path.resolve(process.cwd(), "prisma/schema.prisma"),
    path.resolve(process.cwd(), "backend/prisma/schema.prisma"),
  ])
    if (fs.existsSync(p)) return parseSchemaModels(fs.readFileSync(p, "utf8"));
  return [];
}
export async function advice(actor: { role: string }, days = 14, now = new Date()) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const models = loadModels();
  if (!models.length) return fail(503, "The data model could not be read on this server.");
  const slow = await prisma.slowQueryLog.findMany({
    where: { at: { gte: new Date(now.getTime() - days * 86_400_000) } },
    take: 5000,
  });
  const worst = worstModels(slow),
    byName = new Map(models.map((m) => [m.name.toLowerCase(), m]));
  return {
    modelsRead: models.length,
    slowQueriesSeen: slow.length,
    worst: worst
      .slice(0, 15)
      .map((w) => ({
        ...w,
        unindexedFields: byName.get(w.model.toLowerCase())
          ? unindexedCandidates(byName.get(w.model.toLowerCase())!)
          : [],
      })),
    modelsWithGaps: models
      .map((m) => ({ model: m.name, fields: unindexedCandidates(m) }))
      .filter((m) => m.fields.length)
      .slice(0, 100),
  };
}
