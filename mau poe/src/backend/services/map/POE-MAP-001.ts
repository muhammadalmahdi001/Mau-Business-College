import { defineService } from "../../core/service";
import { Problems } from "../../core/validate";
export default defineService<
  {
    entries: Array<{
      id: string;
      title: string;
      level: number;
      credits?: number;
      bodyId: string;
      status: "draft" | "approved" | "retired";
    }>;
    levelRange?: [number, number];
  },
  { valid: boolean; problems: string[] }
>(
  {
    code: "POE-MAP-001",
    name: "Maintain a qualification registry",
    roles: ["programme_coordinator", "qa_officer", "institution_admin", "registrar"],
  },
  ({ entries, levelRange = [1, 10] }) => {
    const p = new Problems();
    const ids = new Set<string>();
    const titles = new Set<string>();
    for (const e of entries) {
      p.check(!ids.has(e.id), `duplicate id ${e.id}`);
      ids.add(e.id);
      const k = `${e.bodyId}|${e.title.trim().toLowerCase()}`;
      p.check(!titles.has(k), `duplicate title under ${e.bodyId}: ${e.title}`);
      titles.add(k);
      p.check(e.title.trim().length >= 5, `${e.id}: title too short`);
      p.check(
        Number.isInteger(e.level) && e.level >= levelRange[0] && e.level <= levelRange[1],
        `${e.id}: level outside ${levelRange.join("-")}`,
      );
      p.check(e.credits === undefined || e.credits > 0, `${e.id}: credits must be positive`);
    }
    return { valid: p.ok, problems: p.list };
  },
);
