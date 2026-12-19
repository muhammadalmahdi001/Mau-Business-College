// A56 — the trainer's assessment integrity desk: say what resources and AI tools learners may use in each assessment, choose measures that keep the work authentic,
// see which learners have declared, and watch for exam questions that have been seen too often.
// Real routes (under /registry-int45): GET|PUT /assessments/:id/permitted-resources, GET|PUT /assessments/:id/ai-declaration, GET /ai-declaration/options,
// GET|PUT /assessments/:id/authenticity-measures, GET /assessments/:id/declarations, GET /exposure/overexposed, GET|PUT /questions/:id/exposure(-policy), POST /questions/:id/retire.
// Replaces generated forms for INT005 permitted resources, INT006 AI declarations, INT008 declarations list, INT024 authenticity measures, INT025 question exposure.
import { useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { Badge, PortalSection } from "../../components/portal/Primitives";
import { EmptyState } from "../../components/portal/StateViews";
import RelatedTools from "../../components/portal/RelatedTools";
import { useCourseOptions } from "../../components/portal/TrainerPickers";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  Card,
  Check,
  Chip,
  Field,
  Figure,
  FigureRow,
  plural,
  stamp,
  useFilter,
  SearchBox,
} from "../../components/portal/ui56";
import { Pick, type Rec } from "../../components/portal/ui52";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

const B = "/registry-int45";
type Resources = {
  openBook: boolean;
  resources: string[];
  collaboration: string;
  notes?: string | null;
  summary?: string;
  warning?: string | null;
} | null;
type Ai = {
  level: string;
  allowedUses: string[];
  disclosureRequired: boolean;
  notes?: string | null;
  warning?: string | null;
} | null;
type Options = { levels: string[]; uses: string[] };
type Measures = { measures: string[]; recommended?: string[]; options?: string[] } & Rec;
type Declared = {
  id: string;
  userId: string;
  kind: string;
  statement: string;
  createdAt: string;
  payload: Record<string, unknown>;
}[];
type Exposure = {
  questionId: string;
  exposures?: number;
  count?: number;
  max?: number;
  maxExposures?: number;
  windowDays?: number;
  retired?: boolean;
  retiredAt?: string | null;
  prompt?: string;
  title?: string;
} & Rec;

const TABS = [
  { id: "rules", label: "Assessment rules" },
  { id: "declared", label: "Learner declarations" },
  { id: "exposure", label: "Question exposure" },
];
const RESOURCE_CHOICES = [
  "textbook",
  "class notes",
  "calculator",
  "internet",
  "code library",
  "past papers",
  "reference sheet",
  "dictionary",
];
const COLLAB: { id: string; label: string }[] = [
  { id: "none", label: "Work alone" },
  { id: "discuss", label: "May discuss ideas" },
  { id: "pair", label: "May work in pairs" },
  { id: "group", label: "Group work allowed" },
];
const LEVELS: Record<string, string> = {
  none: "No AI",
  planning: "Planning only",
  editing: "Planning and editing",
  full: "Any listed use",
};
const USES: Record<string, string> = {
  brainstorm: "Brainstorming",
  outline: "Outlining",
  explain_concepts: "Explaining concepts",
  grammar_check: "Grammar check",
  code_help: "Code help",
  draft_text: "Drafting text",
};
const MEASURE_WORDS: Record<string, { label: string; hint: string }> = {
  oral_followup: {
    label: "Short oral follow-up",
    hint: "Ask the learner to explain their work aloud.",
  },
  question_variants: {
    label: "Question variants",
    hint: "Different learners get different versions.",
  },
  version_history: {
    label: "Version history",
    hint: "Ask for the drafts as well as the final work.",
  },
  timed_window: { label: "Timed window", hint: "Open only for a limited time." },
  in_person_invigilation: { label: "In-person invigilation", hint: "Supervised in a room." },
  personalised_data: {
    label: "Personalised data",
    hint: "Each learner works with their own numbers or case.",
  },
  reflection_note: { label: "Reflection note", hint: "A short note on how the work was done." },
  draft_checkpoints: { label: "Draft checkpoints", hint: "Hand in progress at set points." },
};
const LEVEL_USES: Record<string, string[]> = {
  none: [],
  planning: ["brainstorm", "outline", "explain_concepts"],
  editing: ["brainstorm", "outline", "explain_concepts", "grammar_check"],
  full: Object.keys(USES),
};

/* ---------- resources ---------- */
function ResourcesCard({ id }: { id: string }) {
  const q = useGet<Resources>(`${B}/assessments/${id}/permitted-resources`, [id]);
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<string[]>([]);
  const [extra, setExtra] = useState("");
  const [collab, setCollab] = useState("none");
  const [notes, setNotes] = useState("");
  const act = useAction(q.reload);
  useEffect(() => {
    if (q.data) {
      setOpen(q.data.openBook);
      setList(q.data.resources);
      setCollab(q.data.collaboration);
      setNotes(q.data.notes ?? "");
    }
  }, [q.data]);
  const all = Array.from(new Set([...RESOURCE_CHOICES, ...list]));
  return (
    <Card
      title="Resources learners may use"
      action={q.data ? <Badge tone="ok">Set</Badge> : <Badge tone="warn">Not set</Badge>}
    >
      <Loaded q={q}>
        {(cur) => (
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              await act.run(
                `${B}/assessments/${id}/permitted-resources`,
                "PUT",
                {
                  openBook: open,
                  resources: open ? list : [],
                  collaboration: collab,
                  notes: notes.trim() || null,
                },
                "Saved. Learners see this before they declare.",
              );
            }}
          >
            {cur?.summary && (
              <p className="border-l-2 border-navy/40 bg-cream/60 px-3 py-1 text-sm">
                {cur.summary}
              </p>
            )}
            <Check
              label="Open book: learners may use some resources"
              checked={open}
              onChange={setOpen}
            />
            {open && (
              <div className="flex flex-wrap gap-2" role="group" aria-label="Allowed resources">
                {all.map((r) => (
                  <Chip
                    key={r}
                    on={list.includes(r)}
                    onClick={() =>
                      setList(list.includes(r) ? list.filter((x) => x !== r) : [...list, r])
                    }
                  >
                    {r}
                  </Chip>
                ))}
                <span className="flex items-center gap-1">
                  <input
                    aria-label="Another resource"
                    className="input w-40"
                    placeholder="Another…"
                    maxLength={30}
                    value={extra}
                    onChange={(e) => setExtra(e.target.value)}
                  />
                  <button
                    type="button"
                    className="text-sm text-navy underline disabled:opacity-40"
                    disabled={!extra.trim() || list.length >= 12}
                    onClick={() => {
                      setList([...list, extra.trim().toLowerCase()]);
                      setExtra("");
                    }}
                  >
                    Add
                  </button>
                </span>
              </div>
            )}
            <Pick
              label="Working with others"
              value={collab}
              onChange={(v) => setCollab(v || "none")}
              options={COLLAB}
              none="Choose…"
            />
            <Field
              label="Notes for learners (optional)"
              value={notes}
              onChange={setNotes}
              max={500}
            />
            {(act.msg || cur?.warning) && (
              <p className="border-l-2 border-gold bg-gold/5 px-3 py-1 text-xs">{cur?.warning}</p>
            )}
            <button
              className="btn-primary disabled:opacity-50"
              disabled={act.busy || (open && list.length === 0)}
            >
              Save resources
            </button>
            <Notice msg={act.msg} err={act.err} />
          </form>
        )}
      </Loaded>
    </Card>
  );
}

/* ---------- AI ---------- */
function AiCard({ id }: { id: string }) {
  const q = useGet<Ai>(`${B}/assessments/${id}/ai-declaration`, [id]);
  const opts = useGet<Options>(`${B}/ai-declaration/options`);
  const [level, setLevel] = useState("none");
  const [uses, setUses] = useState<string[]>([]);
  const [disclose, setDisclose] = useState(true);
  const [notes, setNotes] = useState("");
  const act = useAction(q.reload);
  useEffect(() => {
    if (q.data) {
      setLevel(q.data.level);
      setUses(q.data.allowedUses);
      setDisclose(q.data.disclosureRequired);
      setNotes(q.data.notes ?? "");
    }
  }, [q.data]);
  const levels = opts.data?.levels ?? Object.keys(LEVELS);
  const permitted = LEVEL_USES[level] ?? [];
  return (
    <Card
      title="Use of AI tools"
      action={q.data ? <Badge tone="ok">Set</Badge> : <Badge tone="warn">Not set</Badge>}
    >
      <Loaded q={q}>
        {(cur) => (
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              await act.run(
                `${B}/assessments/${id}/ai-declaration`,
                "PUT",
                {
                  level,
                  allowedUses: level === "none" ? [] : uses.filter((u) => permitted.includes(u)),
                  disclosureRequired: level === "none" ? false : disclose,
                  notes: notes.trim() || null,
                },
                "Saved. Learners see this before they declare.",
              );
            }}
          >
            <Pick
              label="How much AI is allowed?"
              value={level}
              onChange={(v) => {
                const l = v || "none";
                setLevel(l);
                setUses((u) => u.filter((x) => (LEVEL_USES[l] ?? []).includes(x)));
              }}
              options={levels.map((l) => ({ id: l, label: LEVELS[l] ?? l }))}
              none="Choose…"
            />
            {level !== "none" && (
              <>
                <fieldset>
                  <legend className="text-sm font-medium">Allowed uses</legend>
                  <div className="mt-1 grid gap-1 sm:grid-cols-2">
                    {(opts.data?.uses ?? Object.keys(USES)).map((u) => (
                      <Check
                        key={u}
                        label={USES[u] ?? u}
                        disabled={!permitted.includes(u)}
                        checked={uses.includes(u)}
                        onChange={(v) => setUses(v ? [...uses, u] : uses.filter((x) => x !== u))}
                        hint={permitted.includes(u) ? undefined : `Not part of “${LEVELS[level]}”`}
                      />
                    ))}
                  </div>
                </fieldset>
                <Check
                  label="Learners must describe how they used AI"
                  checked={disclose}
                  onChange={setDisclose}
                />
              </>
            )}
            <Field
              label="Notes for learners (optional)"
              value={notes}
              onChange={setNotes}
              max={500}
            />
            {cur?.warning && (
              <p className="border-l-2 border-gold bg-gold/5 px-3 py-1 text-xs">{cur.warning}</p>
            )}
            <button
              className="btn-primary disabled:opacity-50"
              disabled={act.busy || (level !== "none" && uses.length === 0)}
            >
              Save AI rules
            </button>
            <Notice msg={act.msg} err={act.err} />
          </form>
        )}
      </Loaded>
    </Card>
  );
}

/* ---------- authenticity measures ---------- */
function MeasuresCard({ id }: { id: string }) {
  const q = useGet<Measures>(`${B}/assessments/${id}/authenticity-measures`, [id]);
  const [chosen, setChosen] = useState<string[]>([]);
  const act = useAction(q.reload);
  useEffect(() => {
    if (q.data) setChosen(q.data.measures ?? []);
  }, [q.data]);
  return (
    <Card title="Keeping the work authentic">
      <Loaded q={q}>
        {(d) => (
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              await act.run(
                `${B}/assessments/${id}/authenticity-measures`,
                "PUT",
                { measures: chosen },
                "Measures saved.",
              );
            }}
          >
            {(d.recommended ?? []).length > 0 && (
              <p className="border-l-2 border-navy/40 bg-cream/60 px-3 py-1 text-sm">
                Suggested for this assessment:{" "}
                {(d.recommended ?? []).map((m) => MEASURE_WORDS[m]?.label ?? m).join(", ")}.{" "}
                <button
                  type="button"
                  className="text-navy underline"
                  onClick={() =>
                    setChosen(
                      Array.from(new Set([...chosen, ...(d.recommended ?? [])])).slice(0, 8),
                    )
                  }
                >
                  Use these
                </button>
              </p>
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              {Object.entries(MEASURE_WORDS).map(([k, w]) => (
                <Check
                  key={k}
                  label={w.label}
                  hint={w.hint}
                  checked={chosen.includes(k)}
                  onChange={(v) => setChosen(v ? [...chosen, k] : chosen.filter((x) => x !== k))}
                />
              ))}
            </div>
            <button className="btn-primary disabled:opacity-50" disabled={act.busy}>
              Save measures
            </button>
            <Notice msg={act.msg} err={act.err} />
          </form>
        )}
      </Loaded>
    </Card>
  );
}

function Rules() {
  const { courses, error } = useCourseOptions();
  const [courseId, setCourseId] = useState("");
  const [assessmentId, setAssessmentId] = useState("");
  const course = (courses ?? []).find((c) => c.id === courseId);
  return (
    <div className="space-y-4">
      <p className="max-w-2xl text-sm text-ink/70">
        Tell learners exactly what is allowed before they start. They must declare against these
        rules before they can submit.
      </p>
      {error && <Notice err={error} />}
      <div className="grid max-w-2xl gap-3 sm:grid-cols-2">
        <Pick
          label="Course"
          value={courseId}
          onChange={(v) => {
            setCourseId(v);
            setAssessmentId("");
          }}
          options={(courses ?? []).map((c) => ({ id: c.id, label: c.title }))}
          none="Choose a course…"
        />
        <Pick
          label="Assessment"
          value={assessmentId}
          onChange={setAssessmentId}
          options={(course?.assessments ?? []).map((a) => ({
            id: a.id,
            label: `${a.title}${a.isDraft ? " (draft)" : ""}`,
          }))}
          none={course ? "Choose an assessment…" : "Choose a course first"}
        />
      </div>
      {assessmentId ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <ResourcesCard key={`r${assessmentId}`} id={assessmentId} />
          <AiCard key={`a${assessmentId}`} id={assessmentId} />
          <div className="lg:col-span-2">
            <MeasuresCard key={`m${assessmentId}`} id={assessmentId} />
          </div>
        </div>
      ) : (
        <EmptyState title="Choose an assessment" />
      )}
    </div>
  );
}

/* ---------- declarations ---------- */
function DeclaredList() {
  const { courses } = useCourseOptions();
  const [courseId, setCourseId] = useState("");
  const [assessmentId, setAssessmentId] = useState("");
  const course = (courses ?? []).find((c) => c.id === courseId);
  const q = useGet<Declared>(
    assessmentId ? `${B}/assessments/${assessmentId}/declarations` : null,
    [assessmentId],
  );
  const [kind, setKind] = useState("");
  return (
    <div className="space-y-4">
      <div className="grid max-w-2xl gap-3 sm:grid-cols-2">
        <Pick
          label="Course"
          value={courseId}
          onChange={(v) => {
            setCourseId(v);
            setAssessmentId("");
          }}
          options={(courses ?? []).map((c) => ({ id: c.id, label: c.title }))}
          none="Choose a course…"
        />
        <Pick
          label="Assessment"
          value={assessmentId}
          onChange={setAssessmentId}
          options={(course?.assessments ?? []).map((a) => ({ id: a.id, label: a.title }))}
          none="Choose an assessment…"
        />
      </div>
      {assessmentId && (
        <Loaded q={q}>
          {(rows) => {
            const kinds = Array.from(new Set(rows.map((r) => r.kind)));
            const shown = rows.filter((r) => !kind || r.kind === kind);
            const flagged = rows.filter(
              (r) =>
                (r.kind === "originality" && r.payload.original === false) ||
                (r.kind === "ai" && r.payload.used === true),
            );
            return (
              <div className="space-y-3">
                <FigureRow>
                  <Figure label="Declarations" value={rows.length} />
                  <Figure
                    label="Learners who declared"
                    value={new Set(rows.map((r) => r.userId)).size}
                  />
                  <Figure
                    label="Need a look"
                    value={flagged.length}
                    hint="Not entirely own work, or AI used"
                    tone={flagged.length ? "warn" : "ok"}
                  />
                </FigureRow>
                <div className="flex flex-wrap gap-2">
                  <Chip on={!kind} onClick={() => setKind("")} count={rows.length}>
                    All
                  </Chip>
                  {kinds.map((k) => (
                    <Chip
                      key={k}
                      on={kind === k}
                      onClick={() => setKind(k)}
                      count={rows.filter((r) => r.kind === k).length}
                    >
                      {k}
                    </Chip>
                  ))}
                </div>
                {shown.length === 0 ? (
                  <EmptyState
                    title="No declarations yet"
                    hint="Learners declare when they prepare to submit."
                  />
                ) : (
                  <ul className="space-y-2">
                    {shown.map((d) => (
                      <li key={d.id} className="border border-line bg-white p-3 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium">{d.kind}</span>
                          <span className="text-xs text-ink/60">{stamp(d.createdAt)}</span>
                        </div>
                        <p className="mt-1 text-ink/80">{d.statement}</p>
                        {d.kind === "ai" && d.payload.used === true && (
                          <p className="mt-1 text-xs">
                            AI used for:{" "}
                            {((d.payload.uses as string[]) ?? [])
                              .map((u) => USES[u] ?? u)
                              .join(", ") || "—"}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          }}
        </Loaded>
      )}
    </div>
  );
}

/* ---------- question exposure ---------- */
function ExposureRow({ q, onChanged }: { q: Exposure; onChanged: () => void }) {
  const [max, setMax] = useState(String(q.maxExposures ?? q.max ?? 200));
  const [days, setDays] = useState(String(q.windowDays ?? 365));
  const [edit, setEdit] = useState(false);
  const act = useAction(onChanged);
  const seen = Number(q.exposures ?? q.count ?? 0);
  const limit = Number(q.maxExposures ?? q.max ?? 200);
  const retired = q.retired === true || !!q.retiredAt;
  return (
    <li className="border border-line bg-white p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">
            {String(q.prompt ?? q.title ?? `Question ${q.questionId.slice(-6)}`)}
          </p>
          <p className="text-xs text-ink/60">
            Seen {plural(seen, "time")} · limit {limit} in {q.windowDays ?? 365} days
          </p>
        </div>
        <div className="flex items-center gap-3">
          {retired ? (
            <Badge tone="danger">Retired</Badge>
          ) : seen > limit ? (
            <Badge tone="warn">Over the limit</Badge>
          ) : (
            <Badge tone="ok">Fine</Badge>
          )}
          <button type="button" className="text-navy underline" onClick={() => setEdit(!edit)}>
            {edit ? "Close" : "Change limit"}
          </button>
          <button
            type="button"
            className="text-navy underline disabled:opacity-50"
            disabled={act.busy}
            onClick={() =>
              act.run(
                `${B}/questions/${q.questionId}/retire`,
                "POST",
                { restore: retired },
                retired ? "Question brought back." : "Question retired. It will not be used again.",
              )
            }
          >
            {retired ? "Bring back" : "Retire"}
          </button>
        </div>
      </div>
      {edit && (
        <form
          className="mt-2 flex flex-wrap items-end gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await act.run(
                `${B}/questions/${q.questionId}/exposure-policy`,
                "PUT",
                { maxExposures: Number(max), windowDays: Number(days) },
                "Limit saved.",
              )
            )
              setEdit(false);
          }}
        >
          <div className="w-40">
            <Field label="Most times it may be seen" type="number" value={max} onChange={setMax} />
          </div>
          <div className="w-40">
            <Field label="Within how many days" type="number" value={days} onChange={setDays} />
          </div>
          <button
            className="btn-secondary disabled:opacity-50"
            disabled={act.busy || !Number(max) || !Number(days)}
          >
            Save
          </button>
        </form>
      )}
      <Notice msg={act.msg} err={act.err} />
    </li>
  );
}

function ExposureList() {
  const q = useGet<Exposure[]>(`${B}/exposure/overexposed?limit=100`);
  const { query, setQuery, shown } = useFilter(q.data ?? [], (r) =>
    String(r.prompt ?? r.title ?? r.questionId),
  );
  return (
    <div className="space-y-3">
      <p className="max-w-2xl text-sm text-ink/70">
        A question that many learners have seen is no longer a fair test. These are the most-used
        questions in the bank. Retire the ones that are worn out.
      </p>
      <SearchBox value={query} onChange={setQuery} />
      <Loaded q={q}>
        {() =>
          shown.length === 0 ? (
            <EmptyState
              title="No heavily used questions"
              hint="Only question-bank owners can see this report."
            />
          ) : (
            <ul className="space-y-2">
              {shown.map((r) => (
                <ExposureRow key={r.questionId} q={r} onChanged={q.reload} />
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

export default function TrainerIntegrityDesk() {
  const userName = useCurrentUserName();
  const [tab, setTab] = useState("rules");
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Assessment integrity</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        Set clear rules for every assessment, pick measures that keep work authentic, and see what
        learners declared.
      </p>
      <div className="mt-4">
        <PortalSection title="Integrity">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Integrity desk sections" />
          <div className="mt-4">
            <TabPanel id={tab}>
              {tab === "rules" && <Rules />}
              {tab === "declared" && <DeclaredList />}
              {tab === "exposure" && <ExposureList />}
            </TabPanel>
          </div>
        </PortalSection>
      </div>
      <RelatedTools area="trainerIntegrityDesk" />
    </PortalShell>
  );
}
