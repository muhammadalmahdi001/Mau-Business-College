import { defineService } from "../../core/service";
export interface Step {
  id: string;
  label: string;
  order: number;
  mandatory: boolean;
  minSec?: number;
  maxSec?: number;
}
/** Checks a recorded work PROCESS: mandatory steps happened, in the required order, with plausible durations, and ends in a final-product record. Catches "steps ticked afterwards" (impossibly short) and out-of-order work. */
export default defineService<
  {
    steps: Step[];
    log: Array<{ stepId: string; startedAt: string; endedAt: string }>;
    finalProductEvidenceId?: string;
  },
  {
    ok: boolean;
    missing: string[];
    outOfOrder: string[];
    implausible: Array<{ stepId: string; seconds: number; reason: string }>;
    overlaps: string[];
    totalMinutes: number;
  }
>(
  {
    code: "POE-NITA-024",
    name: "Support evidence of work processes and final products",
    roles: ["internal_assessor", "trainer", "programme_coordinator"],
  },
  ({ steps, log, finalProductEvidenceId }) => {
    const by = new Map(steps.map((s) => [s.id, s]));
    const done = new Map(log.map((l) => [l.stepId, l]));
    const missing = steps.filter((s) => s.mandatory && !done.has(s.id)).map((s) => s.id);
    const seq = log
      .filter((l) => by.has(l.stepId))
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    const oo: string[] = [];
    for (let i = 1; i < seq.length; i++)
      if (by.get(seq[i].stepId)!.order < by.get(seq[i - 1].stepId)!.order) oo.push(seq[i].stepId);
    const imp: Array<{ stepId: string; seconds: number; reason: string }> = [];
    const overlaps: string[] = [];
    for (const l of seq) {
      const s = by.get(l.stepId)!;
      const sec = (Date.parse(l.endedAt) - Date.parse(l.startedAt)) / 1000;
      if (sec < 0) imp.push({ stepId: l.stepId, seconds: sec, reason: "ends before it starts" });
      else {
        if (s.minSec !== undefined && sec < s.minSec)
          imp.push({ stepId: l.stepId, seconds: sec, reason: `shorter than ${s.minSec}s` });
        if (s.maxSec !== undefined && sec > s.maxSec)
          imp.push({ stepId: l.stepId, seconds: sec, reason: `longer than ${s.maxSec}s` });
      }
    }
    for (let i = 1; i < seq.length; i++)
      if (seq[i].startedAt < seq[i - 1].endedAt)
        overlaps.push(`${seq[i - 1].stepId}/${seq[i].stepId}`);
    const total = seq.length
      ? Math.round((Date.parse(seq[seq.length - 1].endedAt) - Date.parse(seq[0].startedAt)) / 60000)
      : 0;
    return {
      ok:
        !missing.length &&
        !oo.length &&
        !imp.length &&
        !overlaps.length &&
        !!finalProductEvidenceId,
      missing,
      outOfOrder: [...new Set(oo)],
      implausible: imp,
      overlaps,
      totalMinutes: total,
    };
  },
);
