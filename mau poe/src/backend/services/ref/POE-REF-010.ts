import { defineService, ensure, conflict } from "../../core/service";
import { sha256Hex } from "../../core/hash";
export interface Ref {
  id: string;
  evidenceId: string;
  version: number;
  text: string;
  sha256: string;
  at: string;
  by: string;
  locked: boolean;
}
export default defineService<
  { history: Ref[]; evidenceId: string; text: string; id: string },
  { history: Ref[]; created: boolean }
>(
  {
    code: "POE-REF-010",
    name: "Preserve submitted reflections as versioned records",
    roles: ["student"],
    covers: ["POE-REF-001", "POE-REF-002", "POE-REF-003"],
  },
  ({ history, evidenceId, text, id }, ctx) => {
    ensure(text.trim().length >= 30, "reflection must be at least 30 characters");
    const mine = history
      .filter((h) => h.evidenceId === evidenceId)
      .sort((a, b) => a.version - b.version);
    const last = mine[mine.length - 1];
    const h = sha256Hex(text.trim());
    if (last && last.sha256 === h) return { history, created: false };
    if (last?.locked)
      throw conflict(
        "latest reflection is locked by submission; create a new version via resubmission",
      );
    return {
      history: [
        ...history,
        {
          id,
          evidenceId,
          version: (last?.version ?? 0) + 1,
          text: text.trim(),
          sha256: h,
          at: ctx.now().toISOString(),
          by: ctx.actor.id,
          locked: false,
        },
      ],
      created: true,
    };
  },
);
