import { defineService } from "../../core/service";
import { Problems } from "../../core/validate";
export default defineService<
  {
    workflow: {
      id: string;
      steps: Array<{
        id: string;
        role: string;
        next: string[];
        requiresDifferentPersonFrom?: string[];
      }>;
      start: string;
      terminal: string[];
    };
  },
  { valid: boolean; problems: string[]; unreachable: string[]; deadEnds: string[] }
>(
  {
    code: "POE-ADM-007",
    name: "Configure approval workflows",
    roles: ["institution_admin", "qa_officer"],
  },
  ({ workflow: w }) => {
    const p = new Problems();
    const ids = new Set(w.steps.map((s) => s.id));
    p.check(ids.has(w.start), "start step missing");
    p.check(
      w.terminal.every((t) => ids.has(t)) && w.terminal.length > 0,
      "terminal steps must exist",
    );
    const g: Record<string, string[]> = {};
    for (const s of w.steps) {
      for (const n of s.next) p.check(ids.has(n), `${s.id}: unknown next step ${n}`);
      for (const d of s.requiresDifferentPersonFrom ?? [])
        p.check(ids.has(d) && d !== s.id, `${s.id}: invalid separation-of-duties reference ${d}`);
      g[s.id] = s.next.filter((n) => ids.has(n));
    }
    const reach = new Set<string>();
    const walk = (n: string) => {
      if (reach.has(n) || !ids.has(n)) return;
      reach.add(n);
      (g[n] ?? []).forEach(walk);
    };
    walk(w.start);
    const unreachable = w.steps.filter((s) => !reach.has(s.id)).map((s) => s.id);
    const dead = w.steps
      .filter((s) => !s.next.length && !w.terminal.includes(s.id))
      .map((s) => s.id);
    p.check(!unreachable.length, `unreachable steps: ${unreachable.join(", ")}`);
    p.check(!dead.length, `dead-end non-terminal steps: ${dead.join(", ")}`);
    return { valid: p.ok, problems: p.list, unreachable, deadEnds: dead };
  },
);
