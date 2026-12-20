import { defineService } from "../../core/service";
export interface Ann {
  id: string;
  parentId?: string;
  authorId: string;
  authorRole: string;
  visibility: "all" | "staff" | "verifier_only";
  text: string;
  at: string;
}
const RANK: Record<string, number> = {
  student: 0,
  trainer: 1,
  internal_assessor: 1,
  rpl_assessor: 1,
  attachment_supervisor: 1,
  internal_verifier: 2,
  external_verifier: 2,
  qa_officer: 2,
  auditor: 2,
};
/** Threaded annotations filtered by what the viewer may see; hidden parents hide their replies too. */
export default defineService<
  { annotations: Ann[]; viewerRole: string; viewerId: string },
  Array<Ann & { depth: number }>
>(
  {
    code: "POE-EVID-034",
    name: "Support evidence annotations",
    roles: "any",
    covers: ["POE-FOL-011", "POE-FOL-012", "POE-FOL-013"],
  },
  ({ annotations, viewerRole, viewerId }) => {
    const rank = RANK[viewerRole] ?? 0;
    const can = (a: Ann) =>
      a.authorId === viewerId ||
      a.visibility === "all" ||
      (a.visibility === "staff" && rank >= 1) ||
      (a.visibility === "verifier_only" && rank >= 2);
    const visible = annotations.filter(can);
    const ids = new Set(visible.map((a) => a.id));
    const ok = visible.filter((a) => !a.parentId || ids.has(a.parentId));
    const out: Array<Ann & { depth: number }> = [];
    const walk = (parent: string | undefined, depth: number) => {
      for (const a of ok
        .filter((x) => x.parentId === parent)
        .sort((x, y) => x.at.localeCompare(y.at))) {
        out.push({ ...a, depth });
        walk(a.id, depth + 1);
      }
    };
    walk(undefined, 0);
    return out;
  },
);
