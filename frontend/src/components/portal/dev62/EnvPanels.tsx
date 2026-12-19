// A62 DEV — working environments: sandboxes, test data, documentation, runbooks, the error log and usage.
// Real routes (under /registry-dev44): POST|GET /sandboxes, DELETE /sandboxes/:id, POST /sandboxes/:id/reset, GET /sandbox/data, POST /test-data, GET /test-data/table,
// GET /config-docs, GET /config-docs/markdown, GET /runbooks, GET /runbooks/markdown, GET /runbooks/:id, GET /errors, GET /errors/stats, GET /errors/:id, PUT /errors/:id/status,
// GET /usage, POST /usage/flush.
import { useState } from "react";
import { apiFetch, apiFetchBlob } from "../../../lib/api";
import { Loaded, day, useAction, useGet, when } from "../ui51";
import { Field, TwoStep } from "../ui56";
import {
  Banner,
  Segmented,
  asArr,
  label as words,
  num,
  rec,
  str,
  usePolling,
  type Rec,
} from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, Select } from "../ui60";
import { NumBox, ResultView, Section, Stat, Stats, useResult, whole } from "../ui62";
import { FormatPick, Report, useDownload, type Fmt } from "./parts";

const B = "/registry-dev44";

/* ---------- sandboxes and test data ---------- */

export function SandboxPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(`${B}/sandboxes`, [n]);
  const [f, setF] = useState({ name: "", days: "14", students: "20", courses: "3" });
  const [created, setCreated] = useState<Rec | null>(null);
  const act = useAction(() => setN((x) => x + 1));
  const make = useResult<unknown>();
  const [key, setKey] = useState("");
  const [probeData, setProbeData] = useState<unknown>(null);
  const [probeErr, setProbeErr] = useState("");
  const sandboxProbe = async () => {
    setProbeErr("");
    try {
      setProbeData(await sandboxFetch(key.trim()));
    } catch (e) {
      setProbeData(null);
      setProbeErr((e as Error).message || "That key did not work.");
    }
  };
  const d = whole(f.days),
    s = whole(f.students),
    c = whole(f.courses);
  const problem =
    f.name.trim().length < 3
      ? "Give the sandbox a name."
      : d === null || d < 1 || d > 90
        ? "Days must be 1 to 90."
        : s === null || s < 1 || s > 500
          ? "Students must be 1 to 500."
          : c === null || c < 1 || c > 50
            ? "Courses must be 1 to 50."
            : "";
  const rows = asArr<Rec>(q.data);
  return (
    <div className="space-y-4">
      <FormCard
        title="Make a sandbox"
        note="A private copy of fake data for trying things safely. It has its own key and is removed automatically after the days you choose."
        submit="Create the sandbox"
        busy={make.busy}
        err={make.err}
        disabled={!!problem}
        onSubmit={async () => {
          const r = rec(
            await make.run(`${B}/sandboxes`, "POST", {
              name: f.name.trim(),
              days: d,
              students: s,
              courses: c,
            }),
          );
          if (Object.keys(r).length) {
            setCreated(r);
            setN((x) => x + 1);
          }
        }}
      >
        <Field label="Name" value={f.name} onChange={(v) => setF({ ...f, name: v })} max={80} />
        <div className="flex flex-wrap gap-3">
          <NumBox
            label="Lives for"
            value={f.days}
            onChange={(v) => setF({ ...f, days: v })}
            min={1}
            max={90}
            suffix="days"
          />
          <NumBox
            label="Students"
            value={f.students}
            onChange={(v) => setF({ ...f, students: v })}
            min={1}
            max={500}
          />
          <NumBox
            label="Courses"
            value={f.courses}
            onChange={(v) => setF({ ...f, courses: v })}
            min={1}
            max={50}
          />
        </div>
        {problem && <p className="text-xs text-ink/60">{problem}</p>}
        {created && (
          <Banner tone="ok" title="Sandbox ready: copy the key now">
            <p>The key is shown only once.</p>
            <p className="mt-1 break-all font-mono text-sm">{str(created.key ?? created.apiKey)}</p>
          </Banner>
        )}
      </FormCard>
      <Section title="Sandboxes">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No sandboxes."
              title={(r) => str(r.name)}
              status={(r) => (r.revokedAt ? "revoked" : "live")}
              meta={(r) => [
                { k: "Expires", v: day(str(r.expiresAt)) },
                { k: "Students", v: String(num(r.students)) },
                { k: "Courses", v: String(num(r.courses)) },
                { k: "Key starts", v: str(r.keyPrefix) },
              ]}
              actions={(r) =>
                r.revokedAt ? null : (
                  <span className="flex flex-wrap gap-3">
                    <TwoStep
                      label="Reset the data"
                      sure="Yes, reset"
                      onYes={() =>
                        void act.run(
                          `${B}/sandboxes/${str(r.id)}/reset`,
                          "POST",
                          undefined,
                          "Sandbox reset.",
                        )
                      }
                    />
                    <TwoStep
                      label="Revoke"
                      danger
                      sure="Yes, revoke"
                      onYes={() =>
                        void act.run(
                          `${B}/sandboxes/${str(r.id)}`,
                          "DELETE",
                          undefined,
                          "Sandbox revoked.",
                        )
                      }
                    />
                  </span>
                )
              }
            />
          )}
        </Loaded>
        {act.msg && (
          <p role="status" className="text-sm text-forest">
            {act.msg}
          </p>
        )}
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
      </Section>
      <FormCard
        title="Try a key"
        note="Reads the sandbox's data the way an outside developer would."
        submit="Fetch the data"
        err={probeErr}
        disabled={key.trim().length < 10}
        onSubmit={() => void sandboxProbe()}
      >
        <Field label="Sandbox key" value={key} onChange={setKey} max={200} />
        {probeData !== null && <ResultView data={probeData} caption="Sandbox data" max={4} />}
      </FormCard>
    </div>
  );
}

/** The sandbox-key probe sends a header, so it has its own small caller. */
export function sandboxFetch(key: string) {
  return apiFetch<unknown>(`${B}/sandbox/data`, { headers: { "x-sandbox-key": key } });
}

export function TestDataPanel() {
  const [seed, setSeed] = useState("demo");
  const [students, setStudents] = useState("20");
  const [courses, setCourses] = useState("3");
  const [which, setWhich] = useState<"students" | "courses" | "scores">("students");
  const [fmt, setFmt] = useState<Fmt>("csv");
  const r = useResult<unknown>();
  const dl = useDownload();
  const s = whole(students),
    c = whole(courses);
  const bad = !seed.trim() || s === null || s < 1 || s > 2000 || c === null || c < 1 || c > 100;
  return (
    <div className="space-y-4">
      <FormCard
        title="Generate fake test data"
        note="The same word always gives the same people, courses and marks, so a test can be repeated exactly."
        submit="Generate"
        busy={r.busy}
        err={r.err}
        disabled={bad}
        onSubmit={() =>
          void r.run(`${B}/test-data`, "POST", { seed: seed.trim(), students: s, courses: c })
        }
      >
        <div className="flex flex-wrap gap-3">
          <Field label="Seed word" value={seed} onChange={setSeed} max={60} />
          <NumBox label="Students" value={students} onChange={setStudents} min={1} max={2000} />
          <NumBox label="Courses" value={courses} onChange={setCourses} min={1} max={100} />
        </div>
        {r.data !== null && <ResultView data={r.data} caption="What was made" max={5} />}
      </FormCard>
      <Section title="Download a table of it">
        <Select
          label="Which table"
          value={which}
          onChange={(v) => setWhich(v as typeof which)}
          options={[
            { id: "students", label: "Students" },
            { id: "courses", label: "Courses" },
            { id: "scores", label: "Scores" },
          ]}
        />
        <FormatPick value={fmt} onChange={setFmt} />
        <Go
          busy={dl.busy}
          disabled={bad}
          onClick={() =>
            void dl.run(
              () =>
                apiFetchBlob(
                  `${B}/test-data/table?seed=${encodeURIComponent(seed.trim())}&students=${s}&courses=${c}&which=${which}&format=${fmt}`,
                ),
              `test-${which}.${fmt}`,
            )
          }
        >
          Download
        </Go>
        {dl.note}
      </Section>
    </div>
  );
}

/* ---------- docs and runbooks ---------- */

export function DocsPanel() {
  const [open, setOpen] = useState("");
  const list = useGet<unknown>(`${B}/runbooks`);
  const one = useGet<unknown>(open ? `${B}/runbooks/${open}` : null, [open]);
  const dl = useDownload();
  const rows = asArr<Rec>(rec(list.data).runbooks ?? list.data);
  const o = rec(one.data);
  return (
    <div className="space-y-4">
      <Report
        title="What every setting does"
        note="Every environment setting the server reads, whether it is required, and whether it is set here."
        path={`${B}/config-docs`}
        max={8}
        extra={
          <>
            <Go
              quiet
              busy={dl.busy}
              onClick={() =>
                void dl.run(() => apiFetchBlob(`${B}/config-docs/markdown`), "config-docs.md")
              }
            >
              Download as a document
            </Go>
            {dl.note}
          </>
        }
      />
      <Section
        title="Runbooks"
        note="Step-by-step guides for things that go wrong: what to look at, in what order, and who to call."
        action={
          <Go
            quiet
            busy={dl.busy}
            onClick={() => void dl.run(() => apiFetchBlob(`${B}/runbooks/markdown`), "runbooks.md")}
          >
            Download all
          </Go>
        }
      >
        <Loaded q={list}>
          {() => (
            <ItemList
              rows={rows}
              empty="No runbooks."
              title={(r) => str(r.title ?? r.id)}
              meta={(r) => [
                { k: "Area", v: words(str(r.area ?? r.tag)) },
                {
                  k: "Steps",
                  v: r.steps !== undefined ? String(asArr(r.steps).length || num(r.steps)) : "",
                },
              ]}
              body={(r) =>
                open === str(r.id) ? (
                  <Loaded q={one}>
                    {() => (
                      <div className="mt-2 space-y-2 border-t border-line pt-2 text-sm">
                        <p>{str(o.summary)}</p>
                        <ol className="list-decimal space-y-1 pl-5">
                          {asArr<unknown>(o.steps).map((s, i) => (
                            <li key={i}>
                              {typeof s === "string" ? s : str(rec(s).text ?? rec(s).step)}
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}
                  </Loaded>
                ) : null
              }
              actions={(r) => (
                <button
                  type="button"
                  className="min-h-[44px] text-sm text-navy underline"
                  aria-expanded={open === str(r.id)}
                  onClick={() => setOpen(open === str(r.id) ? "" : str(r.id))}
                >
                  {open === str(r.id) ? "Close" : "Read"}
                </button>
              )}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- errors and usage ---------- */

export function ErrorsPanel() {
  const [status, setStatus] = useState("open");
  const [n, setN] = useState(0);
  const stats = useGet<unknown>(`${B}/errors/stats`, [n]);
  const q = useGet<unknown>(`${B}/errors?status=${status}&limit=50`, [status, n]);
  const [open, setOpen] = useState("");
  const one = useGet<unknown>(open ? `${B}/errors/${open}` : null, [open]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = asArr<Rec>(q.data);
  const s = rec(stats.data);
  usePolling(() => setN((x) => x + 1), 60000);
  return (
    <div className="space-y-4">
      <Section title="Errors the server has recorded">
        <Loaded q={stats}>
          {() => (
            <Stats>
              <Stat label="Open" value={num(s.open)} tone={num(s.open) ? "warn" : "ok"} />
              <Stat label="Resolved" value={num(s.resolved)} />
              <Stat label="Ignored" value={num(s.ignored)} />
              <Stat label="Last 24 hours" value={num(s.last24h ?? s.today)} />
            </Stats>
          )}
        </Loaded>
        <Segmented
          name="Status"
          value={status}
          onChange={setStatus}
          options={[
            { id: "open", label: "Open" },
            { id: "resolved", label: "Resolved" },
            { id: "ignored", label: "Ignored" },
          ]}
        />
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No errors with this status."
              title={(r) => clipStr(str(r.message), 110)}
              status={(r) => str(r.status)}
              tone={(r) => (str(r.status) === "open" ? "warn" : undefined)}
              meta={(r) => [
                { k: "Where", v: `${str(r.method)} ${str(r.route ?? r.path)}` },
                { k: "Times", v: String(num(r.count)) },
                { k: "Last", v: when(str(r.lastSeenAt ?? r.createdAt)) },
              ]}
              body={(r) =>
                open === str(r.id) ? (
                  <Loaded q={one}>
                    {() => (
                      <div className="mt-2 space-y-2 border-t border-line pt-2">
                        <pre className="max-h-64 overflow-auto whitespace-pre-wrap border border-line bg-white p-2 text-xs">
                          {str(rec(one.data).stack ?? rec(one.data).detail)}
                        </pre>
                        <ResultView data={one.data} skip={["stack", "detail", "message"]} />
                        <div className="flex flex-wrap gap-3">
                          {["resolved", "ignored", "open"]
                            .filter((x) => x !== str(r.status))
                            .map((x) => (
                              <Go
                                key={x}
                                quiet
                                busy={act.busy}
                                onClick={() =>
                                  void act.run(
                                    `${B}/errors/${str(r.id)}/status`,
                                    "PUT",
                                    { to: x },
                                    `Marked ${x}.`,
                                  )
                                }
                              >
                                Mark {x}
                              </Go>
                            ))}
                        </div>
                      </div>
                    )}
                  </Loaded>
                ) : null
              }
              actions={(r) => (
                <button
                  type="button"
                  className="min-h-[44px] text-sm text-navy underline"
                  aria-expanded={open === str(r.id)}
                  onClick={() => setOpen(open === str(r.id) ? "" : str(r.id))}
                >
                  {open === str(r.id) ? "Close" : "Details"}
                </button>
              )}
            />
          )}
        </Loaded>
        {act.msg && (
          <p role="status" className="text-sm text-forest">
            {act.msg}
          </p>
        )}
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
      </Section>
    </div>
  );
}
const clipStr = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function UsagePanel() {
  const [hours, setHours] = useState("24");
  const q = useGet<unknown>(`${B}/usage?hours=${hours}`, [hours]);
  const flush = useAction(q.reload);
  return (
    <div className="space-y-4">
      <Section
        title="How the API is being used"
        action={
          <Segmented
            name="Period"
            value={hours}
            onChange={setHours}
            options={[
              { id: "1", label: "1 hour" },
              { id: "24", label: "A day" },
              { id: "168", label: "A week" },
            ]}
          />
        }
      >
        <Loaded q={q}>{(d) => <ResultView data={d} caption="Usage" max={8} />}</Loaded>
      </Section>
      <Section
        title="Save the latest counts"
        note="Recent counts are held in memory and saved every few minutes. Save them now to include the last few minutes."
      >
        <div className="flex flex-wrap items-center gap-3">
          <Go
            busy={flush.busy}
            onClick={() => void flush.run(`${B}/usage/flush`, "POST", undefined, "Counts saved.")}
          >
            Save now
          </Go>
          {flush.msg && (
            <span role="status" className="text-sm text-forest">
              {flush.msg}
            </span>
          )}
          {flush.err && (
            <span role="alert" className="text-sm text-red-700">
              {flush.err}
            </span>
          )}
        </div>
      </Section>
    </div>
  );
}
