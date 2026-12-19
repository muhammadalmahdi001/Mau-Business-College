// A46 INTG027 — external assessment-system integration: an external system registered by an administrator posts batches of results signed with its own key (HMAC over timestamp and body, five-minute window). Each result is checked (ids, score within range, student found by student or admission number) and stored once per source and external id, so resending a batch never duplicates; unmatched students and bad rows are kept as rejected with the reason; staff approve matched results. Needs EXT_ASSESS_MASTER_KEY.
import { prisma } from "./prisma.js";
import { fail, audit, mustBeRole, j, type Actor } from "./a44-kit.js";
import { env, notConfigured } from "./a45-intg-kit.js";
import {
  sourceKey,
  sha256,
  verifyExt,
  extResultProblem,
  percent,
  type ExtResult,
} from "./a46-intg-rules.js";

const ADMIN = ["SUPER_ADMIN", "ICT_ADMIN"] as const,
  REVIEW = ["SUPER_ADMIN", "EXAMINATION_OFFICER", "REGISTRAR"] as const;
const master = () =>
  env("EXT_ASSESS_MASTER_KEY") ||
  notConfigured("External assessment import", "EXT_ASSESS_MASTER_KEY");
export async function createSource(actor: Actor, name: string) {
  mustBeRole(actor, ADMIN, "Only administrators register external systems.");
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(name))
    return fail(400, "Name: 2 to 41 lower-case letters, digits or hyphens.");
  const key = sourceKey(master(), name);
  const row = await prisma.a46ExtAssessSource
    .create({ data: { name, secretHash: sha256(key), createdById: actor.id } })
    .catch(() => null);
  if (!row) return fail(409, "That name is taken.");
  await audit(actor.id, "extassess.source.create", "A46ExtAssessSource", row.id, { name });
  return {
    id: row.id,
    name,
    signingKey: key,
    note: "Copy the signing key now; it is derived and can be shown again only to an administrator by rotating the master key.",
  };
}
export async function sources(actor: Actor) {
  mustBeRole(actor, [...ADMIN, ...REVIEW], "Not for your role.");
  return prisma.a46ExtAssessSource.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true, status: true, createdAt: true },
    take: 100,
  });
}
export async function setStatus(actor: Actor, id: string, status: "active" | "disabled") {
  mustBeRole(actor, ADMIN, "Only administrators change sources.");
  return prisma.a46ExtAssessSource.update({ where: { id }, data: { status } });
}
/** Public, signed. Headers: x-source, x-timestamp, x-signature. */
export async function ingest(
  rawBody: string,
  h: { source?: string; timestamp?: string; signature?: string },
  now = new Date(),
) {
  const m = master();
  if (!h.source || !h.timestamp || !h.signature) return fail(401, "Missing signature headers.");
  const src = await prisma.a46ExtAssessSource.findUnique({ where: { name: h.source } });
  if (!src || src.status !== "active") return fail(401, "Unknown or disabled source.");
  if (
    !verifyExt(
      sourceKey(m, src.name),
      rawBody,
      h.timestamp,
      h.signature,
      Math.floor(now.getTime() / 1000),
    )
  )
    return fail(401, "Bad signature.");
  let body: { results?: ExtResult[] };
  try {
    body = JSON.parse(rawBody);
  } catch {
    return fail(400, "The body is not JSON.");
  }
  const list = body.results;
  if (!Array.isArray(list) || !list.length || list.length > 500)
    return fail(400, "Send 1 to 500 results.");
  let received = 0,
    duplicate = 0,
    rejected = 0;
  const reasons: { externalId: string; reason: string }[] = [];
  for (const r of list) {
    const bad = extResultProblem(r);
    const ext =
      String(r?.externalId ?? "").slice(0, 100) || `row-${received + duplicate + rejected}`;
    const stu = !bad
      ? await prisma.student.findFirst({
          where: { OR: [{ studentNumber: r.studentRef }, { admissionNumber: r.studentRef }] },
          select: { id: true },
        })
      : null;
    const problem = bad ?? (stu ? null : "No student has that number.");
    const unit =
      !problem && r.unitCode
        ? await prisma.unit.findFirst({ where: { code: r.unitCode }, select: { id: true } })
        : null;
    try {
      await prisma.a46ExtAssessResult.create({
        data: {
          sourceId: src.id,
          externalId: ext,
          studentRef: String(r?.studentRef ?? "").slice(0, 60),
          unitId: unit?.id ?? null,
          score: Number(r?.score) || 0,
          maxScore: Number(r?.maxScore) || 1,
          status: problem ? "rejected" : "received",
          payload: j({ ...r, ...(problem ? { problem } : { studentId: stu!.id }) }),
        },
      });
      if (problem) {
        rejected++;
        reasons.push({ externalId: ext, reason: problem });
      } else received++;
    } catch {
      duplicate++;
    }
  }
  await audit(null, "extassess.ingest", "A46ExtAssessSource", src.id, {
    received,
    duplicate,
    rejected,
  });
  return { received, duplicate, rejected, reasons: reasons.slice(0, 50) };
}
export async function results(actor: Actor, q: { status?: string; sourceId?: string } = {}) {
  mustBeRole(actor, REVIEW, "Only the registry and examination office see external results.");
  const rows = await prisma.a46ExtAssessResult.findMany({
    where: { status: q.status ?? "received", ...(q.sourceId ? { sourceId: q.sourceId } : {}) },
    orderBy: { receivedAt: "desc" },
    take: 500,
  });
  return rows.map((r) => ({
    id: r.id,
    sourceId: r.sourceId,
    externalId: r.externalId,
    studentRef: r.studentRef,
    score: r.score,
    maxScore: r.maxScore,
    percent: percent(r),
    status: r.status,
    problem: (r.payload as { problem?: string }).problem ?? null,
    receivedAt: r.receivedAt,
  }));
}
export async function review(actor: Actor, id: string, decision: "approved" | "rejected") {
  mustBeRole(actor, REVIEW, "Only the registry and examination office approve external results.");
  const r = await prisma.a46ExtAssessResult.findUnique({ where: { id } });
  if (!r) return fail(404, "Result not found.");
  if (r.status !== "received") return fail(409, `A ${r.status} result cannot be reviewed.`);
  const row = await prisma.a46ExtAssessResult.update({
    where: { id },
    data: { status: decision, reviewedById: actor.id },
  });
  await audit(actor.id, `extassess.${decision}`, "A46ExtAssessResult", id, {});
  return row;
}
