// A60 DATA024-DATA033 — data in and out: a student's own data package (pick sections, download as a file, once a day) and staff export jobs (choose a kind and scope, watch it run,
// keep the one-time download token, download once or twice, revoke, see who downloaded).
// Real routes (under /registry-dex): GET /my-data/sections, GET /my-data/last, POST /my-data, GET /kinds, GET|POST /jobs, GET /jobs/:id, POST /jobs/:id/cancel|download|revoke, GET /jobs/:id/downloads.
import { useEffect, useState } from "react";
import { Loaded, Notice, useAction, useGet } from "./ui51";
import { Figure, FigureRow, TwoStep, useCall } from "./ui56";
import { Field } from "./ui56";
import { Pick } from "./ui52";
import { Banner, Hint, asArr, bool, num, str, type Rec } from "./ui57";
import { Go, ItemList, idOf, pick, stampOf } from "./ui59";
import { Aside, Block, FormCard, Select, State, TickGroup, listIn } from "./ui60";

const B = "/registry-dex";

function saveText(name: string, text: string, mime: string) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* ---------- a student's own data ---------- */
const SECTION_WORDS: Record<string, { label: string; note: string }> = {
  profile: { label: "My profile", note: "Name, numbers, intake, programme, contact details." },
  enrolments: { label: "My units and grades", note: "Units I enrolled in and the final grades." },
  results: { label: "My assessment results", note: "Scores on published assessments." },
  attendance: { label: "My attendance", note: "Every session recorded for me." },
  submissions: { label: "My assignments", note: "What I handed in, scores and feedback." },
  feedback: { label: "Feedback I gave", note: "Ratings and comments I left about courses." },
  notifications: { label: "My notifications", note: "Messages the platform sent me." },
};

export function MyDataPanel() {
  const sections = useGet<Rec>(`${B}/my-data/sections`);
  const last = useGet<Rec>(`${B}/my-data/last`);
  const call = useCall<Rec>();
  const [chosen, setChosen] = useState<string[]>([]);
  const [done, setDone] = useState("");
  const all = asArr<string>(sections.data, "sections").map(String);
  const next = last.data?.nextAllowedAt ? new Date(str(last.data.nextAllowedAt)) : null;
  const waiting = next !== null && next.getTime() > Date.now();
  useEffect(() => {
    if (all.length && chosen.length === 0) setChosen(all);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all.length]);
  const get = async () => {
    const r = await call.call(`${B}/my-data`, "POST", { sections: chosen });
    if (r) {
      saveText(
        str(r.filename, "my-data.json"),
        JSON.stringify(r.data, null, 2),
        "application/json",
      );
      setDone(`Your file ${str(r.filename)} was downloaded.`);
      last.reload();
    }
  };
  return (
    <div className="space-y-4">
      <Aside title="Your data belongs to you">
        You can take a copy of what the college holds about you. The file is plain text that other
        programs can read. You can ask once every 24 hours.
      </Aside>
      <Loaded q={sections}>
        {() => (
          <FormCard
            title="What should the file include?"
            submit="Download my data"
            busy={call.busy}
            err={call.err}
            disabled={!chosen.length || waiting}
            onSubmit={get}
          >
            <TickGroup
              legend="Sections"
              options={all.map((s) => ({
                id: s,
                label: SECTION_WORDS[s]?.label ?? s,
                note: SECTION_WORDS[s]?.note,
              }))}
              value={chosen}
              onChange={setChosen}
              columns={2}
            />
            <div className="flex gap-3 text-sm">
              <button type="button" className="underline" onClick={() => setChosen(all)}>
                Choose all
              </button>
              <button type="button" className="underline" onClick={() => setChosen([])}>
                Clear
              </button>
            </div>
            {waiting && (
              <Banner tone="warn">
                You asked recently. You can ask again{" "}
                {next?.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}.
              </Banner>
            )}
            {done && <Banner tone="ok">{done}</Banner>}
          </FormCard>
        )}
      </Loaded>
      <Loaded q={last}>
        {() => (
          <FigureRow>
            <Figure
              label="Last copy"
              value={last.data?.lastAt ? stampOf(last.data.lastAt) : "Never"}
            />
            <Figure
              label="Next copy allowed"
              value={waiting ? stampOf(last.data?.nextAllowedAt) : "Now"}
              tone={waiting ? "warn" : "ok"}
            />
          </FigureRow>
        )}
      </Loaded>
      <Hint>Keep the file safe. Anyone who has it can read your results and personal details.</Hint>
    </div>
  );
}

/* ---------- staff export jobs ---------- */
const KIND_WORDS: Record<string, string> = {
  students: "Students",
  enrolments: "Enrolments",
  results: "Results",
  attendance: "Attendance",
  fees: "Fees",
  courses: "Courses",
  trainers: "Trainers",
  audit: "Audit trail",
};
const kindWord = (k: string) =>
  KIND_WORDS[k] ?? k.replace(/[_-]+/g, " ").replace(/^./, (c) => c.toUpperCase());

function JobDetail({ job, onChanged }: { job: Rec; onChanged: () => void }) {
  const id = idOf(job);
  const log = useGet<unknown>(`${B}/jobs/${encodeURIComponent(id)}/downloads`);
  const act = useAction(() => {
    onChanged();
    log.reload();
  });
  const dl = useCall<Rec>();
  const [token, setToken] = useState("");
  const status = pick(job, "status");
  const download = async () => {
    const r = await dl.call(`${B}/jobs/${encodeURIComponent(id)}/download`, "POST", {
      token: token.trim(),
    });
    if (r) {
      saveText(str(r.filename, "export.csv"), str(r.csv), "text/csv;charset=utf-8");
      onChanged();
      log.reload();
    }
  };
  const rows = listIn(log.data);
  return (
    <div className="space-y-3 border-t border-line pt-3">
      {status === "ready" && (
        <div className="space-y-2">
          <Field
            label="Download token"
            value={token}
            onChange={setToken}
            hint="The token was shown once when you asked for the export."
            type="password"
          />
          <div className="flex flex-wrap items-center gap-3">
            <Go onClick={download} busy={dl.busy} disabled={token.trim().length < 10}>
              Download the file
            </Go>
            <TwoStep
              label="Revoke"
              danger
              sure="Yes, destroy the file"
              onYes={() =>
                act.run(
                  `${B}/jobs/${encodeURIComponent(id)}/revoke`,
                  "POST",
                  {},
                  "Export revoked. The file is gone.",
                )
              }
            />
          </div>
          {dl.err && <Banner tone="danger">{dl.err}</Banner>}
        </div>
      )}
      {(status === "queued" || status === "running") && (
        <TwoStep
          label="Cancel"
          sure="Yes, cancel"
          onYes={() =>
            act.run(`${B}/jobs/${encodeURIComponent(id)}/cancel`, "POST", {}, "Export cancelled.")
          }
        />
      )}
      <Notice msg={act.msg} err={act.err} />
      <div>
        <p className="text-sm font-medium">Downloads and refusals</p>
        {rows.length === 0 ? (
          <p className="text-sm text-ink/60">Nobody has tried to download this.</p>
        ) : (
          <ul className="mt-1 space-y-1 text-sm">
            {rows.map((r, i) => (
              <li
                key={i}
                className="flex flex-wrap justify-between gap-2 border border-line bg-white p-2"
              >
                <State tone={bool(r.allowed) ? "ok" : "danger"}>
                  {bool(r.allowed) ? "Downloaded" : `Refused: ${pick(r, "reason")}`}
                </State>
                <span className="text-xs text-ink/60">
                  {stampOf(r.createdAt)}
                  {pick(r, "ip") ? ` · ${pick(r, "ip")}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function ExportJobsPanel() {
  const kinds = useGet<Rec>(`${B}/kinds`);
  const [all, setAll] = useState(false);
  const jobs = useGet<unknown>(`${B}/jobs${all ? "?all=true" : ""}`, [all]);
  const mk = useCall<Rec>();
  const [kind, setKind] = useState("");
  const [courseId, setCourseId] = useState("");
  const [programmeId, setProgrammeId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [open, setOpen] = useState("");
  const [fresh, setFresh] = useState<Rec | null>(null);
  const courses = useGet<unknown>("/courses?state=active");
  const programmes = useGet<unknown>("/programmes");
  const kindList = asArr<string>(kinds.data, "kinds").map(String);
  const rows = listIn(jobs.data);
  const waiting = rows.filter((r) =>
    ["queued", "running", "ready"].includes(pick(r, "status")),
  ).length;
  // Refresh running jobs now and then.
  useEffect(() => {
    if (!rows.some((r) => ["queued", "running"].includes(pick(r, "status")))) return;
    const t = setInterval(jobs.reload, 4000);
    return () => clearInterval(t);
  }, [rows, jobs]);
  const create = async () => {
    const params: Record<string, string> = {};
    if (courseId) params.courseId = courseId;
    if (programmeId) params.programmeId = programmeId;
    if (from) params.from = from;
    if (to) params.to = to;
    const r = await mk.call(`${B}/jobs`, "POST", { kind, params });
    if (r) {
      setFresh(r);
      jobs.reload();
    }
  };
  const dateBad = from && to && to < from;
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Exports waiting or ready" value={waiting} hint="At most a few at a time" />
        <Figure label="Kinds you may export" value={kindList.length} />
      </FigureRow>
      {fresh && pick(fresh, "downloadToken") && (
        <Banner tone="warn" title="Keep this download token now">
          <p className="break-all font-mono text-sm">{pick(fresh, "downloadToken")}</p>
          <p className="mt-1 text-xs">
            It will not be shown again. You need it to download the file.
          </p>
          <div className="mt-2 flex gap-2">
            <Go
              quiet
              onClick={() => void navigator.clipboard?.writeText(pick(fresh, "downloadToken"))}
            >
              Copy
            </Go>
            <Go quiet onClick={() => setFresh(null)}>
              I have saved it
            </Go>
          </div>
        </Banner>
      )}
      <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <FormCard
          title="Start an export"
          submit="Start export"
          busy={mk.busy}
          disabled={!kind || !!dateBad}
          err={mk.err}
          onSubmit={create}
        >
          <Loaded q={kinds}>
            {() => (
              <Select
                label="What to export"
                value={kind}
                onChange={setKind}
                none="Choose…"
                options={kindList.map((k) => ({ id: k, label: kindWord(k) }))}
              />
            )}
          </Loaded>
          <Pick
            label="Only this course (optional)"
            value={courseId}
            onChange={setCourseId}
            options={asArr<Rec>(courses.data, "items", "courses").map((c) => ({
              id: idOf(c),
              label: pick(c, "title"),
            }))}
            none="Every course"
          />
          <Pick
            label="Only this programme (optional)"
            value={programmeId}
            onChange={setProgrammeId}
            options={asArr<Rec>(programmes.data, "items", "programmes").map((p) => ({
              id: idOf(p),
              label: pick(p, "name", "title"),
            }))}
            none="Every programme"
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="From" type="date" value={from} onChange={setFrom} />
            <Field label="To" type="date" value={to} onChange={setTo} />
          </div>
          {dateBad && <Hint>The end date must not be before the start date.</Hint>}
          <Aside>
            Exports are logged, protected by a one-time token and removed automatically after a
            short time.
          </Aside>
        </FormCard>
        <Block
          title="Your exports"
          action={
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />{" "}
              Show everyone&apos;s (administrators)
            </label>
          }
        >
          <Loaded q={jobs}>
            {() => (
              <ItemList
                rows={rows}
                empty="No exports yet."
                title={(r) => `${kindWord(pick(r, "kind"))} · ${stampOf(r.createdAt)}`}
                status={(r) => pick(r, "status")}
                meta={(r) => [
                  {
                    k: "Rows",
                    v: r.rowCount === null || r.rowCount === undefined ? "—" : num(r.rowCount),
                  },
                  { k: "Downloads", v: `${num(r.downloads)} of ${num(r.maxDownloads, 3)}` },
                  { k: "Expires", v: r.expiresAt ? stampOf(r.expiresAt) : "—" },
                ]}
                body={(r) =>
                  open === idOf(r) ? (
                    <JobDetail job={r} onChanged={jobs.reload} />
                  ) : pick(r, "error") ? (
                    <span className="text-sm text-red-700">{pick(r, "error")}</span>
                  ) : null
                }
                actions={(r) => (
                  <Go quiet onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}>
                    {open === idOf(r) ? "Close" : "Open"}
                  </Go>
                )}
              />
            )}
          </Loaded>
        </Block>
      </div>
    </div>
  );
}
