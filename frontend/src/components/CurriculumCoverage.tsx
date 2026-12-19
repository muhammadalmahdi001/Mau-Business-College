import { useState } from "react";
import { apiFetch } from "../lib/api";

// A6b (CMP014, CMP015, CMP023–CMP026, CMP028) — one-click coverage, completion, gap and evidence-sufficiency views per programme.

type UnitCov = {
  unitId: string;
  code: string;
  title: string;
  outcomes: number;
  outcomesAssessed: number;
  outcomeCoveragePercent: number | null;
  competenciesMapped: number;
  gaps: string[];
};
type Coverage = {
  units: UnitCov[];
  totals: {
    units: number;
    unitsWithoutOutcomes: number;
    outcomes: number;
    outcomesAssessed: number;
    outcomeCoveragePercent: number | null;
    competencies: number;
    competenciesWithoutUnits: number;
    competencyCoveragePercent: number | null;
  };
  competenciesWithoutUnits: { id: string; name: string }[];
};
type Completion = {
  cohort: number;
  completion: {
    competencyId: string;
    name: string;
    advanced: number;
    competent: number;
    developing: number;
    notStarted: number;
    completedPercent: number | null;
    trainerVerified: number;
    industryVerified: number;
  }[];
  gaps: { competencyId: string; name: string; reason: string; severity: "high" | "medium" }[];
};
type Sufficiency = {
  minEvidence: number;
  reviewed: number;
  insufficient: number;
  rows: {
    studentId: string;
    studentName: string;
    competencyName: string;
    level: string;
    sufficient: boolean;
    shortfalls: string[];
  }[];
};
type Attainment = {
  passPercent: number;
  outcomes: {
    id: string;
    code: string;
    description: string;
    students: number;
    unmarked: number;
    averagePercent: number | null;
    attainedPercent: number | null;
  }[];
};

const p = (v: number | null) => (v === null ? "—" : `${v}%`);

export function ProgrammeCoverage({ programmeId }: { programmeId: string }) {
  const [open, setOpen] = useState(false);
  const [coverage, setCoverage] = useState<Coverage | null>(null);
  const [completion, setCompletion] = useState<Completion | null>(null);
  const [sufficiency, setSufficiency] = useState<Sufficiency | null>(null);
  const [attainment, setAttainment] = useState<{ unit: string; data: Attainment } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setError(null);
    try {
      const base = `/curriculum-reports/programmes/${programmeId}`;
      const [c, k, s] = await Promise.all([
        apiFetch<Coverage>(`${base}/coverage`),
        apiFetch<Completion>(`${base}/competency-completion`),
        apiFetch<Sufficiency>(`${base}/evidence-sufficiency`),
      ]);
      setCoverage(c);
      setCompletion(k);
      setSufficiency(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the coverage reports.");
    }
  }

  async function showAttainment(unit: UnitCov) {
    try {
      setAttainment({
        unit: `${unit.code} ${unit.title}`,
        data: await apiFetch<Attainment>(
          `/curriculum-reports/units/${unit.unitId}/outcome-attainment`,
        ),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load outcome attainment.");
    }
  }

  return (
    <div className="mt-3 border-t border-line pt-3">
      <button
        className="btn-secondary text-xs"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next && !coverage) void load();
        }}
      >
        {open ? "Hide coverage & competency reports" : "Coverage & competency reports"}
      </button>
      {open && (
        <div className="mt-3 space-y-5 text-xs">
          {error && <p className="text-navy-dark">{error}</p>}
          {coverage && (
            <section>
              <p className="font-medium uppercase tracking-wide text-ink/50">Curriculum coverage</p>
              <p className="mt-1 text-ink/70">
                {coverage.totals.units} units · {coverage.totals.outcomesAssessed}/
                {coverage.totals.outcomes} outcomes assessed (
                {p(coverage.totals.outcomeCoveragePercent)}) ·{" "}
                {coverage.totals.competencies - coverage.totals.competenciesWithoutUnits}/
                {coverage.totals.competencies} competencies taught by a unit (
                {p(coverage.totals.competencyCoveragePercent)})
              </p>
              <ul className="mt-2 divide-y divide-line">
                {coverage.units.map((u) => (
                  <li key={u.unitId} className="py-1.5">
                    <div className="flex items-center justify-between">
                      <span>
                        {u.code} — {u.title}
                      </span>
                      <span className="flex items-center gap-3 text-ink/60">
                        {u.outcomes} outcomes · {p(u.outcomeCoveragePercent)} assessed
                        <button
                          className="text-navy hover:underline"
                          onClick={() => showAttainment(u)}
                        >
                          Attainment
                        </button>
                      </span>
                    </div>
                    {u.gaps.length > 0 && <p className="mt-0.5 text-ink/45">{u.gaps.join(" ")}</p>}
                  </li>
                ))}
              </ul>
              {attainment && (
                <div className="mt-2 rounded border border-line p-2">
                  <p className="font-medium">
                    Outcome attainment — {attainment.unit} (pass mark {attainment.data.passPercent}
                    %)
                  </p>
                  {attainment.data.outcomes.length === 0 && (
                    <p className="text-ink/50">No learning outcomes defined for this unit.</p>
                  )}
                  <ul className="mt-1 space-y-0.5">
                    {attainment.data.outcomes.map((o) => (
                      <li key={o.id}>
                        {o.code}:{" "}
                        {o.students === 0
                          ? "no marked responses yet"
                          : `${p(o.averagePercent)} average, ${p(o.attainedPercent)} of ${o.students} students at the pass mark`}
                        {o.unmarked > 0 && ` (${o.unmarked} unmarked)`}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}
          {completion && (
            <section>
              <p className="font-medium uppercase tracking-wide text-ink/50">
                Competency completion — {completion.cohort} active students
              </p>
              <ul className="mt-1 space-y-0.5">
                {completion.completion.length === 0 && (
                  <li className="text-ink/50">No competencies defined for this programme.</li>
                )}
                {completion.completion.map((c) => (
                  <li key={c.competencyId}>
                    {c.name}: {p(c.completedPercent)} complete ({c.advanced} advanced, {c.competent}{" "}
                    competent, {c.developing} developing, {c.notStarted} not started) ·{" "}
                    {c.trainerVerified} trainer-verified, {c.industryVerified} industry-verified
                  </li>
                ))}
              </ul>
              {completion.gaps.length > 0 && (
                <div className="mt-2">
                  <p className="font-medium text-ink/70">Gaps</p>
                  <ul className="mt-0.5 space-y-0.5">
                    {completion.gaps.map((g) => (
                      <li
                        key={g.competencyId}
                        className={g.severity === "high" ? "text-navy-dark" : "text-ink/60"}
                      >
                        {g.name}: {g.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}
          {sufficiency && (
            <section>
              <p className="font-medium uppercase tracking-wide text-ink/50">
                Evidence sufficiency
              </p>
              <p className="mt-1 text-ink/70">
                {sufficiency.reviewed} achieved competencies reviewed · {sufficiency.insufficient}{" "}
                need attention (minimum {sufficiency.minEvidence} accepted evidence item)
              </p>
              <ul className="mt-1 space-y-0.5">
                {sufficiency.rows
                  .filter((r) => !r.sufficient)
                  .slice(0, 25)
                  .map((r, i) => (
                    <li key={i}>
                      {r.studentName} · {r.competencyName} ({r.level}): {r.shortfalls.join(" ")}
                    </li>
                  ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
