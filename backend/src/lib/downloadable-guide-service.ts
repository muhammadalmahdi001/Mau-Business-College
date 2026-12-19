// A39 ONB018 — downloadable user guides. A downloadable guide is a help article of kind "download" pointing at an uploaded file (PDF, Word, Excel, PowerPoint, text or Markdown) or an https address; learners see the guides meant for their role and each download is counted so staff know which guides are used. Replacing the file bumps the version and keeps the old one in the revision history.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { articleProblem } from "./a39-onb-rules.js";
import {
  HELP_AUTHORS,
  listPublished,
  open as openArticle,
  save,
  setStatus,
  type Actor,
} from "./help-article-kit.js";
export type GuideInput = {
  slug: string;
  title: string;
  summary: string;
  format: string;
  mediaUrl?: string;
  mediaAssetId?: string;
  audience?: string[];
  note?: string;
};
export async function addGuide(actor: Actor, g: GuideInput) {
  const input = {
    slug: g.slug,
    kind: "download",
    title: g.title,
    summary: g.summary,
    body: g.summary + " (download)",
    audience: g.audience,
    mediaUrl: g.mediaUrl ?? null,
    mediaAssetId: g.mediaAssetId ?? null,
    format: g.format,
  };
  const bad = articleProblem(input);
  if (bad) return fail(400, bad);
  if (
    g.mediaAssetId &&
    !(await prisma.mediaAsset.findUnique({ where: { id: g.mediaAssetId }, select: { id: true } }))
  )
    return fail(404, "That uploaded file was not found.");
  return save(actor, input, g.note ?? "Guide added");
}
export const publish = (actor: Actor, slug: string) => setStatus(actor, slug, "published");
export const list = async (user: Actor) =>
  (await listPublished(user.role, "download")).map((a) => ({
    slug: a.slug,
    title: a.title,
    summary: a.summary,
    format: a.format,
    version: a.version,
    updatedAt: a.updatedAt,
  }));
export async function download(user: Actor, slug: string) {
  const a = await openArticle(user, slug, ["download"]);
  await audit(user.id, "HELP_GUIDE_DOWNLOADED", "HelpArticle", (a as { id: string }).id, { slug });
  const art = a as {
    mediaUrl: string | null;
    mediaAssetId: string | null;
    format: string | null;
    title: string;
  };
  return {
    title: art.title,
    format: art.format,
    url: art.mediaUrl ?? `/api/media/${art.mediaAssetId}`,
  };
}
export async function usage(actor: { role: string }, days = 90, now = new Date()) {
  if (!HELP_AUTHORS.includes(actor.role)) return fail(403, "Not allowed.");
  const logs = await prisma.auditLog.findMany({
    where: {
      action: "HELP_GUIDE_DOWNLOADED",
      createdAt: { gte: new Date(now.getTime() - days * 86_400_000) },
    },
    select: { entityId: true },
    take: 20_000,
  });
  const by = new Map<string, number>();
  for (const l of logs) by.set(l.entityId, (by.get(l.entityId) ?? 0) + 1);
  const arts = await prisma.helpArticle.findMany({
    where: { id: { in: [...by.keys()] } },
    select: { id: true, slug: true, title: true },
  });
  return arts
    .map((a) => ({ slug: a.slug, title: a.title, downloads: by.get(a.id) ?? 0 }))
    .sort((x, y) => y.downloads - x.downloads);
}
