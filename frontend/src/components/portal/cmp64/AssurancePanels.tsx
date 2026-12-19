// A64 CMP — judging competence fairly: second chances, a second pair of eyes on the level given, grading scales, and curriculum documents.
// Real routes (under /registry-cmp38): POST /reassessments, GET /reassessments/mine, GET /reassessments/queue, POST /reassessments/:id/withdraw, POST /reassessments/:id/decide, POST /reassessments/:id/complete,
// POST /moderation, GET /moderation/queue, GET /moderation/mine, POST /moderation/:id/decide, GET /competencies/:id/moderation-sample,
// GET|POST /scales, GET /scales/labels, POST /scales/preview, POST /scales/resolve, POST|GET /documents, GET /documents/mine, DELETE /documents/:id.
import { useState } from "react";
import { dateTimeLocalToIso, uploadMedia } from "../../../lib/api";
import { Loaded, useAction, useGet } from "../ui51";
import { Check, Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, RowGrid, Select, State } from "../ui60";
import { AutoTable, Choose1, useUnitOptions } from "../ui61";
import { NumBox, ResultView, Section, useResult } from "../ui62";
import { StudentFinder, type StudentRow } from "../enr64/enrShared";
import { K } from "./cmpRoutes";
import { rowsOf, useCompetencies, useProgrammes } from "./MapPanels";

const LEVELS = [
  { id: "developing", label: "Developing" },
  { id: "competent", label: "Competent" },
  { id: "advanced", label: "Advanced" },
];

export function MyReassessmentsPanel() {
  const comps = useCompetencies();
  const [n, setN] = useState(0);
  const mine = useGet<unknown>(K.getReassessmentsMine, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [cid, setCid] = useState("");
  const [reason, setReason] = useState("");
  const rows = rowsOf(mine.data, "items", "reassessments");
  const problem = !cid
    ? "Choose the competency."
    : reason.trim().length < 10
      ? "Say what you will do to prepare (at least 10 letters)."
      : reason.length > 500
        ? "Keep it under 500 letters."
        : "";
  return (
    <div className="space-y-4">
      <Banner>
        Not yet competent? You can ask to be assessed again. Wait a week after your last try so you
        can prepare, and tell us how. There is a limit to the number of tries.
      </Banner>
      <FormCard
        title="Ask for another try"
        submit="Ask"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            K.postReassessments,
            "POST",
            { competencyId: cid, reason: reason.trim() },
            "Requested.",
          );
          if (ok) setReason("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Asking is off because: {problem}</p>}
        <Choose1
          label="Which competency?"
          value={cid}
          onChange={setCid}
          options={comps.options}
          none="Choose…"
          wide
        />
        <Field
          label="How will you prepare?"
          value={reason}
          onChange={setReason}
          area
          rows={3}
          max={500}
        />
      </FormCard>
      <Section title="My requests">
        <Loaded q={mine}>
          {() =>
            rows.length === 0 ? (
              <Empty>You have not asked for a reassessment.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        {str(r.competencyName ?? r.competencyId).slice(0, 50)}
                      </span>
                      <StatusPill status={str(r.status)} />
                    </div>
                    <p className="text-xs text-ink/60">
                      Asked {stamp(str(r.createdAt))}
                      {str(r.scheduledFor) && ` · on ${stamp(str(r.scheduledFor))}`}
                    </p>
                    {str(r.note) && <p className="text-xs">Note: {str(r.note)}</p>}
                    {["requested", "approved"].includes(str(r.status)) && (
                      <TwoStep
                        label="Withdraw the request"
                        sure="Yes, withdraw"
                        danger
                        onYes={() =>
                          void act.run(
                            K.postReassessmentsWithdraw(str(r.id)),
                            "POST",
                            undefined,
                            "Withdrawn.",
                          )
                        }
                      />
                    )}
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

export function ReassessmentQueuePanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(K.getReassessmentsQueue, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [open, setOpen] = useState("");
  const [mode, setMode] = useState<"decide" | "complete">("decide");
  const [when, setWhen] = useState("");
  const [note, setNote] = useState("");
  const [level, setLevel] = useState("competent");
  const [score, setScore] = useState("");
  const rows = rowsOf(q.data, "items", "queue");
  const sc = score === "" ? null : Number(score);
  const scoreBad = sc !== null && (!Number.isFinite(sc) || sc < 0 || sc > 100);
  return (
    <div className="space-y-4">
      <Banner>
        Learners who asked for another try. Approve with a date, or decline with a reason. After the
        reassessment, record the level reached.
      </Banner>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No requests are waiting.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {str(r.studentName)}{" "}
                      <span className="text-xs text-ink/60">
                        {str(r.competencyName ?? r.competencyId).slice(0, 40)}
                      </span>
                    </span>
                    <StatusPill status={str(r.status)} />
                  </div>
                  <p>{str(r.reason)}</p>
                  {open === str(r.id) ? (
                    <div className="mt-2 space-y-2 border-t border-line pt-2">
                      {mode === "decide" ? (
                        <>
                          <label className="block text-sm font-medium">
                            Date of the reassessment
                            <input
                              type="datetime-local"
                              value={when}
                              onChange={(e) => setWhen(e.target.value)}
                              className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
                            />
                          </label>
                          <Field
                            label="Note (required if declining)"
                            value={note}
                            onChange={setNote}
                            max={500}
                          />
                          <div className="flex flex-wrap gap-2">
                            <Go
                              busy={act.busy}
                              disabled={!when || new Date(when).getTime() < Date.now()}
                              onClick={async () => {
                                if (
                                  await act.run(
                                    K.postReassessmentsDecide(str(r.id)),
                                    "POST",
                                    {
                                      approve: true,
                                      scheduledFor: dateTimeLocalToIso(when),
                                      note: note.trim() || undefined,
                                    },
                                    "Approved.",
                                  )
                                )
                                  setOpen("");
                              }}
                            >
                              Approve
                            </Go>
                            <Go
                              quiet
                              danger
                              busy={act.busy}
                              disabled={!note.trim()}
                              onClick={async () => {
                                if (
                                  await act.run(
                                    K.postReassessmentsDecide(str(r.id)),
                                    "POST",
                                    { approve: false, note: note.trim() },
                                    "Declined.",
                                  )
                                )
                                  setOpen("");
                              }}
                            >
                              Decline
                            </Go>
                            <Go quiet onClick={() => setOpen("")}>
                              Cancel
                            </Go>
                          </div>
                          {!when && (
                            <p className="text-xs text-ink/60">Choose a date to approve.</p>
                          )}
                        </>
                      ) : (
                        <>
                          <Select
                            label="Level reached"
                            value={level}
                            onChange={setLevel}
                            options={LEVELS}
                          />
                          <NumBox
                            label="Score (optional)"
                            value={score}
                            onChange={setScore}
                            min={0}
                            max={100}
                            suffix="%"
                          />
                          <div className="flex gap-2">
                            <Go
                              busy={act.busy}
                              disabled={scoreBad}
                              onClick={async () => {
                                if (
                                  await act.run(
                                    K.postReassessmentsComplete(str(r.id)),
                                    "POST",
                                    { level, ...(sc !== null ? { score: sc } : {}) },
                                    "Recorded.",
                                  )
                                )
                                  setOpen("");
                              }}
                            >
                              Record the result
                            </Go>
                            <Go quiet onClick={() => setOpen("")}>
                              Cancel
                            </Go>
                          </div>
                        </>
                      )}
                    </div>
                  ) : (
                    <div className="mt-2 flex gap-2">
                      {str(r.status) === "requested" && (
                        <Go
                          quiet
                          onClick={() => {
                            setOpen(str(r.id));
                            setMode("decide");
                            setWhen("");
                            setNote("");
                          }}
                        >
                          Decide
                        </Go>
                      )}
                      {str(r.status) === "approved" && (
                        <Go
                          quiet
                          onClick={() => {
                            setOpen(str(r.id));
                            setMode("complete");
                            setScore("");
                          }}
                        >
                          Record the result
                        </Go>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      {act.err && <State tone="danger">{act.err}</State>}
      {act.msg && (
        <p role="status" className="text-sm text-green-800">
          {act.msg}
        </p>
      )}
    </div>
  );
}

export function ModerationPanel() {
  const comps = useCompetencies();
  const [n, setN] = useState(0);
  const queue = useGet<unknown>(K.getModerationQueue, [n]);
  const mine = useGet<unknown>(K.getModerationMine, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [student, setStudent] = useState<StudentRow | null>(null);
  const [cid, setCid] = useState("");
  const [proposed, setProposed] = useState("competent");
  const [open, setOpen] = useState("");
  const [finalLevel, setFinalLevel] = useState("competent");
  const [note, setNote] = useState("");
  const sample = useGet<unknown>(cid ? K.getCompetenciesModerationSample(cid) : null, [cid]);
  const q = rowsOf(queue.data, "items", "queue");
  const m = rowsOf(mine.data, "items", "submissions");
  const sm = rowsOf(sample.data, "items", "sample", "students");
  const problem = !student ? "Find the learner." : !cid ? "Choose the competency." : "";
  return (
    <div className="space-y-4">
      <Banner>
        Before a competence level is final, a different person checks a sample of the judgements.
        Send yours for moderation here. The moderator cannot be the same person as the assessor.
      </Banner>
      <FormCard
        title="Send a judgement for moderation"
        submit="Send it"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={() =>
          act.run(
            K.postModeration,
            "POST",
            { studentId: student?.id, competencyId: cid, proposedLevel: proposed },
            "Sent for moderation.",
          )
        }
      >
        {problem && <p className="text-xs text-ink/60">Sending is off because: {problem}</p>}
        <StudentFinder value={student} onChange={setStudent} />
        <Choose1
          label="Competency"
          value={cid}
          onChange={setCid}
          options={comps.options}
          none="Choose…"
          wide
        />
        <Select
          label="Level you propose"
          value={proposed}
          onChange={setProposed}
          options={LEVELS}
        />
      </FormCard>
      <Section
        title="How many to check"
        note="A fifth of the judgements, and never fewer than three, should be moderated."
      >
        {cid ? (
          <Loaded q={sample}>
            {() => (
              <AutoTable
                caption="Suggested sample"
                rows={sm.map((s) => ({
                  Learner: str(s.studentName ?? s.studentId).slice(0, 30),
                  "Proposed level": str(s.level ?? s.proposedLevel),
                }))}
                empty="There are no judgements to sample for this competency."
              />
            )}
          </Loaded>
        ) : (
          <p className="text-sm text-ink/60">Choose a competency above to see a sample.</p>
        )}
      </Section>
      <Section title={`Waiting for me to moderate (${q.length})`}>
        <Loaded q={queue}>
          {() =>
            q.length === 0 ? (
              <Empty>Nothing is waiting for you.</Empty>
            ) : (
              <ul className="space-y-2">
                {q.map((r) => (
                  <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <p className="font-medium">
                      {str(r.studentName)}{" "}
                      <span className="text-xs text-ink/60">
                        {str(r.competencyName ?? r.competencyId).slice(0, 40)}
                      </span>
                    </p>
                    <p>
                      Proposed: <strong>{str(r.proposedLevel)}</strong> by{" "}
                      {str(r.assessorName ?? r.assessorId).slice(0, 24)}
                    </p>
                    {open === str(r.id) ? (
                      <div className="mt-2 space-y-2 border-t border-line pt-2">
                        <Select
                          label="Final level"
                          value={finalLevel}
                          onChange={setFinalLevel}
                          options={LEVELS}
                        />
                        <Field
                          label={
                            finalLevel === str(r.proposedLevel)
                              ? "Note (optional)"
                              : "Why does it differ? (required)"
                          }
                          value={note}
                          onChange={setNote}
                          area
                          rows={2}
                          max={500}
                        />
                        <div className="flex gap-2">
                          <Go
                            busy={act.busy}
                            disabled={finalLevel !== str(r.proposedLevel) && !note.trim()}
                            onClick={async () => {
                              if (
                                await act.run(
                                  K.postModerationDecide(str(r.id)),
                                  "POST",
                                  { finalLevel, note: note.trim() },
                                  "Moderated.",
                                )
                              )
                                setOpen("");
                            }}
                          >
                            Confirm the level
                          </Go>
                          <Go quiet onClick={() => setOpen("")}>
                            Cancel
                          </Go>
                        </div>
                      </div>
                    ) : (
                      <Go
                        quiet
                        onClick={() => {
                          setOpen(str(r.id));
                          setFinalLevel(str(r.proposedLevel, "competent"));
                          setNote("");
                        }}
                      >
                        Moderate
                      </Go>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <Section title="What I sent">
        <Loaded q={mine}>
          {() => (
            <AutoTable
              caption="My submissions"
              rows={m.map((r) => ({
                Learner: str(r.studentName).slice(0, 30),
                Competency: str(r.competencyName ?? r.competencyId).slice(0, 30),
                Proposed: str(r.proposedLevel),
                Final: str(r.finalLevel),
                State: str(r.status),
              }))}
              empty="You have not sent anything for moderation."
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

type Lvl = Record<string, string>;

export function ScalesPanel() {
  const [n, setN] = useState(0);
  const list = useGet<unknown>(K.getScales, [n]);
  const labels = useGet<unknown>(K.getScalesLabels, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const prev = useResult<Rec>();
  const resolve = useResult<Rec>();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [levels, setLevels] = useState<Lvl[]>([
    { key: "developing", label: "Developing", minScore: "0" },
    { key: "competent", label: "Competent", minScore: "50" },
    { key: "advanced", label: "Advanced", minScore: "80" },
  ]);
  const [isDefault, setIsDefault] = useState(false);
  const [score, setScore] = useState("");
  const [scale, setScale] = useState("");
  const parsed = levels.map((l) => ({
    key: (l.key ?? "").trim(),
    label: (l.label ?? "").trim(),
    minScore: Number(l.minScore),
  }));
  const mins = parsed.map((l) => l.minScore);
  const problem = !/^[a-z0-9_-]{2,20}$/.test(code)
    ? "The code uses lowercase letters, digits, - or _ (2 to 20)."
    : name.trim().length < 3
      ? "Give the scale a name."
      : parsed.length < 2
        ? "A scale needs at least two levels."
        : parsed.some(
              (l) =>
                !l.key ||
                !l.label ||
                !Number.isFinite(l.minScore) ||
                l.minScore < 0 ||
                l.minScore > 100,
            )
          ? "Every level needs a key, a label and a starting score from 0 to 100."
          : mins[0] !== 0
            ? "The lowest level must start at 0."
            : mins.some((m, i) => i > 0 && m <= mins[i - 1])
              ? "Each level must start higher than the one before."
              : new Set(parsed.map((l) => l.key)).size !== parsed.length
                ? "Two levels share a key."
                : "";
  const rows = Array.isArray(list.data)
    ? (list.data as Rec[])
    : rowsOf(list.data, "items", "scales");
  const lab = rowsOf(labels.data, "items", "labels");
  const sc = score === "" ? null : Number(score);
  return (
    <div className="space-y-4">
      <Banner>
        A grading scale turns a score into a level, such as 80 and above is “Advanced”. Check a
        scale with a preview before saving it, and test what level a score would get.
      </Banner>
      <FormCard
        title="Write a scale"
        submit="Save the scale"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={() =>
          act.run(
            K.postScales,
            "POST",
            { code, name: name.trim(), levels: parsed, isDefault, active: true },
            "Scale saved.",
          )
        }
      >
        {problem && <p className="text-xs text-ink/60">Saving is off because: {problem}</p>}
        <Field
          label="Code"
          value={code}
          onChange={(v) => setCode(v.toLowerCase())}
          hint="Using an existing code updates that scale."
        />
        <Field label="Name" value={name} onChange={setName} max={80} />
        <RowGrid
          label="Levels, lowest first"
          columns={[
            { key: "key", head: "Key", width: "w-28" },
            { key: "label", head: "Name shown" },
            { key: "minScore", head: "Starts at", type: "number", width: "w-24" },
          ]}
          rows={levels}
          onChange={setLevels}
          blank={{ key: "", label: "", minScore: "" }}
          max={10}
          addLabel="Add a level"
        />
        <Check label="Use this as the default scale" checked={isDefault} onChange={setIsDefault} />
        <Go
          quiet
          busy={prev.busy}
          disabled={!!problem}
          onClick={() => void prev.run(K.postScalesPreview, "POST", { levels: parsed })}
        >
          Preview the scale
        </Go>
        {prev.err && <State tone="danger">{prev.err}</State>}
        {prev.data && <ResultView data={prev.data} caption="Preview" />}
      </FormCard>
      <Section title="Scales in use">
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>No scales are set up.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((s) => (
                  <li key={str(s.code)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        {str(s.name)} <span className="text-xs text-ink/60">({str(s.code)})</span>
                      </span>
                      {bool(s.isDefault) && <StatusPill status="default" />}
                    </div>
                    <p className="text-xs text-ink/70">
                      {(Array.isArray(s.levels) ? (s.levels as Rec[]) : [])
                        .map((l) => `${str(l.label)} from ${num(l.minScore)}`)
                        .join(" · ")}
                    </p>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
        <Loaded q={labels}>
          {() =>
            lab.length > 0 && (
              <Tally items={lab.slice(0, 4).map((l) => ({ k: str(l.key), v: str(l.label) }))} />
            )
          }
        </Loaded>
      </Section>
      <Panel title="What level would a score get?">
        <NumBox label="Score" value={score} onChange={setScore} min={0} max={100} suffix="%" />
        <Choose1
          label="Scale"
          value={scale}
          onChange={setScale}
          options={rows.map((s) => ({ id: str(s.code), label: str(s.name) }))}
          none="The default scale"
          wide
        />
        <Go
          busy={resolve.busy}
          disabled={sc === null || !Number.isFinite(sc) || sc < 0 || sc > 100}
          onClick={() =>
            void resolve.run(K.postScalesResolve, "POST", {
              score: sc,
              ...(scale ? { scaleCode: scale } : {}),
            })
          }
        >
          Find the level
        </Go>
        {resolve.data && (
          <State tone="ok">
            A score of {score}% is{" "}
            <strong>
              {str(rec(resolve.data).label ?? rec(resolve.data).level ?? rec(resolve.data).key)}
            </strong>
            .
          </State>
        )}
        {resolve.err && <State tone="danger">{resolve.err}</State>}
      </Panel>
    </div>
  );
}

const DOC_KINDS = [
  { id: "syllabus", label: "Syllabus" },
  { id: "scheme_of_work", label: "Scheme of work" },
  { id: "assessment_guide", label: "Assessment guide" },
  { id: "occupational_standard", label: "Occupational standard" },
  { id: "unit_outline", label: "Unit outline" },
  { id: "other", label: "Other" },
];
const SCOPES = [
  { id: "programme", label: "A programme" },
  { id: "unit", label: "A unit" },
  { id: "competency", label: "A competency" },
];

export function CurriculumDocumentsPanel({ canEdit }: { canEdit: boolean }) {
  const progs = useProgrammes();
  const units = useUnitOptions();
  const comps = useCompetencies();
  const [scope, setScope] = useState("unit");
  const [scopeId, setScopeId] = useState("");
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState("syllabus");
  const [pct, setPct] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(
    scopeId ? `${K.getDocuments}?scopeType=${scope}&scopeId=${encodeURIComponent(scopeId)}` : null,
    [scope, scopeId, n],
  );
  const act = useAction(() => setN((x) => x + 1));
  const rows = rowsOf(list.data, "items", "documents");
  const opts =
    scope === "programme" ? progs.options : scope === "competency" ? comps.options : units.options;

  async function attach(file: File | undefined) {
    if (!file) return;
    setErr("");
    if (file.size > 25 * 1024 * 1024) return setErr("A document can be at most 25 MB.");
    if (title.trim().length < 3) return setErr("Give the document a title first.");
    setPct(0);
    try {
      const up = await uploadMedia(file, null, setPct);
      await act.run(
        K.postDocuments,
        "POST",
        { scopeType: scope, scopeId, assetId: up.id, title: title.trim(), kind },
        "Document attached.",
      );
      setTitle("");
    } catch (e) {
      setErr((e as Error).message || "The file could not be sent.");
    } finally {
      setPct(null);
    }
  }

  return (
    <div className="space-y-4">
      <Banner>
        Keep the official curriculum documents next to what they describe: syllabus, scheme of work,
        assessment guide, occupational standard. Learners see the ones for their own programme and
        units.
      </Banner>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label="Attach to"
          value={scope}
          onChange={(v) => {
            setScope(v);
            setScopeId("");
          }}
          options={SCOPES}
        />
        <Choose1
          label="Which one?"
          value={scopeId}
          onChange={setScopeId}
          options={opts}
          none="Choose…"
          wide
        />
      </div>
      {canEdit && scopeId && (
        <Panel title="Attach a document">
          <Field label="Title" value={title} onChange={setTitle} max={160} />
          <Select label="Kind" value={kind} onChange={setKind} options={DOC_KINDS} />
          <label className="block text-sm font-medium">
            File (PDF, Word, PowerPoint or Excel, up to 25 MB)
            <input
              type="file"
              disabled={pct !== null}
              className="mt-1 block min-h-[44px] w-full text-sm"
              onChange={(e) => void attach(e.target.files?.[0])}
            />
          </label>
          {pct !== null && (
            <p role="status" className="text-xs">
              Sending… {pct}%
            </p>
          )}
          {err && <State tone="danger">{err}</State>}
          {act.err && <State tone="danger">{act.err}</State>}
          {act.msg && (
            <p role="status" className="text-sm text-green-800">
              {act.msg}
            </p>
          )}
        </Panel>
      )}
      {scopeId && (
        <Section title="Documents">
          <Loaded q={list}>
            {() =>
              rows.length === 0 ? (
                <Empty>No documents are attached here.</Empty>
              ) : (
                <ul className="space-y-2">
                  {rows.map((d) => (
                    <li
                      key={str(d.id)}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                    >
                      <span>
                        <span className="font-medium">{str(d.title)}</span>
                        <span className="block text-xs text-ink/60">
                          {DOC_KINDS.find((k) => k.id === str(d.kind))?.label ?? str(d.kind)} ·{" "}
                          {stamp(str(d.createdAt))}
                        </span>
                      </span>
                      {canEdit && (
                        <TwoStep
                          label="Remove"
                          sure="Yes, remove"
                          danger
                          onYes={() =>
                            void act.run(
                              K.deleteDocuments(str(d.id)),
                              "DELETE",
                              undefined,
                              "Removed.",
                            )
                          }
                        />
                      )}
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </Section>
      )}
    </div>
  );
}

export function MyDocumentsPanel() {
  const q = useGet<unknown>(K.getDocumentsMine);
  const rows = rowsOf(q.data, "items", "documents");
  return (
    <div className="space-y-4">
      <Banner>
        The official documents for your programme and units: syllabus, assessment guide and more.
      </Banner>
      <Loaded q={q}>
        {() => (
          <AutoTable
            caption="My curriculum documents"
            rows={rows.map((d) => ({
              Title: str(d.title),
              Kind: DOC_KINDS.find((k) => k.id === str(d.kind))?.label ?? str(d.kind),
              For: str(d.scopeName ?? d.scopeType),
              Added: stamp(str(d.createdAt)),
            }))}
            empty="No documents have been shared with you yet."
          />
        )}
      </Loaded>
    </div>
  );
}
