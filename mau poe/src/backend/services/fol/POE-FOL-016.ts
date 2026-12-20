import { defineService } from "../../core/service";
export default defineService<
  {
    required: Array<{ key: string; title: string }>;
    present: Array<{ key: string; blocks: number }>;
  },
  { missing: string[]; empty: string[]; complete: boolean }
>(
  {
    code: "POE-FOL-016",
    name: "Identify missing mandatory portfolio sections",
    roles: "any",
    covers: ["POE-SUB-004"],
  },
  ({ required, present }) => {
    const p = new Map(present.map((x) => [x.key, x.blocks]));
    const missing = required.filter((r) => !p.has(r.key)).map((r) => r.key);
    const empty = required.filter((r) => p.has(r.key) && p.get(r.key) === 0).map((r) => r.key);
    return { missing, empty, complete: !missing.length && !empty.length };
  },
);
