import { defineService } from "../../core/service";
export default defineService<
  {
    video: {
      mime: string;
      durationSec: number;
      sizeBytes: number;
      hasAudio: boolean;
      captionsProvided: boolean;
      transcriptProvided: boolean;
      showsLearnerPerforming: boolean;
      recordedOn: string;
    };
    rules: { maxDurationSec: number; maxBytes: number; minDurationSec: number };
  },
  { valid: boolean; problems: string[]; bitrateKbps: number }
>(
  {
    code: "POE-EVID-003",
    name: "Upload video evidence",
    roles: ["student", "trainer", "attachment_supervisor", "internal_assessor"],
  },
  ({ video: v, rules }) => {
    const p: string[] = [];
    if (!["video/mp4", "video/webm"].includes(v.mime)) p.push("unsupported video type");
    if (v.durationSec < rules.minDurationSec) p.push("video too short to show the task");
    if (v.durationSec > rules.maxDurationSec)
      p.push("video too long; trim to the relevant part (original may be kept by the trainer)");
    if (v.sizeBytes > rules.maxBytes) p.push("file too large");
    if (!(v.captionsProvided || v.transcriptProvided))
      p.push("captions or a transcript are required");
    if (!v.showsLearnerPerforming) p.push("video must show the learner performing the task");
    return {
      valid: !p.length,
      problems: p,
      bitrateKbps: v.durationSec ? Math.round((v.sizeBytes * 8) / v.durationSec / 1000) : 0,
    };
  },
);
