import { defineService } from "../../core/service";
export default defineService<
  {
    findings: Array<{ assessorId: string; programmeId: string; category: string; at: string }>;
    threshold: number;
    windowDays: number;
    asOf?: string;
  },
  Array<{ assessorId: string; category: string; count: number; programmes: string[] }>
>(
  {
    code: "POE-VER-026",
    name: "Track recurring quality issues by assessor or programme",
    roles: ["qa_officer", "internal_verifier", "institution_admin"],
  },
  ({ findings, threshold, windowDays, asOf }, ctx) => {
    const since = new Date(
      new Date(asOf ?? ctx.now().toISOString()).getTime() - windowDays * 86400000,
    ).toISOString();
    const m = new Map<string, { count: number; progs: Set<string>; a: string; c: string }>();
    for (const f of findings.filter((x) => x.at >= since)) {
      const k = `${f.assessorId}|${f.category}`;
      const e = m.get(k) ?? { count: 0, progs: new Set<string>(), a: f.assessorId, c: f.category };
      e.count++;
      e.progs.add(f.programmeId);
      m.set(k, e);
    }
    return [...m.values()]
      .filter((e) => e.count >= threshold)
      .sort((a, b) => b.count - a.count)
      .map((e) => ({
        assessorId: e.a,
        category: e.c,
        count: e.count,
        programmes: [...e.progs].sort(),
      }));
  },
);
