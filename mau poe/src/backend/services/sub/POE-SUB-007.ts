import { defineService, ensure } from "../../core/service";
import { canonicalJson, sha256Hex } from "../../core/hash";

export interface SnapshotItem {
  evidenceId: string;
  folioRef: string;
  sha256: string;
  status: string;
  criterionIds: string[];
  version: number;
}
export interface SnapshotOutput {
  snapshot: {
    portfolioId: string;
    versionNo: number;
    takenAt: string;
    items: SnapshotItem[];
    declarations: string[];
    contentSha256: string;
  };
  excludedDrafts: string[];
}

/** Builds the immutable submission snapshot: live items in folio order with a canonical content hash that does not depend on input order. */
export default defineService<
  {
    portfolioId: string;
    previousVersionNo: number;
    items: SnapshotItem[];
    declarationKeys: string[];
  },
  SnapshotOutput
>(
  {
    code: "POE-SUB-007",
    name: "Support learner submission of a portfolio snapshot",
    roles: ["student"],
  },
  ({ portfolioId, previousVersionNo, items, declarationKeys }, ctx) => {
    const live = items.filter(
      (i) => i.status === "submitted" || i.status === "accepted" || i.status === "staged",
    );
    ensure(live.length > 0, "a snapshot needs at least one live evidence item");
    ensure(
      live.every((i) => /^[a-f0-9]{64}$/.test(i.sha256)),
      "every item needs a SHA-256 hash before it can be snapshotted",
    );
    const ordered = [...live]
      .map((i) => ({ ...i, criterionIds: [...i.criterionIds].sort() }))
      .sort(
        (a, b) =>
          a.folioRef.localeCompare(b.folioRef, undefined, { numeric: true }) ||
          a.evidenceId.localeCompare(b.evidenceId),
      );
    const declarations = [...declarationKeys].sort();
    const contentSha256 = sha256Hex(canonicalJson({ portfolioId, items: ordered, declarations }));
    return {
      snapshot: {
        portfolioId,
        versionNo: previousVersionNo + 1,
        takenAt: ctx.now().toISOString(),
        items: ordered,
        declarations,
        contentSha256,
      },
      excludedDrafts: items.filter((i) => !live.includes(i)).map((i) => i.evidenceId),
    };
  },
);
