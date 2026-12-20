import { defineService } from "../../core/service";
export default defineService<
  {
    examiner: { id: string; status: string; tradeGrades: string[]; maxCandidatesPerDay: number };
    candidates: Array<{
      ref: string;
      trade: string;
      grade: string;
      date: string;
      trainerIds: string[];
      learnerId?: string;
    }>;
    alreadyAssignedByDate: Record<string, number>;
  },
  { assigned: string[]; refused: Array<{ ref: string; reason: string }> }
>(
  {
    code: "POE-NITA-013",
    name: "Support applicable examiner assignments",
    roles: ["centre_manager", "programme_coordinator"],
    covers: ["POE-NITA-014"],
  },
  ({ examiner: e, candidates, alreadyAssignedByDate }) => {
    const load = { ...alreadyAssignedByDate };
    const ok: string[] = [];
    const no: Array<{ ref: string; reason: string }> = [];
    for (const c of candidates) {
      const reason =
        e.status !== "active"
          ? "examiner not active"
          : !e.tradeGrades.includes(`${c.trade}:${c.grade}`)
            ? "examiner not authorised for this trade/grade"
            : c.trainerIds.includes(e.id)
              ? "examiner trained this candidate"
              : c.learnerId === e.id
                ? "examiner is the candidate"
                : (load[c.date] ?? 0) >= e.maxCandidatesPerDay
                  ? "daily candidate limit reached"
                  : "";
      if (reason) no.push({ ref: c.ref, reason });
      else {
        load[c.date] = (load[c.date] ?? 0) + 1;
        ok.push(c.ref);
      }
    }
    return { assigned: ok, refused: no };
  },
);
