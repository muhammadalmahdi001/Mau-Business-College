// A36 FIL021 — folders for the file library: create, rename, move (cycle- and depth-checked), delete when empty, and file a document into a folder. Each person has their own tree; course folders belong to the course's teachers.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  folderNameProblem,
  moveProblem,
  pathOf,
  MAX_FOLDER_DEPTH,
  depthOf,
} from "./a36-fil-rules.js";
import { assetOf, mayManage, metaOf, touch, FILE_ADMIN, type Actor } from "./file-core.js";
import { canTeachCourse } from "./course-access.js";
const nodesFor = async (ownerUserId: string, courseId: string | null) =>
  (
    await prisma.fileFolder.findMany({
      where: courseId ? { courseId } : { ownerUserId, courseId: null },
      take: 2000,
    })
  ).map((f) => ({ id: f.id, parentId: f.parentId, name: f.name }));
async function folderOf(actor: Actor, id: string) {
  const f =
    (await prisma.fileFolder.findUnique({ where: { id } })) ?? fail(404, "Folder not found.");
  if (
    f.ownerUserId !== actor.id &&
    !FILE_ADMIN.includes(actor.role) &&
    !(f.courseId && (await canTeachCourse(actor, f.courseId)))
  )
    fail(403, "That isn't your folder.");
  return f;
}
export async function createFolder(
  actor: Actor,
  name: string,
  parentId: string | null,
  courseId: string | null,
) {
  const bad = folderNameProblem(name);
  if (bad) return fail(400, bad);
  if (courseId && !FILE_ADMIN.includes(actor.role) && !(await canTeachCourse(actor, courseId)))
    return fail(403, "You don't teach this course.");
  let owner = actor.id;
  let course = courseId;
  if (parentId) {
    const p = await folderOf(actor, parentId);
    owner = p.ownerUserId;
    course = p.courseId;
  }
  const nodes = await nodesFor(owner, course);
  if (depthOf(nodes, parentId) >= MAX_FOLDER_DEPTH)
    return fail(400, `Folders can be at most ${MAX_FOLDER_DEPTH} levels deep.`);
  if (
    nodes.some((n) => n.parentId === parentId && n.name.toLowerCase() === name.trim().toLowerCase())
  )
    return fail(409, "A folder with this name already exists here.");
  const f = await prisma.fileFolder.create({
    data: { name: name.trim(), parentId, ownerUserId: owner, courseId: course },
  });
  await audit(actor.id, "FILE_FOLDER_CREATED", "FileFolder", f.id);
  return f;
}
export async function renameFolder(actor: Actor, id: string, name: string) {
  const f = await folderOf(actor, id);
  const bad = folderNameProblem(name);
  if (bad) return fail(400, bad);
  const nodes = await nodesFor(f.ownerUserId, f.courseId);
  if (
    nodes.some(
      (n) =>
        n.id !== id &&
        n.parentId === f.parentId &&
        n.name.toLowerCase() === name.trim().toLowerCase(),
    )
  )
    return fail(409, "A folder with this name already exists here.");
  return prisma.fileFolder.update({ where: { id }, data: { name: name.trim() } });
}
export async function moveFolder(actor: Actor, id: string, newParentId: string | null) {
  const f = await folderOf(actor, id);
  if (newParentId) {
    const p = await folderOf(actor, newParentId);
    if (p.ownerUserId !== f.ownerUserId || p.courseId !== f.courseId)
      return fail(400, "A folder can only move within its own tree.");
  }
  const bad = moveProblem(await nodesFor(f.ownerUserId, f.courseId), id, newParentId);
  if (bad) return fail(400, bad);
  return prisma.fileFolder.update({ where: { id }, data: { parentId: newParentId } });
}
export async function deleteFolder(actor: Actor, id: string) {
  await folderOf(actor, id);
  if (await prisma.fileFolder.count({ where: { parentId: id } }))
    return fail(409, "Move or delete the sub-folders first.");
  if (await prisma.fileMeta.count({ where: { folderId: id, deletedAt: null } }))
    return fail(409, "The folder still holds files. Move them out first.");
  await prisma.fileFolder.delete({ where: { id } });
  await audit(actor.id, "FILE_FOLDER_DELETED", "FileFolder", id);
  return { deleted: true };
}
export async function folderTree(actor: Actor, courseId?: string) {
  if (courseId && !FILE_ADMIN.includes(actor.role) && !(await canTeachCourse(actor, courseId)))
    return fail(403, "You don't teach this course.");
  const nodes = await nodesFor(actor.id, courseId ?? null);
  return nodes
    .map((n) => ({ ...n, path: pathOf(nodes, n.id) }))
    .sort((a, b) => a.path.localeCompare(b.path));
}
export async function fileIntoFolder(actor: Actor, assetId: string, folderId: string | null) {
  const a = await assetOf(assetId);
  if (!(await mayManage(actor, a))) return fail(403, "You can't manage this file.");
  if (folderId) {
    const f = await folderOf(actor, folderId);
    if (f.courseId && f.courseId !== a.courseId)
      return fail(400, "That folder belongs to a different course.");
  }
  await metaOf(assetId);
  return prisma.fileMeta.update({ where: { assetId }, data: { folderId, ...touch() } });
}
export async function folderContents(actor: Actor, folderId: string) {
  await folderOf(actor, folderId);
  const metas = await prisma.fileMeta.findMany({ where: { folderId, deletedAt: null }, take: 500 });
  const assets = await prisma.mediaAsset.findMany({
    where: { id: { in: metas.map((m) => m.assetId) } },
    select: { id: true, originalName: true, kind: true, sizeBytes: true },
  });
  return {
    folders: await prisma.fileFolder.findMany({
      where: { parentId: folderId },
      orderBy: { name: "asc" },
    }),
    files: assets,
  };
}
