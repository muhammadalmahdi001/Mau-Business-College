// A37 REG003 — requirement version tracking. Each time a requirement's wording, regulator, category, mandatory flag or source edition changes, a numbered revision (a full snapshot plus a field-by-field
// change list and the reason) is stored; versions can be compared. A substantive change (wording, mandatory flag, source edition, effective date) sends the requirement back for re-review: its status
// becomes "in_progress" if it was "met", and the owner is told. The first revision is taken automatically when a requirement is first versioned.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import {
  diffSnapshots,
  needsReReview,
  revisionProblem,
  versionLabel,
  type Snapshot,
} from "./a37-reg-rules.js";
import { mayRead, mayWrite, requirementOrFail, snapshotOf } from "./reg-core-37.js";
const latest = (requirementId: string) =>
  prisma.requirementRevision.findFirst({ where: { requirementId }, orderBy: { version: "desc" } });
/** Called by the register's edit route AFTER the update, with the snapshot from before it. Never blocks the edit. */
export async function recordChange(
  actor: { id: string; role: string },
  requirementId: string,
  before: Snapshot,
  note = "Edited in the compliance register",
) {
  try {
    const r = await requirementOrFail(requirementId),
      after = snapshotOf(r),
      changes = diffSnapshots(before, after);
    let prev = await latest(requirementId);
    if (!prev)
      prev = await prisma.requirementRevision.create({
        data: {
          requirementId,
          version: 1,
          snapshot: before as never,
          changes: [] as never,
          changeNote: "Initial version",
          createdById: actor.id,
        },
      });
    if (!changes.length) return null;
    const row = await prisma.requirementRevision.create({
      data: {
        requirementId,
        version: prev.version + 1,
        snapshot: after as never,
        changes: changes as never,
        changeNote: note.slice(0, 300),
        createdById: actor.id,
      },
    });
    if (needsReReview(changes.map((c) => c.field))) {
      if (r.status === "met")
        await prisma.complianceRequirement.update({
          where: { id: requirementId },
          data: { status: "in_progress" },
        });
      for (const o of await prisma.requirementOwner.findMany({
        where: { requirementId, endedAt: null },
        select: { userId: true },
      }))
        await notify(
          o.userId,
          "A requirement you own changed",
          `${r.requirement.slice(0, 100)} — ${versionLabel(row.version)}; re-review needed.`,
        );
    }
    return row;
  } catch {
    return null;
  }
}
export async function record(
  actor: { id: string; role: string },
  requirementId: string,
  note: string,
) {
  if (!mayWrite(actor.role)) return fail(403, "Not allowed.");
  const r = await requirementOrFail(requirementId),
    prev = await latest(requirementId),
    cur = snapshotOf(r);
  const changes = prev
    ? diffSnapshots(prev.snapshot as unknown as Snapshot, cur)
    : [{ field: "initial", from: null, to: "first version" }];
  const bad = revisionProblem(changes.length, note);
  if (bad) return fail(400, bad);
  const row = await prisma.requirementRevision.create({
    data: {
      requirementId,
      version: (prev?.version ?? 0) + 1,
      snapshot: cur as never,
      changes: changes as never,
      changeNote: note.trim(),
      createdById: actor.id,
    },
  });
  await audit(actor.id, "REQUIREMENT_VERSION_RECORDED", "ComplianceRequirement", requirementId, {
    version: row.version,
  });
  return row;
}
export async function history(actor: { role: string }, requirementId: string) {
  if (!mayRead(actor.role)) return fail(403, "Not allowed.");
  return (
    await prisma.requirementRevision.findMany({
      where: { requirementId },
      orderBy: { version: "desc" },
      take: 100,
    })
  ).map((v) => ({
    version: v.version,
    label: versionLabel(v.version),
    changes: v.changes,
    note: v.changeNote,
    by: v.createdById,
    at: v.createdAt,
  }));
}
export async function compare(
  actor: { role: string },
  requirementId: string,
  a: number,
  b: number,
) {
  if (!mayRead(actor.role)) return fail(403, "Not allowed.");
  const [x, y] = await Promise.all([
    prisma.requirementRevision.findUnique({
      where: { requirementId_version: { requirementId, version: a } },
    }),
    prisma.requirementRevision.findUnique({
      where: { requirementId_version: { requirementId, version: b } },
    }),
  ]);
  if (!x || !y) return fail(404, "One of those versions does not exist.");
  return {
    from: versionLabel(a),
    to: versionLabel(b),
    changes: diffSnapshots(x.snapshot as unknown as Snapshot, y.snapshot as unknown as Snapshot),
  };
}
export const currentVersion = async (requirementId: string) =>
  (await latest(requirementId))?.version ?? 0;
