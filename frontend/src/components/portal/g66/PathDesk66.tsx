// A66 — Learning path viewer. Real routes called here (mount /api/learning-paths):
//   GET /learning-paths/mine              paths open to this student
//   GET /learning-paths/programme/:id     paths of one programme (staff)
//   GET /learning-paths/:id               one path with its steps, in order
//   GET /learning-paths/:id/my-progress   how far the signed-in student has got along it
import { useMemo, useState } from "react";
import { Loaded, useGet } from "../ui51";
import { Meter, Figure } from "../ui56";
import { Banner, PageHeader, label, num, str, type Rec } from "../ui57";
import { ItemList, Panel } from "../ui59";
import { Select } from "../ui60";
import { Strip, nameFrom, rowsFrom } from "./kit66";

const BASE = "/learning-paths";

const stepsOf = (d: unknown): Rec[] => rowsFrom(rec0(d).steps ?? d, "steps");
const rec0 = (d: unknown): Rec =>
  d && typeof d === "object" && !Array.isArray(d) ? (d as Rec) : {};

const unitOf = (s: Rec): Rec => rec0(s.unit);
const stepTitle = (s: Rec) => {
  const u = unitOf(s);
  const code = nameFrom(u, "code");
  const title = nameFrom(u, "title") || nameFrom(s, "title", "unitTitle");
  return [code, title].filter(Boolean).join(" · ") || "Step";
};

const DONE = /complete|passed|done|finished/i;
const NOW = /progress|active|enrolled|started|ongoing/i;

function StepRow({ s, state }: { s: Rec; state?: string }) {
  const done = state ? DONE.test(state) : false;
  const doing = state ? NOW.test(state) : false;
  return (
    <li
      className={`flex items-start gap-3 border p-3 text-sm ${done ? "border-forest/40 bg-forest/5" : doing ? "border-gold/60 bg-gold/5" : "border-line bg-white"}`}
    >
      <span
        aria-hidden
        className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs ${done ? "border-forest bg-forest text-white" : "border-line"}`}
      >
        {done ? "✓" : num(s.order, 0) + 1}
      </span>
      <div className="min-w-0">
        <p className="font-medium">{stepTitle(s)}</p>
        <p className="text-xs text-ink/60">
          {state ? label(state) : "Not started"}
          {nameFrom(s, "note", "reason") ? ` · ${nameFrom(s, "note", "reason")}` : ""}
          {num(unitOf(s).semester) ? ` · Semester ${num(unitOf(s).semester)}` : ""}
        </p>
      </div>
    </li>
  );
}

function Progress({ id, student }: { id: string; student: boolean }) {
  const path = useGet<unknown>(`${BASE}/${id}`);
  const mine = useGet<unknown>(student ? `${BASE}/${id}/my-progress` : null);
  const byUnit = useMemo(() => {
    const m = new Map<string, string>();
    const d = rec0(mine.data);
    for (const r of rowsFrom(d.steps ?? d.progress ?? d, "steps", "progress", "units")) {
      const key = str(r.unitId) || nameFrom(rec0(r.unit), "id") || nameFrom(rec0(r.unit), "code");
      const st = str(r.status) || str(r.state);
      if (key) m.set(key, st);
    }
    return m;
  }, [mine.data]);
  return (
    <Loaded q={path}>
      {(p) => {
        const head = rec0(p);
        const steps = stepsOf(p);
        const stateOf = (s: Rec) =>
          byUnit.get(str(s.unitId)) ??
          byUnit.get(nameFrom(unitOf(s), "id")) ??
          byUnit.get(nameFrom(unitOf(s), "code")) ??
          "";
        const done = steps.filter((s) => DONE.test(stateOf(s))).length;
        const doing = steps.filter((s) => NOW.test(stateOf(s))).length;
        const server = rec0(mine.data);
        const pct = steps.length ? Math.round((done / steps.length) * 100) : 0;
        const next = steps.find((s) => !DONE.test(stateOf(s)));
        return (
          <div className="space-y-4">
            <div>
              <h2 className="font-display text-xl">
                {nameFrom(head, "title", "name") || "Learning path"}
              </h2>
              {nameFrom(head, "description") && (
                <p className="mt-1 max-w-2xl text-sm text-ink/70">
                  {nameFrom(head, "description")}
                </p>
              )}
              {head.isPublished === false && (
                <p className="mt-1 text-xs text-gold-dark">
                  Not published yet: only staff can see it.
                </p>
              )}
            </div>
            {student && (
              <>
                {mine.err && (
                  <Banner tone="warn" title="Your progress could not be loaded">
                    {mine.err}
                  </Banner>
                )}
                <Strip
                  items={[
                    { k: "Steps", v: steps.length },
                    { k: "Done", v: done, tone: done ? "ok" : "neutral" },
                    { k: "In progress", v: doing },
                    { k: "Complete", v: `${num(server.percent ?? server.percentComplete, pct)}%` },
                  ]}
                />
                <Meter
                  label="Along this path"
                  value={num(server.percent ?? server.percentComplete, pct)}
                  max={100}
                />
                {next && (
                  <Banner tone="ok" title="Your next step">
                    {stepTitle(next)}
                  </Banner>
                )}
              </>
            )}
            <ol className="space-y-2" aria-label="Steps in order">
              {steps.map((s, i) => (
                <StepRow
                  key={str(s.id) || String(i)}
                  s={s}
                  state={student ? stateOf(s) : undefined}
                />
              ))}
              {steps.length === 0 && (
                <li className="text-sm text-ink/60">This path has no steps yet.</li>
              )}
            </ol>
            {!student && <Figure label="Steps" value={steps.length} />}
          </div>
        );
      }}
    </Loaded>
  );
}

export function StudentPathDesk66() {
  const list = useGet<unknown>(`${BASE}/mine`);
  const [pick, setPick] = useState("");
  const rows = useMemo(() => rowsFrom(list.data, "paths", "items"), [list.data]);
  const chosen = pick || (rows.length === 1 ? str(rows[0].id) : "");
  return (
    <div className="space-y-4">
      <PageHeader
        title="My learning paths"
        intro="See the order of units on each path and how far you have got."
      />
      <Loaded q={list}>
        {() =>
          rows.length === 0 ? (
            <p className="text-sm text-ink/60">
              No learning paths are open to you yet. Your coordinator publishes paths for your
              programme.
            </p>
          ) : (
            <div className="space-y-4">
              {rows.length > 1 && (
                <Select
                  label="Path"
                  value={chosen}
                  onChange={setPick}
                  none="Choose a path…"
                  options={rows.map((r) => ({
                    id: str(r.id),
                    label: nameFrom(r, "title", "name") || "Path",
                  }))}
                />
              )}
              {chosen && <Progress id={chosen} student />}
            </div>
          )
        }
      </Loaded>
    </div>
  );
}

export function StaffPathDesk66() {
  const programmes = useGet<unknown>("/programmes");
  const [programmeId, setProgrammeId] = useState("");
  const paths = useGet<unknown>(programmeId ? `${BASE}/programme/${programmeId}` : null);
  const [pick, setPick] = useState("");
  const options = useMemo(
    () =>
      rowsFrom(programmes.data, "programmes", "items").map((r) => ({
        id: str(r.id),
        label: nameFrom(r, "name", "title") || "Programme",
      })),
    [programmes.data],
  );
  const rows = useMemo(() => rowsFrom(paths.data, "paths", "items"), [paths.data]);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Learning paths"
        intro="Open any path of a programme to check the order of its units."
      />
      <Select
        label="Programme"
        value={programmeId}
        onChange={(v) => {
          setProgrammeId(v);
          setPick("");
        }}
        none="Choose a programme…"
        options={options}
      />
      {programmeId && (
        <Loaded q={paths}>
          {() => (
            <Panel title="Paths in this programme">
              <ItemList
                rows={rows}
                empty="This programme has no learning paths."
                title={(r) => nameFrom(r, "title", "name") || "Path"}
                status={(r) => (r.isPublished === false ? "draft" : "published")}
                meta={(r) => [
                  { k: "Steps", v: String(rowsFrom(r.steps).length || num(r.stepCount)) },
                  { k: "About", v: nameFrom(r, "description") },
                ]}
                actions={(r) => (
                  <button
                    type="button"
                    className="min-h-[40px] text-sm underline"
                    onClick={() => setPick(str(r.id))}
                  >
                    Open steps
                  </button>
                )}
              />
            </Panel>
          )}
        </Loaded>
      )}
      {pick && <Progress id={pick} student={false} />}
    </div>
  );
}
