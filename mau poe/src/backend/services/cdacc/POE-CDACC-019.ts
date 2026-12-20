import { defineService } from "../../core/service";
export default defineService<
  {
    series: string;
    candidateRef: string;
    config: { seriesPattern: string; candidatePattern: string; verified: boolean };
    knownSeries?: string[];
  },
  { valid: boolean; problems: string[]; configVerified: boolean }
>(
  {
    code: "POE-CDACC-019",
    name: "Record the assessment series and candidate reference where applicable",
    roles: ["registrar", "centre_manager", "programme_coordinator"],
  },
  ({ series, candidateRef, config, knownSeries }) => {
    const p: string[] = [];
    if (!new RegExp(config.seriesPattern).test(series))
      p.push("series does not match the configured pattern");
    if (knownSeries && !knownSeries.includes(series))
      p.push("series not in the list supplied by the college");
    if (!new RegExp(config.candidatePattern).test(candidateRef))
      p.push("candidate reference does not match the configured pattern");
    return { valid: !p.length, problems: p, configVerified: config.verified };
  },
);
