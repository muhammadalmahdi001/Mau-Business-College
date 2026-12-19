// A64 CMP — mapping a curriculum: what a graduate can do, which units teach it, which lessons and assessments cover it, and what must be learned first.
// Real routes (under /registry-cmp38): POST /programmes/:id/outcomes, POST /programme-outcomes/:id/map, POST /programme-outcomes/:id/unmap, GET /programmes/:id/outcome-coverage,
// POST /lessons/:id/outcomes, POST /lessons/:id/outcomes/remove, GET /lessons/:id/outcomes, GET /units/:id/outcome-gaps, POST /activity-outcomes, POST /activity-outcomes/remove,
// GET /outcomes/:id/activities, GET /units/:id/unmapped-assessments, POST /competencies/:id/prerequisites, POST /competencies/:id/prerequisites/remove,
// GET /competencies/:id/prerequisites, GET /programmes/:id/prerequisites, GET /competencies/:id/unmet.   Also reads GET /programmes and GET /competency-map/competencies.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, TwoStep } from "../ui56";
import { Banner, Empty, Segmented, asArr, num, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select, State } from "../ui60";
import { AutoTable, Choose1, useUnitOptions } from "../ui61";
import { Section } from "../ui62";
import { StudentFinder, type StudentRow } from "../enr64/enrShared";
import { K } from "./cmpRoutes";

export const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const LEVELS = ["remember", "understand", "apply", "analyze", "evaluate", "create"];
const COVER = [
  { id: "introduces", label: "Introduces it" },
  { id: "reinforces", label: "Reinforces it" },
  { id: "assesses", label: "Assesses it" },
];

export function useProgrammes() {
  const q = useGet<unknown>("/programmes");
  const options = rowsOf(q.data, "items", "programmes").map((p) => ({
    id: str(p.id),
    label: str(p.title ?? p.name),
  }));
  return { options, busy: q.busy };
}

export function useCompetencies() {
  const q = useGet<unknown>("/competency-map/competencies");
  const options = rowsOf(q.data, "items", "competencies").map((c) => ({
    id: str(c.id),
    label: `${str(c.code)}${str(c.code) ? " · " : ""}${str(c.name ?? c.title)}`,
  }));
  return { options, busy: q.busy };
}

export function ProgrammeOutcomesPanel() {
  const progs = useProgrammes();
  const units = useUnitOptions();
  const comps = useCompetencies();
  const [pid, setPid] = useState("");
  const [n, setN] = useState(0);
  const cov = useGet<unknown>(pid ? K.getProgrammesOutcomeCoverage(pid) : null, [pid, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [code, setCode] = useState("");
  const [statement, setStatement] = useState("");
  const [level, setLevel] = useState("apply");
  const [mapFor, setMapFor] = useState("");
  const [unit, setUnit] = useState("");
  const [weight, setWeight] = useState("3");
  const [comp, setComp] = useState("");
  const outcomes = rowsOf(cov.data, "outcomes", "items");
  const problem = !pid
    ? "Choose the programme."
    : !/^[A-Z]{1,4}-?\d{1,3}$/.test(code.trim())
      ? "Codes look like PLO-1 or PO3."
      : statement.trim().length < 15
        ? "State what a graduate can do (at least a sentence)."
        : "";
  return (
    <div className="space-y-4">
      <Banner>
        Programme outcomes say what a graduate of the whole programme can do. Link each one to the
        units that build it, so no outcome is left without teaching.
      </Banner>
      <Choose1
        label="Programme"
        value={pid}
        onChange={setPid}
        options={progs.options}
        none={progs.busy ? "Loading…" : "Choose a programme…"}
        wide
      />
      {pid && (
        <>
          <FormCard
            title="Add a programme outcome"
            submit="Add it"
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            disabled={!!problem}
            onSubmit={async () => {
              const ok = await act.run(
                K.postProgrammesOutcomes(pid),
                "POST",
                { code: code.trim(), statement: statement.trim(), level },
                "Outcome added.",
              );
              if (ok) {
                setCode("");
                setStatement("");
              }
            }}
          >
            {problem && <p className="text-xs text-ink/60">Adding is off because: {problem}</p>}
            <Field label="Code" value={code} onChange={setCode} placeholder="PLO-1" max={8} />
            <Field
              label="A graduate can…"
              value={statement}
              onChange={setStatement}
              area
              rows={2}
            />
            <Select
              label="Level of thinking"
              value={level}
              onChange={setLevel}
              options={LEVELS.map((l) => ({ id: l, label: l }))}
            />
          </FormCard>
          <Section title="Outcomes and the units that teach them">
            <Loaded q={cov}>
              {() =>
                outcomes.length === 0 ? (
                  <Empty>No outcomes yet.</Empty>
                ) : (
                  <ul className="space-y-3">
                    {outcomes.map((o) => {
                      const id = str(o.id);
                      const mapped = asArr<Rec>(o.units ?? o.mappings);
                      return (
                        <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-medium">
                              {str(o.code)} <span className="font-normal">{str(o.statement)}</span>
                            </span>
                            <span
                              className={`text-xs ${mapped.length ? "text-green-800" : "text-red-700"}`}
                            >
                              {mapped.length ? `${mapped.length} unit(s)` : "Not taught anywhere"}
                            </span>
                          </div>
                          {mapped.length > 0 && (
                            <ul className="mt-2 space-y-1 text-xs">
                              {mapped.map((m) => (
                                <li
                                  key={str(m.unitId)}
                                  className="flex flex-wrap items-center justify-between gap-2"
                                >
                                  <span>
                                    {str(m.unitCode ?? m.unitId)} {str(m.unitTitle)} · weight{" "}
                                    {num(m.weight)}
                                  </span>
                                  <TwoStep
                                    label="Unlink"
                                    sure="Yes, unlink"
                                    danger
                                    onYes={() =>
                                      void act.run(
                                        K.postProgrammeOutcomesUnmap(id),
                                        "POST",
                                        { unitId: str(m.unitId) },
                                        "Unlinked.",
                                      )
                                    }
                                  />
                                </li>
                              ))}
                            </ul>
                          )}
                          {mapFor === id ? (
                            <div className="mt-2 space-y-2 border-t border-line pt-2">
                              <Choose1
                                label="Unit"
                                value={unit}
                                onChange={setUnit}
                                options={units.options}
                                none="Choose a unit…"
                                wide
                              />
                              <Select
                                label="How much it contributes (1 to 5)"
                                value={weight}
                                onChange={setWeight}
                                options={["1", "2", "3", "4", "5"].map((w) => ({
                                  id: w,
                                  label: w,
                                }))}
                              />
                              <Choose1
                                label="Competency (optional)"
                                value={comp}
                                onChange={setComp}
                                options={comps.options}
                                none="None"
                                wide
                              />
                              <div className="flex gap-2">
                                <Go
                                  busy={act.busy}
                                  disabled={!unit}
                                  onClick={async () => {
                                    if (
                                      await act.run(
                                        K.postProgrammeOutcomesMap(id),
                                        "POST",
                                        {
                                          unitId: unit,
                                          weight: Number(weight),
                                          ...(comp ? { competencyId: comp } : {}),
                                        },
                                        "Linked.",
                                      )
                                    ) {
                                      setMapFor("");
                                      setUnit("");
                                      setComp("");
                                    }
                                  }}
                                >
                                  Link the unit
                                </Go>
                                <Go quiet onClick={() => setMapFor("")}>
                                  Cancel
                                </Go>
                              </div>
                            </div>
                          ) : (
                            <Go quiet onClick={() => setMapFor(id)}>
                              Link a unit
                            </Go>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )
              }
            </Loaded>
          </Section>
        </>
      )}
    </div>
  );
}

type Kind = "lesson" | "assessment";

export function UnitCoveragePanel() {
  const units = useUnitOptions();
  const [unitId, setUnitId] = useState("");
  const [n, setN] = useState(0);
  const gaps = useGet<unknown>(unitId ? K.getUnitsOutcomeGaps(unitId) : null, [unitId, n]);
  const unmapped = useGet<unknown>(unitId ? K.getUnitsUnmappedAssessments(unitId) : null, [
    unitId,
    n,
  ]);
  const act = useAction(() => setN((x) => x + 1));
  const [outcome, setOutcome] = useState("");
  const [kind, setKind] = useState<Kind>("lesson");
  const [ref, setRef] = useState("");
  const [cover, setCover] = useState("introduces");
  const acts = useGet<unknown>(outcome ? K.getOutcomesActivities(outcome) : null, [outcome, n]);
  const outs = rowsOf(gaps.data, "outcomes", "items");
  const un = rowsOf(unmapped.data, "items", "assessments");
  const list = rowsOf(acts.data, "items", "activities");
  const problem = !outcome
    ? "Choose the learning outcome."
    : ref.trim().length < 3
      ? "Paste the reference of the lesson or assessment."
      : "";
  return (
    <div className="space-y-4">
      <Banner>
        Check that every learning outcome of a unit is taught and assessed. Outcomes with no lesson
        or no assessment are listed as gaps.
      </Banner>
      <Choose1
        label="Unit"
        value={unitId}
        onChange={(v) => {
          setUnitId(v);
          setOutcome("");
        }}
        options={units.options}
        none="Choose a unit…"
        wide
      />
      {unitId && (
        <>
          <Loaded q={gaps}>
            {() => (
              <div className="space-y-3">
                <Tally
                  items={[
                    { k: "Outcomes", v: outs.length },
                    {
                      k: "Not taught",
                      v: outs.filter((o) => num(o.lessons ?? o.lessonCount) === 0).length,
                      tone: outs.some((o) => num(o.lessons ?? o.lessonCount) === 0) ? "warn" : "ok",
                    },
                    {
                      k: "Not assessed",
                      v: outs.filter((o) => num(o.assessments ?? o.assessmentCount) === 0).length,
                      tone: outs.some((o) => num(o.assessments ?? o.assessmentCount) === 0)
                        ? "warn"
                        : "ok",
                    },
                  ]}
                />
                <AutoTable
                  caption="Outcomes"
                  rows={outs.map((o) => ({
                    Outcome: str(o.code ?? o.statement).slice(0, 60),
                    Taught: num(o.lessons ?? o.lessonCount),
                    Assessed: num(o.assessments ?? o.assessmentCount),
                    Gap:
                      num(o.lessons ?? o.lessonCount) === 0 ||
                      num(o.assessments ?? o.assessmentCount) === 0
                        ? "Yes"
                        : "",
                  }))}
                  empty="This unit has no learning outcomes."
                />
              </div>
            )}
          </Loaded>
          <Section title="Assessments that test no outcome">
            <Loaded q={unmapped}>
              {() => (
                <AutoTable
                  caption="Unmapped assessments"
                  rows={un.map((a) => ({ Assessment: str(a.title), Type: str(a.type) }))}
                  empty="Every assessment is linked to an outcome."
                />
              )}
            </Loaded>
          </Section>
          <FormCard
            title="Link an outcome to a lesson or assessment"
            submit="Link it"
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            disabled={!!problem}
            onSubmit={async () => {
              const ok =
                kind === "lesson"
                  ? await act.run(
                      K.postLessonsOutcomes(ref.trim()),
                      "POST",
                      { learningOutcomeId: outcome, coverage: cover },
                      "Linked.",
                    )
                  : await act.run(
                      K.postActivityOutcomes,
                      "POST",
                      { activityType: kind, activityId: ref.trim(), learningOutcomeId: outcome },
                      "Linked.",
                    );
              if (ok) setRef("");
            }}
          >
            {problem && <p className="text-xs text-ink/60">Linking is off because: {problem}</p>}
            <Choose1
              label="Learning outcome"
              value={outcome}
              onChange={setOutcome}
              options={outs.map((o) => ({
                id: str(o.id),
                label: `${str(o.code)} ${str(o.statement)}`.trim().slice(0, 100),
              }))}
              none="Choose an outcome…"
              wide
            />
            <Segmented<Kind>
              name="cmp-kind"
              value={kind}
              onChange={setKind}
              options={[
                { id: "lesson", label: "A lesson" },
                { id: "assessment", label: "An assessment" },
              ]}
            />
            <Field
              label={kind === "lesson" ? "Lesson reference" : "Assessment reference"}
              value={ref}
              onChange={setRef}
              hint="Copy it from the address of the lesson or assessment page."
            />
            {kind === "lesson" && (
              <Select
                label="How the lesson relates to it"
                value={cover}
                onChange={setCover}
                options={COVER}
              />
            )}
          </FormCard>
          {outcome && (
            <Section title="What is linked to this outcome">
              <Loaded q={acts}>
                {() =>
                  list.length === 0 ? (
                    <Empty>Nothing is linked to this outcome yet.</Empty>
                  ) : (
                    <ul className="space-y-1 text-sm">
                      {list.map((a, i) => (
                        <li
                          key={i}
                          className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2"
                        >
                          <span>
                            {str(a.activityType)}: {str(a.title ?? a.activityId).slice(0, 50)}
                          </span>
                          <TwoStep
                            label="Unlink"
                            sure="Yes, unlink"
                            danger
                            onYes={() =>
                              void act.run(
                                str(a.activityType) === "lesson"
                                  ? K.postLessonsOutcomesRemove(str(a.activityId))
                                  : K.postActivityOutcomesRemove,
                                "POST",
                                str(a.activityType) === "lesson"
                                  ? { learningOutcomeId: outcome }
                                  : {
                                      activityType: str(a.activityType),
                                      activityId: str(a.activityId),
                                      learningOutcomeId: outcome,
                                    },
                                "Unlinked.",
                              )
                            }
                          />
                        </li>
                      ))}
                    </ul>
                  )
                }
              </Loaded>
            </Section>
          )}
          <LessonOutcomes />
        </>
      )}
    </div>
  );
}

function LessonOutcomes() {
  const [ref, setRef] = useState("");
  const q = useGet<unknown>(ref.trim().length >= 10 ? K.getLessonsOutcomes(ref.trim()) : null, [
    ref,
  ]);
  const rows = rowsOf(q.data, "items", "outcomes");
  return (
    <Panel title="What does a lesson cover?" note="Paste a lesson’s reference to see its outcomes.">
      <Field label="Lesson reference" value={ref} onChange={setRef} />
      {ref.trim().length >= 10 && (
        <Loaded q={q}>
          {() => (
            <AutoTable
              caption="Outcomes of this lesson"
              rows={rows.map((o) => ({
                Outcome: str(o.code ?? o.learningOutcomeId),
                Statement: str(o.statement).slice(0, 80),
                Coverage: str(o.coverage),
              }))}
              empty="This lesson covers no outcome."
            />
          )}
        </Loaded>
      )}
    </Panel>
  );
}

export function PrerequisitesPanel() {
  const comps = useCompetencies();
  const progs = useProgrammes();
  const [cid, setCid] = useState("");
  const [req, setReq] = useState("");
  const [min, setMin] = useState("competent");
  const [n, setN] = useState(0);
  const chain = useGet<unknown>(cid ? K.getCompetenciesPrerequisites(cid) : null, [cid, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [pid, setPid] = useState("");
  const prog = useGet<unknown>(pid ? K.getProgrammesPrerequisites(pid) : null, [pid]);
  const [student, setStudent] = useState<StudentRow | null>(null);
  const unmet = useGet<unknown>(
    cid && student ? `${K.getCompetenciesUnmet(cid)}?studentId=${student.id}` : null,
    [cid, student?.id],
  );
  const edges = rowsOf(chain.data, "items", "prerequisites", "chain");
  const pr = rowsOf(prog.data, "items", "edges", "prerequisites");
  const un = rowsOf(unmet.data, "items", "unmet");
  const problem = !cid
    ? "Choose the competency."
    : !req
      ? "Choose what must be learned first."
      : req === cid
        ? "A competency cannot be its own prerequisite."
        : "";
  return (
    <div className="space-y-4">
      <Banner>
        Some competencies need others first. Set what must come before, and the level needed. The
        system refuses a loop, such as A needing B and B needing A.
      </Banner>
      <Choose1
        label="Competency"
        value={cid}
        onChange={setCid}
        options={comps.options}
        none={comps.busy ? "Loading…" : "Choose a competency…"}
        wide
      />
      {cid && (
        <>
          <FormCard
            title="Add a prerequisite"
            submit="Add it"
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            disabled={!!problem}
            onSubmit={async () => {
              const ok = await act.run(
                K.postCompetenciesPrerequisites(cid),
                "POST",
                { requiresId: req, minLevel: min },
                "Added.",
              );
              if (ok) setReq("");
            }}
          >
            {problem && <p className="text-xs text-ink/60">Adding is off because: {problem}</p>}
            <Choose1
              label="Must be learned first"
              value={req}
              onChange={setReq}
              options={comps.options.filter((c) => c.id !== cid)}
              none="Choose…"
              wide
            />
            <Select
              label="At least this level"
              value={min}
              onChange={setMin}
              options={[
                { id: "developing", label: "Developing" },
                { id: "competent", label: "Competent" },
                { id: "advanced", label: "Advanced" },
              ]}
            />
          </FormCard>
          <Section title="What comes before it">
            <Loaded q={chain}>
              {() =>
                edges.length === 0 ? (
                  <Empty>Nothing needs to come first.</Empty>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {edges.map((e, i) => (
                      <li
                        key={i}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2"
                      >
                        <span>
                          {str(e.requiresName ?? e.name ?? e.requiresId)}{" "}
                          <span className="text-xs text-ink/60">
                            at least {str(e.minLevel, "competent")}
                          </span>
                        </span>
                        <TwoStep
                          label="Remove"
                          sure="Yes, remove"
                          danger
                          onYes={() =>
                            void act.run(
                              K.postCompetenciesPrerequisitesRemove(cid),
                              "POST",
                              { requiresId: str(e.requiresId ?? e.id) },
                              "Removed.",
                            )
                          }
                        />
                      </li>
                    ))}
                  </ul>
                )
              }
            </Loaded>
          </Section>
          <Section title="What a learner is still missing">
            <StudentFinder value={student} onChange={setStudent} />
            {student && (
              <Loaded q={unmet}>
                {() =>
                  un.length === 0 ? (
                    <State tone="ok">{student.name} has met every prerequisite.</State>
                  ) : (
                    <AutoTable
                      caption="Not met yet"
                      rows={un.map((u) => ({
                        Competency: str(u.name ?? u.competencyId),
                        Needs: str(u.minLevel),
                        "Has now": str(u.currentLevel, "nothing yet"),
                      }))}
                    />
                  )
                }
              </Loaded>
            )}
          </Section>
        </>
      )}
      <Section title="The whole programme at a glance">
        <Choose1
          label="Programme"
          value={pid}
          onChange={setPid}
          options={progs.options}
          none="Choose a programme…"
          wide
        />
        {pid && (
          <Loaded q={prog}>
            {() => (
              <AutoTable
                caption="Prerequisites in this programme"
                rows={pr.map((e) => ({
                  Competency: str(e.competencyName ?? e.competencyId).slice(0, 40),
                  "Needs first": str(e.requiresName ?? e.requiresId).slice(0, 40),
                  Level: str(e.minLevel),
                }))}
                empty="No prerequisites are set in this programme."
              />
            )}
          </Loaded>
        )}
      </Section>
    </div>
  );
}
