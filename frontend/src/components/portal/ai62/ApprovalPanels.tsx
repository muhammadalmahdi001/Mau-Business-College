// A62 AI — a person decides what the AI proposed: plan approvals, assessment approvals and mapping questions to learning outcomes.
// Real routes (under /registry-ai46): GET /plan-approvals, GET /plan-approvals/mine, GET /plan-approvals/stats, GET /plan-approvals/:id, PUT /plan-approvals/:id,
// GET /assessment-approvals, GET /assessment-approvals/:id, PUT /assessment-approvals/:id,
// POST /courses/:id/outcome-mapping, POST /courses/:id/outcome-mapping/accept, GET /courses/:id/outcome-mapping/unmapped.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field } from "../ui56";
import { Banner, Segmented, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, Select } from "../ui60";
import { ResultView, Section, Stat, Stats, useResult } from "../ui62";
import { Generated, type Scope } from "./parts";

const B = "/registry-ai46";
const STATUS = [
  { id: "pending", label: "Waiting" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
  { id: "withdrawn", label: "Withdrawn" },
];

function Decide({
  kind,
  id,
  onDone,
}: {
  kind: "plan" | "assessment";
  id: string;
  onDone: () => void;
}) {
  const q = useGet<unknown>(
    kind === "plan" ? `${B}/plan-approvals/${id}` : `${B}/assessment-approvals/${id}`,
    [kind, id],
  );
  const [note, setNote] = useState("");
  const [edit, setEdit] = useState("");
  const [useEdit, setUseEdit] = useState(false);
  const act = useAction(() => {
    q.reload();
    onDone();
  });
  const d = rec(q.data);
  let parsed: unknown;
  let bad = "";
  if (useEdit && edit.trim()) {
    try {
      parsed = JSON.parse(edit);
    } catch (e) {
      bad = (e as Error).message;
    }
  }
  const decide = (decision: string) => {
    const body = {
      decision,
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(useEdit && edit.trim() ? { draft: parsed } : {}),
    };
    return kind === "plan"
      ? act.run(`${B}/plan-approvals/${id}`, "PUT", body, `Marked ${decision}.`)
      : act.run(`${B}/assessment-approvals/${id}`, "PUT", body, `Marked ${decision}.`);
  };
  const open = str(d.status) === "pending";
  return (
    <Loaded q={q}>
      {() => (
        <div className="mt-2 space-y-3 border-t border-line pt-2">
          <Generated data={d.draft ?? d} text={["summary", "text"]} />
          {open ? (
            <>
              <Field
                label="Your note (needed to reject)"
                area
                rows={2}
                value={note}
                onChange={setNote}
                max={1000}
              />
              <Check
                label="I corrected the draft and want my version used"
                checked={useEdit}
                onChange={(v) => {
                  setUseEdit(v);
                  if (v && !edit) setEdit(JSON.stringify(d.draft ?? {}, null, 2));
                }}
              />
              {useEdit && (
                <>
                  <Field
                    label="Corrected draft"
                    area
                    rows={10}
                    value={edit}
                    onChange={setEdit}
                    max={100000}
                  />
                  {bad && <p className="text-xs text-red-700">That is not valid JSON: {bad}</p>}
                </>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <Go busy={act.busy} disabled={!!bad} onClick={() => void decide("approved")}>
                  Approve
                </Go>
                <Go
                  quiet
                  busy={act.busy}
                  disabled={note.trim().length < 5}
                  onClick={() => void decide("rejected")}
                >
                  Reject
                </Go>
                <Go quiet busy={act.busy} onClick={() => void decide("withdrawn")}>
                  Withdraw it
                </Go>
              </div>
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
            </>
          ) : (
            <Banner tone="neutral" title={`Already ${words(str(d.status))}`}>
              {str(d.note)}
            </Banner>
          )}
        </div>
      )}
    </Loaded>
  );
}

export function PlanApprovalsPanel({ courseId }: { courseId: string }) {
  const [status, setStatus] = useState("pending");
  const [mine, setMine] = useState(false);
  const [n, setN] = useState(0);
  const q = useGet<unknown>(
    `${B}/plan-approvals?courseId=${courseId}&status=${status}&mine=${mine ? 1 : 0}`,
    [courseId, status, mine, n],
  );
  const own = useGet<unknown>(`${B}/plan-approvals/mine`, [n]);
  const stats = useGet<unknown>(`${B}/plan-approvals/stats?courseId=${courseId}`, [courseId, n]);
  const [open, setOpen] = useState("");
  const st = rec(stats.data);
  return (
    <div className="space-y-4">
      <Section
        title="Study plans the AI proposed"
        note="A study plan is only given to a learner after a trainer has agreed to it."
      >
        <Loaded q={stats}>
          {() => (
            <Stats>
              <Stat
                label="Waiting"
                value={num(st.pending)}
                tone={num(st.pending) ? "warn" : "ok"}
              />
              <Stat label="Approved" value={num(st.approved)} tone="ok" />
              <Stat label="Rejected" value={num(st.rejected)} />
              <Stat
                label="Approved without changes"
                value={
                  st.approvedUnchangedPct !== undefined
                    ? `${Math.round(num(st.approvedUnchangedPct))}%`
                    : "—"
                }
              />
            </Stats>
          )}
        </Loaded>
      </Section>
      <Section
        title="Plans"
        action={<Segmented name="Status" value={status} onChange={setStatus} options={STATUS} />}
      >
        <Check label="Only the ones about me" checked={mine} onChange={setMine} />
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={asArr<Rec>(rec(q.data).items ?? q.data)}
              empty="Nothing here."
              title={(r) => str(r.title ?? r.learner ?? r.id)}
              status={(r) => str(r.status)}
              meta={(r) => [
                { k: "Learner", v: str(r.learner) },
                { k: "Made", v: when(str(r.createdAt)) },
              ]}
              body={(r) =>
                open === str(r.id) ? (
                  <Decide kind="plan" id={str(r.id)} onDone={() => setN((x) => x + 1)} />
                ) : null
              }
              actions={(r) => (
                <button
                  type="button"
                  className="min-h-[44px] text-sm text-navy underline"
                  aria-expanded={open === str(r.id)}
                  onClick={() => setOpen(open === str(r.id) ? "" : str(r.id))}
                >
                  {open === str(r.id) ? "Close" : "Open"}
                </button>
              )}
            />
          )}
        </Loaded>
      </Section>
      <Section title="Plans made for me">
        <Loaded q={own}>
          {() => (
            <ItemList
              rows={asArr<Rec>(own.data)}
              empty="No plan has been made for you."
              title={(r) => str(r.title ?? r.id)}
              status={(r) => str(r.status)}
              meta={(r) => [{ k: "Decision", v: str(r.note) }]}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

export function AssessmentApprovalsPanel({ courseId }: { courseId: string }) {
  const [status, setStatus] = useState("pending");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(`${B}/assessment-approvals?courseId=${courseId}&status=${status}`, [
    courseId,
    status,
    n,
  ]);
  const [open, setOpen] = useState("");
  return (
    <Section
      title="Questions and marking drafted by AI"
      note="Nothing drafted by AI reaches an exam until an examiner approves it."
      action={<Segmented name="Status" value={status} onChange={setStatus} options={STATUS} />}
    >
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={asArr<Rec>(rec(q.data).items ?? q.data)}
            empty="Nothing here."
            title={(r) => str(r.title ?? r.kind ?? r.id)}
            status={(r) => str(r.status)}
            meta={(r) => [
              { k: "For", v: str(r.assessmentTitle) },
              { k: "Made", v: when(str(r.createdAt)) },
            ]}
            body={(r) =>
              open === str(r.id) ? (
                <Decide kind="assessment" id={str(r.id)} onDone={() => setN((x) => x + 1)} />
              ) : null
            }
            actions={(r) => (
              <button
                type="button"
                className="min-h-[44px] text-sm text-navy underline"
                aria-expanded={open === str(r.id)}
                onClick={() => setOpen(open === str(r.id) ? "" : str(r.id))}
              >
                {open === str(r.id) ? "Close" : "Open"}
              </button>
            )}
          />
        )}
      </Loaded>
    </Section>
  );
}

export function OutcomeMappingPanel({ s }: { s: Scope }) {
  const [n, setN] = useState(0);
  const un = useGet<unknown>(`${B}/courses/${s.courseId}/outcome-mapping/unmapped`, [
    s.courseId,
    n,
  ]);
  const [lesson, setLesson] = useState("");
  const [qid, setQid] = useState("");
  const [text, setText] = useState("");
  const [ai, setAi] = useState(false);
  const sug = useResult<unknown>();
  const act = useAction(() => setN((x) => x + 1));
  const rows = asArr<Rec>(
    sug.data && rec(sug.data).suggestions ? rec(sug.data).suggestions : sug.data,
  );
  const outcomes = s.outline.outcomes.map((o, i) => ({ id: String(i), label: o }));
  return (
    <div className="space-y-4">
      <Section
        title="Not yet linked to an outcome"
        note="Questions that do not say which learning outcome they test."
      >
        <Loaded q={un}>
          {() => (
            <ItemList
              rows={asArr<Rec>(rec(un.data).questions ?? un.data)}
              empty="Every question is linked to an outcome."
              title={(r) => str(r.text ?? r.prompt ?? r.id)}
              actions={(r) => (
                <button
                  type="button"
                  className="min-h-[44px] text-sm text-navy underline"
                  onClick={() => {
                    setQid(str(r.id));
                    setLesson("");
                    setText(str(r.text ?? r.prompt));
                  }}
                >
                  Find an outcome
                </button>
              )}
            />
          )}
        </Loaded>
      </Section>
      <FormCard
        title="Suggest outcomes"
        note="Names the learning outcomes a lesson or question best matches. You choose which to accept."
        submit="Suggest"
        busy={sug.busy}
        err={sug.err}
        disabled={!lesson && !qid && text.trim().length < 20}
        onSubmit={() =>
          void sug.run(`${B}/courses/${s.courseId}/outcome-mapping`, "POST", {
            ...(lesson ? { lessonId: lesson } : {}),
            ...(qid ? { questionId: qid } : {}),
            ...(text.trim() ? { text: text.trim() } : {}),
            useAi: ai,
          })
        }
      >
        <Select
          label="A lesson"
          value={lesson}
          onChange={setLesson}
          options={s.outline.lessons.map((l) => ({ id: l.id, label: l.title }))}
          none="No lesson"
        />
        <Field
          label="Or some text (a question, a passage)"
          area
          rows={3}
          value={text}
          onChange={setText}
          max={20000}
        />
        <Check
          label="Use AI to help (otherwise matching is by keywords)"
          checked={ai}
          onChange={setAi}
        />
        {sug.data !== null &&
          (rows.length ? (
            <ItemList
              rows={rows}
              title={(r) => str(r.outcome ?? r.text)}
              meta={(r) => [
                { k: "Fit", v: r.score !== undefined ? `${Math.round(num(r.score) * 100)}%` : "" },
              ]}
              actions={(r) =>
                qid ? (
                  <Go
                    quiet
                    busy={act.busy}
                    onClick={() =>
                      void act.run(
                        `${B}/courses/${s.courseId}/outcome-mapping/accept`,
                        "POST",
                        { questionId: qid, outcomeId: str(r.outcomeId ?? r.id) },
                        "Linked.",
                      )
                    }
                  >
                    Accept
                  </Go>
                ) : null
              }
            />
          ) : (
            <ResultView data={sug.data} />
          ))}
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
      </FormCard>
      {outcomes.length > 0 && (
        <Section title="This course's outcomes">
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            {outcomes.map((o) => (
              <li key={o.id}>{o.label}</li>
            ))}
          </ol>
        </Section>
      )}
    </div>
  );
}
