import { defineService } from "../../core/service";
export default defineService<
  {
    images: Array<{
      id: string;
      capturedAt: string;
      mime: string;
      widthPx: number;
      heightPx: number;
      altText?: string;
      sequenceNo: number;
    }>;
    expectedSteps?: number;
    maxGapMinutes?: number;
  },
  { valid: boolean; problems: string[]; spanMinutes: number; orderedIds: string[] }
>(
  {
    code: "POE-EVID-002",
    name: "Upload photographs and image sequences",
    roles: ["student", "trainer", "attachment_supervisor", "internal_assessor"],
  },
  ({ images, expectedSteps, maxGapMinutes = 120 }) => {
    const problems: string[] = [];
    const sorted = [...images].sort((a, b) => a.sequenceNo - b.sequenceNo);
    sorted.forEach((i, k) => {
      if (i.sequenceNo !== k + 1) problems.push(`sequence gap/duplicate near ${i.sequenceNo}`);
      if (!["image/jpeg", "image/png"].includes(i.mime))
        problems.push(`${i.id}: unsupported type ${i.mime}`);
      if (i.widthPx < 640 || i.heightPx < 480)
        problems.push(`${i.id}: resolution too low to show detail`);
      if ((i.altText ?? "").trim().length < 10) problems.push(`${i.id}: alt text required`);
      if (k && i.capturedAt < sorted[k - 1].capturedAt)
        problems.push(`${i.id}: captured before the previous step`);
      if (
        k &&
        (Date.parse(i.capturedAt) - Date.parse(sorted[k - 1].capturedAt)) / 60000 > maxGapMinutes
      )
        problems.push(`${i.id}: more than ${maxGapMinutes} minutes after the previous image`);
    });
    if (expectedSteps && images.length < expectedSteps)
      problems.push(`sequence shows ${images.length} of ${expectedSteps} expected steps`);
    const span =
      sorted.length > 1
        ? Math.round(
            (Date.parse(sorted[sorted.length - 1].capturedAt) - Date.parse(sorted[0].capturedAt)) /
              60000,
          )
        : 0;
    return {
      valid: !problems.length,
      problems,
      spanMinutes: span,
      orderedIds: sorted.map((i) => i.id),
    };
  },
);
