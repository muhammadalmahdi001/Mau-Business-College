// A6 (CNT041) — what a duplicated lesson carries over.
//
// The old copy dropped tags, category, offline flag and review date, so a duplicate silently lost its organisation and
// search keywords. A SCORM lesson cannot be copied (the package belongs to one lesson and is not cloned), and a copy
// without its package would show students an empty player — so that case is refused with a clear reason.

export type LessonSource = {
  title: string;
  contentType: string;
  contentUrl: string | null;
  contentBody: string | null;
  blocks: unknown;
  mediaAssetId: string | null;
  durationMins: number | null;
  outcomesCovered: string[];
  tags: string[];
  category: string | null;
  offlineAvailable: boolean;
};

export type CopyResult =
  | { ok: true; data: Omit<LessonSource, "blocks"> & { blocks: unknown } }
  | { ok: false; status: 409; message: string };

export function buildLessonCopy(src: LessonSource): CopyResult {
  if (src.contentType === "scorm") {
    return {
      ok: false,
      status: 409,
      message:
        "SCORM lessons can't be duplicated because the package belongs to one lesson. Add a new SCORM lesson and upload the package again.",
    };
  }
  return {
    ok: true,
    data: {
      title: `${src.title} (copy)`.slice(0, 200),
      contentType: src.contentType,
      contentUrl: src.contentUrl,
      contentBody: src.contentBody,
      blocks: src.blocks,
      mediaAssetId: src.mediaAssetId,
      durationMins: src.durationMins,
      outcomesCovered: [...src.outcomesCovered],
      tags: [...src.tags],
      category: src.category,
      offlineAvailable: src.offlineAvailable,
    },
  };
}
