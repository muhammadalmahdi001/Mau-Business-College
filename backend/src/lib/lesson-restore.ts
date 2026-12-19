// A6 (CNT031/CNT033) — restoring an earlier lesson version.
//
// LessonVersion keeps media ids as plain strings (no foreign key), so a snapshot can point at a file that has since been
// deleted. Writing that id back onto Lesson.mediaAssetId violated the foreign key and the restore failed with a 500.
// This drops references to files that no longer exist and tells the trainer exactly what was left out.

import { collectMediaIds, type LessonBlock } from "./lesson-blocks.js";

export type SnapshotLike = {
  contentBody: string | null;
  contentUrl: string | null;
  blocks: unknown;
  mediaAssetId: string | null;
};
export type RestorePlan = {
  contentBody: string | null;
  contentUrl: string | null;
  blocks: LessonBlock[] | null;
  mediaAssetId: string | null;
  warnings: string[];
};

const isMedia = (b: LessonBlock) =>
  b.type === "image" || b.type === "video" || b.type === "audio" || b.type === "file";

export function mediaIdsInSnapshot(s: SnapshotLike): string[] {
  const ids = new Set(
    collectMediaIds(Array.isArray(s.blocks) ? (s.blocks as LessonBlock[]) : null),
  );
  if (s.mediaAssetId) ids.add(s.mediaAssetId);
  return [...ids];
}

export function prepareRestore(s: SnapshotLike, existingAssetIds: Set<string>): RestorePlan {
  const warnings: string[] = [];
  let mediaAssetId = s.mediaAssetId;
  if (mediaAssetId && !existingAssetIds.has(mediaAssetId)) {
    mediaAssetId = null;
    warnings.push("The lesson's main uploaded file no longer exists, so it was not restored.");
  }
  let blocks: LessonBlock[] | null = Array.isArray(s.blocks) ? (s.blocks as LessonBlock[]) : null;
  if (blocks) {
    let dropped = 0;
    const kept: LessonBlock[] = [];
    for (const b of blocks) {
      if (
        isMedia(b) &&
        "mediaAssetId" in b &&
        b.mediaAssetId &&
        !existingAssetIds.has(b.mediaAssetId)
      ) {
        if ("url" in b && b.url) {
          kept.push({ ...b, mediaAssetId: undefined } as LessonBlock);
          continue;
        } // an external URL still works
        dropped++;
        continue;
      }
      kept.push(b);
    }
    if (dropped > 0)
      warnings.push(
        `${dropped} block${dropped === 1 ? "" : "s"} used uploaded files that no longer exist and ${dropped === 1 ? "was" : "were"} left out.`,
      );
    blocks = kept;
  }
  return { contentBody: s.contentBody, contentUrl: s.contentUrl, blocks, mediaAssetId, warnings };
}
