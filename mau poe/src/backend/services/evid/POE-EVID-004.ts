import { defineService } from "../../core/service";
import { words } from "../../core/validate";
export default defineService<
  {
    audio: {
      mime: string;
      durationSec: number;
      sizeBytes: number;
      transcript?: string;
      speakers: Array<{
        label: string;
        role: "learner" | "assessor" | "customer" | "other";
        consentRecorded: boolean;
      }>;
      recordedOn: string;
    };
  },
  { valid: boolean; problems: string[]; transcriptWordsPerMinute: number | null }
>(
  {
    code: "POE-EVID-004",
    name: "Upload audio evidence",
    roles: ["student", "trainer", "internal_assessor", "rpl_assessor"],
  },
  ({ audio: a }) => {
    const p: string[] = [];
    if (!["audio/mpeg", "audio/mp4", "audio/wav", "audio/webm"].includes(a.mime))
      p.push("unsupported audio type");
    if (a.durationSec < 10) p.push("recording too short");
    if (!a.speakers.some((s) => s.role === "learner")) p.push("identify the learner as a speaker");
    for (const s of a.speakers)
      if (!s.consentRecorded) p.push(`consent to record not confirmed for ${s.label}`);
    const w = words(a.transcript);
    if (!w) p.push("transcript required");
    const wpm = a.durationSec && w ? Math.round(w / (a.durationSec / 60)) : null;
    if (wpm !== null && (wpm < 40 || wpm > 260))
      p.push(`transcript length is implausible for the recording (${wpm} words/min)`);
    return { valid: !p.length, problems: p, transcriptWordsPerMinute: wpm };
  },
);
