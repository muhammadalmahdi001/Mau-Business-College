// A36 FIL — shared helpers for the file-library services: load an asset, find-or-create its FileMeta, decide who manages / views it.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { canAccessCourseContent, canTeachCourse } from "./course-access.js";
export type Actor = { id: string; role: string };
export const FILE_ADMIN = ["SUPER_ADMIN", "ICT_ADMIN"];
export const FILE_OVERSIGHT = [...FILE_ADMIN, "QA_OFFICER", "PRINCIPAL", "AUDITOR", "REGISTRAR"];
export async function assetOf(id: string) {
  return (await prisma.mediaAsset.findUnique({ where: { id } })) ?? fail(404, "File not found.");
}
export async function metaOf(assetId: string, defaults: { category?: string } = {}) {
  const m = await prisma.fileMeta.findUnique({ where: { assetId } });
  if (m) return m;
  return prisma.fileMeta
    .create({ data: { assetId, category: defaults.category ?? "other" } })
    .catch(async () => (await prisma.fileMeta.findUnique({ where: { assetId } }))!);
}
export async function mayManage(
  actor: Actor,
  a: { ownerUserId: string; courseId: string | null },
): Promise<boolean> {
  return (
    a.ownerUserId === actor.id ||
    FILE_ADMIN.includes(actor.role) ||
    (!!a.courseId && (await canTeachCourse(actor, a.courseId)))
  );
}
export async function mayView(
  actor: Actor,
  a: { ownerUserId: string; courseId: string | null },
): Promise<boolean> {
  return (
    (await mayManage(actor, a)) ||
    FILE_OVERSIGHT.includes(actor.role) ||
    (!!a.courseId && (await canAccessCourseContent(actor, a.courseId)))
  );
}
export async function managedAsset(actor: Actor, id: string) {
  const a = await assetOf(id);
  if (!(await mayManage(actor, a))) fail(403, "You can't manage this file.");
  return a;
}
export const touch = () => ({ updatedAt: new Date() });
