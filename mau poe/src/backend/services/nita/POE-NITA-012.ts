import { defineService } from "../../core/service";
export default defineService<
  {
    series: { id: string; start: string; end: string };
    sessions: Array<{
      id: string;
      date: string;
      trade: string;
      venueId: string;
      capacity: number;
      candidateRefs: string[];
    }>;
  },
  { valid: boolean; problems: string[]; utilisation: Record<string, number> }
>(
  {
    code: "POE-NITA-012",
    name: "Support testing-series and scheduled-test references",
    roles: ["centre_manager", "programme_coordinator"],
  },
  ({ series, sessions }) => {
    const problems: string[] = [];
    const util: Record<string, number> = {};
    const slot = new Set<string>();
    for (const s of sessions) {
      if (s.date < series.start || s.date > series.end)
        problems.push(`${s.id}: outside series ${series.id}`);
      if (s.candidateRefs.length > s.capacity)
        problems.push(
          `${s.id}: ${s.candidateRefs.length} candidates exceed capacity ${s.capacity}`,
        );
      if (new Set(s.candidateRefs).size !== s.candidateRefs.length)
        problems.push(`${s.id}: duplicate candidate`);
      const k = `${s.date}|${s.venueId}|${s.trade}`;
      if (slot.has(k)) problems.push(`${s.id}: venue already used for ${s.trade} on ${s.date}`);
      slot.add(k);
      util[s.id] = s.capacity ? Math.round((s.candidateRefs.length / s.capacity) * 100) : 0;
    }
    return { valid: !problems.length, problems, utilisation: util };
  },
);
