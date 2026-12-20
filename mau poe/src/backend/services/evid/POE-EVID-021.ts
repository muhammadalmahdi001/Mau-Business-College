import { defineService, ensure } from "../../core/service";
import { isoOk } from "../../core/validate";

export interface LiveSession {
  id: string;
  mode: "in_person" | "video" | "hybrid";
  scheduledStart: string;
  scheduledEnd: string;
  actualStart: string;
  actualEnd: string;
  assessorPresent: boolean;
  recorded: boolean;
  recordingSha256?: string;
  participants: Array<{
    id: string;
    role: "learner" | "assessor" | "supervisor" | "peer" | "client";
    consented: boolean;
  }>;
}
export interface LiveSessionOutput {
  acceptable: boolean;
  problems: string[];
  durationMin: number;
  overrunMin: number;
  startedLateMin: number;
  mayBeRecordedAsEvidence: boolean;
}

/** Validates a live practical session record: permitted mode, assessor presence, consent from every participant and sane timings. */
export default defineService<{ session: LiveSession; permittedModes: string[] }, LiveSessionOutput>(
  {
    code: "POE-EVID-021",
    name: "Capture live-session practical evidence where permitted",
    roles: ["internal_assessor", "trainer", "rpl_assessor", "external_assessor"],
  },
  ({ session, permittedModes }) => {
    ensure(
      [session.scheduledStart, session.scheduledEnd, session.actualStart, session.actualEnd].every(
        isoOk,
      ),
      "session times must be valid dates",
    );
    const problems: string[] = [];
    if (!permittedModes.includes(session.mode))
      problems.push(`'${session.mode}' sessions are not permitted for this assessment`);
    if (!session.assessorPresent)
      problems.push("no assessor was present, so the session cannot be assessed as live evidence");
    if (!session.participants.some((p) => p.role === "learner"))
      problems.push("the learner is not listed as a participant");
    const unconsented = session.participants.filter((p) => !p.consented).map((p) => p.id);
    if (session.recorded && unconsented.length)
      problems.push(`recording made without consent from: ${unconsented.join(", ")}`);
    if (session.recorded && !/^[a-f0-9]{64}$/.test(session.recordingSha256 ?? ""))
      problems.push("recording hash is missing");
    const durationMin = (Date.parse(session.actualEnd) - Date.parse(session.actualStart)) / 60000;
    if (durationMin <= 0) problems.push("session ended before it started");
    const overrunMin = Math.max(
      0,
      Math.round((Date.parse(session.actualEnd) - Date.parse(session.scheduledEnd)) / 60000),
    );
    const startedLateMin = Math.max(
      0,
      Math.round((Date.parse(session.actualStart) - Date.parse(session.scheduledStart)) / 60000),
    );
    return {
      acceptable: problems.length === 0,
      problems,
      durationMin: Math.max(0, Math.round(durationMin)),
      overrunMin,
      startedLateMin,
      mayBeRecordedAsEvidence: session.recorded && unconsented.length === 0,
    };
  },
);
