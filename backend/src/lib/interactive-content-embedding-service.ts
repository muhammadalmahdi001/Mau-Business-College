// A43 CNT018 — interactive content embedding: H5P, GeoGebra, PhET, Desmos, Wordwall, Genially and YouTube are turned into a sandboxed, titled frame on a lesson.
import { prisma } from "./prisma.js";
import { embedFor, iframeHtml } from "./a43-cnt-rules.js";
import { mustTeachLesson, mustSeeLesson, fail, type Actor } from "./a43-kit.js";
const KIND = "interactive" as const;
export const check = (url: string) => {
  try {
    const e = embedFor(KIND, url);
    return { ok: true, ...e };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
};
export async function add(actor: Actor, lessonId: string, input: { url: string; title: string }) {
  await mustTeachLesson(actor, lessonId);
  let e;
  try {
    e = embedFor(KIND, input.url);
  } catch (x) {
    return fail(400, (x as Error).message);
  }
  const position = await prisma.a43ContentEmbed.count({ where: { lessonId } });
  if (position >= 30) fail(409, "A lesson can have at most 30 embeds.");
  return prisma.a43ContentEmbed.create({
    data: {
      lessonId,
      kind: KIND,
      provider: e.provider,
      url: input.url,
      embedUrl: e.embedUrl,
      title: input.title.trim().slice(0, 150) || "Interactive activity",
      width: e.width,
      height: e.height,
      sandbox: e.sandbox,
      position,
      createdById: actor.id,
    },
  });
}
export async function list(actor: Actor, lessonId: string) {
  await mustSeeLesson(actor, lessonId);
  const rows = await prisma.a43ContentEmbed.findMany({
    where: { lessonId, kind: KIND },
    orderBy: { position: "asc" },
  });
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    provider: r.provider,
    url: r.url,
    html: iframeHtml(
      {
        kind: KIND,
        provider: r.provider,
        embedUrl: r.embedUrl,
        sandbox: r.sandbox,
        width: r.width ?? 960,
        height: r.height ?? 720,
      },
      r.title,
    ),
  }));
}
export async function remove(actor: Actor, id: string) {
  const r = await prisma.a43ContentEmbed.findUnique({ where: { id } });
  if (!r || r.kind !== KIND) return fail(404, "Embed not found.");
  await mustTeachLesson(actor, r.lessonId);
  await prisma.a43ContentEmbed.delete({ where: { id } });
  return { removed: id };
}
