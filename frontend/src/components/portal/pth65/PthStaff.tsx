// A65 PTH — Learning-path rules for programme leads. Real routes (under /registry-path42): GET /paths/:id/revisions, POST /paths/:id/revisions/:version/restore,
// GET /paths/:id/competency-gates, PUT /paths/:id/steps/:stepId/competency-gate, GET|PUT /paths/:id/diagnostic, GET|PUT /paths/:id/access-options,
// POST /certificates/revoke, GET /certificates/verify/:code, GET /paths/:id/rpl/:studentId. Paths come from GET /curriculum/programmes and GET /learning-paths/programme/:id.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go } from "../ui59";
import { FormCard, Select, TickGroup } from "../ui60";
import { AutoTable, Choose1, FactList } from "../ui61";
import { Section } from "../ui62";
import { StudentFinder } from "../enr64/enrShared";
import type { StudentRow } from "../enr64/enrShared";
import { useProgrammeCompetencies } from "../cmy65/CmyPanels";
import { P5 } from "./pthRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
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

export type PathInfo = {
  id: string;
  title: string;
  programmeId: string;
  steps: { id: string; unitId: string; order: number; title: string }[];
};
export function usePathChoice() {
  const progs = useGet<unknown>("/curriculum/programmes");
  const [prog, setProg] = useState("");
  const paths = useGet<unknown>(prog ? `/learning-paths/programme/${prog}` : null, [prog]);
  const [path, setPath] = useState("");
  const list: PathInfo[] = rowsOf(paths.data, "items", "paths").map((p) => ({
    id: str(p.id),
    title: str(p.title),
    programmeId: prog,
    steps: asArr<Rec>(p.steps)
      .map((s) => ({
        id: str(s.id),
        unitId: str(s.unitId),
        order: num(s.order),
        title: str(rec(s.unit).title) || str(rec(s.unit).code) || "Step",
      }))
      .sort((a, b) => a.order - b.order),
  }));
  const picker = (
    <div className="grid gap-2 sm:grid-cols-2">
      <Loaded q={progs}>
        {() => (
          <Choose1
            label="Programme"
            value={prog}
            onChange={(v) => {
              setProg(v);
              setPath("");
            }}
            options={rowsOf(progs.data, "items", "programmes").map((p) => ({
              id: str(p.id),
              label: str(p.title ?? p.name),
            }))}
            none="Choose a programme…"
          />
        )}
      </Loaded>
      {prog && (
        <Choose1
          label="Learning path"
          value={path}
          onChange={setPath}
          options={list.map((p) => ({ id: p.id, label: p.title }))}
          none={list.length ? "Choose a path…" : "This programme has no path"}
        />
      )}
    </div>
  );
  return { picker, path: list.find((p) => p.id === path) ?? null, prog };
}

function RevisionsPanel({ p }: { p: PathInfo }) {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(P5.getPathsRevisions(p.id), [p.id, n]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = rowsOf(q.data, "items", "revisions");
  const newest = Math.max(0, ...rows.map((r) => num(r.version)));
  return (
    <div className="space-y-3">
      <Status act={act} />
      <Banner tone="warn">
        Restoring puts the steps back in the order of that version. Learners already on the path
        keep their progress.
      </Banner>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No revision has been saved for this path.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li
                  key={str(r.id ?? r.version)}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                >
                  <span>
                    Version {num(r.version)} · {stamp(str(r.createdAt))}
                    <span className="block text-xs text-ink/60">{str(r.reason)}</span>
                  </span>
                  {num(r.version) === newest ? (
                    <StatusPill status="Current" />
                  ) : (
                    <TwoStep
                      label="Restore this version"
                      sure="Yes, restore it"
                      onYes={() =>
                        void act.run(
                          P5.postPathsRevisionsRestore(p.id, String(num(r.version))),
                          "POST",
                          {},
                          "Step order restored.",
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
    </div>
  );
}

const MIN_LEVELS = [
  { id: "", label: "Any level" },
  { id: "developing", label: "Developing" },
  { id: "competent", label: "Competent" },
  { id: "advanced", label: "Advanced" },
];
function GatesPanel({ p, prog }: { p: PathInfo; prog: string }) {
  const [n, setN] = useState(0);
  const gates = useGet<unknown>(P5.getPathsCompetencyGates(p.id), [p.id, n]);
  const comps = useProgrammeCompetencies(prog);
  const act = useAction(() => setN((x) => x + 1));
  const [step, setStep] = useState("");
  const [sel, setSel] = useState<string[]>([]);
  const [lvl, setLvl] = useState("");
  const rows = rowsOf(gates.data, "items", "gates");
  const problem = !step ? "Choose the step." : sel.length > 10 ? "At most 10 competencies." : "";
  return (
    <div className="space-y-3">
      <Status act={act} />
      <Banner>
        A learner cannot open a step until they hold every ticked competency. Tick none and save to
        remove the rule.
      </Banner>
      <Loaded q={gates}>
        {() =>
          rows.length === 0 ? (
            <Empty>No step has a competency rule.</Empty>
          ) : (
            <ul className="space-y-1 text-sm">
              {rows.map((g, i) => (
                <li key={i} className="rounded border border-line bg-white p-2">
                  {p.steps.find((s) => s.id === str(g.stepId))?.title ?? "Step"}:{" "}
                  {asArr<string>(g.competencyIds)
                    .map((id) => comps.options.find((o) => o.id === id)?.label ?? "Competency")
                    .join(", ")}
                  {str(g.minLevel) && ` (at least ${str(g.minLevel)})`}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <FormCard
        title="Set the rule for a step"
        submit="Save the rule"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          await act.run(
            P5.putPathsStepsCompetencyGate(p.id, step),
            "PUT",
            { competencyIds: sel, minLevel: lvl || undefined },
            "Rule saved.",
          );
        }}
      >
        {problem && <p className="text-xs text-ink/60">Saving is off because: {problem}</p>}
        <Select
          label="Step"
          value={step}
          onChange={setStep}
          options={p.steps.map((s) => ({ id: s.id, label: `${s.order}. ${s.title}` }))}
          none="Choose a step…"
        />
        <TickGroup
          legend="Competencies needed"
          value={sel}
          onChange={setSel}
          options={comps.options}
        />
        <Select label="Lowest level accepted" value={lvl} onChange={setLvl} options={MIN_LEVELS} />
      </FormCard>
    </div>
  );
}

type Q = { id: string; unitId: string; prompt: string; options: string[]; answer: number };
function DiagnosticPanel({ p }: { p: PathInfo }) {
  const act = useAction();
  const [qs, setQs] = useState<Q[]>([]);
  const [skip, setSkip] = useState("80");
  const [fast, setFast] = useState("50");
  const upd = (i: number, patch: Partial<Q>) =>
    setQs((a) => a.map((q, j) => (i === j ? { ...q, ...patch } : q)));
  const bad = (q: Q) =>
    q.prompt.trim().length < 3
      ? "needs a question"
      : q.options.filter((o) => o.trim()).length < 2
        ? "needs at least 2 options"
        : !q.unitId
          ? "needs a unit"
          : !q.options[q.answer]?.trim()
            ? "pick the right answer"
            : "";
  const skipN = Number(skip),
    fastN = Number(fast);
  const problem =
    qs.length === 0
      ? "Add at least one question."
      : qs.length > 60
        ? "At most 60 questions."
        : qs.map((q, i) => (bad(q) ? `Question ${i + 1} ${bad(q)}.` : "")).find(Boolean) ||
          (!(skipN > 0 && skipN <= 100 && fastN > 0 && fastN <= 100)
            ? "Percentages must be between 1 and 100."
            : fastN >= skipN
              ? "The fast-track level must be lower than the skip level."
              : "");
  return (
    <div className="space-y-3">
      <Status act={act} />
      <Banner tone="warn">
        Saving replaces the whole diagnostic. The answers are kept on the server and never shown to
        learners. Existing questions cannot be read back, so retype the full set.
      </Banner>
      <ol className="space-y-3">
        {qs.map((q, i) => (
          <li key={i} className="space-y-2 rounded border border-line bg-white p-3">
            <Select
              label={`Question ${i + 1}: unit it tests`}
              value={q.unitId}
              onChange={(v) => upd(i, { unitId: v })}
              options={p.steps.map((s) => ({ id: s.unitId, label: s.title }))}
              none="Choose a unit…"
            />
            <Field
              label="Question"
              value={q.prompt}
              onChange={(v) => upd(i, { prompt: v })}
              max={400}
            />
            <fieldset>
              <legend className="text-sm font-medium">Options. Tick the right one.</legend>
              {q.options.map((o, k) => (
                <div key={k} className="flex items-end gap-2">
                  <input
                    type="radio"
                    className="mb-3 h-5 w-5"
                    name={`ans-${i}`}
                    aria-label={`Option ${k + 1} is correct`}
                    checked={q.answer === k}
                    onChange={() => upd(i, { answer: k })}
                  />
                  <div className="flex-1">
                    <Field
                      label={`Option ${k + 1}`}
                      value={o}
                      onChange={(v) =>
                        upd(i, { options: q.options.map((x, m) => (m === k ? v : x)) })
                      }
                      max={200}
                    />
                  </div>
                </div>
              ))}
              <div className="flex gap-2">
                {q.options.length < 6 && (
                  <Go quiet onClick={() => upd(i, { options: [...q.options, ""] })}>
                    Add an option
                  </Go>
                )}
                {q.options.length > 2 && (
                  <Go
                    quiet
                    onClick={() =>
                      upd(i, {
                        options: q.options.slice(0, -1),
                        answer: Math.min(q.answer, q.options.length - 2),
                      })
                    }
                  >
                    Remove the last option
                  </Go>
                )}
              </div>
            </fieldset>
            {bad(q) && <p className="text-xs text-ink/60">This question {bad(q)}.</p>}
            <TwoStep
              label="Remove this question"
              sure="Yes, remove it"
              danger
              onYes={() => setQs((a) => a.filter((_, j) => j !== i))}
            />
          </li>
        ))}
      </ol>
      <Go
        quiet
        onClick={() =>
          setQs((a) => [
            ...a,
            {
              id: `q${a.length + 1}-${Date.now().toString(36).slice(-4)}`,
              unitId: "",
              prompt: "",
              options: ["", ""],
              answer: 0,
            },
          ])
        }
      >
        Add a question
      </Go>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Skip a unit at or above (%)" type="number" value={skip} onChange={setSkip} />
        <Field
          label="Fast-track a unit at or above (%)"
          type="number"
          value={fast}
          onChange={setFast}
        />
      </div>
      {problem && <p className="text-xs text-ink/60">Saving is off because: {problem}</p>}
      <Go
        busy={act.busy}
        disabled={!!problem}
        onClick={() =>
          void act.run(
            P5.putPathsDiagnostic(p.id),
            "PUT",
            {
              questions: qs.map((q) => ({
                id: q.id,
                unitId: q.unitId,
                prompt: q.prompt.trim(),
                options: q.options.map((o) => o.trim()).filter(Boolean),
                answer: q.answer,
              })),
              skipAtPct: skipN,
              fastTrackAtPct: fastN,
            },
            "Diagnostic saved.",
          )
        }
      >
        Save the diagnostic
      </Go>
    </div>
  );
}

function AccessPanel({ p }: { p: PathInfo }) {
  const q = useGet<unknown>(P5.getPathsAccessOptions(p.id), [p.id]);
  const act = useAction();
  const [f, setF] = useState({
    extra: "1",
    textOnly: false,
    captions: false,
    largePrint: false,
    noTimed: false,
    audio: false,
    alt: "",
  });
  const [loaded, setLoaded] = useState("");
  if (q.data && loaded !== p.id) {
    const d = rec(q.data);
    setLoaded(p.id);
    setF({
      extra: String(num(d.extraTimeMultiplier) || 1),
      textOnly: bool(d.textOnly),
      captions: bool(d.captionsRequired),
      largePrint: bool(d.largePrint),
      noTimed: bool(d.noTimedSteps),
      audio: bool(d.audioDescriptions),
      alt: str(d.alternativeFormat),
    });
  }
  const x = Number(f.extra);
  const problem = !(x >= 1 && x <= 3) ? "Extra time is from 1 (none) to 3 (triple)." : "";
  const Tick = ({
    k,
    label,
  }: {
    k: "textOnly" | "captions" | "largePrint" | "noTimed" | "audio";
    label: string;
  }) => (
    <label className="flex min-h-[44px] items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={f[k]}
        onChange={(e) => setF({ ...f, [k]: e.target.checked })}
      />{" "}
      {label}
    </label>
  );
  return (
    <FormCard
      title="Options for every learner on this path"
      submit="Save options"
      busy={act.busy}
      disabled={!!problem}
      onSubmit={async () => {
        await act.run(
          P5.putPathsAccessOptions(p.id),
          "PUT",
          {
            extraTimeMultiplier: x,
            textOnly: f.textOnly,
            captionsRequired: f.captions,
            largePrint: f.largePrint,
            noTimedSteps: f.noTimed,
            audioDescriptions: f.audio,
            alternativeFormat: f.alt.trim() || undefined,
          },
          "Options saved.",
        );
      }}
    >
      <Status act={act} />
      {problem && <p className="text-xs text-ink/60">Saving is off because: {problem}</p>}
      <Field
        label="Extra time multiplier"
        type="number"
        value={f.extra}
        onChange={(v) => setF({ ...f, extra: v })}
        hint="1 to 3. A learner's own accommodation can only raise it."
      />
      <Tick k="textOnly" label="Text-only version" />
      <Tick k="captions" label="Captions required" />
      <Tick k="largePrint" label="Large print" />
      <Tick k="noTimed" label="No timed steps" />
      <Tick k="audio" label="Audio descriptions" />
      <Field
        label="Alternative format on request (optional)"
        value={f.alt}
        onChange={(v) => setF({ ...f, alt: v })}
        max={100}
      />
    </FormCard>
  );
}

function RplPanel({ p }: { p: PathInfo }) {
  const [stu, setStu] = useState<StudentRow | null>(null);
  const q = useGet<unknown>(stu ? P5.getPathsRplByIdStudentid(p.id, stu.id) : null, [
    stu?.id,
    p.id,
  ]);
  return (
    <div className="space-y-3">
      <Banner>Shows which steps this learner's recognised prior learning already covers.</Banner>
      <StudentFinder value={stu} onChange={setStu} />
      {stu && (
        <Loaded q={q}>
          {() =>
            Array.isArray(q.data) ? (
              <AutoTable rows={q.data as Rec[]} caption="Recognised prior learning" />
            ) : (
              <FactList data={q.data} />
            )
          }
        </Loaded>
      )}
    </div>
  );
}

export function PathStaffPanel() {
  const { picker, path, prog } = usePathChoice();
  const [tab, setTab] = useState("rev");
  const tabs = [
    ["rev", "Revisions"],
    ["gate", "Competency rules"],
    ["diag", "Diagnostic"],
    ["acc", "Access options"],
    ["rpl", "Prior learning"],
  ];
  return (
    <div className="space-y-4">
      {picker}
      {path && (
        <>
          <div role="tablist" aria-label="Path settings" className="flex flex-wrap gap-2">
            {tabs.map(([id, l]) => (
              <button
                key={id}
                role="tab"
                aria-selected={tab === id}
                className={`min-h-[44px] rounded border px-3 text-sm ${tab === id ? "border-forest bg-forest text-white" : "border-line bg-white"}`}
                onClick={() => setTab(id)}
              >
                {l}
              </button>
            ))}
          </div>
          {tab === "rev" && <RevisionsPanel p={path} />}
          {tab === "gate" && <GatesPanel p={path} prog={prog} />}
          {tab === "diag" && <DiagnosticPanel p={path} />}
          {tab === "acc" && <AccessPanel p={path} />}
          {tab === "rpl" && <RplPanel p={path} />}
        </>
      )}
    </div>
  );
}

export function CertificateCheckPanel({ canRevoke }: { canRevoke: boolean }) {
  const [code, setCode] = useState("");
  const [lookup, setLookup] = useState("");
  const v = useGet<unknown>(lookup ? P5.getCertificatesVerify(encodeURIComponent(lookup)) : null, [
    lookup,
  ]);
  const act = useAction(() => setLookup((x) => x));
  const [why, setWhy] = useState("");
  const rb = !code.trim()
    ? "Enter the certificate code."
    : why.trim().length < 10
      ? "Give the reason (10+ letters)."
      : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Field label="Certificate code" value={code} onChange={setCode} max={40} />
      <Go disabled={!code.trim()} onClick={() => setLookup(code.trim())}>
        Check this certificate
      </Go>
      {lookup && (
        <Loaded q={v}>{() => <FactList data={v.data} title="What the register says" />}</Loaded>
      )}
      {canRevoke && (
        <Section title="Revoke a certificate">
          <Banner tone="warn">
            A revoked certificate fails every future check. This cannot be undone here.
          </Banner>
          <Field label="Why it is revoked" value={why} onChange={setWhy} max={300} area />
          {rb && <p className="text-xs text-ink/60">Revoking is off because: {rb}</p>}
          <TwoStep
            label="Revoke it"
            sure="Yes, revoke this certificate"
            danger
            disabled={!!rb}
            onYes={async () => {
              if (
                await act.run(
                  P5.postCertificatesRevoke,
                  "POST",
                  { code: code.trim(), reason: why.trim() },
                  "Certificate revoked.",
                )
              ) {
                setWhy("");
                setLookup(code.trim() + " ");
              }
            }}
          />
        </Section>
      )}
    </div>
  );
}
