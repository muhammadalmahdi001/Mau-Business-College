// A6 (CNT047, supports CNT017) — find every external web link a lesson relies on, so broken ones can be reported.
//
// Link checking existed only for library resources (routes/insights.ts). Lesson links — the lesson's own URL and every
// link/image/video/audio/file block that points at the web rather than at an uploaded file — were never checked.

import { isHttpUrl, type LessonBlock } from "./lesson-blocks.js";

export type LessonLinkSource = {
  lessonId: string;
  title: string;
  contentUrl: string | null;
  blocks: unknown;
  contentBody?: string | null;
};
export type FoundLink = {
  key: string;
  lessonId: string;
  lessonTitle: string;
  where: string;
  url: string;
};

export const MAX_LINKS_PER_RUN = 60;
const MD_LINK = /\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g;

export function extractLessonLinks(lessons: LessonLinkSource[]): FoundLink[] {
  const out: FoundLink[] = [];
  const seen = new Set<string>();
  const add = (l: LessonLinkSource, where: string, url: string | null | undefined) => {
    if (!url || !isHttpUrl(url)) return;
    const k = `${l.lessonId}|${url}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({
      key: `${l.lessonId}:${out.length}`,
      lessonId: l.lessonId,
      lessonTitle: l.title,
      where,
      url,
    });
  };
  for (const l of lessons) {
    add(l, "Lesson link", l.contentUrl);
    const blocks = Array.isArray(l.blocks) ? (l.blocks as LessonBlock[]) : [];
    blocks.forEach((b, i) => {
      const n = i + 1;
      if (b.type === "link") add(l, `Block ${n} (link)`, b.url);
      else if (
        (b.type === "image" || b.type === "video" || b.type === "audio" || b.type === "file") &&
        !b.mediaAssetId
      )
        add(l, `Block ${n} (${b.type})`, b.url);
      else if (b.type === "text")
        for (const m of b.markdown.matchAll(MD_LINK)) add(l, `Block ${n} (text)`, m[1]);
    });
    if (blocks.length === 0 && l.contentBody)
      for (const m of l.contentBody.matchAll(MD_LINK)) add(l, "Lesson text", m[1]);
  }
  return out;
}

export type CheckedLink = FoundLink & { ok: boolean; status?: number; error?: string };

export function summariseLinkCheck(results: CheckedLink[], totalFound: number) {
  const broken = results.filter((r) => !r.ok);
  return {
    found: totalFound,
    checked: results.length,
    skipped: Math.max(0, totalFound - results.length),
    brokenCount: broken.length,
    broken: broken.map((b) => ({
      lessonId: b.lessonId,
      lessonTitle: b.lessonTitle,
      where: b.where,
      url: b.url,
      status: b.status ?? null,
      error: b.error ?? null,
    })),
  };
}
