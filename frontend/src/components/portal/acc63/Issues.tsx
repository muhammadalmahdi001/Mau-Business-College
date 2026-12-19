// A63 ACC — reporting a barrier, fixing it, and testing with real assistive technology.
// Real routes (under /registry-acc42): GET /issues/categories, POST /issues, GET /issues/mine, GET /issues, POST /issues/:id/move, POST /issues/:id/tasks,
// POST /tasks/:id/advance, GET /tasks, GET /tasks/summary, GET /at/matrix, POST /at/results, GET /at/results, GET /at/coverage, POST /at/raise-failures,
// POST /wcag/run, GET /wcag/latest, GET /wcag/history.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Field, Meter } from "../ui56";
import {
  Banner,
  Segmented,
  asArr,
  label as words,
  num,
  rec,
  str,
  toLocalInput,
  type Rec,
} from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { Go, ItemList, NoteBox } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable, FactList, iso } from "../ui61";
import { ResultView, Section, Stat, Stats, useResult } from "../ui62";
import { A } from "./accRoutes";

const SEVERITY = [
  { id: "low", label: "Annoying" },
  { id: "medium", label: "Makes it hard" },
  { id: "high", label: "Stops me using it" },
];
const ISSUE_STATES = [
  { id: "open", label: "Open" },
  { id: "triaged", label: "Looked at" },
  { id: "in_progress", label: "Being fixed" },
  { id: "resolved", label: "Fixed" },
  { id: "wont_fix", label: "Will not fix" },
];
const TASK_STATES = [
  { id: "todo", label: "To do" },
  { id: "doing", label: "In progress" },
  { id: "done", label: "Done" },
  { id: "blocked", label: "Blocked" },
];

const CATEGORY_TEXT: Record<string, string> = {
  keyboard: "I cannot use it with the keyboard",
  screen_reader: "My screen reader does not read it properly",
  contrast: "Hard to see (colours or contrast)",
  captions: "Captions or transcript missing or wrong",
  text_size: "Text too small or does not resize",
  motion: "Too much movement",
  forms: "A form is confusing or has no label",
  document: "A document is not accessible",
  other: "Something else",
};

/* ---------- anyone: report a barrier ---------- */

export function ReportIssue({ onDone }: { onDone: () => void }) {
  const cats = useGet<unknown>(A.issueCategories);
  const [page, setPage] = useState("");
  const [cat, setCat] = useState("");
  const [desc, setDesc] = useState("");
  const [tech, setTech] = useState("");
  const [sev, setSev] = useState("medium");
  const act = useAction(onDone);
  const list = asArr<unknown>(rec(cats.data).categories ?? cats.data).map((c) =>
    typeof c === "string" ? c : str(rec(c).id ?? rec(c).key),
  );
  const options = (list.length ? list : Object.keys(CATEGORY_TEXT)).map((id) => ({
    id,
    label: CATEGORY_TEXT[id] ?? words(id),
  }));
  const problem = !page.trim()
    ? "Say which page or lesson."
    : !cat
      ? "Choose what went wrong."
      : desc.trim().length < 10
        ? "Describe it in at least 10 letters."
        : "";
  return (
    <FormCard
      title="Tell us about a barrier"
      note="If something on the site is hard or impossible for you to use, this goes straight to the people who fix it."
      submit="Send my report"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={async () => {
        const body: Rec = {
          page: page.trim(),
          category: cat,
          description: desc.trim(),
          severity: sev,
        };
        if (tech.trim()) body.assistiveTech = tech.trim();
        if (await act.run(A.reportIssue, "POST", body, "Thank you. Your report was sent.")) {
          setDesc("");
          setPage("");
        }
      }}
    >
      {problem && <p className="text-xs text-ink/60">Send is off because: {problem}</p>}
      <Field
        label="Where was it?"
        value={page}
        onChange={setPage}
        max={300}
        required
        hint="The page name, a lesson title, or the address."
      />
      <Select
        label="What went wrong"
        value={cat}
        onChange={setCat}
        none="Choose…"
        options={options}
      />
      <Select label="How bad is it" value={sev} onChange={setSev} options={SEVERITY} />
      <Field
        label="What happened"
        value={desc}
        onChange={setDesc}
        area
        rows={4}
        max={2000}
        required
      />
      <Field
        label="Tool you were using (optional)"
        value={tech}
        onChange={setTech}
        max={120}
        placeholder="NVDA, VoiceOver, zoom, switch…"
      />
    </FormCard>
  );
}

export function MyIssues({ n }: { n: number }) {
  const q = useGet<unknown>(A.myIssues, [n]);
  const rows = asArr<Rec>(rec(q.data).issues ?? q.data);
  return (
    <Section title="My reports">
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="You have not reported anything."
            title={(r) => str(r.page)}
            status={(r) => str(r.status)}
            meta={(r) => [
              { k: "Kind", v: CATEGORY_TEXT[str(r.category)] ?? words(str(r.category)) },
              { k: "Sent", v: str(r.createdAt) ? when(str(r.createdAt)) : "" },
              { k: "Update", v: str(r.resolution ?? r.note) },
            ]}
            body={(r) => <p className="whitespace-pre-line">{str(r.description)}</p>}
          />
        )}
      </Loaded>
    </Section>
  );
}

export function ReportPanel2() {
  const [n, setN] = useState(0);
  return (
    <div className="space-y-4">
      <ReportIssue onDone={() => setN((x) => x + 1)} />
      <MyIssues n={n} />
    </div>
  );
}

/* ---------- staff: the repair queue ---------- */

function TaskForm({ issueId, onDone }: { issueId: string; onDone: () => void }) {
  const dir = useDirectory();
  const [action, setAction] = useState("");
  const [owner, setOwner] = useState("");
  const [due, setDue] = useState("");
  const act = useAction(onDone);
  const problem =
    action.trim().length < 5
      ? "Say what must be done (5 letters or more)."
      : !owner
        ? "Choose who does it."
        : "";
  return (
    <div className="space-y-2 border-t border-line pt-2">
      <p className="text-sm font-medium">Give someone a job to fix this</p>
      <Field label="What must be done" value={action} onChange={setAction} max={500} />
      <PersonPicker
        labelText="Who does it"
        value={owner}
        onChange={setOwner}
        people={dir.people}
        ok={dir.ok}
      />
      <label className="block text-sm font-medium">
        Due by
        <input
          type="datetime-local"
          className="input mt-1 block"
          value={due}
          min={toLocalInput(new Date())}
          onChange={(e) => setDue(e.target.value)}
        />
      </label>
      {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
      <Go
        busy={act.busy}
        disabled={!!problem}
        onClick={async () => {
          const body: Rec = { action: action.trim(), ownerId: owner };
          if (due) body.dueAt = iso(due);
          if (await act.run(A.addTask(issueId), "POST", body, "Job given.")) setAction("");
        }}
      >
        Give the job
      </Go>
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
      {act.msg && (
        <p role="status" className="text-sm text-green-800">
          {act.msg}
        </p>
      )}
    </div>
  );
}

function IssueCard({ r, onChange }: { r: Rec; onChange: () => void }) {
  const [open, setOpen] = useState(false);
  const act = useAction(onChange);
  const tasks = useGet<unknown>(open ? `${A.tasks}?issueId=${str(r.id)}` : null, [open]);
  const taskAct = useAction(() => tasks.reload());
  const rows = asArr<Rec>(rec(tasks.data).tasks ?? tasks.data);
  return (
    <li className="border border-line bg-white p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="font-medium">{str(r.page)}</p>
        <span className={str(r.severity) === "high" ? "text-red-700" : ""}>
          {words(str(r.severity))}
        </span>
      </div>
      <p className="text-xs text-ink/60">
        {CATEGORY_TEXT[str(r.category)] ?? words(str(r.category))}
        {r.assistiveTech ? `, using ${str(r.assistiveTech)}` : ""}, {when(str(r.createdAt))}
      </p>
      <p className="mt-1 whitespace-pre-line">{str(r.description)}</p>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <Select
          label="Status"
          value={str(r.status)}
          onChange={(v) =>
            void act.run(A.moveIssue(str(r.id)), "POST", { status: v }, "Status changed.")
          }
          options={ISSUE_STATES}
        />
        <Go quiet onClick={() => setOpen(!open)}>
          {open ? "Hide the jobs" : "Jobs and notes"}
        </Go>
      </div>
      {act.err && (
        <p role="alert" className="text-red-700">
          {act.err}
        </p>
      )}
      {open && (
        <div className="mt-3 space-y-3">
          <Loaded q={tasks}>
            {() => (
              <ItemList
                rows={rows}
                empty="No jobs yet."
                title={(t) => str(t.action)}
                status={(t) => str(t.status)}
                meta={(t) => [
                  { k: "Owner", v: str(t.ownerName ?? t.owner) },
                  { k: "Due", v: str(t.dueAt) ? when(str(t.dueAt)) : "" },
                ]}
                actions={(t) => (
                  <>
                    <Select
                      label="Move to"
                      value={str(t.status)}
                      onChange={(v) =>
                        void taskAct.run(A.advanceTask(str(t.id)), "POST", { to: v }, "Moved.")
                      }
                      options={TASK_STATES}
                    />
                    <NoteBox
                      labelText="Note on this job"
                      submit="Add the note"
                      onSubmit={async (note) => {
                        await taskAct.run(
                          A.advanceTask(str(t.id)),
                          "POST",
                          { to: str(t.status) || "doing", note },
                          "Note added.",
                        );
                      }}
                    />
                  </>
                )}
              />
            )}
          </Loaded>
          {taskAct.err && (
            <p role="alert" className="text-red-700">
              {taskAct.err}
            </p>
          )}
          <TaskForm issueId={str(r.id)} onDone={() => tasks.reload()} />
        </div>
      )}
    </li>
  );
}

export function RepairQueue() {
  const [status, setStatus] = useState("");
  const [sev, setSev] = useState("");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(
    `${A.issues}?${status ? `status=${status}&` : ""}${sev ? `severity=${sev}` : ""}`,
    [n],
  );
  const sum = useGet<unknown>(A.taskSummary, [n]);
  const rows = asArr<Rec>(rec(q.data).issues ?? q.data);
  const s = rec(sum.data);
  return (
    <div className="space-y-4">
      <Stats>
        <Stat label="Reports shown" value={rows.length} />
        <Stat
          label="Open jobs"
          value={num(s.open ?? s.todo ?? s.openTasks)}
          tone={num(s.overdue) ? "warn" : "neutral"}
        />
        <Stat label="Overdue" value={num(s.overdue)} tone={num(s.overdue) ? "danger" : "ok"} />
        <Stat label="Done" value={num(s.done)} />
      </Stats>
      <div className="flex flex-wrap items-end gap-3 border border-line bg-cream/40 p-3">
        <Select
          label="Status"
          value={status}
          onChange={setStatus}
          none="Any"
          options={ISSUE_STATES}
        />
        <Select label="How bad" value={sev} onChange={setSev} none="Any" options={SEVERITY} />
        <Go quiet onClick={() => setN((x) => x + 1)}>
          Refresh
        </Go>
      </div>
      <Loaded q={q}>
        {() =>
          rows.length ? (
            <ul className="space-y-2">
              {rows.map((r, i) => (
                <IssueCard key={str(r.id) || i} r={r} onChange={() => setN((x) => x + 1)} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink/60">No reports match.</p>
          )
        }
      </Loaded>
      <Section title="All jobs">
        <MyJobs n={n} />
      </Section>
    </div>
  );
}

function MyJobs({ n }: { n: number }) {
  const [mine, setMine] = useState("false");
  const q = useGet<unknown>(`${A.tasks}?mine=${mine}`, [n, mine]);
  const rows = asArr<Rec>(rec(q.data).tasks ?? q.data);
  return (
    <div className="space-y-2">
      <Segmented
        name="Whose jobs"
        value={mine}
        onChange={setMine}
        options={[
          { id: "false", label: "Everyone's" },
          { id: "true", label: "Mine" },
        ]}
      />
      <Loaded q={q}>
        {() =>
          rows.length ? (
            <AutoTable rows={rows} caption="Repair jobs" max={15} />
          ) : (
            <p className="text-sm text-ink/60">No jobs.</p>
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- testing with real tools ---------- */

export function AtPanel() {
  const [n, setN] = useState(0);
  const matrix = useGet<unknown>(A.atMatrix);
  const results = useGet<unknown>(A.atResults, [n]);
  const cov = useGet<unknown>(A.atCoverage, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [tool, setTool] = useState("");
  const [version, setVersion] = useState("");
  const [platform, setPlatform] = useState("");
  const [page, setPage] = useState("");
  const [task, setTask] = useState("");
  const [outcome, setOutcome] = useState("pass");
  const [notes, setNotes] = useState("");
  const [when2, setWhen2] = useState(toLocalInput(new Date()));
  const m = rec(matrix.data);
  const tools = asArr<string>(m.tools);
  const combos = asArr<Rec>(m.combinations);
  const pages = asArr<string>(m.corePages);
  const platforms = Array.from(
    new Set(combos.filter((c) => !tool || str(c.tool) === tool).map((c) => str(c.platform))),
  );
  const problem = !tool
    ? "Choose the tool."
    : !platform
      ? "Say what device or system."
      : !page.trim()
        ? "Say which page."
        : task.trim().length < 3
          ? "Describe the task."
          : "";
  const covRows = asArr<Rec>(
    rec(cov.data).combinations ?? rec(cov.data).rows ?? rec(cov.data).matrix,
  );
  const res = asArr<Rec>(rec(results.data).results ?? results.data);
  return (
    <div className="space-y-4">
      <Banner>
        Automatic checks miss a lot. Here testers record what really happened when they used the
        system with a screen reader, magnifier or switch.
      </Banner>
      <Section
        title="What has been tested"
        note="Gaps are tool and device pairs nobody has tried, or whose last test is old."
      >
        <Loaded q={cov}>
          {(d) => (
            <div className="space-y-2">
              <FactList data={rec(d)} skip={["combinations", "rows", "matrix"]} />
              {covRows.length > 0 && (
                <AutoTable rows={covRows} caption="Tool and device coverage" max={16} />
              )}
            </div>
          )}
        </Loaded>
        <Go
          quiet
          busy={act.busy}
          onClick={() =>
            void act.run(A.atRaise, "POST", undefined, "Failed tests were turned into reports.")
          }
        >
          Turn failed tests into repair reports
        </Go>
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
        {act.msg && (
          <p role="status" className="text-sm text-green-800">
            {act.msg}
          </p>
        )}
      </Section>
      <FormCard
        title="Record a test"
        submit="Save the result"
        busy={act.busy}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const body: Rec = {
            tool,
            platform,
            page: page.trim(),
            task: task.trim(),
            outcome,
            testedAt: iso(when2) ?? new Date().toISOString(),
          };
          if (version.trim()) body.toolVersion = version.trim();
          if (notes.trim()) body.notes = notes.trim();
          if (await act.run(A.atRecord, "POST", body, "Result saved.")) {
            setTask("");
            setNotes("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
        <Select
          label="Tool"
          value={tool}
          onChange={(v) => {
            setTool(v);
            setPlatform("");
          }}
          none="Choose…"
          options={tools.map((t) => ({ id: t, label: t }))}
        />
        <Select
          label="On what"
          value={platform}
          onChange={setPlatform}
          none="Choose…"
          options={platforms.map((t) => ({ id: t, label: t }))}
        />
        <Field label="Tool version (optional)" value={version} onChange={setVersion} max={40} />
        <Select
          label="Page"
          value={pages.includes(page) ? page : ""}
          onChange={setPage}
          none="Choose a main page, or type below"
          options={pages.map((t) => ({ id: t, label: t }))}
        />
        <Field label="Or another page" value={page} onChange={setPage} max={200} />
        <Field
          label="What you tried to do"
          value={task}
          onChange={setTask}
          max={300}
          placeholder="Sign in and open the first lesson"
        />
        <Select
          label="What happened"
          value={outcome}
          onChange={setOutcome}
          options={[
            { id: "pass", label: "Worked" },
            { id: "pass_with_issues", label: "Worked, with problems" },
            { id: "fail", label: "Did not work" },
            { id: "blocked", label: "Could not even start" },
          ]}
        />
        <Field
          label="Notes (optional)"
          value={notes}
          onChange={setNotes}
          area
          rows={3}
          max={1000}
        />
        <label className="block text-sm font-medium">
          Tested on
          <input
            type="datetime-local"
            className="input mt-1 block"
            value={when2}
            onChange={(e) => setWhen2(e.target.value)}
          />
        </label>
      </FormCard>
      <Section title="Recorded tests">
        <Loaded q={results}>
          {() =>
            res.length ? (
              <AutoTable rows={res} caption="Assistive technology tests" max={15} />
            ) : (
              <p className="text-sm text-ink/60">No tests recorded yet.</p>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- conformance (WCAG) ---------- */

export function WcagPanel() {
  const [n, setN] = useState(0);
  const latest = useGet<unknown>(A.wcagLatest, [n]);
  const hist = useGet<unknown>(A.wcagHistory, [n]);
  const run = useResult<unknown>();
  const [manual, setManual] = useState<Record<string, string>>({});
  const o = rec(rec(run.data).result ?? run.data ?? latest.data);
  const crit = asArr<Rec>(
    rec(latest.data).criteria ?? rec(latest.data).results ?? rec(latest.data).checks,
  );
  const manualItems = crit.filter(
    (c) => str(c.method) === "manual" || c.manual === true || str(c.status) === "manual",
  );
  const score =
    typeof rec(latest.data).score === "number" ? (rec(latest.data).score as number) : null;
  return (
    <div className="space-y-4">
      <Banner>
        Runs the automatic checks against the WCAG standard and lets you add your own pass or fail
        for the points a computer cannot judge.
      </Banner>
      <Section title="Latest result">
        <Loaded q={latest}>
          {() => (
            <div className="space-y-2">
              {score !== null && (
                <Meter
                  value={score}
                  label={`Conformance ${Math.round(score)}%`}
                  tone={score < 60 ? "danger" : score < 85 ? "warn" : "ok"}
                />
              )}
              {crit.length > 0 ? (
                <AutoTable rows={crit} caption="WCAG points" max={20} />
              ) : (
                <ResultView data={latest.data} />
              )}
            </div>
          )}
        </Loaded>
      </Section>
      {manualItems.length > 0 && (
        <Section
          title="Points that need a person"
          note="Judge each one by hand, then run the check again."
        >
          <ul className="space-y-2">
            {manualItems.map((c) => {
              const id = str(c.id ?? c.criterion ?? c.key);
              return (
                <li
                  key={id}
                  className="flex flex-wrap items-center justify-between gap-2 border border-line bg-white p-2 text-sm"
                >
                  <span className="min-w-0 flex-1">{str(c.title ?? c.name ?? c.label) || id}</span>
                  <Segmented
                    name={`Judgement for ${id}`}
                    value={manual[id] ?? ""}
                    onChange={(v) => setManual({ ...manual, [id]: v })}
                    options={[
                      { id: "pass", label: "Pass" },
                      { id: "fail", label: "Fail" },
                    ]}
                  />
                </li>
              );
            })}
          </ul>
        </Section>
      )}
      <Go
        busy={run.busy}
        onClick={async () => {
          const body = {
            manual: Object.fromEntries(
              Object.entries(manual).filter(([, v]) => v === "pass" || v === "fail"),
            ),
          };
          if (await run.run(A.wcagRun, "POST", body)) setN((x) => x + 1);
        }}
      >
        Run the conformance check
      </Go>
      {run.err && (
        <p role="alert" className="text-sm text-red-700">
          {run.err}
        </p>
      )}
      {run.data !== null && <ResultView data={o} caption="This run" />}
      <Section title="Earlier runs">
        <Loaded q={hist}>
          {(d) => {
            const rows = asArr<Rec>(rec(d).runs ?? rec(d).history ?? d);
            return rows.length ? (
              <AutoTable rows={rows} caption="Earlier runs" max={12} />
            ) : (
              <p className="text-sm text-ink/60">No earlier runs.</p>
            );
          }}
        </Loaded>
      </Section>
    </div>
  );
}
