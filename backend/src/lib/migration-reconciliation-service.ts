// A37 DATA035 — migration reconciliation. The old system's extract (rows with the entity's key column and compared fields) is compared with what the platform holds:
// counts, keys missing on either side and a content checksum over the compared fields, so "same count, different data" is caught too.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { migrationVerdict, reconcile, type Reconciled } from "./a37-data-rules.js";
const ROLES = ["SUPER_ADMIN", "REGISTRAR", "ICT_ADMIN", "AUDITOR", "QA_OFFICER"];
type Spec = { key: string; fields: string[]; load: () => Promise<Record<string, unknown>[]> };
export const SPECS: Record<string, Spec> = {
  students: {
    key: "admissionNumber",
    fields: ["admissionNumber", "studentNumber", "fullName", "intake", "studyMode"],
    load: async () =>
      prisma.student.findMany({
        select: {
          admissionNumber: true,
          studentNumber: true,
          fullName: true,
          intake: true,
          studyMode: true,
        },
        take: 50_000,
      }),
  },
  units: {
    key: "code",
    fields: ["code", "title", "semester", "creditHours"],
    load: async () =>
      prisma.unit.findMany({
        select: { code: true, title: true, semester: true, creditHours: true },
        take: 50_000,
      }),
  },
  trainers: {
    key: "email",
    fields: ["email", "fullName", "staffNumber"],
    load: async () =>
      (
        await prisma.trainer.findMany({
          select: { fullName: true, staffNumber: true, user: { select: { email: true } } },
          take: 50_000,
        })
      ).map((t) => ({ email: t.user.email, fullName: t.fullName, staffNumber: t.staffNumber })),
  },
  courses: {
    key: "key",
    fields: ["key", "title"],
    load: async () =>
      (
        (await prisma.course.findMany({
          select: { title: true, unit: { select: { code: true } } },
          take: 50_000,
        } as never)) as unknown as { title: string; unit: { code: string } }[]
      ).map((c) => ({ key: `${c.unit.code}|${c.title}`.toLowerCase(), title: c.title })),
  },
};
const norm = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const project = (rows: Record<string, unknown>[], fields: string[], lower: boolean) =>
  rows.map((r) =>
    Object.fromEntries(
      fields.map((f) => [f, lower && f === "key" ? norm(r[f]).toLowerCase() : norm(r[f])]),
    ),
  );
export async function run(
  actor: { id: string; role: string },
  sourceLabel: string,
  extracts: Record<string, Record<string, unknown>[]>,
) {
  if (!ROLES.includes(actor.role)) return fail(403, "Not allowed to reconcile a migration.");
  const entities = Object.keys(extracts);
  if (!entities.length) return fail(400, "Send at least one entity's extract.");
  const unknown = entities.filter((e) => !SPECS[e]);
  if (unknown.length)
    return fail(
      400,
      `Unknown entity: ${unknown.join(", ")}. Use: ${Object.keys(SPECS).join(", ")}.`,
    );
  const recs: Reconciled[] = [];
  for (const e of entities) {
    const s = SPECS[e];
    if (extracts[e].length > 50_000)
      return fail(400, `${e}: at most 50,000 rows per reconciliation.`);
    recs.push(
      reconcile(
        e,
        project(extracts[e], s.fields, true),
        project(await s.load(), s.fields, true),
        s.key,
      ),
    );
  }
  const verdict = migrationVerdict([], recs);
  const row = await prisma.migrationReport.create({
    data: {
      kind: "reconciliation",
      verdict,
      findings: [] as never,
      reconciliation: recs as never,
      sourceLabel: sourceLabel.slice(0, 120),
      createdById: actor.id,
    },
  });
  return {
    id: row.id,
    verdict,
    entities: recs.map((r) => ({
      entity: r.entity,
      status: r.status,
      sourceCount: r.sourceCount,
      targetCount: r.targetCount,
      missingInTarget: r.missingInTarget,
      unexpectedInTarget: r.unexpectedInTarget,
      checksumsEqual: r.sourceChecksum === r.targetChecksum,
    })),
  };
}
export const history = async (actor: { role: string }) =>
  ROLES.includes(actor.role)
    ? prisma.migrationReport.findMany({
        where: { kind: "reconciliation" },
        orderBy: { createdAt: "desc" },
        take: 30,
        select: {
          id: true,
          verdict: true,
          sourceLabel: true,
          createdAt: true,
          reconciliation: true,
        },
      })
    : fail(403, "Not allowed.");
