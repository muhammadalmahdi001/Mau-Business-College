// B3 DIR-002 — intake trends over 12 months, year-on-year change and progress against annual intake targets.
// Routes called: GET /registry-b3-executive/trends, /trends/targets; POST /trends/targets
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet } from "../ui51";
import { Card, Field, Figure, FigureRow, Meter } from "../ui56";
import { Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { ActionButton, NumberBox } from "../b3shared";

const BASE = "/registry-b3-executive";
type Metric = {
  metric: string;
  label: string;
  series: { month: string; count: number }[];
  yoy: { last12: number; previous12: number; changePct: number | null };
};
type Trends = { metrics: Metric[] };
type Line = {
  metric: string;
  label: string;
  target: number | null;
  note: string | null;
  actual: number;
  line: { expectedByNow: number; status: string } | null;
};
const ST: Record<string, "ok" | "warn" | "danger"> = {
  reached: "ok",
  ahead: "ok",
  on_track: "warn",
  behind: "danger",
};
const ST_TEXT: Record<string, string> = {
  reached: "Target reached",
  ahead: "Ahead of the year's pace",
  on_track: "On pace",
  behind: "Behind the year's pace",
};

export default function ExecTrendsScreen() {
  const [tab, setTab] = useState("trends");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Intake trends"
        intro="Applications, offers, acceptances and enrolments month by month, compared with the year before and with the targets you set."
      />
      <Tabs
        label="Trends"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "trends", label: "Last 12 months" },
          { id: "targets", label: "Targets" },
        ]}
      />
      {tab === "trends" && (
        <TabPanel id="trends">
          <Series />
        </TabPanel>
      )}
      {tab === "targets" && (
        <TabPanel id="targets">
          <Targets />
        </TabPanel>
      )}
    </div>
  );
}

function Series() {
  const q = useGet<Trends>(`${BASE}/trends`);
  return (
    <Loaded q={q} empty={<Empty>No data yet.</Empty>}>
      {(t) => (
        <div className="space-y-3">
          {t.metrics.map((m) => {
            const max = Math.max(1, ...m.series.map((s) => s.count));
            return (
              <Card key={m.metric} title={m.label}>
                <FigureRow>
                  <Figure label="Last 12 months" value={m.yoy.last12} />
                  <Figure label="Year before" value={m.yoy.previous12} />
                  <Figure
                    label="Change"
                    value={
                      m.yoy.changePct === null
                        ? "No comparison"
                        : `${m.yoy.changePct > 0 ? "+" : ""}${m.yoy.changePct}%`
                    }
                    tone={m.yoy.changePct !== null && m.yoy.changePct < 0 ? "warn" : "ok"}
                  />
                </FigureRow>
                <ol
                  className="mt-2 grid grid-cols-6 gap-2 sm:grid-cols-12"
                  aria-label={`${m.label} by month`}
                >
                  {m.series.map((s) => (
                    <li key={s.month} className="text-center text-xs">
                      <div className="flex h-24 items-end justify-center bg-navy/5">
                        <div
                          className="w-full bg-navy"
                          style={{ height: `${Math.max(2, (s.count / max) * 100)}%` }}
                          role="img"
                          aria-label={`${s.month}: ${s.count}`}
                        />
                      </div>
                      <span className="block">{s.count}</span>
                      <span className="block text-ink/60">{s.month.slice(5)}</span>
                    </li>
                  ))}
                </ol>
              </Card>
            );
          })}
        </div>
      )}
    </Loaded>
  );
}

function Targets() {
  const [year, setYear] = useState(String(new Date().getUTCFullYear()));
  const q = useGet<{ year: number; lines: Line[] }>(`${BASE}/trends/targets?year=${year}`, [year]);
  return (
    <>
      <div className="w-32">
        <NumberBox label="Year" value={year} onChange={setYear} min={2020} max={2100} />
      </div>
      <Loaded q={q}>
        {(d) => (
          <ul className="space-y-3">
            {d.lines.map((l) => (
              <li key={l.metric}>
                <TargetCard l={l} year={d.year} onDone={q.reload} />
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </>
  );
}

function TargetCard({ l, year, onDone }: { l: Line; year: number; onDone: () => void }) {
  const [target, setTarget] = useState(l.target === null ? "" : String(l.target));
  const [note, setNote] = useState(l.note ?? "");
  const act = useAction(onDone);
  const t = Number(target);
  return (
    <Card title={l.label}>
      <p className="text-sm">
        So far this year: <strong>{l.actual}</strong>
        {l.target !== null ? ` of ${l.target}` : ""}{" "}
        {l.line && <ToneBadge text={ST_TEXT[l.line.status]} tone={ST[l.line.status]} />}
      </p>
      {l.target !== null && l.line && (
        <>
          <Meter
            label={`${l.actual} of ${l.target}; pace says about ${l.line.expectedByNow} by now`}
            value={Math.min(100, Math.round((l.actual / Math.max(1, l.target)) * 100))}
          />
        </>
      )}
      <div className="mt-2 grid gap-2 sm:grid-cols-[8rem_1fr_auto] sm:items-end">
        <NumberBox label="Target" value={target} onChange={setTarget} min={0} />
        <Field label="Note" value={note} onChange={setNote} max={300} />
        <ActionButton
          busy={act.busy}
          disabled={!Number.isInteger(t) || target === "" || t < 0}
          why="Enter a whole number."
          onClick={() =>
            void act.run(
              `${BASE}/trends/targets`,
              "POST",
              { metric: l.metric, year, target: t, note },
              "Target saved.",
            )
          }
        >
          Save
        </ActionButton>
      </div>
      <Notice msg={act.msg} err={act.err} />
      {l.target === null && <Hint>No target set for this year yet.</Hint>}
    </Card>
  );
}
