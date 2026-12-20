import { defineService } from "../../core/service";
import { canonicalJson, sha256Hex } from "../../core/hash";

export interface FrozenItem {
  evidenceId: string;
  sha256: string;
  folioRef: string;
  criterionIds: string[];
}
export interface FreezeOutput {
  intact: boolean;
  added: string[];
  removed: string[];
  modified: string[];
  remapped: string[];
  reordered: boolean;
  hashMatches: boolean;
}

/** Compares the live portfolio with its frozen submission snapshot and reports any silent change: added, removed, altered, re-mapped or reordered items. */
export default defineService<
  {
    frozen: {
      items: FrozenItem[];
      contentSha256: string;
      portfolioId: string;
      declarations: string[];
    };
    current: FrozenItem[];
    currentDeclarations: string[];
  },
  FreezeOutput
>(
  {
    code: "POE-SUB-008",
    name: "Freeze the submitted version against silent edits",
    roles: ["internal_verifier", "qa_officer", "auditor", "internal_assessor", "system_admin"],
  },
  ({ frozen, current, currentDeclarations }) => {
    const f = new Map(frozen.items.map((i) => [i.evidenceId, i]));
    const c = new Map(current.map((i) => [i.evidenceId, i]));
    const added = current
      .filter((i) => !f.has(i.evidenceId))
      .map((i) => i.evidenceId)
      .sort();
    const removed = frozen.items
      .filter((i) => !c.has(i.evidenceId))
      .map((i) => i.evidenceId)
      .sort();
    const both = frozen.items.filter((i) => c.has(i.evidenceId));
    const modified = both
      .filter((i) => c.get(i.evidenceId)!.sha256 !== i.sha256)
      .map((i) => i.evidenceId)
      .sort();
    const remapped = both
      .filter(
        (i) =>
          [...c.get(i.evidenceId)!.criterionIds].sort().join() !==
          [...i.criterionIds].sort().join(),
      )
      .map((i) => i.evidenceId)
      .sort();
    const order = (xs: FrozenItem[]) =>
      xs
        .filter((i) => both.some((b) => b.evidenceId === i.evidenceId))
        .sort((a, b) => a.folioRef.localeCompare(b.folioRef, undefined, { numeric: true }))
        .map((i) => i.evidenceId)
        .join();
    const reordered = order(frozen.items) !== order(current);
    const norm = (xs: FrozenItem[]) =>
      [...xs]
        .map((i) => ({ ...i, criterionIds: [...i.criterionIds].sort() }))
        .sort(
          (a, b) =>
            a.folioRef.localeCompare(b.folioRef, undefined, { numeric: true }) ||
            a.evidenceId.localeCompare(b.evidenceId),
        );
    const hashMatches =
      sha256Hex(
        canonicalJson({
          portfolioId: frozen.portfolioId,
          items: norm(current).map((i) => ({ ...i })),
          declarations: [...currentDeclarations].sort(),
        }),
      ) === frozen.contentSha256 || false;
    const declChanged =
      [...currentDeclarations].sort().join() !== [...frozen.declarations].sort().join();
    return {
      intact:
        !added.length &&
        !removed.length &&
        !modified.length &&
        !remapped.length &&
        !reordered &&
        !declChanged,
      added,
      removed,
      modified,
      remapped,
      reordered,
      hashMatches,
    };
  },
);
