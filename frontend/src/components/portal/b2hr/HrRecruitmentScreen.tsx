// B2 HRM-001 / HRM-002 — vacancies and the candidate pipeline with interviews and scoring.
// Routes called: GET/POST /registry-b2-hr/vacancies, POST /vacancies/:id/move, GET /vacancies/:id/pipeline, POST /vacancies/:id/candidates,
//   POST /candidates/:id/move, POST /candidates/:id/notes, POST /candidates/:id/interviews, POST /interviews/:id/scores, GET /department-options
import { useState } from "react";
import { Loaded, Notice, Tabs, useAction, useGet, day, when } from "../ui51";
import { Card, Field, Figure, FigureRow, TwoStep } from "../ui56";
import { Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { StaffPicker, tone, type Person } from "./hrShared";

const BASE = "/registry-b2-hr";
type V = {
  id: string;
  title: string;
  department: string | null;
  employmentType: string;
  headcount: number;
  status: string;
  openedAt: string | null;
  closesAt: string | null;
  description: string;
  daysOpen: number;
  pastClosing: boolean;
  hired: number;
  pipeline: {
    applied: number;
    shortlisted: number;
    interview: number;
    offer: number;
    total: number;
  };
};
type Interview = {
  id: string;
  scheduledAt: string;
  location: string | null;
  status: string;
  panel: string[];
  panelIds: string[];
  scores: { userId: string; score: number }[] | null;
};
type C = {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  source: string | null;
  stage: string;
  rejectReason: string | null;
  next: string[];
  average: number | null;
  interviews: Interview[];
  history: {
    id: string;
    kind: string;
    from: string | null;
    to: string | null;
    note: string | null;
    by: string;
    at: string;
  }[];
};
type Pipe = {
  vacancy: { id: string; title: string; headcount: number; status: string; hired: number };
  candidates: C[];
};
const TYPES = [
  { id: "permanent", label: "Permanent" },
  { id: "fixed_term", label: "Fixed term" },
  { id: "casual", label: "Casual" },
  { id: "consultant", label: "Consultant" },
];
const STAGE_WORDS: Record<string, string> = {
  shortlisted: "Shortlist",
  interview: "Interview",
  offer: "Make an offer",
  hired: "Mark as hired",
  rejected: "Reject",
  withdrawn: "Withdrawn",
};

export default function HrRecruitmentScreen() {
  const [tab, setTab] = useState("open");
  const [picked, setPicked] = useState("");
  const q = useGet<V[]>(`${BASE}/vacancies${tab === "all" ? "" : `?status=${tab}`}`, [tab]);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Recruitment"
        intro="Open a vacancy, collect candidates, interview them and hire. A candidate cannot get an offer without interview scores."
      />
      <Tabs
        tabs={[
          { id: "open", label: "Open" },
          { id: "draft", label: "Drafts" },
          { id: "closed", label: "Closed" },
          { id: "all", label: "All" },
          { id: "new", label: "New vacancy" },
        ]}
        value={tab}
        onChange={(t) => {
          setTab(t);
          setPicked("");
        }}
        label="Vacancies"
      />
      {tab === "new" ? (
        <NewVacancy onDone={() => setTab("draft")} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
          <Loaded q={q} empty={<Empty>No vacancies here.</Empty>}>
            {(rows) =>
              rows.length === 0 ? (
                <Empty>No vacancies here.</Empty>
              ) : (
                <ul className="space-y-2">
                  {rows.map((v) => (
                    <li key={v.id}>
                      <button
                        type="button"
                        aria-pressed={picked === v.id}
                        onClick={() => setPicked(v.id)}
                        className={`min-h-[44px] w-full border p-3 text-left text-sm ${picked === v.id ? "border-navy bg-navy/5" : "border-line bg-white"}`}
                      >
                        <span className="block font-medium">{v.title}</span>
                        <span className="block text-xs text-ink/65">
                          {v.department ?? "No department"} · {v.employmentType.replace("_", " ")} ·{" "}
                          {v.hired}/{v.headcount} hired · {v.pipeline.total} candidates
                        </span>
                        <ToneBadge
                          text={v.pastClosing ? "Past closing date" : v.status}
                          tone={v.pastClosing ? "warn" : tone(v.status)}
                        />
                      </button>
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
          <div>
            {picked ? (
              <Detail
                key={picked}
                id={picked}
                vacancy={q.data?.find((v) => v.id === picked)}
                onChanged={q.reload}
              />
            ) : (
              <Hint>Choose a vacancy to see its candidates.</Hint>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function NewVacancy({ onDone }: { onDone: () => void }) {
  const depts = useGet<{ id: string; name: string }[]>(`${BASE}/department-options`);
  const [f, setF] = useState({
    title: "",
    departmentId: "",
    employmentType: "permanent",
    headcount: "1",
    description: "",
    closesAt: "",
    requirements: "",
  });
  const act = useAction(onDone);
  return (
    <Card title="New vacancy">
      <div className="space-y-2">
        <Field
          label="Job title"
          value={f.title}
          onChange={(v) => setF({ ...f, title: v })}
          max={150}
        />
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm font-medium">
            Department
            <select
              className="input mt-1 w-full"
              value={f.departmentId}
              onChange={(e) => setF({ ...f, departmentId: e.target.value })}
            >
              <option value="">None</option>
              {depts.data?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium">
            Employment
            <select
              className="input mt-1 w-full"
              value={f.employmentType}
              onChange={(e) => setF({ ...f, employmentType: e.target.value })}
            >
              {TYPES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <Field
            label="Posts"
            type="number"
            value={f.headcount}
            onChange={(v) => setF({ ...f, headcount: v })}
          />
        </div>
        <Field
          label="About the role"
          value={f.description}
          onChange={(v) => setF({ ...f, description: v })}
          area
          rows={5}
          max={4000}
        />
        <Field
          label="Requirements (one per line)"
          value={f.requirements}
          onChange={(v) => setF({ ...f, requirements: v })}
          area
          rows={3}
          max={2000}
        />
        <Field
          label="Closing date"
          type="date"
          value={f.closesAt}
          onChange={(v) => setF({ ...f, closesAt: v })}
        />
        <button
          type="button"
          disabled={act.busy}
          className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
          onClick={() =>
            void act.run(
              `${BASE}/vacancies`,
              "POST",
              {
                title: f.title,
                departmentId: f.departmentId || null,
                employmentType: f.employmentType,
                headcount: Number(f.headcount),
                description: f.description,
                requirements: f.requirements
                  .split("\n")
                  .map((s) => s.trim())
                  .filter(Boolean),
                closesAt: f.closesAt ? new Date(`${f.closesAt}T23:59:00`).toISOString() : null,
              },
              "Vacancy saved as a draft.",
            )
          }
        >
          Save as draft
        </button>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </Card>
  );
}

function Detail({ id, vacancy, onChanged }: { id: string; vacancy?: V; onChanged: () => void }) {
  const q = useGet<Pipe>(`${BASE}/vacancies/${id}/pipeline`, [id]);
  const act = useAction(() => {
    q.reload();
    onChanged();
  });
  const [f, setF] = useState({ fullName: "", email: "", phone: "", source: "" });
  const add = useAction(() => {
    setF({ fullName: "", email: "", phone: "", source: "" });
    q.reload();
    onChanged();
  });
  const move = (to: string, ok: string) =>
    void act.run(`${BASE}/vacancies/${id}/move`, "POST", { to }, ok);
  return (
    <div className="space-y-3">
      {vacancy && (
        <Card
          title={vacancy.title}
          action={<ToneBadge text={vacancy.status} tone={tone(vacancy.status)} />}
        >
          <p className="whitespace-pre-wrap text-sm">{vacancy.description}</p>
          <FigureRow>
            <Figure label="Applied" value={vacancy.pipeline.applied} />
            <Figure label="Shortlisted" value={vacancy.pipeline.shortlisted} />
            <Figure label="Interview" value={vacancy.pipeline.interview} />
            <Figure label="Offer" value={vacancy.pipeline.offer} />
            <Figure label="Hired" value={`${vacancy.hired}/${vacancy.headcount}`} tone="ok" />
          </FigureRow>
          <div className="mt-2 flex flex-wrap items-center gap-4">
            {vacancy.status === "draft" && (
              <button
                type="button"
                className="min-h-[44px] bg-navy px-4 text-white"
                onClick={() => move("open", "Vacancy opened.")}
              >
                Open for applications
              </button>
            )}
            {vacancy.status === "open" && (
              <TwoStep
                label="Close applications"
                sure="Yes, close"
                onYes={() => move("closed", "Closed.")}
              />
            )}
            {vacancy.status === "open" && vacancy.hired >= vacancy.headcount && (
              <button
                type="button"
                className="min-h-[44px] border border-navy px-3 text-navy"
                onClick={() => move("filled", "Marked as filled.")}
              >
                Mark as filled
              </button>
            )}
            {["draft", "open", "closed"].includes(vacancy.status) && (
              <TwoStep
                label="Cancel the vacancy"
                sure="Yes, cancel"
                danger
                onYes={() => move("cancelled", "Cancelled. Open candidates were withdrawn.")}
              />
            )}
          </div>
          <Notice msg={act.msg} err={act.err} />
        </Card>
      )}
      {vacancy?.status === "open" && (
        <Card title="Add a candidate">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Full name"
              value={f.fullName}
              onChange={(v) => setF({ ...f, fullName: v })}
            />
            <Field label="E-mail" value={f.email} onChange={(v) => setF({ ...f, email: v })} />
            <Field label="Phone" value={f.phone} onChange={(v) => setF({ ...f, phone: v })} />
            <Field
              label="Where did they hear of it?"
              value={f.source}
              onChange={(v) => setF({ ...f, source: v })}
            />
          </div>
          <button
            type="button"
            disabled={add.busy}
            className="mt-2 min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
            onClick={() =>
              void add.run(
                `${BASE}/vacancies/${id}/candidates`,
                "POST",
                {
                  fullName: f.fullName,
                  email: f.email,
                  phone: f.phone || undefined,
                  source: f.source || undefined,
                },
                "Candidate added.",
              )
            }
          >
            Add candidate
          </button>
          <Notice msg={add.msg} err={add.err} />
        </Card>
      )}
      <Loaded q={q} empty={<Empty>No candidates yet.</Empty>}>
        {(p) =>
          p.candidates.length === 0 ? (
            <Empty>No candidates yet.</Empty>
          ) : (
            <div className="space-y-3">
              {p.candidates.map((c) => (
                <Candidate
                  key={c.id}
                  c={c}
                  onDone={() => {
                    q.reload();
                    onChanged();
                  }}
                />
              ))}
            </div>
          )
        }
      </Loaded>
    </div>
  );
}

function Candidate({ c, onDone }: { c: C; onDone: () => void }) {
  const act = useAction(onDone);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [when_, setWhen] = useState("");
  const [place, setPlace] = useState("");
  const [panel, setPanel] = useState<Person[]>([]);
  const [open, setOpen] = useState(false);
  return (
    <Card title={c.fullName} action={<ToneBadge text={c.stage} tone={tone(c.stage)} />}>
      <p className="text-xs text-ink/65">
        {c.email}
        {c.phone ? ` · ${c.phone}` : ""}
        {c.source ? ` · via ${c.source}` : ""}
        {c.average !== null ? ` · interview average ${c.average}/5` : ""}
      </p>
      {c.rejectReason && <p className="text-sm text-red-700">Rejected: {c.rejectReason}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-3">
        {c.next
          .filter((s) => !["rejected", "withdrawn"].includes(s))
          .map((s) => (
            <button
              key={s}
              type="button"
              disabled={act.busy}
              className="min-h-[44px] border border-navy px-3 text-navy disabled:opacity-50"
              onClick={() =>
                void act.run(`${BASE}/candidates/${c.id}/move`, "POST", { to: s }, `Moved to ${s}.`)
              }
            >
              {STAGE_WORDS[s] ?? s}
            </button>
          ))}
        {c.next.includes("rejected") && (
          <>
            <Field label="Reason for rejecting" value={reason} onChange={setReason} max={400} />
            <button
              type="button"
              disabled={act.busy || reason.trim().length < 5}
              className="min-h-[44px] border border-red-700 px-3 text-red-700 disabled:opacity-50"
              onClick={() =>
                void act.run(
                  `${BASE}/candidates/${c.id}/move`,
                  "POST",
                  { to: "rejected", reason },
                  "Candidate rejected.",
                )
              }
            >
              Reject
            </button>
          </>
        )}
      </div>
      {["shortlisted", "interview"].includes(c.stage) && (
        <div className="mt-3 space-y-2 border-t border-line pt-2">
          <button type="button" className="text-sm underline" onClick={() => setOpen(!open)}>
            {open ? "Hide the interview form" : "Schedule an interview"}
          </button>
          {open && (
            <div className="space-y-2">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  label="Date and time"
                  type="datetime-local"
                  value={when_}
                  onChange={setWhen}
                />
                <Field label="Where" value={place} onChange={setPlace} max={120} />
              </div>
              <p className="text-sm font-medium">Panel (at least two people)</p>
              {panel.length > 0 && (
                <p className="text-sm">
                  {panel.map((p) => p.name).join(", ")}{" "}
                  <button type="button" className="underline" onClick={() => setPanel([])}>
                    Clear
                  </button>
                </p>
              )}
              <StaffPicker
                label="Add a panel member"
                base={BASE}
                onPick={(p) => !panel.some((x) => x.id === p.id) && setPanel([...panel, p])}
              />
              <button
                type="button"
                disabled={act.busy || panel.length < 2 || !when_}
                className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
                onClick={() =>
                  void act.run(
                    `${BASE}/candidates/${c.id}/interviews`,
                    "POST",
                    {
                      scheduledAt: new Date(when_).toISOString(),
                      location: place || undefined,
                      panelUserIds: panel.map((p) => p.id),
                    },
                    "Interview scheduled and the panel told.",
                  )
                }
              >
                Schedule
              </button>
            </div>
          )}
        </div>
      )}
      {c.interviews.map((i) => (
        <InterviewScores key={i.id} i={i} onDone={onDone} />
      ))}
      <div className="mt-3 space-y-1">
        <Field label="Add a note" value={note} onChange={setNote} max={1000} />
        <button
          type="button"
          disabled={act.busy || note.trim().length < 3}
          className="text-sm underline disabled:opacity-50"
          onClick={() =>
            void act
              .run(`${BASE}/candidates/${c.id}/notes`, "POST", { note }, "Note added.")
              .then(() => setNote(""))
          }
        >
          Save note
        </button>
      </div>
      <Notice msg={act.msg} err={act.err} />
      <ul className="mt-2 text-xs text-ink/60">
        {c.history.map((h) => (
          <li key={h.id}>
            {when(h.at)} · {h.by} · {h.kind === "stage" ? `${h.from ?? "new"} to ${h.to}` : "note"}
            {h.note ? `: ${h.note}` : ""}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function InterviewScores({ i, onDone }: { i: Interview; onDone: () => void }) {
  const [score, setScore] = useState("3");
  const [comment, setComment] = useState("");
  const [who, setWho] = useState(i.panelIds[0] ?? "");
  const act = useAction(onDone);
  return (
    <div className="mt-3 border-t border-line pt-2 text-sm">
      <p className="font-medium">
        Interview {day(i.scheduledAt)}
        {i.location ? `, ${i.location}` : ""} <ToneBadge text={i.status} tone={tone(i.status)} />
      </p>
      <p className="text-xs text-ink/65">Panel: {i.panel.join(", ")}</p>
      {i.scores && (
        <p className="text-xs">
          Scores in: {i.scores.length} of {i.panel.length}
        </p>
      )}
      {i.status === "scheduled" && (
        <div className="mt-1 flex flex-wrap items-end gap-2">
          <label className="text-xs">
            Panel member
            <select className="input block" value={who} onChange={(e) => setWho(e.target.value)}>
              {i.panelIds.map((id, n) => (
                <option key={id} value={id}>
                  {i.panel[n]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs">
            Score 1 to 5
            <select
              className="input block"
              value={score}
              onChange={(e) => setScore(e.target.value)}
            >
              {[1, 2, 3, 4, 5].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <div className="min-w-[10rem] flex-1">
            <Field label="Comment" value={comment} onChange={setComment} max={400} />
          </div>
          <button
            type="button"
            disabled={act.busy}
            className="min-h-[44px] border border-navy px-3 text-navy"
            onClick={() =>
              void act.run(
                `${BASE}/interviews/${i.id}/scores`,
                "POST",
                { scores: [{ userId: who, score: Number(score), comment: comment || undefined }] },
                "Score recorded.",
              )
            }
          >
            Record score
          </button>
        </div>
      )}
      <Notice msg={act.msg} err={act.err} />
    </div>
  );
}
