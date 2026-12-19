// A44 COL022 — collaborative document integration: a group attaches shared documents (Google Docs, OneDrive, Notion, Miro and similar) from approved sites; each becomes a safe sandboxed embed and counts as a contribution when members mark an edit.
import { prisma } from "./prisma.js";
import { sharedDocProblems } from "./a44-col-rules.js";
import { fail, audit, mustWriteGroup, mustBeInGroup, type Actor } from "./a44-kit.js";
import { embedFor, iframeHtml } from "./a43-cnt-rules.js";
import { auto } from "./group-contribution-records-service.js";

export async function add(actor: Actor, groupId: string, title: string, url: string) {
  await mustWriteGroup(actor, groupId);
  const p = sharedDocProblems(url);
  if (p.length) fail(400, p[0]);
  if (title.trim().length < 2) fail(400, "Give the document a title.");
  const count = await prisma.a44WorkItem.count({ where: { groupId, kind: "document" } });
  if (count >= 30) fail(409, "A group can hold at most 30 shared documents.");
  const row = await prisma.a44WorkItem.create({
    data: { groupId, kind: "document", title: title.trim(), url, createdById: actor.id },
  });
  await auto(groupId, actor.id, "file", row.id);
  await audit(actor.id, "col.shared_doc.add", "A44WorkItem", row.id, { groupId });
  return row;
}
export async function list(actor: Actor, groupId: string) {
  await mustBeInGroup(actor, groupId);
  const rows = await prisma.a44WorkItem.findMany({
    where: { groupId, kind: "document" },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return rows.map((r) => {
    let embed: string | null = null;
    try {
      embed = iframeHtml(embedFor("document", r.url ?? ""), r.title);
    } catch {
      embed = null;
    }
    return {
      id: r.id,
      title: r.title,
      url: r.url,
      embedHtml: embed,
      addedBy: r.createdById,
      addedAt: r.createdAt,
    };
  });
}
export async function markEdited(actor: Actor, itemId: string, note?: string) {
  const it = await prisma.a44WorkItem.findUnique({ where: { id: itemId } });
  if (!it || it.kind !== "document") return fail(404, "Document not found.");
  const { member } = await mustWriteGroup(actor, it.groupId);
  if (!member) fail(403, "Only members log edits.");
  await auto(it.groupId, actor.id, "document_edit", it.id);
  await prisma.a44WorkItem.update({
    where: { id: it.id },
    data: { body: note?.slice(0, 300) ?? it.body },
  });
  return { logged: true };
}
export async function remove(actor: Actor, itemId: string) {
  const it = await prisma.a44WorkItem.findUnique({ where: { id: itemId } });
  if (!it || it.kind !== "document") return fail(404, "Document not found.");
  const { staff } = await mustWriteGroup(actor, it.groupId);
  if (it.createdById !== actor.id && !staff)
    fail(403, "Only the person who added it or a trainer can remove it.");
  await prisma.a44WorkItem.delete({ where: { id: it.id } });
  return { removed: true };
}
