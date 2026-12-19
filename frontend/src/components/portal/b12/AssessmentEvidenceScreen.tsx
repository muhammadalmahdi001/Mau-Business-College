// B12 RIN-009 — Assessment-process evidence for inspectors. Route: GET /registry-b12/assessment-evidence
import { Loaded, when, useGet } from "../ui51";
import { PageHeader } from "../ui57";
import { Tbl } from "../b10/b10ui";

export default function AssessmentEvidenceScreen() {
  const q = useGet<{
    generatedAt: string;
    areaLabel: string;
    lines: { measure: string; value: number }[];
  }>("/registry-b12/assessment-evidence");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Assessment process evidence"
        intro="Totals only. No learner is named. Each time you open this page it is recorded in the inspection access log."
      />
      <Loaded q={q}>
        {(d) => (
          <div className="space-y-2">
            <p className="text-sm">
              {d.areaLabel} · produced {when(d.generatedAt)}
            </p>
            <Tbl
              caption="Assessment process measures"
              empty="No assessments yet."
              rows={d.lines}
              cols={[
                { head: "Measure", cell: (r) => r.measure },
                { head: "Total", cell: (r) => r.value },
              ]}
            />
          </div>
        )}
      </Loaded>
    </div>
  );
}
