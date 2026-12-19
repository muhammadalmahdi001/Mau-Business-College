// A43 MOB022 — deferred media loading: for each lesson the phone gets a loading plan (eager above the fold, lazy below, video on tap on slow links, blur placeholders) built from the lesson's media and the connection type.
import { prisma } from "./prisma.js";
import { loadingPlan, type MediaNode } from "./a43-mob-rules.js";
import { mustSeeCourse } from "./a43-mob-access.js";
import { fail, type Actor } from "./a43-kit.js";
export function nodesFromHtml(html: string, mediaBytes = 0): MediaNode[] {
  const out: MediaNode[] = [];
  let n = 0;
  for (const m of html.matchAll(/<(img|video|audio|iframe)\b[^>]*>/gi)) {
    const kind = m[1].toLowerCase() === "img" ? "image" : (m[1].toLowerCase() as MediaNode["kind"]);
    out.push({
      id: `m${n}`,
      kind,
      bytes: kind === "image" ? 250_000 : kind === "iframe" ? 300_000 : mediaBytes || 8_000_000,
      aboveFold: out.length === 0 && n < 1 && m.index! < 1500,
      position: m.index ?? 0,
    });
    n++;
  }
  return out;
}
export async function forLesson(
  actor: Actor,
  lessonId: string,
  conn: { saveData?: boolean; effective?: string } = {},
) {
  const l = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: { contentBody: true, moduleId: true, mediaAssetId: true, contentType: true },
  });
  if (!l) return fail(404, "Lesson not found.");
  const m = await prisma.courseModule.findUnique({
    where: { id: l.moduleId },
    select: { courseId: true },
  });
  await mustSeeCourse(actor, m!.courseId);
  const asset = l.mediaAssetId
    ? await prisma.mediaAsset.findUnique({
        where: { id: l.mediaAssetId },
        select: { sizeBytes: true, kind: true },
      })
    : null;
  const nodes = nodesFromHtml(l.contentBody ?? "", asset?.sizeBytes);
  if (asset && !nodes.some((n) => n.kind === asset.kind))
    nodes.push({
      id: "primary",
      kind: (asset.kind === "video" || asset.kind === "audio" || asset.kind === "image"
        ? asset.kind
        : "document") as MediaNode["kind"],
      bytes: asset.sizeBytes,
      aboveFold: false,
      position: 0,
    });
  const plan = loadingPlan(nodes, conn);
  return {
    lessonId,
    items: plan,
    totalBytes: nodes.reduce((s, n) => s + n.bytes, 0),
    deferredBytes: nodes
      .filter((n) => plan.find((p) => p.id === n.id)?.strategy !== "eager")
      .reduce((s, n) => s + n.bytes, 0),
  };
}
