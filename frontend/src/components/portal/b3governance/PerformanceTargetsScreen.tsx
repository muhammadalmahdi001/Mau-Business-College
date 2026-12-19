// B3 DIR-024 — institutional performance against annual targets: set targets, refresh live figures, record manual ones.
// Routes called: GET /registry-b3-governance/performance{,/metrics}, /people; POST /performance/targets, /performance/targets/:id/{retire,record}, /performance/refresh
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, when } from "../ui51";
import { Card, Field, Figure, FigureRow, Meter, TwoStep } from "../ui56";
import { Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { StaffPicker, type Person } from "../b2hr/hrShared";
import { ActionButton, NumberBox, SelectField } from "../b3shared";

const BASE = "/registry-b3-governance";
type Metric = { key: string; label: string; unit: string };
type Row = {
  id: string;
  label: string;
  unit: string;
  direction: string;
  target: number;
  sourceKey: string;
  owner: string;
  actual: number | null;
  status: string;
  progress: number;
  at: string | null;
  trend: string;
  history: { at: string; actual: number; status: string }[];
};
type Card_ = {
  year: number;
  counts: { green: number; amber: number; red: number; none: number };
  rows: Row[];
};
const ST: Record<string, "ok" | "warn" | "danger" | "neutral"> = {
  green: "ok",
  amber: "warn",
  red: "danger",
  none: "neutral",
};
const ST_TEXT: Record<string, string> = {
  green: "On target",
  amber: "Close",
  red: "Off target",
  none: "No figure yet",
};
const TREND: Record<string, string> = {
  better: "Improving",
  worse: "Slipping",
  flat: "Unchanged",
  none: "",
};
const thisYear = new Date().getUTCFullYear();

export default function PerformanceTargetsScreen() {
  const [tab, setTab] = useState("card");
  const [year, setYear] = useState(String(thisYear));
  const q = useGet<Card_>(`${BASE}/performance?year=${year}`, [year]);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Performance against targets"
        intro="Each target has an owner and a direction. Live figures are computed from the college's own records; others are entered by the owner with a note on the source."
      />
      <Tabs
        label="Performance"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "card", label: "Scorecard" },
          { id: "set", label: "Set a target" },
        ]}
      />
      {tab === "card" && (
        <TabPanel id="card">
          <Scorecard q={q} year={year} setYear={setYear} />
        </TabPanel>
      )}
      {tab === "set" && (
        <TabPanel id="set">
          <SetTarget year={Number(year)} onDone={q.reload} />
        </TabPanel>
      )}
    </div>
  );
}

function Scorecard({
  q,
  year,
  setYear,
}: {
  q: { data: Card_ | null; err: string; busy: boolean; reload: () => void };
  year: string;
  setYear: (y: string) => void;
}) {
  const refresh = useAction(q.reload);
  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-32">
          <NumberBox label="Year" value={year} onChange={setYear} min={2020} max={2100} />
        </div>
        <ActionButton
          busy={refresh.busy}
          onClick={() =>
            void refresh.run(
              `${BASE}/performance/refresh`,
              "POST",
              { year: Number(year) },
              "Live figures refreshed.",
            )
          }
        >
          Refresh live figures
        </ActionButton>
      </div>
      <Notice msg={refresh.msg} err={refresh.err} />
      <Loaded q={q} empty={<Empty>No targets set for this year.</Empty>}>
        {(c) => (
          <>
            <FigureRow>
              <Figure label="On target" value={c.counts.green} tone="ok" />
              <Figure label="Close" value={c.counts.amber} tone="warn" />
              <Figure
                label="Off target"
                value={c.counts.red}
                tone={c.counts.red ? "danger" : "ok"}
              />
              <Figure label="No figure yet" value={c.counts.none} />
            </FigureRow>
            {c.rows.length === 0 ? (
              <Empty>No targets set for this year.</Empty>
            ) : (
              <ul className="space-y-3">
                {c.rows.map((r) => (
                  <li key={r.id}>
                    <Target r={r} onDone={q.reload} />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Loaded>
    </>
  );
}

function Target({ r, onDone }: { r: Row; onDone: () => void }) {
  const [actual, setActual] = useState("");
  const [note, setNote] = useState("");
  const act = useAction(() => {
    setActual("");
    setNote("");
    onDone();
  });
  const unit = r.unit === "percent" ? "%" : "";
  return (
    <Card title={r.label}>
      <p className="text-sm">
        <ToneBadge text={ST_TEXT[r.status]} tone={ST[r.status]} />{" "}
        {r.actual === null ? "" : `${r.actual}${unit} of ${r.target}${unit} target`} ·{" "}
        {r.direction === "lower" ? "lower is better" : "higher is better"} · owner {r.owner}{" "}
        {TREND[r.trend] && <span className="text-ink/65">· {TREND[r.trend]}</span>}
      </p>
      <Meter label={`${r.progress}% of the way`} value={r.progress} />
      {r.at && <p className="text-xs text-ink/60">Last figure {when(r.at)}</p>}
      {r.sourceKey === "manual" ? (
        <div className="mt-2 grid gap-2 sm:grid-cols-[8rem_1fr_auto] sm:items-end">
          <NumberBox label="New figure" value={actual} onChange={setActual} min={0} />
          <Field label="Where does it come from?" value={note} onChange={setNote} max={300} />
          <ActionButton
            busy={act.busy}
            disabled={!actual || note.trim().length < 5}
            why="Enter the figure and its source."
            onClick={() =>
              void act.run(
                `${BASE}/performance/targets/${r.id}/record`,
                "POST",
                { actual: Number(actual), note },
                "Figure recorded.",
              )
            }
          >
            Record
          </ActionButton>
        </div>
      ) : (
        <Hint>Taken from live college records.</Hint>
      )}
      <div className="mt-2">
        <TwoStep
          label="Retire target"
          sure="Yes, retire"
          danger
          onYes={() =>
            void act.run(
              `${BASE}/performance/targets/${r.id}/retire`,
              "POST",
              undefined,
              "Target retired.",
            )
          }
        />
      </div>
      <Notice msg={act.msg} err={act.err} />
    </Card>
  );
}

function SetTarget({ year, onDone }: { year: number; onDone: () => void }) {
  const metrics = useGet<Metric[]>(`${BASE}/performance/metrics`);
  const [source, setSource] = useState("manual");
  const [label, setLabel] = useState("");
  const [code, setCode] = useState("");
  const [target, setTarget] = useState("");
  const [direction, setDirection] = useState("higher");
  const [unit, setUnit] = useState("count");
  const [band, setBand] = useState("10");
  const [owner, setOwner] = useState<Person | null>(null);
  const act = useAction(() => {
    setLabel("");
    setCode("");
    setTarget("");
    setOwner(null);
    onDone();
  });
  const pick = (m: Metric[], key: string) => {
    setSource(key);
    const x = m.find((y) => y.key === key);
    if (x) {
      setLabel(x.label);
      setCode(x.key);
      setUnit(x.unit);
    }
  };
  const why = !/^[a-z0-9_]{3,40}$/.test(code)
    ? "The short code needs 3 to 40 lowercase letters, numbers or underscores."
    : label.trim().length < 3
      ? "Name the target."
      : target === "" || Number(target) < 0
        ? "Enter the target."
        : !owner
          ? "Choose the owner."
          : "";
  return (
    <Card title={`Set a target for ${year}`}>
      <div className="space-y-3">
        <Loaded q={metrics}>
          {(m) => (
            <SelectField
              label="Figure comes from"
              value={source}
              onChange={(v) => pick(m, v)}
              options={[
                { id: "manual", label: "Entered by the owner" },
                ...m.map((x) => ({ id: x.key, label: x.label })),
              ]}
            />
          )}
        </Loaded>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" value={label} onChange={setLabel} max={120} />
          <Field
            label="Short code"
            value={code}
            onChange={setCode}
            max={40}
            hint="Lowercase, no spaces"
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          <NumberBox label="Target" value={target} onChange={setTarget} min={0} />
          <SelectField
            label="Counted as"
            value={unit}
            onChange={setUnit}
            options={[
              { id: "count", label: "A number" },
              { id: "percent", label: "A percentage" },
            ]}
          />
          <SelectField
            label="Better is"
            value={direction}
            onChange={setDirection}
            options={[
              { id: "higher", label: "Higher" },
              { id: "lower", label: "Lower" },
            ]}
          />
          <NumberBox
            label="Close means within (%)"
            value={band}
            onChange={setBand}
            min={1}
            max={50}
          />
        </div>
        <div>
          <p className="text-sm font-medium">Owner {owner ? `: ${owner.name}` : ""}</p>
          <StaffPicker base={BASE} picked={owner?.id} onPick={setOwner} />
        </div>
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/performance/targets`,
              "POST",
              {
                kpiKey: code,
                label,
                year,
                targetValue: Number(target),
                direction,
                unit,
                amberBand: Number(band),
                sourceKey: source,
                ownerId: owner?.id,
              },
              "Target saved.",
            )
          }
        >
          Save target
        </ActionButton>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </Card>
  );
}
