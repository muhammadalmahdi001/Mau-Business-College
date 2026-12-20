import { defineService } from "../../core/service";
export default defineService<
  {
    previous: Array<{ evidenceId: string; sha256: string; folioRef?: string }>;
    current: Array<{ evidenceId: string; sha256: string; folioRef?: string }>;
  },
  {
    added: string[];
    removed: string[];
    changedContent: string[];
    reordered: string[];
    unchanged: number;
  }
>(
  { code: "POE-SUB-015", name: "Support resubmission and version comparison", roles: "any" },
  ({ previous, current }) => {
    const p = new Map(previous.map((x) => [x.evidenceId, x]));
    const c = new Map(current.map((x) => [x.evidenceId, x]));
    const added = current.filter((x) => !p.has(x.evidenceId)).map((x) => x.evidenceId);
    const removed = previous.filter((x) => !c.has(x.evidenceId)).map((x) => x.evidenceId);
    const both = current.filter((x) => p.has(x.evidenceId));
    return {
      added,
      removed,
      changedContent: both
        .filter((x) => p.get(x.evidenceId)?.sha256 !== x.sha256)
        .map((x) => x.evidenceId),
      reordered: both
        .filter((x) => p.get(x.evidenceId)?.folioRef !== x.folioRef)
        .map((x) => x.evidenceId),
      unchanged: both.filter(
        (x) =>
          p.get(x.evidenceId)?.sha256 === x.sha256 && p.get(x.evidenceId)?.folioRef === x.folioRef,
      ).length,
    };
  },
);
