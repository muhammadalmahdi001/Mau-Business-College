// B2 HRM-015 (HR desk) — create cycles, assign goals and reviewers, finalise appraisals.
// Routes called: GET/POST /registry-b2-hr/appraisal-cycles, GET /appraisal-cycles/:id/board, POST /appraisal-cycles/:id/{assign,close}, POST /appraisals/:id/finalise
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, day } from "../ui51";
import { Card, Field, Figure, FigureRow, TwoStep } from "../ui56";
import { Banner, Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { StaffPicker, tone, type Person } from "./hrShared";

const BASE = "/registry-b2-hr";
type Cycle = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  status: string;
  total: number;
  finalised: number;
};
type Row = {
  id: string;
  staff: string;
  reviewer: string;
  status: string;
  overallScore: number | null;
  rating: string | null;
  selfAverage: number;
  managerAverage: number;
  needsCalibration: boolean;
};

export default function HrAppraisalDeskScreen() {
  const q = useGet<Cycle[]>(`${BASE}/appraisal-cycles`);
  const [picked, setPicked] = useState("");
  const [name, setName] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const act = useAction(() => {
    setName("");
    setStart("");
    setEnd("");
    q.reload();
  });
  return (
    <div className="space-y-4">
      <PageHeader
        title="Appraisal desk"
        intro="Each person gets weighted goals and a reviewer. Someone other than the reviewer finalises the result."
      />
      <Card title="New cycle">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Name" value={name} onChange={setName} max={80} />
          <Field label="Starts" type="date" value={start} onChange={setStart} />
          <Field label="Ends" type="date" value={end} onChange={setEnd} />
        </div>
        <button
          type="button"
          disabled={act.busy || !start || !end}
          className="mt-2 min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
          onClick={() =>
            void act.run(
              `${BASE}/appraisal-cycles`,
              "POST",
              {
                name,
                startDate: new Date(start).toISOString(),
                endDate: new Date(end).toISOString(),
              },
              "Cycle created.",
            )
          }
        >
          Create cycle
        </button>
        <Notice msg={act.msg} err={act.err} />
      </Card>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
        <Loaded q={q} empty={<Empty>No cycles yet.</Empty>}>
          {(rows) =>
            rows.length === 0 ? (
              <Empty>No cycles yet.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      aria-pressed={picked === c.id}
                      onClick={() => setPicked(c.id)}
                      className={`min-h-[44px] w-full border p-3 text-left text-sm ${picked === c.id ? "border-navy bg-navy/5" : "border-line bg-white"}`}
                    >
                      <span className="block font-medium">{c.name}</span>
                      <span className="block text-xs text-ink/65">
                        {day(c.startDate)} to {day(c.endDate)} · {c.finalised}/{c.total} final
                      </span>
                      <ToneBadge text={c.status} tone={c.status === "open" ? "warn" : "ok"} />
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
        <div>
          {picked ? (
            <Board
              key={picked}
              id={picked}
              open={q.data?.find((c) => c.id === picked)?.status === "open"}
              onChanged={q.reload}
            />
          ) : (
            <Hint>Choose a cycle.</Hint>
          )}
        </div>
      </div>
    </div>
  );
}

function Board({ id, open, onChanged }: { id: string; open: boolean; onChanged: () => void }) {
  const q = useGet<Row[]>(`${BASE}/appraisal-cycles/${id}/board`, [id]);
  const act = useAction(() => {
    q.reload();
    onChanged();
  });
  const [staff, setStaff] = useState<Person | null>(null);
  const [rev, setRev] = useState<Person | null>(null);
  const [goals, setGoals] = useState([
    { title: "", weight: "50" },
    { title: "", weight: "50" },
  ]);
  const total = goals.reduce((a, g) => a + (Number(g.weight) || 0), 0);
  const assign = useAction(() => {
    setStaff(null);
    setRev(null);
    q.reload();
    onChanged();
  });
  return (
    <div className="space-y-3">
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q} empty={<Empty>Nobody is assigned yet.</Empty>}>
        {(rows) => (
          <div className="space-y-2">
            <FigureRow>
              <Figure label="Assigned" value={rows.length} />
              <Figure
                label="Reviewed"
                value={rows.filter((r) => r.status === "reviewed").length}
                tone="warn"
              />
              <Figure
                label="Final"
                value={rows.filter((r) => ["finalised", "acknowledged"].includes(r.status)).length}
                tone="ok"
              />
            </FigureRow>
            {rows.map((r) => (
              <Card
                key={r.id}
                title={`${r.staff} (reviewer ${r.reviewer})`}
                action={<ToneBadge text={r.status.replace("_", " ")} tone={tone(r.status)} />}
              >
                <p className="text-sm">
                  Self {r.selfAverage || "—"} · reviewer {r.managerAverage || "—"}
                  {r.rating ? ` · ${r.rating} (${r.overallScore})` : ""}
                </p>
                {r.needsCalibration && (
                  <Banner tone="warn" title="Scores are far apart">
                    Discuss with the reviewer before finalising.
                  </Banner>
                )}
                {r.status === "reviewed" && (
                  <div className="mt-2">
                    <TwoStep
                      label="Finalise this appraisal"
                      sure="Yes, finalise"
                      disabled={act.busy}
                      onYes={() =>
                        void act.run(
                          `${BASE}/appraisals/${r.id}/finalise`,
                          "POST",
                          undefined,
                          "Finalised and the staff member told.",
                        )
                      }
                    />
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}
      </Loaded>
      {open && (
        <Card title="Assign an appraisal">
          <div className="space-y-2">
            <div>
              <p className="text-sm font-medium">Staff member: {staff?.name ?? "not chosen"}</p>
              <StaffPicker label="Find the staff member" base={BASE} onPick={setStaff} />
            </div>
            <div>
              <p className="text-sm font-medium">Reviewer: {rev?.name ?? "not chosen"}</p>
              <StaffPicker label="Find the reviewer" base={BASE} onPick={setRev} />
            </div>
            {goals.map((g, n) => (
              <div key={n} className="grid gap-3 sm:grid-cols-[1fr_8rem]">
                <Field
                  label={`Goal ${n + 1}`}
                  value={g.title}
                  onChange={(v) =>
                    setGoals(goals.map((x, i) => (i === n ? { ...x, title: v } : x)))
                  }
                  max={160}
                />
                <Field
                  label="Weight %"
                  type="number"
                  value={g.weight}
                  onChange={(v) =>
                    setGoals(goals.map((x, i) => (i === n ? { ...x, weight: v } : x)))
                  }
                />
              </div>
            ))}
            <div className="flex items-center gap-4">
              <button
                type="button"
                className="text-sm underline"
                onClick={() => setGoals([...goals, { title: "", weight: "0" }])}
              >
                Add a goal
              </button>
              <span
                className={`text-sm ${Math.round(total) === 100 ? "text-green-800" : "text-red-700"}`}
              >
                Weights add up to {total}
              </span>
            </div>
            <button
              type="button"
              disabled={assign.busy || !staff || !rev}
              className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
              onClick={() =>
                void assign.run(
                  `${BASE}/appraisal-cycles/${id}/assign`,
                  "POST",
                  {
                    staffUserId: staff!.id,
                    reviewerId: rev!.id,
                    goals: goals.map((g) => ({ title: g.title, weight: Number(g.weight) })),
                  },
                  "Assigned and both people told.",
                )
              }
            >
              Assign
            </button>
            <Notice msg={assign.msg} err={assign.err} />
          </div>
          <div className="mt-3">
            <TwoStep
              label="Close this cycle"
              sure="Yes, close it"
              disabled={act.busy}
              onYes={() =>
                void act.run(
                  `${BASE}/appraisal-cycles/${id}/close`,
                  "POST",
                  undefined,
                  "Cycle closed.",
                )
              }
            />
          </div>
        </Card>
      )}
    </div>
  );
}
