import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
export default svc({
  id: "RM-201",
  lab: "RMLAB",
  title:
    "Records appraisal: weighted value scoring and disposition decision (destroy / retain / archive)",
  summary:
    "Scores each record series on administrative, fiscal, legal and historical/research value with transparent weights, applies hard overrides (legal hold, statutory retention, permanent-value indicators) that no score can beat, and outputs the disposition, the retention end date and the reasons, so appraisal decisions are consistent and auditable.",
  fields: [
    f("asOf", "text", "2026-10-30"),
    f("weights", "json", { administrative: 30, fiscal: 25, legal: 25, historical: 20 }),
    f("series", "json", [
      {
        title: "Student admission files",
        closed: "2018-12-31",
        administrative: 3,
        fiscal: 1,
        legal: 3,
        historical: 2,
        statutoryYears: 7,
        legalHold: false,
      },
      {
        title: "Council minutes",
        closed: "2010-06-30",
        administrative: 4,
        fiscal: 1,
        legal: 4,
        historical: 5,
        statutoryYears: 0,
        legalHold: false,
      },
      {
        title: "Petty-cash vouchers",
        closed: "2019-06-30",
        administrative: 1,
        fiscal: 2,
        legal: 1,
        historical: 0,
        statutoryYears: 7,
        legalHold: false,
      },
      {
        title: "Disciplinary case 2020-14",
        closed: "2020-03-01",
        administrative: 2,
        fiscal: 0,
        legal: 4,
        historical: 1,
        statutoryYears: 0,
        legalHold: true,
      },
      {
        title: "Visitor gate logs",
        closed: "2024-01-31",
        administrative: 1,
        fiscal: 0,
        legal: 1,
        historical: 0,
        statutoryYears: 1,
        legalHold: false,
      },
    ]),
  ],
  run(i) {
    const W = i.weights,
      ws = Object.values(W).reduce((a, b) => a + b, 0);
    need(
      Math.abs(ws - 100) < 1e-9 &&
        ["administrative", "fiscal", "legal", "historical"].every((k) => W[k] >= 0),
      "weights for the four criteria must total 100",
    );
    const asOf = new Date(i.asOf + "T00:00:00Z");
    need(!isNaN(asOf) && Array.isArray(i.series) && i.series.length, "asOf date and series[]");
    const out = i.series.map((s) => {
      for (const k of ["administrative", "fiscal", "legal", "historical"])
        need(s[k] >= 0 && s[k] <= 5, `${s.title}: ${k} score 0-5`);
      const closed = new Date(s.closed + "T00:00:00Z");
      need(!isNaN(closed) && closed <= asOf, `${s.title}: invalid or future close date`);
      const score =
          ["administrative", "fiscal", "legal", "historical"].reduce((t, k) => t + s[k] * W[k], 0) /
          5,
        end = new Date(closed);
      end.setUTCFullYear(end.getUTCFullYear() + (s.statutoryYears || 0));
      const expired = end <= asOf,
        why = [];
      let disp;
      if (s.legalHold) {
        disp = "RETAIN: LEGAL HOLD";
        why.push("legal hold overrides every retention rule: destruction would be unlawful");
      } else if (s.historical >= 5) {
        disp = "TRANSFER TO ARCHIVE (permanent)";
        why.push("historical value 5 = permanent value");
      } else if (!expired) {
        disp = "RETAIN until statutory period ends";
        why.push(`statutory retention runs to ${end.toISOString().slice(0, 10)}`);
      } else if (score >= 70) {
        disp = "TRANSFER TO ARCHIVE (appraised)";
        why.push(`value score ${score.toFixed(0)} >= 70`);
      } else if (score >= 45) {
        disp = "RETAIN for further review in 3 years";
        why.push(`value score ${score.toFixed(0)} in review band 45-70`);
      } else {
        disp = "DESTROY (authorised, with certificate)";
        why.push(`retention expired and value score ${score.toFixed(0)} < 45`);
      }
      return {
        series: s.title,
        valueScore: Math.round(score * 10) / 10,
        statutoryRetentionEnds: s.statutoryYears
          ? end.toISOString().slice(0, 10)
          : "no statutory minimum",
        disposition: disp,
        reasons: why,
      };
    });
    return {
      asOf: i.asOf,
      results: out,
      summary: Object.entries(
        out.reduce(
          (m, o) => (
            (m[o.disposition.split(":")[0].split(" (")[0]] =
              (m[o.disposition.split(":")[0].split(" (")[0]] || 0) + 1),
            m
          ),
          {},
        ),
      ).map(([k, v]) => `${k}: ${v}`),
      note: "Destruction needs a signed authorisation and a certificate; never destroy records under legal hold, audit or pending litigation. Scores inform the archivist; they do not replace professional judgement.",
    };
  },
});
