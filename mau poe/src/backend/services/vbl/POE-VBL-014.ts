import { defineService } from "../../core/service";
import { isoOk } from "../../core/validate";

export interface VblSourceTimes {
  activityId: string;
  sourceStartedAt: string;
  sourceCompletedAt: string;
  sourceSystemClock?: string;
  ingestedAt: string;
  sourceSystem: string;
  sourceVersion?: string;
}
export interface VblProvenanceOutput {
  trustworthy: boolean;
  problems: string[];
  ingestLagMin: number | null;
  preserved: {
    sourceStartedAt: string;
    sourceCompletedAt: string;
    sourceSystem: string;
    sourceVersion: string | null;
    ingestedAt: string;
  };
}

/** Checks that VBL source timestamps are sane and keeps them separate from the ingest time, so evidence dates always reflect when the activity happened. */
export default defineService<
  { times: VblSourceTimes; maxIngestLagHours: number; maxClockSkewMin: number },
  VblProvenanceOutput
>(
  {
    code: "POE-VBL-014",
    name: "Preserve evidence source timestamps and provenance",
    roles: ["system_admin", "qa_officer", "internal_assessor", "internal_verifier"],
  },
  ({ times: t, maxIngestLagHours, maxClockSkewMin }) => {
    const problems: string[] = [];
    if (![t.sourceStartedAt, t.sourceCompletedAt, t.ingestedAt].every(isoOk))
      problems.push("a timestamp is invalid");
    else {
      if (Date.parse(t.sourceCompletedAt) < Date.parse(t.sourceStartedAt))
        problems.push("the activity completed before it started");
      if (Date.parse(t.ingestedAt) < Date.parse(t.sourceCompletedAt))
        problems.push("the record was ingested before the activity completed");
      const lag = (Date.parse(t.ingestedAt) - Date.parse(t.sourceCompletedAt)) / 3600000;
      if (lag > maxIngestLagHours)
        problems.push(`ingest lag of ${Math.round(lag)} hours exceeds ${maxIngestLagHours}`);
    }
    if (t.sourceSystemClock && isoOk(t.sourceSystemClock) && isoOk(t.ingestedAt)) {
      const skew = Math.abs(Date.parse(t.sourceSystemClock) - Date.parse(t.ingestedAt)) / 60000;
      if (skew > maxClockSkewMin)
        problems.push(
          `the source system clock was ${Math.round(skew)} minutes from ours when sent`,
        );
    }
    if (!t.sourceSystem.trim()) problems.push("the source system is not named");
    const lagMin =
      isoOk(t.ingestedAt) && isoOk(t.sourceCompletedAt)
        ? Math.round((Date.parse(t.ingestedAt) - Date.parse(t.sourceCompletedAt)) / 60000)
        : null;
    return {
      trustworthy: problems.length === 0,
      problems,
      ingestLagMin: lagMin,
      preserved: {
        sourceStartedAt: t.sourceStartedAt,
        sourceCompletedAt: t.sourceCompletedAt,
        sourceSystem: t.sourceSystem,
        sourceVersion: t.sourceVersion ?? null,
        ingestedAt: t.ingestedAt,
      },
    };
  },
);
