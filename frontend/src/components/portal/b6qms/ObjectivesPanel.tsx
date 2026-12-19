// Routes called: GET /registry-b6-qms/objectives, /objectives/owners; POST /objectives, /objectives/:id/approve|readings|close, /objectives/remind
import { useState } from "react";
import { Loaded, useGet, day, words } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Empty, ToneBadge } from "../ui57";
import { ActionButton, DateBox, NumberBox, SelectField } from "../b3shared";
import { Horizontal, Item, ReasonAction, inputDate, useDo } from "../b6shared/b6kit";

const BASE = "/registry-b6-qms";
type Obj = {
  id: string;
  code: string;
  title: string;
  areaLabel: string;
  statement: string;
  measure: string;
  unit: string;
  baseline: number | null;
  target: number;
  direction: string;
  reviewEvery: string;
  status: string;
  owner: string;
  approved: boolean;
  approvedBy: string | null;
  startsAt: string;
  endsAt: string;
  latest: { value: number; asAt: string; source: string } | null;
  progress: number | null;
  elapsed: number;
  reached: boolean;
  rag: string;
  trend: { label: string };
  nextReview: string;
  review: string;
  series: { at: string; value: number }[];
  mine: boolean;
};
type Board = {
  items: Obj[];
  areas: { id: string; label: string }[];
  cadences: { id: string; label: string }[];
  units: string[];
  canManage: boolean;
  tally: { active: number; red: number; reviewsDue: number; unapproved: number; achieved: number };
};
const ragTone = (r: string) =>
  (r === "red"
    ? "danger"
    : r === "amber"
      ? "warn"
      : r === "green" || r === "achieved"
        ? "ok"
        : "neutral") as "danger" | "warn" | "ok" | "neutral";
const ragText = (r: string) =>
  (
    ({
      red: "Behind",
      amber: "Slightly behind",
      green: "On track",
      achieved: "Achieved",
      none: "No readings",
    }) as Record<string, string>
  )[r] ?? r;

export default function ObjectivesPanel() {
  const [area, setArea] = useState("");
  const q = useGet<Board>(`${BASE}/objectives${area ? `?area=${area}` : ""}`);
  const act = useDo(q.reload);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-4">
          {act.view}
          <FigureRow>
            <Figure label="Active" value={d.tally.active} />
            <Figure label="Behind" value={d.tally.red} tone={d.tally.red ? "danger" : undefined} />
            <Figure
              label="Readings overdue"
              value={d.tally.reviewsDue}
              tone={d.tally.reviewsDue ? "warn" : undefined}
            />
            <Figure label="Waiting for approval" value={d.tally.unapproved} />
            <Figure label="Achieved" value={d.tally.achieved} />
          </FigureRow>
          <div className="flex flex-wrap items-end gap-3">
            {d.canManage && (
              <ActionButton kind={adding ? "plain" : "primary"} onClick={() => setAdding(!adding)}>
                {adding ? "Close" : "Set an objective"}
              </ActionButton>
            )}
            {d.canManage && (
              <ActionButton
                kind="plain"
                busy={act.busy}
                onClick={() =>
                  void act.run(`${BASE}/objectives/remind`, "POST", {}, "Owners reminded.")
                }
              >
                Remind owners of overdue readings
              </ActionButton>
            )}
            <SelectField
              label=""
              value={area}
              blank="All areas"
              options={d.areas}
              onChange={setArea}
            />
          </div>
          {adding && (
            <Create
              d={d}
              done={() => {
                setAdding(false);
                q.reload();
              }}
            />
          )}
          {d.items.length === 0 && <Empty>No quality objectives yet.</Empty>}
          {d.items.map((o) => (
            <Item
              key={o.id}
              title={o.title}
              sub={`${o.code} · ${o.areaLabel} · owner ${o.owner} · ${day(o.startsAt)} to ${day(o.endsAt)}`}
              badges={
                <>
                  <ToneBadge
                    text={o.status === "active" ? ragText(o.rag) : words(o.status)}
                    tone={o.status === "active" ? ragTone(o.rag) : "ok"}
                  />
                  {!o.approved && o.status === "active" && (
                    <ToneBadge text="Not approved" tone="warn" />
                  )}
                  {o.review === "overdue" && <ToneBadge text="Reading overdue" tone="danger" />}
                </>
              }
              actions={
                <>
                  {d.canManage && !o.approved && o.status === "active" && (
                    <ActionButton
                      busy={act.busy}
                      onClick={() =>
                        void act.run(`${BASE}/objectives/${o.id}/approve`, "POST", {}, "Approved.")
                      }
                    >
                      Approve
                    </ActionButton>
                  )}
                  {o.status === "active" && o.approved && (o.mine || d.canManage) && (
                    <button
                      type="button"
                      className="min-h-[44px] text-sm underline"
                      onClick={() => setOpen(open === o.id ? null : o.id)}
                    >
                      {open === o.id ? "Close" : "Record a reading"}
                    </button>
                  )}
                  {d.canManage && o.status === "active" && o.reached && (
                    <ReasonAction
                      label="Confirm achieved"
                      kind="primary"
                      min={20}
                      busy={act.busy}
                      onGo={(note) =>
                        void act.run(
                          `${BASE}/objectives/${o.id}/close`,
                          "POST",
                          { outcome: "achieved", note },
                          "Marked as achieved.",
                        )
                      }
                    />
                  )}
                  {d.canManage && o.status === "active" && (
                    <ReasonAction
                      label="Drop"
                      min={20}
                      placeholder="Why is it being dropped?"
                      busy={act.busy}
                      onGo={(note) =>
                        void act.run(
                          `${BASE}/objectives/${o.id}/close`,
                          "POST",
                          { outcome: "dropped", note },
                          "Dropped.",
                        )
                      }
                    />
                  )}
                </>
              }
            >
              <p>{o.statement}</p>
              <p className="text-xs text-ink/60">Measured by: {o.measure}</p>
              <p className="text-sm">
                From {o.baseline ?? "?"} to {o.target} {o.unit} (
                {o.direction === "up" ? "should rise" : "should fall"})
                {o.latest
                  ? ` — now ${o.latest.value} on ${day(o.latest.asAt)}`
                  : " — no reading yet"}
              </p>
              {o.progress !== null && (
                <Horizontal
                  label={`Progress ${Math.max(0, Math.min(100, o.progress))}% · calendar ${o.elapsed}% · ${o.trend.label}`}
                  pct={Math.max(0, Math.min(100, o.progress))}
                />
              )}
              {o.series.length > 1 && (
                <p className="text-xs text-ink/60">
                  Readings: {o.series.map((s) => s.value).join(" → ")}
                </p>
              )}
              {o.status === "active" && (
                <p className="text-xs text-ink/60">
                  Next reading by {day(o.nextReview)} ({words(o.reviewEvery)})
                </p>
              )}
              {open === o.id && (
                <Reading
                  o={o}
                  done={() => {
                    setOpen(null);
                    q.reload();
                  }}
                />
              )}
            </Item>
          ))}
        </div>
      )}
    </Loaded>
  );
}
function Reading({ o, done }: { o: Obj; done: () => void }) {
  const [v, setV] = useState("");
  const [at, setAt] = useState(inputDate(0));
  const [src, setSrc] = useState("");
  const act = useDo(done);
  const why =
    v.trim() === "" || Number.isNaN(Number(v))
      ? "Enter the figure."
      : src.trim().length < 8
        ? "Say where it comes from (8 characters or more)."
        : "";
  return (
    <div className="space-y-2 border-t border-line pt-2">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-3">
        <NumberBox label={`Figure (${o.unit})`} value={v} onChange={setV} step={0.01} />
        <DateBox label="As at" value={at} onChange={setAt} />
        <Field
          label="Source"
          value={src}
          onChange={setSrc}
          max={300}
          hint="For example “Registrar results report, Term 2”"
        />
      </div>
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/objectives/${o.id}/readings`,
            "POST",
            { value: Number(v), asAt: new Date(`${at}T12:00:00`).toISOString(), source: src },
            "Reading recorded.",
          )
        }
      >
        Save reading
      </ActionButton>
    </div>
  );
}
function Create({ d, done }: { d: Board; done: () => void }) {
  const owners = useGet<{ items: { id: string; label: string; role: string }[] }>(
    `${BASE}/objectives/owners`,
  );
  const act = useDo(done);
  const [f, setF] = useState({
    title: "",
    area: "teaching",
    statement: "",
    measure: "",
    unit: "percent",
    baseline: "",
    target: "",
    direction: "up",
    every: "quarterly",
    from: inputDate(0),
    to: inputDate(365),
    owner: "",
  });
  const why =
    f.title.trim().length < 8
      ? "Give it a title (8+ characters)."
      : f.statement.trim().length < 30
        ? "Say what you want to achieve (30+ characters)."
        : f.measure.trim().length < 15
          ? "Say how it is measured (15+ characters)."
          : f.target.trim() === "" || Number.isNaN(Number(f.target))
            ? "Enter the target."
            : !f.owner
              ? "Choose an owner."
              : "";
  return (
    <Card title="Set an objective">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Title" value={f.title} onChange={(v) => setF({ ...f, title: v })} max={200} />
        <SelectField
          label="Area"
          value={f.area}
          options={d.areas}
          onChange={(v) => setF({ ...f, area: v })}
        />
      </div>
      <Field
        label="What we want to achieve"
        area
        rows={2}
        value={f.statement}
        onChange={(v) => setF({ ...f, statement: v })}
        max={1500}
      />
      <Field
        label="How it is measured"
        area
        rows={2}
        value={f.measure}
        onChange={(v) => setF({ ...f, measure: v })}
        max={600}
        hint="Name the number and where it comes from."
      />
      <div className="grid gap-3 sm:grid-cols-4">
        <SelectField
          label="Unit"
          value={f.unit}
          options={d.units.map((u) => ({ id: u, label: u }))}
          onChange={(v) => setF({ ...f, unit: v })}
        />
        <NumberBox
          label="Starting figure"
          value={f.baseline}
          onChange={(v) => setF({ ...f, baseline: v })}
          step={0.01}
        />
        <NumberBox
          label="Target"
          value={f.target}
          onChange={(v) => setF({ ...f, target: v })}
          step={0.01}
        />
        <SelectField
          label="Should it"
          value={f.direction}
          options={[
            { id: "up", label: "Go up" },
            { id: "down", label: "Go down" },
          ]}
          onChange={(v) => setF({ ...f, direction: v })}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <DateBox label="Starts" value={f.from} onChange={(v) => setF({ ...f, from: v })} />
        <DateBox label="Ends" value={f.to} onChange={(v) => setF({ ...f, to: v })} />
        <SelectField
          label="Readings"
          value={f.every}
          options={d.cadences}
          onChange={(v) => setF({ ...f, every: v })}
        />
        <SelectField
          label="Owner"
          value={f.owner}
          blank="Choose…"
          options={(owners.data?.items ?? []).map((x) => ({
            id: x.id,
            label: `${x.label} (${words(x.role.toLowerCase())})`,
          }))}
          onChange={(v) => setF({ ...f, owner: v })}
        />
      </div>
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/objectives`,
            "POST",
            {
              title: f.title,
              area: f.area,
              statement: f.statement,
              measure: f.measure,
              unit: f.unit,
              baseline: f.baseline.trim() === "" ? null : Number(f.baseline),
              target: Number(f.target),
              direction: f.direction,
              reviewEvery: f.every,
              startsAt: new Date(`${f.from}T00:00:00`).toISOString(),
              endsAt: new Date(`${f.to}T23:59:59`).toISOString(),
              ownerId: f.owner,
            },
            "Objective set. Someone else must approve it.",
          )
        }
      >
        Save objective
      </ActionButton>
    </Card>
  );
}
