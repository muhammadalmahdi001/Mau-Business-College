import { prisma } from "./prisma.js";
import { EMPTY_USAGE, type AssetUsage } from "./media-usage.js";

const count = (rows: { n: bigint | number }[]): number => Number(rows[0]?.n ?? 0);

/** Every place a MediaAsset id is stored (ids live in arrays and JSON, so there is no foreign key to lean on). */
export async function findAssetUsage(assetId: string): Promise<AssetUsage> {
  const [lessons, attachments, submissions, versions, feedback, evidence] = await Promise.all([
    prisma.$queryRaw<{ title: string }[]>`
      SELECT "title" FROM "Lesson"
      WHERE "mediaAssetId" = ${assetId} OR "blocks"::text LIKE ${"%" + assetId + "%"}`,
    prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM "LessonAttachment" WHERE "assetId" = ${assetId}`,
    prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM "Submission" WHERE ${assetId} = ANY("fileAssetIds")`,
    prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM "SubmissionVersion" WHERE ${assetId} = ANY("fileAssetIds")`,
    prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM "Submission" WHERE ${assetId} = ANY("feedbackAssetIds")`,
    prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM "CompetencyEvidence" WHERE ${assetId} = ANY("fileAssetIds")`,
  ]);
  return {
    ...EMPTY_USAGE,
    lessons: lessons.map((l) => l.title),
    attachments: count(attachments),
    submissions: count(submissions) + count(versions),
    feedback: count(feedback),
    evidence: count(evidence),
  };
}
