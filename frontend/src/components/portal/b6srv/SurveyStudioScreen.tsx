// B6 CAR-005 graduate-outcome surveys, CAR-010 career-programme evaluations, ALU-004 graduate surveys (staff side).
// Routes called: GET /registry-b6-srv/surveys/options, /surveys, /surveys/:id/reach, /surveys/:id/results, /surveys/:id/results.csv;
// POST /surveys, /surveys/:id/publish|remind|close; PUT /surveys/:id; DELETE /surveys/:id
import { useState } from "react";
import { Loaded, Tabs, TabPanel, useGet, day, words } from "../ui51";
import { Card, Field, Figure, FigureRow, TwoStep, Check } from "../ui56";
import { Banner, DataTable, Empty, Hint, PageHeader, ToneBadge, type Column } from "../ui57";
import { ActionButton, SelectField, tone } from "../b3shared";
import { downloadFrom } from "../../../lib/api";
import {
  Facts,
  Horizontal,
  Item,
  Stat,
  Ticks,
  dateOnly,
  inputDate,
  useDo,
} from "../b6shared/b6kit";
import { QuestionBuilder, type Q } from "./QuestionBuilder";

const BASE = "/registry-b6-srv";
type Kind = { id: string; label: string; audience: string; why: string };
type Opts = {
  kinds: Kind[];
  minCell: number;
  programmes: { id: string; name: string }[];
  canManage: boolean;
  templates: Record<string, Q[]>;
};
type Survey = {
  id: string;
  code: string;
  kind: string;
  title: string;
  intro: string;
  audience: string;
  anonymous: boolean;
  status: string;
  closesAt: string | null;
  invited: number;
  responded: number;
  rate: number;
  questions: Q[];
  cohortYears: number[];
  programmeIds: string[];
};
type QS = {
  id: string;
  prompt: string;
  type: string;
  answered: number;
  options?: { id: string; label: string; n: number; pct: number }[];
  mean?: number;
  median?: number;
  distribution?: { value: number; n: number }[];
  yes?: number;
  no?: number;
  texts?: string[];
  hidden?: boolean;
};
type Oc = {
  n: number;
  hidden: boolean;
  employmentRate?: number;
  employmentOrStudyRate?: number;
  unemploymentRate?: number;
  relatedToField?: number | null;
  medianMonthsToFirstJob?: number | null;
};
type Results = {
  survey: { title: string; code: string; kind: string; status: string; anonymous: boolean };
  invited: number;
  responded: number;
  rate: number;
  hidden: boolean;
  minCell: number;
  questions: QS[];
  outcomes: null | {
    overall: Oc;
    byProgramme: (Oc & { key: string; label: string; respondents: number })[];
    byYear: (Oc & { key: string; respondents: number })[];
  };
};

export default function SurveyStudioScreen({ kind }: { kind?: string }) {
  const opts = useGet<Opts>(`${BASE}/surveys/options`);
  const [tab, setTab] = useState("list");
  const [sel, setSel] = useState<string | null>(null);
  const kinds = kind
    ? ["graduate_outcome", "graduate_survey", "career_programme_evaluation"].filter(
        (k) => k === kind,
      )
    : undefined;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Surveys"
        intro="Ask graduates and students short, fixed questions and read the answers as counts and rates. Groups of fewer than five are hidden, and an anonymous survey never stores who answered."
      />
      <Loaded q={opts}>
        {(o) => (
          <>
            <Tabs
              label="Surveys"
              value={tab}
              onChange={(t) => {
                setTab(t);
                if (t !== "results") setSel(null);
              }}
              tabs={[
                { id: "list", label: "All surveys" },
                ...(o.canManage ? [{ id: "new", label: "New survey" }] : []),
                { id: "results", label: "Results" },
              ]}
            />
            <TabPanel id={tab}>
              {tab === "list" && (
                <List
                  o={o}
                  kinds={kinds}
                  onResults={(id) => {
                    setSel(id);
                    setTab("results");
                  }}
                />
              )}
              {tab === "new" && <Builder o={o} kinds={kinds} onDone={() => setTab("list")} />}
              {tab === "results" && <ResultsView o={o} id={sel} onPick={setSel} />}
            </TabPanel>
          </>
        )}
      </Loaded>
    </div>
  );
}

function List({
  o,
  kinds,
  onResults,
}: {
  o: Opts;
  kinds?: string[];
  onResults: (id: string) => void;
}) {
  const q = useGet<{ items: Survey[] }>(`${BASE}/surveys`);
  const act = useDo(q.reload);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      {act.view}
      <Loaded q={q}>
        {(d) => {
          const rows = d.items.filter((s) => !kinds || kinds.includes(s.kind));
          const cols: Column<Survey>[] = [
            {
              key: "t",
              head: "Survey",
              cell: (s) => (
                <button
                  type="button"
                  className="min-h-[44px] text-left underline"
                  onClick={() => setOpen(open === s.id ? null : s.id)}
                >
                  {s.title}
                  <br />
                  <span className="text-xs no-underline">
                    {s.code} · {o.kinds.find((k) => k.id === s.kind)?.label}
                  </span>
                </button>
              ),
              sort: (s) => s.title,
            },
            { key: "a", head: "For", cell: (s) => words(s.audience) },
            {
              key: "s",
              head: "Status",
              cell: (s) => (
                <ToneBadge
                  text={words(s.status)}
                  tone={s.status === "open" ? "ok" : s.status === "draft" ? "warn" : "neutral"}
                />
              ),
              sort: (s) => s.status,
            },
            {
              key: "r",
              head: "Answered",
              cell: (s) => (s.invited ? `${s.responded} of ${s.invited} (${s.rate}%)` : "—"),
              sort: (s) => s.rate,
            },
            {
              key: "c",
              head: "Closes",
              cell: (s) => day(s.closesAt),
              sort: (s) => s.closesAt ?? "",
            },
          ];
          const cur = rows.find((s) => s.id === open);
          return (
            <>
              <FigureRow>
                <Figure label="Open now" value={rows.filter((s) => s.status === "open").length} />
                <Figure label="Drafts" value={rows.filter((s) => s.status === "draft").length} />
                <Figure label="Closed" value={rows.filter((s) => s.status === "closed").length} />
                <Figure
                  label="Best response rate"
                  value={`${Math.max(0, ...rows.map((s) => s.rate))}%`}
                />
              </FigureRow>
              <DataTable
                caption="Surveys"
                columns={cols}
                rows={rows}
                rowKey={(s) => s.id}
                empty="No surveys yet. Start one from New survey."
              />
              {cur && (
                <SurveyActions
                  s={cur}
                  canManage={o.canManage}
                  act={act}
                  onResults={() => onResults(cur.id)}
                />
              )}
            </>
          );
        }}
      </Loaded>
    </div>
  );
}
function SurveyActions({
  s,
  canManage,
  act,
  onResults,
}: {
  s: Survey;
  canManage: boolean;
  act: ReturnType<typeof useDo>;
  onResults: () => void;
}) {
  const reach = useGet<{ invitees: number; willBeNotified: number; noNotification: number }>(
    s.status === "draft" ? `${BASE}/surveys/${s.id}/reach` : null,
  );
  return (
    <Item
      title={s.title}
      sub={`${s.questions.length} questions · ${s.anonymous ? "anonymous" : "linked to the respondent's record"}`}
      badges={<ToneBadge text={words(s.status)} tone={tone(s.status)} />}
      actions={
        <>
          {s.status !== "draft" && (
            <ActionButton kind="plain" onClick={onResults}>
              See results
            </ActionButton>
          )}
          {canManage && s.status === "draft" && (
            <ActionButton
              disabled={!reach.data?.invitees}
              why="Nobody matches this audience yet."
              busy={act.busy}
              onClick={() =>
                void act.run(
                  `${BASE}/surveys/${s.id}/publish`,
                  "POST",
                  {},
                  "Published and invitations sent.",
                )
              }
            >
              Publish and invite
            </ActionButton>
          )}
          {canManage && s.status === "open" && (
            <ActionButton
              kind="plain"
              busy={act.busy}
              onClick={() =>
                void act.run(`${BASE}/surveys/${s.id}/remind`, "POST", {}, "Reminders sent.")
              }
            >
              Remind people who have not answered
            </ActionButton>
          )}
          {canManage && s.status === "open" && (
            <TwoStep
              label="Close now"
              sure="Yes, close the survey"
              onYes={() =>
                void act.run(`${BASE}/surveys/${s.id}/close`, "POST", {}, "Survey closed.")
              }
            />
          )}
          {canManage && s.status === "draft" && (
            <TwoStep
              danger
              label="Delete draft"
              sure="Yes, delete"
              onYes={() =>
                void act.run(`${BASE}/surveys/${s.id}`, "DELETE", undefined, "Draft deleted.")
              }
            />
          )}
        </>
      }
    >
      <p className="text-ink/80">{s.intro}</p>
      {s.status === "draft" && reach.data && (
        <Banner tone={reach.data.invitees ? "neutral" : "warn"}>
          {reach.data.invitees} people will be invited; {reach.data.willBeNotified} will also get a
          notification and {reach.data.noNotification} have chosen not to be notified about surveys
          (they can still see the invitation in their portal).
        </Banner>
      )}
      <ol className="list-decimal pl-5 text-sm">
        {s.questions.map((q) => (
          <li key={q.id}>
            {q.prompt}
            {q.required ? "" : " (optional)"}
          </li>
        ))}
      </ol>
    </Item>
  );
}

function Builder({ o, kinds, onDone }: { o: Opts; kinds?: string[]; onDone: () => void }) {
  const avail = o.kinds.filter((k) => !kinds || kinds.includes(k.id));
  const [kind, setKind] = useState(avail[0]?.id ?? "graduate_outcome");
  const [title, setTitle] = useState("");
  const [intro, setIntro] = useState("");
  const [anon, setAnon] = useState(false);
  const [closes, setCloses] = useState(inputDate(30));
  const [years, setYears] = useState("");
  const [progs, setProgs] = useState<string[]>([]);
  const [qs, setQs] = useState<Q[]>(o.templates[avail[0]?.id ?? "graduate_outcome"] ?? []);
  const act = useDo(onDone);
  const k = o.kinds.find((x) => x.id === kind);
  const yearList = years
    .split(/[ ,]+/)
    .map((y) => Number(y))
    .filter((y) => y > 1980);
  const why =
    title.trim().length < 8
      ? "Give the survey a title of at least 8 characters."
      : intro.trim().length < 40
        ? "Explain why you are asking, in at least 40 characters."
        : !closes
          ? "Choose a closing date."
          : qs.length === 0
            ? "Add a question."
            : "";
  return (
    <div className="space-y-4">
      {act.view}
      <Card title="1. What is it for?">
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label="Kind of survey"
            value={kind}
            options={avail.map((x) => ({ id: x.id, label: x.label }))}
            onChange={(v) => {
              setKind(v);
              setQs(o.templates[v] ?? []);
            }}
            hint={k?.why}
          />
          <Field label="Closing date" type="date" value={closes} onChange={setCloses} />
        </div>
        <Field label="Title" value={title} onChange={setTitle} max={200} />
        <Field
          label="Why you are asking"
          area
          value={intro}
          onChange={setIntro}
          max={3000}
          hint="Shown to everyone invited. Say what you will do with the answers."
        />
        <Check
          label="Anonymous"
          checked={anon}
          onChange={setAnon}
          hint="Answers are stored without the person's identity. You cannot break results down by programme or year."
        />
      </Card>
      <Card title="2. Who is invited?">
        <Hint>Leave both empty to invite everyone in the audience ({k?.audience}).</Hint>
        <Field
          label="Graduation years"
          value={years}
          onChange={setYears}
          hint="For example 2023, 2024"
        />
        <Ticks
          label="Programmes"
          options={o.programmes.map((p) => ({ id: p.id, label: p.name }))}
          value={progs}
          onChange={setProgs}
        />
      </Card>
      <Card title="3. Questions">
        <QuestionBuilder
          value={qs}
          onChange={setQs}
          fixedFirst={kind === "graduate_outcome" ? "employment_status" : undefined}
        />
      </Card>
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/surveys`,
            "POST",
            {
              kind,
              title,
              intro,
              anonymous: anon,
              cohortYears: yearList,
              programmeIds: progs,
              questions: qs,
              closesAt: dateOnly(closes),
            },
            "Saved as a draft.",
          )
        }
      >
        Save as draft
      </ActionButton>
    </div>
  );
}

function ResultsView({
  o,
  id,
  onPick,
}: {
  o: Opts;
  id: string | null;
  onPick: (id: string) => void;
}) {
  const list = useGet<{ items: Survey[] }>(`${BASE}/surveys`);
  const r = useGet<Results>(id ? `${BASE}/surveys/${id}/results` : null);
  return (
    <div className="space-y-4">
      <Loaded q={list}>
        {(d) => (
          <SelectField
            label="Survey"
            value={id ?? ""}
            blank="Choose a survey"
            options={d.items
              .filter((s) => s.status !== "draft")
              .map((s) => ({ id: s.id, label: `${s.code} — ${s.title}` }))}
            onChange={onPick}
          />
        )}
      </Loaded>
      {id && <Loaded q={r}>{(d) => <ResultBody r={d} id={id} minCell={o.minCell} />}</Loaded>}
      {!id && <Empty>Choose a survey to see its results.</Empty>}
    </div>
  );
}
const pct = (v?: number | null) => (v === null || v === undefined ? "—" : `${v}%`);
function ResultBody({ r, id, minCell }: { r: Results; id: string; minCell: number }) {
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Invited" value={r.invited} />
        <Figure label="Answered" value={r.responded} />
        <Figure
          label="Response rate"
          value={`${r.rate}%`}
          tone={r.rate >= 40 ? "ok" : "warn"}
          hint="Tracer studies aim for 40% or more."
        />
        <Figure label="Status" value={words(r.survey.status)} />
      </FigureRow>
      {r.hidden && (
        <Banner tone="warn" title="Results are hidden">
          Fewer than {minCell} people have answered, so the answers could point to one person. They
          appear once {minCell} have answered.
        </Banner>
      )}
      {r.outcomes && !r.outcomes.overall.hidden && (
        <Card title="Graduate outcomes">
          <FigureRow>
            <Figure label="In work" value={pct(r.outcomes.overall.employmentRate)} />
            <Figure
              label="In work or study"
              value={pct(r.outcomes.overall.employmentOrStudyRate)}
            />
            <Figure
              label="Unemployment"
              value={pct(r.outcomes.overall.unemploymentRate)}
              hint="Of those working or looking"
            />
            <Figure
              label="Work related to field"
              value={pct(r.outcomes.overall.relatedToField)}
              hint={
                r.outcomes.overall.medianMonthsToFirstJob != null
                  ? `Median ${r.outcomes.overall.medianMonthsToFirstJob} months to first job`
                  : undefined
              }
            />
          </FigureRow>
          {!r.survey.anonymous && (
            <div className="mt-3 space-y-1">
              <h4 className="text-sm font-medium">In work or study, by programme</h4>
              {r.outcomes.byProgramme.map((g) =>
                g.hidden ? (
                  <p key={g.key} className="text-xs text-ink/60">
                    {g.label}: hidden (fewer than {minCell} answers)
                  </p>
                ) : (
                  <Horizontal
                    key={g.key}
                    label={`${g.label} (${g.n})`}
                    pct={g.employmentOrStudyRate ?? 0}
                  />
                ),
              )}
            </div>
          )}
        </Card>
      )}
      {r.questions.map((q) => (
        <Card key={q.id} title={q.prompt}>
          <p className="text-xs text-ink/60">{q.answered} answered</p>
          {q.hidden && !q.texts && (
            <p className="text-sm text-ink/60">Hidden until enough people have answered.</p>
          )}
          {q.options?.map((o) => (
            <Horizontal key={o.id} label={`${o.label} (${o.n})`} pct={o.pct} />
          ))}
          {q.mean !== undefined && (
            <Facts>
              <Stat label="Average" value={q.mean} />
              <Stat label="Middle value" value={q.median} />
            </Facts>
          )}
          {q.distribution && (
            <div className="mt-2 space-y-1">
              {q.distribution.map((d) => (
                <Horizontal
                  key={d.value}
                  label={`Rated ${d.value} (${d.n})`}
                  pct={q.answered ? Math.round((d.n / q.answered) * 100) : 0}
                />
              ))}
            </div>
          )}
          {q.yes !== undefined && (
            <Horizontal
              label={`Yes (${q.yes})`}
              pct={q.answered ? Math.round((q.yes / q.answered) * 100) : 0}
            />
          )}
          {q.texts && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
              {q.texts.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          )}
        </Card>
      ))}
      <ActionButton
        kind="plain"
        disabled={r.hidden}
        why="Available once enough people have answered."
        onClick={() =>
          void downloadFrom(`${BASE}/surveys/${id}/results.csv`, `${r.survey.code}-results.csv`)
        }
      >
        Download counts as CSV
      </ActionButton>
    </div>
  );
}
