// A65 ANA — Learning analytics and early intervention: whether the analytics data can be trusted, how every figure is worked out, how long usage data is kept, learning-path completion and progression
// reports, the completion prediction model, and the fairness review of that model.
// Real routes (under /registry-ana41): GET /paths, GET /paths/:id/completion, GET /progression, POST /quality/run, GET /quality/latest, GET /quality/history, GET /quality/banner,
// GET /docs, GET /docs/:id, GET /docs/:id/explain, GET|POST /retention, POST /retention/run, GET /retention/history.
// Real routes (under /registry-ana42): POST /model/train, GET /model/runs, GET /scores, GET /scores/student/:id, GET /model/live-validation, GET /monitoring, GET|POST /fairness, POST /fairness/:id/decision.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, clip, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Choose1 } from "../ui61";
import { NumBox, Section, useResult, whole } from "../ui62";
import { PersonPicker, useDirectory } from "../ui58";
import { useProgrammes } from "../cmp64/MapPanels";
import { Facts } from "../ux65/UxPanels";
import { N } from "./anaRoutes";
import { N2 as N42 } from "./ana42Routes";
import { getToken } from "../../../lib/token-store";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const words = (k: string) =>
  k
    .replace(/([A-Z])/g, " $1")
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());

/** Saves a report the server returns as csv, xlsx or pdf when asked with ?format=. */
export async function saveReport(path: string, format: "csv" | "xlsx" | "pdf", fallback: string) {
  const token = getToken();
  const res = await fetch(`/api${path}${path.includes("?") ? "&" : "?"}format=${format}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok)
    throw new Error(
      str(((await res.json().catch(() => ({}))) as Rec).message) || "The file could not be made.",
    );
  const cd = res.headers.get("Content-Disposition") ?? "";
  const name = /filename="?([^";]+)"?/i.exec(cd)?.[1] ?? `${fallback}.${format}`;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function SaveAs({ path, name }: { path: string; name: string }) {
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async (f: "csv" | "xlsx" | "pdf") => {
    setBusy(true);
    setErr("");
    try {
      await saveReport(path, f, name);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-ink/70">Save as:</span>
      {(["csv", "xlsx", "pdf"] as const).map((f) => (
        <Go key={f} quiet busy={busy} onClick={() => void go(f)}>
          {f === "csv" ? "CSV" : f === "xlsx" ? "Excel" : "PDF"}
        </Go>
      ))}
      {err && (
        <span role="alert" className="text-sm text-red-700">
          {err}
        </span>
      )}
    </div>
  );
}

export function DataQualityPanel({ canRun }: { canRun: boolean }) {
  const [n, setN] = useState(0);
  const banner = useGet<Rec>(N.getQualityBanner, [n]);
  const latest = useGet<Rec>(N.getQualityLatest, [n]);
  const hist = useGet<unknown>(N.getQualityHistory, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const history = rowsOf(hist.data, "items", "runs");
  return (
    <div className="space-y-4">
      <Loaded q={banner}>
        {(b) =>
          bool(b.reliable) && !bool(b.stale) ? (
            <Banner tone="ok">The analytics data passed its last check.</Banner>
          ) : (
            <Banner
              tone="warn"
              title={
                bool(b.stale)
                  ? "The last data check is out of date"
                  : "Some analytics figures may not be reliable"
              }
            >
              {asArr<unknown>(b.issues)
                .map((i) => (typeof i === "string" ? i : str(rec(i).label)))
                .join(" · ") || "Run a check."}
            </Banner>
          )
        }
      </Loaded>
      <Loaded q={latest}>
        {(d) => {
          if (d.ran === false)
            return <Empty>{str(d.message) || "No check has been run yet."}</Empty>;
          const checks = asArr<Rec>(d.checks);
          return (
            <Panel
              title={`Latest check — score ${num(d.score)} out of 100`}
              action={
                canRun ? (
                  <Go
                    busy={act.busy}
                    onClick={() => void act.run(N.postQualityRun, "POST", {}, "Check finished.")}
                  >
                    Run a check now
                  </Go>
                ) : undefined
              }
            >
              <p className="text-xs text-ink/60">{stamp(str(d.createdAt))}</p>
              <ul className="space-y-1 text-sm">
                {checks.map((c, i) => (
                  <li
                    key={str(c.key) || i}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2"
                  >
                    <span>
                      {str(c.label)}
                      {num(c.affected) > 0 && (
                        <span className="ml-2 text-xs text-ink/65">{num(c.affected)} affected</span>
                      )}
                    </span>
                    <StatusPill status={str(c.severity) || (bool(c.passed) ? "ok" : "warn")} />
                  </li>
                ))}
              </ul>
              <SaveAs path={N.getQualityLatest} name="data-quality" />
            </Panel>
          );
        }}
      </Loaded>
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
      {!canRun && (
        <p className="text-xs text-ink/60">
          Only administrators, quality staff, the registrar and the principal can run a new check.
        </p>
      )}
      <Section title="Earlier checks">
        <Loaded q={hist}>
          {() =>
            history.length === 0 ? (
              <Empty>No history.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {history.map((r, i) => (
                  <li
                    key={str(r.id) || i}
                    className="flex justify-between rounded border border-line bg-white p-2"
                  >
                    <span>{stamp(str(r.createdAt))}</span>
                    <span>
                      Score {num(r.score)} · {num(r.issueCount ?? r.issues)} issue(s)
                    </span>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

export function MetricDocsPanel() {
  const [feature, setFeature] = useState("");
  const cat = useGet<Rec>(
    `${N.getDocs}${feature ? `?feature=${encodeURIComponent(feature)}` : ""}`,
    [feature],
  );
  const [key, setKey] = useState("");
  const one = useGet<Rec>(key ? N.getDocsById(key) : null, [key]);
  const [course, setCourse] = useState("");
  const courses = useGet<unknown>("/courses");
  const explain = useGet<Rec>(
    key && course ? `${N.getDocsExplain(key)}?courseId=${encodeURIComponent(course)}` : null,
    [key, course],
  );
  const metrics = asArr<Rec>(cat.data?.metrics);
  const features = [
    ...new Set(
      asArr<Rec>(cat.data?.metrics)
        .map((m) => str(m.feature))
        .filter(Boolean),
    ),
  ];
  return (
    <div className="space-y-4">
      <Banner>
        Every number on an analytics page has a written definition: what it counts, what it leaves
        out and where it can mislead. Pick a figure and, if you like, see it worked out for one
        course.
      </Banner>
      {cat.data && (
        <p className="text-xs text-ink/60">Definitions version {str(cat.data.version)}</p>
      )}
      <Select
        label="Show figures for"
        value={feature}
        onChange={(v) => {
          setFeature(v);
          setKey("");
        }}
        none="Everything"
        options={features.map((f) => ({ id: f, label: f }))}
      />
      <Loaded q={cat}>
        {() =>
          metrics.length === 0 ? (
            <Empty>No figures match.</Empty>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {metrics.map((m) => (
                <li key={str(m.key)}>
                  <button
                    type="button"
                    aria-pressed={key === str(m.key)}
                    onClick={() => setKey(str(m.key))}
                    className={`min-h-[44px] w-full rounded border p-3 text-left text-sm ${key === str(m.key) ? "border-forest bg-sand" : "border-line bg-white"}`}
                  >
                    <span className="font-medium">{str(m.label ?? m.title ?? m.key)}</span>
                    <span className="block text-xs text-ink/65">
                      {clip(str(m.summary ?? m.description), 90)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      {key && (
        <Loaded q={one}>
          {(d) => (
            <Panel title={str(d.label ?? d.title ?? d.key)}>
              <Facts d={d} skip={["key"]} />
            </Panel>
          )}
        </Loaded>
      )}
      {key && (
        <Panel
          title="Worked out for one course"
          note="Shows the real inputs and result for a course so the definition can be checked by hand."
        >
          <Choose1
            label="Course"
            value={course}
            onChange={setCourse}
            options={rowsOf(courses.data, "items", "courses").map((c) => ({
              id: str(c.id),
              label: `${str(c.code)} ${str(c.title)}`,
            }))}
            none="Choose…"
            wide
          />
          {course && <Loaded q={explain}>{(d) => <Facts d={d} />}</Loaded>}
        </Panel>
      )}
    </div>
  );
}

export function RetentionPanel({ canChange }: { canChange: boolean }) {
  const [n, setN] = useState(0);
  const view = useGet<Rec>(N.getRetention, [n]);
  const hist = useGet<unknown>(N.getRetentionHistory, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const run = useResult<Rec>();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const NAMES: Record<string, string> = {
    lesson_views: "Lesson views",
    material_downloads: "Material downloads",
    search_queries: "What people searched for",
    search_health: "Search health checks",
    quality_runs: "Data-quality checks",
  };
  return (
    <div className="space-y-4">
      <Banner tone="warn">
        Usage records are deleted once they are older than the number of days set here. Deleted
        records cannot be recovered. Each kind has a legal minimum.
      </Banner>
      <Loaded q={view}>
        {(d) => {
          const policy = rec(d.policy);
          const min = rec(d.minimumDays);
          const sets = asArr<string>(d.sets);
          const changes = Object.fromEntries(
            Object.entries(draft)
              .filter(([k, v]) => v !== "" && whole(v) !== null && whole(v) !== num(policy[k]))
              .map(([k, v]) => [k, whole(v) as number]),
          );
          const bad = Object.entries(changes).find(([k, v]) => v < num(min[k]) || v > 3650);
          return (
            <div className="space-y-4">
              <FormCard
                title="How long each kind is kept"
                submit="Save the periods"
                busy={act.busy}
                msg={act.msg}
                err={act.err}
                disabled={!canChange || Object.keys(changes).length === 0 || !!bad}
                onSubmit={async () => {
                  if (
                    await act.run(N.postRetention, "POST", { changes }, "Retention periods saved.")
                  )
                    setDraft({});
                }}
              >
                {!canChange && (
                  <p className="text-xs text-ink/60">
                    Only administrators can change these periods; you can read them.
                  </p>
                )}
                {canChange && Object.keys(changes).length === 0 && (
                  <p className="text-xs text-ink/60">
                    Saving is off until you change at least one period.
                  </p>
                )}
                {bad && (
                  <p className="text-xs text-red-700">
                    {NAMES[bad[0]] ?? bad[0]} must be between {num(min[bad[0]])} and 3650 days.
                  </p>
                )}
                {(sets.length ? sets : Object.keys(policy)).map((k) => (
                  <NumBox
                    key={k}
                    label={NAMES[k] ?? words(k)}
                    value={draft[k] ?? String(num(policy[k]))}
                    onChange={(v) => setDraft({ ...draft, [k]: v })}
                    min={num(min[k])}
                    max={3650}
                    suffix="days"
                    hint={`At least ${num(min[k])} days.`}
                  />
                ))}
              </FormCard>
              {canChange && (
                <Panel title="Apply the periods now">
                  <div className="flex flex-wrap gap-2">
                    <Go
                      busy={run.busy}
                      onClick={() =>
                        void run
                          .run(N.postRetentionRun, "POST", { dryRun: true })
                          .then(() => setN((x) => x + 1))
                      }
                    >
                      Dry run (nothing is deleted)
                    </Go>
                    <TwoStep
                      label="Delete old records"
                      sure="Yes, delete them"
                      danger
                      onYes={() =>
                        void run
                          .run(N.postRetentionRun, "POST", { dryRun: false })
                          .then(() => setN((x) => x + 1))
                      }
                    />
                  </div>
                  {run.err && <Banner tone="danger">{run.err}</Banner>}
                  {run.data && <Facts d={run.data} />}
                </Panel>
              )}
            </div>
          );
        }}
      </Loaded>
      <Section title="Earlier runs">
        <Loaded q={hist}>
          {() => {
            const r = rowsOf(hist.data, "items", "runs");
            return r.length === 0 ? (
              <Empty>Nothing has been deleted yet.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {r.map((x, i) => (
                  <li key={str(x.id) || i} className="rounded border border-line bg-white p-2">
                    {stamp(str(x.createdAt))} · {bool(x.dryRun) ? "dry run" : "deleted"} ·{" "}
                    {num(x.deleted ?? x.total)} record(s)
                  </li>
                ))}
              </ul>
            );
          }}
        </Loaded>
      </Section>
    </div>
  );
}

export function PathsAndProgressionPanel() {
  const [part, setPart] = useState<"paths" | "progression">("paths");
  const paths = useGet<unknown>(part === "paths" ? N.getPaths : null);
  const [pid, setPid] = useState("");
  const comp = useGet<Rec>(pid ? N.getPathsCompletion(pid) : null, [pid]);
  const progs = useProgrammes();
  const [prog, setProg] = useState("");
  const [intake, setIntake] = useState("");
  const [band, setBand] = useState("");
  const qs = new URLSearchParams({
    ...(prog ? { programmeId: prog } : {}),
    ...(intake.trim() ? { intake: intake.trim() } : {}),
    ...(band ? { band } : {}),
  }).toString();
  const progRep = useGet<Rec>(
    part === "progression" ? `${N.getProgression}${qs ? `?${qs}` : ""}` : null,
    [qs, part],
  );
  const plist = rowsOf(paths.data, "items", "paths");
  return (
    <div className="space-y-4">
      <Segmented
        name="ana-part"
        value={part}
        onChange={setPart}
        options={[
          { id: "paths", label: "Learning paths" },
          { id: "progression", label: "Progression" },
        ]}
      />
      {part === "paths" ? (
        <>
          <Choose1
            label="Learning path"
            value={pid}
            onChange={setPid}
            options={plist.map((p) => ({ id: str(p.id), label: str(p.title) }))}
            none={paths.busy ? "Loading…" : "Choose…"}
            wide
          />
          {pid && (
            <Loaded q={comp}>
              {(d) => (
                <div className="space-y-3">
                  <Tally
                    items={[
                      { k: "Completion rate", v: `${num(d.completionRate)}%` },
                      { k: "Hardest step", v: str(d.hardestStep) || "—" },
                      { k: "Learners", v: num(d.enrolled ?? d.total) },
                    ]}
                  />
                  <Facts d={d} skip={["rows"]} />
                  {asArr<Rec>(d.rows).length > 0 && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <caption className="sr-only">Steps</caption>
                        <thead>
                          <tr className="border-b border-line text-xs uppercase text-ink/60">
                            {Object.keys(asArr<Rec>(d.rows)[0])
                              .filter((k) => typeof asArr<Rec>(d.rows)[0][k] !== "object")
                              .map((k) => (
                                <th key={k} className="py-2 pr-3">
                                  {words(k)}
                                </th>
                              ))}
                          </tr>
                        </thead>
                        <tbody>
                          {asArr<Rec>(d.rows).map((r, i) => (
                            <tr key={i} className="border-b border-line/60">
                              {Object.entries(r)
                                .filter(([, v]) => typeof v !== "object")
                                .map(([k, v]) => (
                                  <td key={k} className="py-2 pr-3">
                                    {String(v)}
                                  </td>
                                ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <SaveAs path={N.getPathsCompletion(pid)} name="path-completion" />
                </div>
              )}
            </Loaded>
          )}
        </>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Select
              label="Programme"
              value={prog}
              onChange={setProg}
              none="All programmes"
              options={progs.options}
            />
            <Field label="Intake" value={intake} onChange={setIntake} placeholder="e.g. 2025-09" />
            <Select
              label="Group"
              value={band}
              onChange={setBand}
              none="Everyone"
              options={[
                { id: "on_track", label: "On track" },
                { id: "at_risk", label: "At risk" },
                { id: "stalled", label: "Stalled" },
              ]}
            />
          </div>
          <Loaded q={progRep}>
            {(d) => (
              <div className="space-y-3">
                <Facts d={d} skip={["rows"]} />
                {asArr<Rec>(d.rows).length === 0 ? (
                  <Empty>No learners match.</Empty>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <caption className="sr-only">Progression</caption>
                      <thead>
                        <tr className="border-b border-line text-xs uppercase text-ink/60">
                          {Object.keys(asArr<Rec>(d.rows)[0])
                            .filter((k) => typeof asArr<Rec>(d.rows)[0][k] !== "object")
                            .map((k) => (
                              <th key={k} className="py-2 pr-3">
                                {words(k)}
                              </th>
                            ))}
                        </tr>
                      </thead>
                      <tbody>
                        {asArr<Rec>(d.rows)
                          .slice(0, 100)
                          .map((r, i) => (
                            <tr key={i} className="border-b border-line/60">
                              {Object.entries(r)
                                .filter(([, v]) => typeof v !== "object")
                                .map(([k, v]) => (
                                  <td key={k} className="py-2 pr-3">
                                    {String(v)}
                                  </td>
                                ))}
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <SaveAs path={`${N.getProgression}${qs ? `?${qs}` : ""}`} name="progression" />
              </div>
            )}
          </Loaded>
        </>
      )}
    </div>
  );
}

export function PredictionPanel({ canTrain }: { canTrain: boolean }) {
  const [n, setN] = useState(0);
  const runs = useGet<unknown>(canTrain ? N42.getModelRuns : null, [n]);
  const train = useAction(() => setN((x) => x + 1));
  const progs = useProgrammes();
  const [prog, setProg] = useState("");
  const scores = useGet<Rec>(`${N42.getScores}${prog ? `?programmeId=${prog}` : ""}`, [prog, n]);
  const mon = useGet<Rec>(canTrain ? N42.getMonitoring : null, [n]);
  const live = useResult<Rec>();
  const dir = useDirectory();
  const [stu, setStu] = useState("");
  const one = useGet<Rec>(stu ? N42.getScoresStudent(stu) : null, [stu]);
  const r = rowsOf(runs.data, "items", "runs");
  const sc = asArr<Rec>(
    scores.data?.scores ?? scores.data?.rows ?? (Array.isArray(scores.data) ? scores.data : []),
  );
  return (
    <div className="space-y-4">
      <Banner tone="warn" title="Use it to start conversations, not to judge a learner">
        The model is trained on past graduates and withdrawals only. It cannot see why anyone left,
        and a high risk score is not proof that a learner will leave.
      </Banner>
      {canTrain && (
        <Panel
          title="The model"
          action={
            <TwoStep
              label="Train a new model"
              sure="Yes, train it"
              onYes={() =>
                void train.run(
                  N42.postModelTrain,
                  "POST",
                  {},
                  "A new model was trained and checked.",
                )
              }
            />
          }
        >
          {train.err && <Banner tone="warn">{train.err}</Banner>}
          {train.msg && (
            <p role="status" className="text-sm text-green-800">
              {train.msg}
            </p>
          )}
          <Loaded q={runs}>
            {() =>
              r.length === 0 ? (
                <Empty>No model has been trained yet.</Empty>
              ) : (
                <ul className="space-y-1 text-sm">
                  {r.map((x) => (
                    <li
                      key={str(x.id)}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2"
                    >
                      <span>
                        Version {num(x.version)} · {stamp(str(x.trainedAt))}
                      </span>
                      <StatusPill status={str(x.status)} />
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
          <div className="flex flex-wrap gap-2">
            <Go
              quiet
              busy={live.busy}
              onClick={() => void live.run(N42.getModelLiveValidation, "GET")}
            >
              Check it against real outcomes
            </Go>
          </div>
          {live.err && <Banner tone="warn">{live.err}</Banner>}
          {live.data && <Facts d={live.data} />}
        </Panel>
      )}
      {canTrain && (
        <Panel title="Is the model still behaving?">
          <Loaded q={mon}>
            {(d) => (
              <>
                <StatusPill status={str(d.status)} />
                <Facts d={d} skip={["status"]} />
              </>
            )}
          </Loaded>
        </Panel>
      )}
      <Section title="Learners most at risk of not completing">
        <Select
          label="Programme"
          value={prog}
          onChange={setProg}
          none="All programmes"
          options={progs.options}
        />
        <Loaded q={scores}>
          {() =>
            sc.length === 0 ? (
              <Empty>No scores are available. A model must be trained first.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {sc.slice(0, 50).map((s, i) => (
                  <li
                    key={str(s.studentId) || i}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2"
                  >
                    <span>{str(s.name ?? s.studentName ?? s.studentNumber)}</span>
                    <span className="text-xs">
                      <b>
                        {Math.round(
                          num(s.risk ?? s.probability ?? s.score) *
                            (num(s.risk ?? s.probability ?? s.score) <= 1 ? 100 : 1),
                        )}
                        %
                      </b>{" "}
                      {str(s.band)}
                    </span>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <Panel title="Why one learner is flagged">
        <PersonPicker
          labelText="Learner"
          value={stu}
          onChange={setStu}
          people={dir.people}
          ok={dir.ok}
          roles={["STUDENT"]}
        />
        <p className="text-xs text-ink/60">
          Shows the reasons behind a score so a trainer or counsellor can talk it through.
        </p>
        {stu && <Loaded q={one}>{(d) => <Facts d={d} />}</Loaded>}
      </Panel>
    </div>
  );
}

export function FairnessPanel({ canDecide }: { canDecide: boolean }) {
  const [n, setN] = useState(0);
  const hist = useGet<unknown>(N42.getFairness, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const review = useResult<Rec>();
  const [by, setBy] = useState("programme");
  const [dec, setDec] = useState<Record<string, string>>({});
  const [why, setWhy] = useState<Record<string, string>>({});
  const rows = rowsOf(hist.data, "items", "reviews");
  const GROUP = [
    { id: "programme", label: "Programme" },
    { id: "intake", label: "Intake" },
    { id: "studyMode", label: "Mode of study" },
  ];
  return (
    <div className="space-y-4">
      <Banner>
        A gap between groups flags a difference worth investigating. It is not proof of bias or of
        fairness. Groups that are too small are hidden because their rates are too noisy to read.
      </Banner>
      <FormCard
        title="Compare how the model treats groups"
        submit="Run the review"
        busy={review.busy}
        err={review.err}
        onSubmit={async () => {
          if (await review.run(N42.postFairness, "POST", { groupBy: by })) setN((x) => x + 1);
        }}
      >
        <Select label="Compare by" value={by} onChange={setBy} options={GROUP} />
        {review.data && <Facts d={review.data} />}
      </FormCard>
      {act.msg && (
        <p role="status" className="text-sm text-green-800">
          {act.msg}
        </p>
      )}
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
      <Section title="Reviews so far">
        <Loaded q={hist}>
          {() =>
            rows.length === 0 ? (
              <Empty>No fairness review has been run.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((x) => {
                  const id = str(x.id);
                  const decided = str(x.decision);
                  const d = dec[id] ?? "";
                  const need = d && d !== "accepted" && (why[id] ?? "").trim().length < 10;
                  return (
                    <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">
                          By{" "}
                          {GROUP.find((g) => g.id === str(x.groupBy))?.label.toLowerCase() ??
                            str(x.groupBy)}{" "}
                          · {stamp(str(x.createdAt))}
                        </span>
                        {decided ? (
                          <StatusPill status={decided} />
                        ) : (
                          <StatusPill status="awaiting decision" />
                        )}
                      </div>
                      <p className="text-xs text-ink/65">
                        {asArr<unknown>(x.flags).length} group(s) flagged
                      </p>
                      {decided && str(x.note) && <p className="mt-1 text-xs">{str(x.note)}</p>}
                      {!decided && canDecide && (
                        <div className="mt-2 space-y-2">
                          <Select
                            label="Your decision"
                            value={d}
                            onChange={(v) => setDec({ ...dec, [id]: v })}
                            none="Choose…"
                            options={[
                              { id: "accepted", label: "Accept — the gaps are understood" },
                              { id: "needs_work", label: "Needs work before it is used further" },
                              { id: "retire_model", label: "Stop using this model" },
                            ]}
                          />
                          <Field
                            label={
                              d === "accepted" ? "Note (optional)" : "Why (at least 10 letters)"
                            }
                            value={why[id] ?? ""}
                            onChange={(v) => setWhy({ ...why, [id]: v })}
                            max={600}
                          />
                          <Go
                            busy={act.busy}
                            disabled={!d || !!need}
                            onClick={() =>
                              void act.run(
                                N42.postFairnessDecision(id),
                                "POST",
                                { decision: d, note: (why[id] ?? "").trim() },
                                "Decision recorded.",
                              )
                            }
                          >
                            Record the decision
                          </Go>
                          {need && (
                            <p className="text-xs text-ink/60">
                              Recording is off until you explain the decision.
                            </p>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}
