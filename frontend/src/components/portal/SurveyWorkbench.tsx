// A56 — everything a survey owner does with one survey: edit its questions while it is a draft, schedule, open and close it,
// send reminders to people who have not answered, read the results, and see the weak spots the system suggests acting on.
// Real routes (under /registry-fdb): GET /surveys/:id/preview, POST /surveys/:id/questions, PUT /questions/:id, DELETE /questions/:id, PUT /surveys/:id/order,
// PUT /surveys/:id/schedule, POST /surveys/:id/publish, POST /surveys/:id/close, GET /surveys/:id/outstanding, POST /surveys/:id/remind, PUT /surveys/:id/reminders,
// POST /surveys/:id/save-template, GET /surveys/:id/findings, GET /surveys/:id/actions.
import { useState } from "react";
import { Badge } from "./Primitives";
import { EmptyState } from "./StateViews";
import SurveyForm, { type SurveyQuestion } from "./SurveyForm";
import SurveyResultsView from "./SurveyResults";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "./ui51";
import {
  Card,
  Check,
  Field,
  Figure,
  FigureRow,
  StatusPill,
  TwoStep,
  dayOnly,
  dateIso,
} from "./ui56";
import { Pick } from "./ui52";

const B = "/registry-fdb";
export const QUESTION_TYPES = [
  { id: "likert", label: "Agree / disagree (1 to 5)", needsOptions: false },
  { id: "rating", label: "Star rating (1 to 5)", needsOptions: false },
  { id: "nps", label: "Would you recommend? (0 to 10)", needsOptions: false },
  { id: "single", label: "Choose one", needsOptions: true },
  { id: "multi", label: "Choose any", needsOptions: true },
  { id: "text", label: "Written answer", needsOptions: false },
];

export type DraftQuestion = { type: string; prompt: string; options: string[]; required: boolean };
export const blankQuestion = (): DraftQuestion => ({
  type: "likert",
  prompt: "",
  options: ["", ""],
  required: true,
});

/** Problem with a draft question in words, or "" when it is fine. Mirrors the server's rules. */
export function questionProblem(q: DraftQuestion): string {
  const p = q.prompt.trim();
  if (p.length < 3) return "Write the question (at least 3 characters).";
  if (p.length > 300) return "A question can be at most 300 characters.";
  const t = QUESTION_TYPES.find((x) => x.id === q.type);
  if (t?.needsOptions) {
    const o = q.options.map((x) => x.trim()).filter(Boolean);
    if (o.length < 2) return "Give at least two choices.";
    if (new Set(o.map((x) => x.toLowerCase())).size !== o.length)
      return "Two choices are the same.";
  }
  return "";
}
export const toApiQuestion = (q: DraftQuestion) => {
  const t = QUESTION_TYPES.find((x) => x.id === q.type);
  return {
    type: q.type,
    prompt: q.prompt.trim(),
    required: q.required,
    ...(t?.needsOptions ? { options: q.options.map((x) => x.trim()).filter(Boolean) } : {}),
  };
};

/** One question being written: its type, wording, choices and whether it must be answered. */
export function QuestionEditor({
  q,
  onChange,
  onRemove,
  index,
}: {
  q: DraftQuestion;
  onChange: (q: DraftQuestion) => void;
  onRemove?: () => void;
  index?: number;
}) {
  const t = QUESTION_TYPES.find((x) => x.id === q.type);
  const problem = q.prompt || q.options.some(Boolean) ? questionProblem(q) : "";
  return (
    <div className="space-y-2 border border-line bg-white p-3">
      <div className="grid gap-2 sm:grid-cols-[1fr_14rem]">
        <Field
          label={index !== undefined ? `Question ${index + 1}` : "Question"}
          value={q.prompt}
          onChange={(v) => onChange({ ...q, prompt: v })}
          max={300}
        />
        <Pick
          label="Type of answer"
          value={q.type}
          onChange={(v) => onChange({ ...q, type: v || "likert" })}
          options={QUESTION_TYPES.map((x) => ({ id: x.id, label: x.label }))}
          none="Choose…"
        />
      </div>
      {t?.needsOptions && (
        <div className="space-y-1">
          <p className="text-xs font-medium">Choices</p>
          {q.options.map((o, i) => (
            <div key={i} className="flex gap-2">
              <input
                aria-label={`Choice ${i + 1}`}
                className="input flex-1"
                maxLength={120}
                value={o}
                onChange={(e) =>
                  onChange({
                    ...q,
                    options: q.options.map((x, j) => (j === i ? e.target.value : x)),
                  })
                }
              />
              {q.options.length > 2 && (
                <button
                  type="button"
                  className="text-sm text-navy underline"
                  onClick={() => onChange({ ...q, options: q.options.filter((_, j) => j !== i) })}
                >
                  Remove
                </button>
              )}
            </div>
          ))}
          {q.options.length < 12 && (
            <button
              type="button"
              className="text-sm text-navy underline"
              onClick={() => onChange({ ...q, options: [...q.options, ""] })}
            >
              Add a choice
            </button>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Check
          label="People must answer this"
          checked={q.required}
          onChange={(v) => onChange({ ...q, required: v })}
        />
        {onRemove && (
          <button type="button" className="text-sm text-red-700 underline" onClick={onRemove}>
            Remove question
          </button>
        )}
      </div>
      {problem && (
        <p role="alert" className="text-xs text-red-700">
          {problem}
        </p>
      )}
    </div>
  );
}

type Preview = {
  survey: { id: string; title: string; status: string; anonymous: boolean };
  questions: SurveyQuestion[];
};

function Questions({ id, status }: { id: string; status: string }) {
  const q = useGet<Preview>(`${B}/surveys/${id}/preview`, [id, status]);
  const act = useAction(q.reload);
  const [draft, setDraft] = useState<DraftQuestion>(blankQuestion());
  const [editing, setEditing] = useState<string | null>(null);
  const [edit, setEdit] = useState<DraftQuestion>(blankQuestion());
  const [testing, setTesting] = useState(false);
  const locked = status !== "draft";
  return (
    <Loaded q={q}>
      {(p) => {
        const move = (i: number, dir: -1 | 1) => {
          const ids = p.questions.map((x) => x.id);
          const j = i + dir;
          if (j < 0 || j >= ids.length) return;
          [ids[i], ids[j]] = [ids[j], ids[i]];
          void act.run(`${B}/surveys/${id}/order`, "PUT", { questionIds: ids }, "Order saved.");
        };
        return (
          <div className="space-y-4">
            {locked && (
              <p className="border-l-2 border-gold bg-gold/5 px-3 py-2 text-sm">
                Questions can only be changed while a survey is a draft. To change an open survey,
                save it as a template and start a new one.
              </p>
            )}
            {p.questions.length === 0 ? (
              <EmptyState title="No questions yet" hint="Add the first question below." />
            ) : (
              <ol className="space-y-2">
                {p.questions.map((x, i) => (
                  <li key={x.id} className="border border-line bg-white p-3">
                    {editing === x.id ? (
                      <div className="space-y-2">
                        <QuestionEditor q={edit} onChange={setEdit} />
                        <div className="flex gap-3">
                          <button
                            type="button"
                            className="btn-primary disabled:opacity-50"
                            disabled={act.busy || !!questionProblem(edit)}
                            onClick={async () => {
                              if (
                                await act.run(
                                  `${B}/questions/${x.id}`,
                                  "PUT",
                                  toApiQuestion(edit),
                                  "Question saved.",
                                )
                              )
                                setEditing(null);
                            }}
                          >
                            Save question
                          </button>
                          <button
                            type="button"
                            className="text-sm underline"
                            onClick={() => setEditing(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-medium">
                            {i + 1}. {x.prompt}
                          </p>
                          <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-ink/60">
                            <Badge tone="neutral">{x.type}</Badge>
                            {x.required === false ? "optional" : "required"}
                            {(x.options ?? []).length > 0 && (
                              <span>· {(x.options ?? []).join(" / ")}</span>
                            )}
                          </p>
                        </div>
                        {!locked && (
                          <div className="flex flex-wrap items-center gap-3 text-sm">
                            <button
                              type="button"
                              aria-label={`Move question ${i + 1} up`}
                              className="text-navy underline disabled:opacity-40"
                              disabled={i === 0 || act.busy}
                              onClick={() => move(i, -1)}
                            >
                              Up
                            </button>
                            <button
                              type="button"
                              aria-label={`Move question ${i + 1} down`}
                              className="text-navy underline disabled:opacity-40"
                              disabled={i === p.questions.length - 1 || act.busy}
                              onClick={() => move(i, 1)}
                            >
                              Down
                            </button>
                            <button
                              type="button"
                              className="text-navy underline"
                              onClick={() => {
                                setEditing(x.id);
                                setEdit({
                                  type: x.type,
                                  prompt: x.prompt,
                                  options: x.options?.length ? [...x.options] : ["", ""],
                                  required: x.required !== false,
                                });
                              }}
                            >
                              Edit
                            </button>
                            <TwoStep
                              danger
                              label="Delete"
                              sure="Yes, delete"
                              onYes={() =>
                                void act.run(
                                  `${B}/questions/${x.id}`,
                                  "DELETE",
                                  undefined,
                                  "Question deleted.",
                                )
                              }
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            )}
            {!locked && (
              <Card title="Add a question">
                <QuestionEditor q={draft} onChange={setDraft} />
                <div className="mt-2">
                  <button
                    type="button"
                    className="btn-primary disabled:opacity-50"
                    disabled={act.busy || !!questionProblem(draft) || p.questions.length >= 40}
                    onClick={async () => {
                      if (
                        await act.run(
                          `${B}/surveys/${id}/questions`,
                          "POST",
                          toApiQuestion(draft),
                          "Question added.",
                        )
                      )
                        setDraft(blankQuestion());
                    }}
                  >
                    Add question
                  </button>
                  {p.questions.length >= 40 && (
                    <span className="ml-2 text-xs text-ink/60">
                      A survey can have at most 40 questions.
                    </span>
                  )}
                </div>
              </Card>
            )}
            <Notice msg={act.msg} err={act.err} />
            {p.questions.length > 0 && (
              <div>
                <button
                  type="button"
                  className="text-sm text-navy underline"
                  onClick={() => setTesting(!testing)}
                >
                  {testing ? "Hide the learner's view" : "See it as a learner would"}
                </button>
                {testing && (
                  <div className="mt-2 border border-dashed border-line p-3">
                    <SurveyForm
                      questions={p.questions}
                      readOnly
                      submitLabel="Preview only: nothing is sent"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        );
      }}
    </Loaded>
  );
}

/* ---------- schedule, open, close, remind ---------- */
const INTERVALS = [0, 1, 2, 3, 7, 14];
function Lifecycle({
  id,
  status,
  onChanged,
}: {
  id: string;
  status: string;
  onChanged: () => void;
}) {
  const [opens, setOpens] = useState("");
  const [closes, setCloses] = useState("");
  const act = useAction(onChanged);
  const out = useGet<{ outstanding: number; anonymous: boolean; note?: string }>(
    `${B}/surveys/${id}/outstanding`,
    [id, status],
  );
  const tpl = useAction();
  const [tplName, setTplName] = useState("");
  const [every, setEvery] = useState("");
  const rem = useAction(out.reload);
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Status" value={<StatusPill status={status} />} />
        <Figure
          label="Still to answer"
          value={out.data ? out.data.outstanding : "…"}
          hint={out.data?.anonymous ? "Counted without names" : undefined}
          tone={out.data && out.data.outstanding ? "warn" : "ok"}
        />
      </FigureRow>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="When it is open">
          <form
            className="space-y-2"
            onSubmit={async (e) => {
              e.preventDefault();
              await act.run(
                `${B}/surveys/${id}/schedule`,
                "PUT",
                {
                  opensAt: opens ? dateIso(opens) : null,
                  closesAt: closes ? dateIso(closes) : null,
                },
                "Schedule saved.",
              );
            }}
          >
            <Field
              label="Opens on"
              type="date"
              value={opens}
              onChange={setOpens}
              hint="Leave empty to open straight away."
            />
            <Field
              label="Closes on"
              type="date"
              value={closes}
              onChange={setCloses}
              hint="Leave empty for fourteen days from opening."
            />
            <button
              className="btn-primary disabled:opacity-50"
              disabled={act.busy || status === "closed"}
            >
              Save schedule
            </button>
          </form>
          <div className="mt-3 flex flex-wrap gap-3 border-t border-line pt-3 text-sm">
            {status === "draft" && (
              <button
                type="button"
                className="btn-secondary"
                disabled={act.busy}
                onClick={() =>
                  act.run(`${B}/surveys/${id}/publish`, "POST", undefined, "The survey is open.")
                }
              >
                Open it now
              </button>
            )}
            {status !== "closed" && status !== "draft" && (
              <TwoStep
                danger
                label="Close the survey now"
                sure="Yes, close it"
                onYes={() =>
                  void act.run(
                    `${B}/surveys/${id}/close`,
                    "POST",
                    undefined,
                    "The survey is closed.",
                  )
                }
              />
            )}
            {status === "closed" && (
              <p className="text-ink/70">
                This survey is closed. Save it as a template to run it again.
              </p>
            )}
          </div>
          <Notice msg={act.msg} err={act.err} />
        </Card>
        <Card title="Reminders">
          <p className="text-sm text-ink/80">
            Reminders go only to people who have not answered. For anonymous surveys the system
            works this out without showing you who they are.
          </p>
          <div className="mt-2 flex flex-wrap items-end gap-3">
            <div className="w-56">
              <Pick
                label="Remind automatically"
                value={every}
                onChange={setEvery}
                options={INTERVALS.map((d) => ({
                  id: String(d),
                  label: d === 0 ? "Never" : d === 1 ? "Every day" : `Every ${d} days`,
                }))}
                none="Choose…"
              />
            </div>
            <button
              type="button"
              className="btn-secondary disabled:opacity-50"
              disabled={rem.busy || every === ""}
              onClick={() =>
                rem.run(
                  `${B}/surveys/${id}/reminders`,
                  "PUT",
                  { everyDays: Number(every) },
                  "Reminder setting saved.",
                )
              }
            >
              Save
            </button>
            <button
              type="button"
              className="btn-primary disabled:opacity-50"
              disabled={rem.busy || status !== "open"}
              onClick={() =>
                rem.run(`${B}/surveys/${id}/remind`, "POST", undefined, "Reminders sent.")
              }
            >
              Remind now
            </button>
          </div>
          {out.data?.note && <p className="mt-2 text-xs text-ink/60">{out.data.note}</p>}
          <Notice msg={rem.msg} err={rem.err} />
        </Card>
      </div>
      <Card title="Keep these questions for next time">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await tpl.run(
                `${B}/surveys/${id}/save-template`,
                "POST",
                tplName.trim() ? { name: tplName.trim() } : {},
                "Saved as a template.",
              )
            )
              setTplName("");
          }}
        >
          <div className="min-w-[14rem] flex-1">
            <Field
              label="Template name"
              value={tplName}
              onChange={setTplName}
              max={200}
              hint="Optional. Defaults to the survey's title."
            />
          </div>
          <button className="btn-secondary disabled:opacity-50" disabled={tpl.busy}>
            Save as template
          </button>
        </form>
        <Notice msg={tpl.msg} err={tpl.err} />
      </Card>
    </div>
  );
}

/* ---------- findings ---------- */
type Actions = {
  loop: {
    findings: number;
    actions: number;
    done: number;
    overdue: number;
    open: number;
    coveragePct: number | null;
  };
  actions: {
    id: string;
    finding?: string;
    overdue?: boolean;
    action: { title: string; status: string; dueDate?: string | null } | null;
  }[];
};
function Findings({ id }: { id: string }) {
  const f = useGet<{ findings: string[]; note: string | null }>(`${B}/surveys/${id}/findings`, [
    id,
  ]);
  const a = useGet<Actions>(`${B}/surveys/${id}/actions`, [id]);
  return (
    <div className="space-y-4">
      <Card title="Weak spots the answers point to">
        <Loaded q={f}>
          {(d) =>
            d.findings.length ? (
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {d.findings.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink/70">
                {d.note ?? "No question scored low enough to need action."}
              </p>
            )
          }
        </Loaded>
      </Card>
      <Card title="Improvement actions">
        <Loaded q={a}>
          {(d) => (
            <div className="space-y-3">
              <FigureRow>
                <Figure label="Weak spots" value={d.loop.findings} />
                <Figure
                  label="Actions started"
                  value={d.loop.actions}
                  hint={
                    d.loop.coveragePct !== null ? `${d.loop.coveragePct}% of weak spots` : undefined
                  }
                />
                <Figure label="Done" value={d.loop.done} tone="ok" />
                <Figure
                  label="Overdue"
                  value={d.loop.overdue}
                  tone={d.loop.overdue ? "danger" : "ok"}
                />
              </FigureRow>
              {d.actions.length === 0 ? (
                <p className="text-sm text-ink/70">
                  No actions have been started from this survey. The quality office creates them
                  from the weak spots above.
                </p>
              ) : (
                <ul className="space-y-2">
                  {d.actions.map((r) => (
                    <li key={r.id} className="border border-line p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{r.action?.title ?? "Action"}</span>
                        <span className="flex items-center gap-2">
                          {r.overdue && <Badge tone="danger">Overdue</Badge>}
                          <StatusPill status={r.action?.status} />
                        </span>
                      </div>
                      {r.finding && <p className="mt-1 text-ink/70">{r.finding}</p>}
                      {r.action?.dueDate && (
                        <p className="mt-1 text-xs text-ink/60">Due {dayOnly(r.action.dueDate)}</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Loaded>
      </Card>
    </div>
  );
}

const TABS = [
  { id: "questions", label: "Questions" },
  { id: "run", label: "Open, close & remind" },
  { id: "results", label: "Results" },
  { id: "follow", label: "What to fix" },
];

export default function SurveyWorkbench({
  id,
  title,
  status,
  onChanged,
}: {
  id: string;
  title: string;
  status: string;
  onChanged: (status: string) => void;
}) {
  const [tab, setTab] = useState("questions");
  const fresh = useGet<{ survey: { status: string } }>(`${B}/surveys/${id}/preview`, [
    id,
    tab,
    status,
  ]);
  const live = fresh.data?.survey.status ?? status;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg">{title}</h2>
        <StatusPill status={live} />
      </div>
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Survey sections" />
      <TabPanel id={tab}>
        {tab === "questions" && <Questions id={id} status={live} />}
        {tab === "run" && (
          <Lifecycle
            id={id}
            status={live}
            onChanged={() => {
              fresh.reload();
              onChanged(live);
            }}
          />
        )}
        {tab === "results" && <SurveyResultsView id={id} />}
        {tab === "follow" && <Findings id={id} />}
      </TabPanel>
    </div>
  );
}
