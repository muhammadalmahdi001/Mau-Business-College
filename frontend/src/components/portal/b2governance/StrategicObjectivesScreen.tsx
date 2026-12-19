// B2 BRD-003 — strategic-plan objectives: owners, progress, risk and history.
// Routes called: GET /registry-b2-governance/objectives, GET /objectives/:id, POST /objectives, POST /objectives/:id/update, GET /people
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, day, when } from "../ui51";
import { Card, Field, Figure, FigureRow, Meter } from "../ui56";
import { Banner, Empty, Hint, PageHeader, ToneBadge } from "../ui57";

const BASE = "/registry-b2-governance";
type Obj = {
  id: string;
  code: string;
  title: string;
  description: string;
  perspective: string;
  owner: string;
  ownerId: string;
  status: string;
  progress: number;
  startDate: string;
  targetDate: string;
  expected: number;
  lagging: boolean;
  overdue: boolean;
};
type Data = {
  summary: { total: number; achieved: number; atRisk: number; averageProgress: number };
  objectives: Obj[];
};
type Person = { id: string; name: string; email: string };
const PERSP = ["academic", "financial", "learner", "operations", "people", "compliance"];
const STATUS = ["not_started", "on_track", "at_risk", "off_track", "achieved", "dropped"];
const tone = (s: string): "ok" | "warn" | "danger" | "neutral" =>
  s === "achieved" || s === "on_track"
    ? "ok"
    : s === "at_risk"
      ? "warn"
      : s === "off_track"
        ? "danger"
        : "neutral";

export default function StrategicObjectivesScreen() {
  const q = useGet<Data>(`${BASE}/objectives`);
  const [picked, setPicked] = useState("");
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Strategic plan objectives"
        intro="Each objective has one owner, a target date and a progress figure the owner keeps up to date."
        actions={
          <button
            type="button"
            className="min-h-[44px] bg-navy px-4 text-sm text-white"
            onClick={() => setAdding(!adding)}
          >
            {adding ? "Close the form" : "New objective"}
          </button>
        }
      />
      {adding && (
        <NewObjective
          onDone={() => {
            setAdding(false);
            q.reload();
          }}
        />
      )}
      <Loaded q={q} empty={<Empty>No objectives yet.</Empty>}>
        {(d) => (
          <div className="space-y-3">
            <FigureRow>
              <Figure label="Objectives" value={d.summary.total} />
              <Figure label="Achieved" value={d.summary.achieved} tone="ok" />
              <Figure
                label="At risk or off track"
                value={d.summary.atRisk}
                tone={d.summary.atRisk ? "danger" : "ok"}
              />
              <Figure label="Average progress" value={`${d.summary.averageProgress}%`} />
            </FigureRow>
            {d.objectives.length === 0 ? (
              <Empty>No objectives yet.</Empty>
            ) : (
              <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
                <ul className="space-y-2">
                  {d.objectives.map((o) => (
                    <li key={o.id}>
                      <button
                        type="button"
                        aria-pressed={picked === o.id}
                        onClick={() => setPicked(o.id)}
                        className={`w-full border p-3 text-left text-sm ${picked === o.id ? "border-navy bg-navy/5" : "border-line bg-white"}`}
                      >
                        <span className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium">
                            {o.code} · {o.title}
                          </span>
                          <ToneBadge
                            text={o.overdue ? "Past target date" : o.status.replace("_", " ")}
                            tone={o.overdue ? "danger" : tone(o.status)}
                          />
                        </span>
                        <span className="block text-xs text-ink/65">
                          {o.perspective} · owner {o.owner} · target {day(o.targetDate)}
                        </span>
                        <Meter
                          value={o.progress}
                          label={`${o.progress}% done (about ${o.expected}% expected by now)`}
                          tone={o.lagging ? "warn" : "ok"}
                        />
                      </button>
                    </li>
                  ))}
                </ul>
                <div>
                  {picked ? (
                    <Update
                      key={picked}
                      obj={d.objectives.find((o) => o.id === picked)!}
                      onDone={q.reload}
                    />
                  ) : (
                    <Hint>Choose an objective to see its history or post an update.</Hint>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </Loaded>
    </div>
  );
}

function NewObjective({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({
    title: "",
    description: "",
    perspective: "academic",
    startDate: "",
    targetDate: "",
  });
  const [owner, setOwner] = useState<Person | null>(null);
  const [text, setText] = useState("");
  const found = useGet<Person[]>(
    text.trim().length >= 2 ? `${BASE}/people?q=${encodeURIComponent(text.trim())}` : null,
    [text],
  );
  const act = useAction(onDone);
  return (
    <Card title="New objective">
      <div className="space-y-2">
        <Field label="Title" value={f.title} onChange={(v) => setF({ ...f, title: v })} max={160} />
        <Field
          label="What does success look like?"
          value={f.description}
          onChange={(v) => setF({ ...f, description: v })}
          area
          rows={3}
          max={3000}
        />
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm font-medium">
            Perspective
            <select
              className="input mt-1 w-full"
              value={f.perspective}
              onChange={(e) => setF({ ...f, perspective: e.target.value })}
            >
              {PERSP.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <Field
            label="Starts"
            type="date"
            value={f.startDate}
            onChange={(v) => setF({ ...f, startDate: v })}
          />
          <Field
            label="Target date"
            type="date"
            value={f.targetDate}
            onChange={(v) => setF({ ...f, targetDate: v })}
          />
        </div>
        <p className="text-sm font-medium">Owner: {owner?.name ?? "not chosen"}</p>
        <Field label="Find the owner" value={text} onChange={setText} />
        {found.data && found.data.length > 0 && (
          <ul className="space-y-1">
            {found.data.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="min-h-[44px] w-full border border-line bg-white p-2 text-left text-sm"
                  onClick={() => {
                    setOwner(p);
                    setText("");
                  }}
                >
                  {p.name} · {p.email}
                </button>
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          disabled={act.busy || !owner}
          className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
          onClick={() =>
            void act.run(
              `${BASE}/objectives`,
              "POST",
              {
                ...f,
                ownerId: owner!.id,
                startDate: new Date(f.startDate).toISOString(),
                targetDate: new Date(f.targetDate).toISOString(),
              },
              "Objective created and the owner told.",
            )
          }
        >
          Create
        </button>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </Card>
  );
}

type Detail = {
  updates: { id: string; progress: number; status: string; note: string; by: string; at: string }[];
};
function Update({ obj, onDone }: { obj: Obj; onDone: () => void }) {
  const d = useGet<Detail>(`${BASE}/objectives/${obj.id}`, [obj.id, obj.progress]);
  const [progress, setProgress] = useState(String(obj.progress));
  const [status, setStatus] = useState(obj.status);
  const [note, setNote] = useState("");
  const act = useAction(() => {
    setNote("");
    d.reload();
    onDone();
  });
  const closed = ["achieved", "dropped"].includes(obj.status);
  return (
    <div className="space-y-3">
      <Card title={`${obj.code} · ${obj.title}`}>
        <p className="text-sm">{obj.description}</p>
        {obj.lagging && (
          <Banner tone="warn" title="Behind schedule">
            Progress is more than 20 points behind where an even pace would be.
          </Banner>
        )}
      </Card>
      {!closed && (
        <Card title="Post an update">
          <div className="space-y-2">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Progress %" type="number" value={progress} onChange={setProgress} />
              <label className="text-sm font-medium">
                Status
                <select
                  className="input mt-1 w-full"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  {STATUS.map((s) => (
                    <option key={s} value={s}>
                      {s.replace("_", " ")}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <Field label="What changed?" value={note} onChange={setNote} area rows={3} max={1500} />
            <button
              type="button"
              disabled={act.busy}
              className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
              onClick={() =>
                void act.run(
                  `${BASE}/objectives/${obj.id}/update`,
                  "POST",
                  { progress: Number(progress), status, note },
                  "Update saved.",
                )
              }
            >
              Save update
            </button>
            <Notice msg={act.msg} err={act.err} />
          </div>
        </Card>
      )}
      <Loaded q={d}>
        {(x) =>
          x.updates.length === 0 ? (
            <Hint>No updates yet.</Hint>
          ) : (
            <ul className="divide-y divide-line border border-line bg-white text-sm">
              {x.updates.map((u) => (
                <li key={u.id} className="p-2">
                  <p>
                    {u.progress}% · {u.status.replace("_", " ")} · {u.by} · {when(u.at)}
                  </p>
                  <p className="text-ink/75">{u.note}</p>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}
