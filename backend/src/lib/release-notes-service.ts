// A41 REL009 — release notes. Notes are entered per release by category (feature, improvement, fix, security, migration, breaking, deprecation) with an audience (staff or public); the service renders them as markdown for staff (everything) or the public (public notes only) and refuses to send a release for approval without at least one note. Notes lock once the release is deployed.
import { prisma } from "./prisma.js";
import { noteProblem, notesReady, renderNotes } from "./a41-rel-rules.js";
import { fail, type Actor } from "./a41-kit.js";
import { mustManage, mustRead, releaseOf } from "./release-kit.js";
import { append } from "./deployment-audit-record-service.js";
export async function add(
  actor: Actor,
  releaseId: string,
  o: { category: string; text: string; audience?: string },
) {
  mustManage(actor);
  const r = await releaseOf(releaseId);
  if (["deployed", "rolled_back"].includes(r.status))
    return fail(409, "Notes are locked once a release is deployed.");
  const bad = noteProblem(o.category, o.text);
  if (bad) return fail(400, bad);
  const dup = await prisma.releaseNoteEntry.findFirst({
    where: {
      releaseId,
      category: o.category,
      text: { equals: o.text.trim(), mode: "insensitive" },
    },
  });
  if (dup) return fail(409, "That note is already there.");
  const row = await prisma.releaseNoteEntry.create({
    data: {
      releaseId,
      category: o.category,
      text: o.text.trim(),
      audience: o.audience === "public" ? "public" : "staff",
      createdById: actor.id,
    },
  });
  await append(actor.id, "RELEASE_NOTE_ADDED", { releaseId, detail: { category: o.category } });
  return row;
}
export async function remove(actor: Actor, noteId: string) {
  mustManage(actor);
  const n = await prisma.releaseNoteEntry.findUnique({ where: { id: noteId } });
  if (!n) return fail(404, "Note not found.");
  const r = await releaseOf(n.releaseId);
  if (["deployed", "rolled_back"].includes(r.status))
    return fail(409, "Notes are locked once a release is deployed.");
  await prisma.releaseNoteEntry.delete({ where: { id: noteId } });
  return { removed: true };
}
export async function render(actor: Actor | null, releaseId: string, audience: "staff" | "public") {
  if (audience === "staff") {
    if (!actor) return fail(401, "Sign in.");
    mustRead(actor);
  }
  const r = await releaseOf(releaseId);
  if (audience === "public" && !["deployed"].includes(r.status))
    return fail(404, "Release notes are public after deployment.");
  const entries = await prisma.releaseNoteEntry.findMany({
    where: { releaseId },
    orderBy: { createdAt: "asc" },
    take: 500,
  });
  return {
    version: r.version,
    markdown: renderNotes(r, entries, audience),
    count: entries.filter((e) => audience === "staff" || e.audience === "public").length,
  };
}
export async function ready(releaseId: string) {
  const n = await prisma.releaseNoteEntry.count({ where: { releaseId } });
  return notesReady(n ? [{ category: "x" }] : []);
}
export async function publicList() {
  const rows = await prisma.releaseRecord.findMany({
    where: { status: "deployed" },
    orderBy: { deployedAt: "desc" },
    take: 20,
    select: { id: true, version: true, summary: true, deployedAt: true },
  });
  return rows;
}
