import { defineService } from "../../core/service";
export interface TimetableRef {
  reference: string;
  issuedBy: string;
  sessions: Array<{
    id: string;
    unitCode: string;
    start: string;
    end: string;
    venue: string;
    examinerId?: string;
  }>;
}
/** Records which official assessment timetable a session belongs to (reference as issued, never invented) and detects clashes: a venue or examiner double-booked, a candidate with two sessions at once, a session outside the timetable window. */
export default defineService<
  {
    timetable: TimetableRef;
    candidateSessions: Array<{ candidateId: string; sessionId: string }>;
    window?: { from: string; to: string };
  },
  {
    referenceOk: boolean;
    problems: string[];
    clashes: Array<{ kind: "venue" | "examiner" | "candidate"; with: string[]; at: string }>;
    outsideWindow: string[];
  }
>(
  {
    code: "POE-CDACC-020",
    name: "Record the assessment timetable reference where applicable",
    roles: ["programme_coordinator", "registrar", "centre_manager"],
  },
  ({ timetable: t, candidateSessions, window }) => {
    const problems: string[] = [];
    if (!t.reference.trim()) problems.push("timetable reference is required");
    if (!t.issuedBy.trim()) problems.push("who issued the timetable is required");
    const clashes: Array<{ kind: "venue" | "examiner" | "candidate"; with: string[]; at: string }> =
      [];
    const ov = (a: { start: string; end: string }, b: { start: string; end: string }) =>
      a.start < b.end && b.start < a.end;
    for (let i = 0; i < t.sessions.length; i++)
      for (let j = i + 1; j < t.sessions.length; j++) {
        const a = t.sessions[i];
        const b = t.sessions[j];
        if (!ov(a, b)) continue;
        if (a.venue === b.venue) clashes.push({ kind: "venue", with: [a.id, b.id], at: a.start });
        if (a.examinerId && a.examinerId === b.examinerId)
          clashes.push({ kind: "examiner", with: [a.id, b.id], at: a.start });
      }
    const sess = new Map(t.sessions.map((s) => [s.id, s]));
    const byC = new Map<string, string[]>();
    for (const c of candidateSessions)
      (byC.get(c.candidateId) ?? byC.set(c.candidateId, []).get(c.candidateId)!).push(c.sessionId);
    for (const [cid, ids] of byC)
      for (let i = 0; i < ids.length; i++)
        for (let j = i + 1; j < ids.length; j++) {
          const a = sess.get(ids[i]);
          const b = sess.get(ids[j]);
          if (a && b && ov(a, b))
            clashes.push({ kind: "candidate", with: [cid, a.id, b.id], at: a.start });
        }
    return {
      referenceOk: !problems.length,
      problems,
      clashes,
      outsideWindow: window
        ? t.sessions.filter((s) => s.start < window.from || s.end > window.to).map((s) => s.id)
        : [],
    };
  },
);
