// A65 RSH — Researcher's own work. Real routes (under /research): GET /projects/mine, GET /alerts/mine,
// GET|POST /projects/:id/literature-matrix, GET|POST /publications, GET|POST /grants(/mine), GET|POST /intellectual-property(/mine) and PATCH /intellectual-property/:id,
// GET /conferences, POST /conference-submissions.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, dayOnly } from "../ui56";
import { Banner, Empty, asArr, num, str, type Rec } from "../ui57";
import { Go } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Choose1, intOr, nice } from "../ui61";
import { Section } from "../ui62";
import { R5 } from "./rshRoutes";

export const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
export const Status = ({ act }: { act: { msg: string; err: string } }) => (
  <>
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
  </>
);

export function useMyProjects() {
  const q = useGet<unknown>(R5.getProjectsMine);
  const rows = rowsOf(q.data, "items", "projects");
  return { q, rows, options: rows.map((p) => ({ id: str(p.id), label: str(p.title) })) };
}
function ProjectPick({
  value,
  onChange,
  label = "Your research project",
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
}) {
  const p = useMyProjects();
  return (
    <Loaded q={p.q}>
      {() =>
        p.rows.length === 0 ? (
          <Empty>You have no research project yet. Propose one first.</Empty>
        ) : (
          <Choose1
            label={label}
            value={value}
            onChange={onChange}
            options={p.options}
            none="Choose a project…"
            wide
          />
        )
      }
    </Loaded>
  );
}

export function AlertsPanel() {
  const q = useGet<unknown>(R5.getAlertsMine);
  const rows = rowsOf(q.data, "items", "alerts");
  return (
    <Loaded q={q}>
      {() =>
        rows.length === 0 ? (
          <Empty>
            Nothing needs your attention. No overdue milestones, pending ethics approvals or close
            deadlines.
          </Empty>
        ) : (
          <ul className="space-y-2">
            {rows.map((a, i) => (
              <li
                key={i}
                className="flex flex-wrap items-start gap-2 rounded border border-line bg-white p-3 text-sm"
              >
                <StatusPill
                  status={
                    str(a.severity) === "danger"
                      ? "Overdue"
                      : str(a.severity) === "warn"
                        ? "Soon"
                        : "Note"
                  }
                />
                <span>{str(a.message)}</span>
              </li>
            ))}
          </ul>
        )
      }
    </Loaded>
  );
}

export function LiteraturePanel() {
  const [pid, setPid] = useState("");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(pid ? R5.getProjectsLiteratureMatrix(pid) : null, [pid, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [f, setF] = useState({
    sourceTitle: "",
    author: "",
    year: "",
    methodology: "",
    keyFindings: "",
    relevanceNote: "",
  });
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const rows = rowsOf(q.data, "items", "entries");
  const yr = f.year.trim() ? intOr(f.year) : undefined;
  const problem = !pid
    ? "Choose the project."
    : !f.sourceTitle.trim()
      ? "Write the title of the source."
      : f.year.trim() && (yr == null || yr < 1000 || yr > 2200)
        ? "The year must be a 4-digit number."
        : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <ProjectPick value={pid} onChange={setPid} />
      {pid && (
        <>
          <Section title="What you have compared so far">
            <Loaded q={q}>
              {() =>
                rows.length === 0 ? (
                  <Empty>No sources in the matrix yet.</Empty>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-line text-xs uppercase text-ink/60">
                          <th className="p-2">Source</th>
                          <th className="p-2">Year</th>
                          <th className="p-2">Method</th>
                          <th className="p-2">Key findings</th>
                          <th className="p-2">Why it matters</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r) => (
                          <tr key={str(r.id)} className="border-b border-line align-top">
                            <td className="p-2 font-medium">
                              {str(r.sourceTitle)}
                              <div className="text-xs font-normal text-ink/60">{str(r.author)}</div>
                            </td>
                            <td className="p-2">{str(r.year)}</td>
                            <td className="p-2">{str(r.methodology)}</td>
                            <td className="p-2">{str(r.keyFindings)}</td>
                            <td className="p-2">{str(r.relevanceNote)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              }
            </Loaded>
          </Section>
          <FormCard
            title="Add a source to the matrix"
            submit="Add source"
            busy={act.busy}
            disabled={!!problem}
            onSubmit={async () => {
              const body: Record<string, unknown> = { sourceTitle: f.sourceTitle.trim() };
              if (f.author.trim()) body.author = f.author.trim();
              if (yr) body.year = yr;
              if (f.methodology.trim()) body.methodology = f.methodology.trim();
              if (f.keyFindings.trim()) body.keyFindings = f.keyFindings.trim();
              if (f.relevanceNote.trim()) body.relevanceNote = f.relevanceNote.trim();
              if (
                await act.run(R5.postProjectsLiteratureMatrix(pid), "POST", body, "Source added.")
              )
                setF({
                  sourceTitle: "",
                  author: "",
                  year: "",
                  methodology: "",
                  keyFindings: "",
                  relevanceNote: "",
                });
            }}
          >
            {problem && <p className="text-xs text-ink/60">Adding is off because: {problem}</p>}
            <Field
              label="Title of the source"
              value={f.sourceTitle}
              onChange={set("sourceTitle")}
              max={300}
            />
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Author" value={f.author} onChange={set("author")} />
              <Field label="Year" value={f.year} onChange={set("year")} type="number" />
            </div>
            <Field label="Method used" value={f.methodology} onChange={set("methodology")} area />
            <Field label="Key findings" value={f.keyFindings} onChange={set("keyFindings")} area />
            <Field
              label="Why it matters for your project"
              value={f.relevanceNote}
              onChange={set("relevanceNote")}
              area
            />
          </FormCard>
        </>
      )}
    </div>
  );
}

export function PublicationsPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(R5.getPublications, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const mine = useMyProjects();
  const [f, setF] = useState({
    projectId: "",
    title: "",
    authors: "",
    venue: "",
    year: "",
    url: "",
  });
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const authors = f.authors
    .split(/[\n;,]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const yr = f.year.trim() ? intOr(f.year) : undefined;
  const urlBad = f.url.trim() !== "" && !/^https?:\/\/\S+\.\S+/.test(f.url.trim());
  const problem =
    f.title.trim().length < 3
      ? "The title needs at least 3 letters."
      : authors.length === 0
        ? "Add at least one author."
        : f.year.trim() && (yr == null || yr < 1000 || yr > 2200)
          ? "The year must be a 4-digit number."
          : urlBad
            ? "The link must start with http:// or https://."
            : "";
  const rows = rowsOf(q.data, "items", "publications");
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Section title="Publications the institution is tracking">
        <Loaded q={q}>
          {() =>
            rows.length === 0 ? (
              <Empty>No publication recorded.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((p) => (
                  <li key={str(p.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="font-medium">{str(p.title)}</div>
                    <div className="text-xs text-ink/70">
                      {asArr<string>(p.authors).join(", ")} · {str(p.venue)} {str(p.year)}
                    </div>
                    {str(p.url) && (
                      <a
                        className="text-xs text-brand underline"
                        href={str(p.url)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open the publication
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Record a publication"
        submit="Record it"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          const body: Record<string, unknown> = { title: f.title.trim(), authors };
          if (f.projectId) body.projectId = f.projectId;
          if (f.venue.trim()) body.venue = f.venue.trim();
          if (yr) body.year = yr;
          if (f.url.trim()) body.url = f.url.trim();
          if (await act.run(R5.postPublications, "POST", body, "Publication recorded."))
            setF({ projectId: "", title: "", authors: "", venue: "", year: "", url: "" });
        }}
      >
        {problem && <p className="text-xs text-ink/60">Recording is off because: {problem}</p>}
        <Select
          label="From which project (optional)"
          value={f.projectId}
          onChange={set("projectId")}
          options={mine.options}
          none="Not linked to a project"
        />
        <Field label="Title" value={f.title} onChange={set("title")} max={300} />
        <Field label="Authors (one per line)" value={f.authors} onChange={set("authors")} area />
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Journal or venue" value={f.venue} onChange={set("venue")} />
          <Field label="Year" value={f.year} onChange={set("year")} type="number" />
        </div>
        <Field label="Link (optional)" value={f.url} onChange={set("url")} />
      </FormCard>
    </div>
  );
}

const IP_TYPES = [
  { id: "patent", label: "Patent" },
  { id: "trademark", label: "Trademark" },
  { id: "copyright", label: "Copyright" },
  { id: "trade_secret", label: "Trade secret" },
];
const IP_STAGES = [
  { id: "idea", label: "Idea" },
  { id: "filed", label: "Filed" },
  { id: "granted", label: "Granted" },
];
export function IpPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(R5.getIntellectualPropertyMine, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [pid, setPid] = useState("");
  const [type, setType] = useState("patent");
  const [title, setTitle] = useState("");
  const [edit, setEdit] = useState<{ id: string; stage: string; no: string } | null>(null);
  const rows = rowsOf(q.data, "items", "records");
  const problem = !pid
    ? "Choose the project."
    : title.trim().length < 2
      ? "Give the work a name (2+ letters)."
      : "";
  const needNo = edit && edit.stage !== "idea" && !edit.no.trim();
  return (
    <div className="space-y-4">
      <Banner>
        A record can only be set to “Granted” with a filing number. Nothing is marked granted on a
        guess.
      </Banner>
      <Status act={act} />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No intellectual property recorded.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {str(r.title)} · {nice(str(r.type))}
                    </span>
                    <StatusPill status={nice(str(r.filingStatus) || "idea")} />
                  </div>
                  <div className="text-xs text-ink/70">
                    {str(asArr<Rec>([r.project])[0]?.title)}{" "}
                    {str(r.filingNumber) && `· No. ${str(r.filingNumber)}`}{" "}
                    {str(r.filedAt) && `· filed ${dayOnly(str(r.filedAt))}`}
                  </div>
                  {edit?.id === str(r.id) ? (
                    <div className="mt-2 space-y-2">
                      <Select
                        label="Stage"
                        value={edit.stage}
                        onChange={(v) => setEdit({ ...edit, stage: v })}
                        options={IP_STAGES}
                      />
                      <Field
                        label="Filing number"
                        value={edit.no}
                        onChange={(v) => setEdit({ ...edit, no: v })}
                      />
                      {needNo && (
                        <p className="text-xs text-ink/60">
                          Saving is off until you enter the filing number.
                        </p>
                      )}
                      <div className="flex gap-2">
                        <Go
                          busy={act.busy}
                          disabled={!!needNo}
                          onClick={async () => {
                            if (
                              await act.run(
                                R5.patchIntellectualProperty(edit.id),
                                "PATCH",
                                {
                                  filingStatus: edit.stage,
                                  filingNumber: edit.no.trim() || undefined,
                                },
                                "Record updated.",
                              )
                            )
                              setEdit(null);
                          }}
                        >
                          Save
                        </Go>
                        <Go quiet onClick={() => setEdit(null)}>
                          Cancel
                        </Go>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2">
                      <Go
                        quiet
                        onClick={() =>
                          setEdit({
                            id: str(r.id),
                            stage: str(r.filingStatus) || "idea",
                            no: str(r.filingNumber),
                          })
                        }
                      >
                        Update the stage
                      </Go>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <FormCard
        title="Register something you created"
        submit="Register"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              R5.postIntellectualProperty,
              "POST",
              { projectId: pid, type, title: title.trim() },
              "Registered as an idea.",
            )
          )
            setTitle("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Registering is off because: {problem}</p>}
        <ProjectPick value={pid} onChange={setPid} />
        <Select label="Kind" value={type} onChange={setType} options={IP_TYPES} />
        <Field label="What it is called" value={title} onChange={setTitle} max={200} />
      </FormCard>
    </div>
  );
}

export function GrantsPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(R5.getGrantsMine, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [pid, setPid] = useState("");
  const [funder, setFunder] = useState("");
  const [amount, setAmount] = useState("");
  const rows = rowsOf(q.data, "items", "grants");
  const amt = Number(amount);
  const problem = !pid
    ? "Choose the project."
    : funder.trim().length < 2
      ? "Name the funder."
      : !(amt > 0)
        ? "The amount must be more than zero."
        : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>You have not applied for any grant.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((g) => (
                <li
                  key={str(g.id)}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                >
                  <span>
                    <span className="font-medium">{str(g.funder)}</span> ·{" "}
                    {num(g.amount).toLocaleString()} · {str(asArr<Rec>([g.project])[0]?.title)}
                    <span className="block text-xs text-ink/60">
                      Applied {dayOnly(str(g.appliedAt))}
                      {str(g.decidedAt) && ` · decided ${dayOnly(str(g.decidedAt))}`}
                    </span>
                  </span>
                  <StatusPill status={nice(str(g.status) || "applied")} />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <FormCard
        title="Record a grant application"
        submit="Record application"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              R5.postGrants,
              "POST",
              { projectId: pid, funder: funder.trim(), amount: amt },
              "Application recorded.",
            )
          ) {
            setFunder("");
            setAmount("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Recording is off because: {problem}</p>}
        <ProjectPick value={pid} onChange={setPid} />
        <Field label="Funder" value={funder} onChange={setFunder} max={200} />
        <Field label="Amount asked for" value={amount} onChange={setAmount} type="number" />
      </FormCard>
    </div>
  );
}

export function ConferencePanel() {
  const q = useGet<unknown>(R5.getConferences);
  const act = useAction();
  const [conf, setConf] = useState("");
  const [pid, setPid] = useState("");
  const [title, setTitle] = useState("");
  const confs = rowsOf(q.data, "items", "conferences");
  const sel = confs.find((c) => str(c.id) === conf);
  const closed =
    !!sel && !!str(sel.submissionDeadline) && new Date(str(sel.submissionDeadline)) < new Date();
  const problem = !conf
    ? "Choose the conference."
    : !pid
      ? "Choose the project."
      : title.trim().length < 2
        ? "Give the paper a title (2+ letters)."
        : closed
          ? "The deadline for this conference has passed."
          : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Section title="Conferences coming up">
        <Loaded q={q}>
          {() =>
            confs.length === 0 ? (
              <Empty>No conference listed.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {confs.map((c) => (
                  <li key={str(c.id)} className="rounded border border-line bg-white p-2">
                    <span className="font-medium">{str(c.name)}</span> · {str(c.location)} ·{" "}
                    {dayOnly(str(c.startDate))} to {dayOnly(str(c.endDate))}
                    {str(c.submissionDeadline) && (
                      <span className="block text-xs text-ink/60">
                        Submit by {dayOnly(str(c.submissionDeadline))}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Submit a paper"
        submit="Submit"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              R5.postConferenceSubmissions,
              "POST",
              { conferenceId: conf, projectId: pid, title: title.trim() },
              "Paper submitted. You will see its status here once the coordinator updates it.",
            )
          )
            setTitle("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Submitting is off because: {problem}</p>}
        <Choose1
          label="Conference"
          value={conf}
          onChange={setConf}
          options={confs.map((c) => ({ id: str(c.id), label: str(c.name) }))}
          none="Choose a conference…"
          wide
        />
        <ProjectPick value={pid} onChange={setPid} />
        <Field label="Title of the paper" value={title} onChange={setTitle} max={300} />
      </FormCard>
    </div>
  );
}
