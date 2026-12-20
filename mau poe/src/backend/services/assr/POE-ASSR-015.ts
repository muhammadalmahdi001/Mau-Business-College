import { defineService, ensure } from "../../core/service";

export interface Anchor {
  page?: number;
  startSec?: number;
  endSec?: number;
  region?: { x: number; y: number; w: number; h: number };
}
export interface AnnotationInput {
  evidence: {
    id: string;
    kind: "document" | "image" | "audio" | "video";
    status: string;
    pageCount?: number;
    durationSec?: number;
  };
  text: string;
  visibility: "learner_visible" | "internal";
  anchor: Anchor;
  previousVersion?: number;
}
export interface AnnotationOutput {
  record: {
    evidenceId: string;
    authorId: string;
    text: string;
    visibility: string;
    anchor: Anchor;
    version: number;
    at: string;
  };
}

/** Creates an assessor annotation anchored to a page, image region or media time range, refusing anchors outside the evidence. */
export default defineService<AnnotationInput, AnnotationOutput>(
  {
    code: "POE-ASSR-015",
    name: "Support assessor annotations",
    roles: ["internal_assessor", "rpl_assessor", "external_assessor"],
  },
  ({ evidence, text, visibility, anchor, previousVersion }, ctx) => {
    ensure(
      !["withdrawn", "superseded", "expired"].includes(evidence.status),
      `evidence is ${evidence.status} and cannot be annotated`,
    );
    ensure(
      text.trim().length >= 3 && text.length <= 2000,
      "annotation text must be 3 to 2000 characters",
    );
    if (evidence.kind === "document") {
      ensure(
        Number.isInteger(anchor.page) && anchor.page! >= 1,
        "a document annotation needs a page number",
      );
      if (evidence.pageCount !== undefined)
        ensure(
          anchor.page! <= evidence.pageCount,
          `page ${anchor.page} is beyond the ${evidence.pageCount}-page document`,
        );
    } else if (evidence.kind === "image") {
      const r = anchor.region;
      ensure(!!r, "an image annotation needs a region");
      ensure(
        r!.x >= 0 && r!.y >= 0 && r!.w > 0 && r!.h > 0 && r!.x + r!.w <= 1 && r!.y + r!.h <= 1,
        "region must lie inside the image (0..1 coordinates)",
      );
    } else {
      ensure(
        anchor.startSec !== undefined && anchor.endSec !== undefined,
        "a media annotation needs a start and end time",
      );
      ensure(
        anchor.startSec! >= 0 && anchor.endSec! > anchor.startSec!,
        "end time must be after the start time",
      );
      if (evidence.durationSec !== undefined)
        ensure(
          anchor.endSec! <= evidence.durationSec,
          `end time is beyond the ${evidence.durationSec}-second recording`,
        );
    }
    return {
      record: {
        evidenceId: evidence.id,
        authorId: ctx.actor.id,
        text: text.trim(),
        visibility,
        anchor,
        version: (previousVersion ?? 0) + 1,
        at: ctx.now().toISOString(),
      },
    };
  },
);
