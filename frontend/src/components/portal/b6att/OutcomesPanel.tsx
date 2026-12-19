// ATT-016 placement outcome report. Routes called: GET /registry-b6-att/outcomes, /outcomes/csv
import { useState } from "react";
import { Loaded, useGet } from "../ui51";
import { Figure, FigureRow } from "../ui56";
import { Banner, DataTable, Hint, type Column } from "../ui57";
import { ActionButton } from "../b3shared";
import { Field } from "../ui56";
import { downloadFrom } from "../../../lib/api";
import { dateOnly } from "../b6shared/b6kit";

const BASE = "/registry-b6-att";
type G = {
  key: string;
  n: number;
  hidden: boolean;
  completedPct: number | null;
  concernsPct: number | null;
  avgHours: number | null;
  avgAbsent: number | null;
  avgFeedback: number | null;
  signOffPct: number | null;
  competentPct: number | null;
};
type D = {
  headline: {
    placements: number;
    completed: number;
    terminated: number;
    active: number;
    pending: number;
  };
  byProgramme: G[];
  byIntake: G[];
  byEmployer: G[];
  minCell: number;
  note: string;
};
const dash = (v: number | null, suf = "") => (v === null ? "—" : `${v}${suf}`);

export default function OutcomesPanel() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const qs = [
    from && `from=${encodeURIComponent(dateOnly(from))}`,
    to && `to=${encodeURIComponent(dateOnly(to))}`,
  ]
    .filter(Boolean)
    .join("&");
  const q = useGet<D>(`${BASE}/outcomes${qs ? `?${qs}` : ""}`);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Placements starting from" type="date" value={from} onChange={setFrom} />
        <Field label="and ending by" type="date" value={to} onChange={setTo} />
        <ActionButton
          kind="plain"
          onClick={() =>
            void downloadFrom(`${BASE}/outcomes/csv${qs ? `?${qs}` : ""}`, "placement-outcomes.csv")
          }
        >
          Download CSV
        </ActionButton>
      </div>
      <Loaded q={q}>
        {(d) => (
          <div className="space-y-4">
            <FigureRow>
              <Figure label="Placements" value={String(d.headline.placements)} />
              <Figure label="Completed" value={String(d.headline.completed)} />
              <Figure label="Running" value={String(d.headline.active)} />
              <Figure label="Terminated" value={String(d.headline.terminated)} />
            </FigureRow>
            <Banner tone="neutral" title="How to read this">
              {d.note}
            </Banner>
            <Table title="By programme" rows={d.byProgramme} />
            <Table title="By intake" rows={d.byIntake} />
            <Table title="By employer" rows={d.byEmployer} />
            <Hint>Supervisor rating is the average of the six rating areas, from 1 to 5.</Hint>
          </div>
        )}
      </Loaded>
    </div>
  );
}
function Table({ title, rows }: { title: string; rows: G[] }) {
  const cols: Column<G>[] = [
    { key: "k", head: title.replace("By ", ""), cell: (r) => r.key, sort: (r) => r.key },
    { key: "n", head: "Placements", cell: (r) => r.n, sort: (r) => r.n, align: "right" },
    {
      key: "c",
      head: "Completed",
      cell: (r) => (r.hidden ? `Fewer than 5` : dash(r.completedPct, "%")),
      align: "right",
    },
    { key: "x", head: "With concerns", cell: (r) => dash(r.concernsPct, "%"), align: "right" },
    { key: "h", head: "Avg hours", cell: (r) => dash(r.avgHours), align: "right" },
    { key: "a", head: "Avg days absent", cell: (r) => dash(r.avgAbsent), align: "right" },
    { key: "f", head: "Supervisor rating", cell: (r) => dash(r.avgFeedback), align: "right" },
    { key: "s", head: "Logbooks signed", cell: (r) => dash(r.signOffPct, "%"), align: "right" },
    { key: "m", head: "Skills competent", cell: (r) => dash(r.competentPct, "%"), align: "right" },
  ];
  return (
    <section className="space-y-2">
      <h3 className="text-base font-semibold">{title}</h3>
      <DataTable
        caption={title}
        columns={cols}
        rows={rows}
        rowKey={(r) => r.key}
        empty="No placements in this period."
      />
    </section>
  );
}
