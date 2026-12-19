// A42 ACC008-010 support — "missing alternatives" report: video lessons without published captions, transcripts or audio description (and audio lessons without a transcript), by course, for a language.
import { prisma } from "./prisma.js";
import { mediaGaps, imagesMissingAlt } from "./a42-acc-rules.js";
import { asTableOf, courseScope, type Actor } from "./a42-acc-support.js";
export async function report(actor: Actor, o: { courseId?: string; language?: string } = {}) {
  const ids = await courseScope(actor, o.courseId);
  const lessons = await prisma.lesson.findMany({
    where: {
      isPublished: true,
      contentType: { in: ["video", "audio", "interactive", "scorm"] },
      ...(ids ? { module: { courseId: { in: ids } } } : {}),
    },
    select: {
      id: true,
      title: true,
      contentType: true,
      durationMins: true,
      mediaAssetId: true,
      contentUrl: true,
      blocks: true,
      module: { select: { course: { select: { title: true } } } },
    },
    take: 2000,
  });
  const alts = await prisma.a11yMediaAlternative.findMany({
    where: { lessonId: { in: lessons.map((l) => l.id) } },
    select: { lessonId: true, kind: true, language: true, status: true },
  });
  const facts = lessons.map((l) => ({
    id: l.id,
    title: l.title,
    courseTitle: l.module.course.title,
    contentType: l.contentType,
    hasMedia: !!l.mediaAssetId || !!l.contentUrl,
    durationMins: l.durationMins,
    alts: alts.filter((a) => a.lessonId === l.id),
  }));
  const gaps = mediaGaps(facts, o.language ?? "en");
  const missingImageAlt = lessons
    .map((l) => ({ lessonId: l.id, lesson: l.title, images: imagesMissingAlt(l.blocks) }))
    .filter((x) => x.images);
  return {
    language: o.language ?? "en",
    lessonsChecked: lessons.length,
    lessonsWithGaps: gaps.length,
    gaps,
    lessonsWithImagesMissingAlt: missingImageAlt,
  };
}
export async function asTable(actor: Actor, o: { courseId?: string; language?: string } = {}) {
  const r = await report(actor, o);
  return asTableOf(
    "media-alternative-gaps",
    "Missing media alternatives",
    [
      { key: "course", label: "Course" },
      { key: "lesson", label: "Lesson" },
      { key: "contentType", label: "Type" },
      { key: "missing", label: "Missing" },
      { key: "inDraft", label: "In draft" },
    ],
    r.gaps.map((g) => ({ ...g, missing: g.missing.join(", "), inDraft: g.inDraft.join(", ") })),
    `${r.lessonsWithGaps} of ${r.lessonsChecked} lessons are missing at least one alternative in ${r.language}.`,
  );
}
