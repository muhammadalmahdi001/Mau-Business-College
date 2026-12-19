// A65 CMY — Competency catalogue, learner records and microcredentials. Real routes (under /competency): GET /programme/:programmeId, POST /, PATCH /:id, DELETE /:id,
// POST /records, GET /microcredentials, POST /microcredentials, POST /microcredentials/award, PATCH /records/:id/industry-verify (employer portal, not on this desk).
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep } from "../ui56";
import { Banner, Empty, asArr, str, type Rec } from "../ui57";
import { Go } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Choose1 } from "../ui61";
import { Section } from "../ui62";
import { StudentFinder } from "../enr64/enrShared";
import type { StudentRow } from "../enr64/enrShared";
import { useProgrammes } from "../cmp64/MapPanels";
import { K5 } from "./cmyRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const Status = ({ act }: { act: { msg: string; err: string } }) => (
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

export function useProgrammeCompetencies(programmeId: string, bump = 0) {
  const q = useGet<unknown>(programmeId ? K5.getProgramme(programmeId) : null, [programmeId, bump]);
  const rows = rowsOf(q.data, "items", "competencies");
  return { q, rows, options: rows.map((c) => ({ id: str(c.id), label: str(c.name) })) };
}

export function CatalogueEditor() {
  const progs = useProgrammes();
  const [prog, setProg] = useState("");
  const [n, setN] = useState(0);
  const comps = useProgrammeCompetencies(prog, n);
  const act = useAction(() => setN((x) => x + 1));
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [edit, setEdit] = useState<{ id: string; name: string; desc: string } | null>(null);
  const addBad = !prog
    ? "Choose the programme."
    : name.trim().length < 2
      ? "Name the competency (2+ letters)."
      : "";
  const editBad = edit && edit.name.trim().length < 2 ? "A name needs 2+ letters." : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Choose1
        label="Programme"
        value={prog}
        onChange={(v) => {
          setProg(v);
          setEdit(null);
        }}
        options={progs.options}
        none="Choose a programme…"
        wide
      />
      {prog && (
        <>
          <Loaded q={comps.q}>
            {() =>
              comps.rows.length === 0 ? (
                <Empty>This programme has no competencies yet.</Empty>
              ) : (
                <ul className="space-y-2">
                  {comps.rows.map((c) => {
                    const units = asArr<Rec>(c.units);
                    return (
                      <li
                        key={str(c.id)}
                        className="rounded border border-line bg-white p-3 text-sm"
                      >
                        {edit?.id === str(c.id) ? (
                          <div className="space-y-2">
                            <Field
                              label="Name"
                              value={edit.name}
                              onChange={(v) => setEdit({ ...edit, name: v })}
                            />
                            <Field
                              label="What it means"
                              value={edit.desc}
                              onChange={(v) => setEdit({ ...edit, desc: v })}
                              area
                            />
                            {editBad && (
                              <p className="text-xs text-ink/60">
                                Saving is off because: {editBad}
                              </p>
                            )}
                            <div className="flex gap-2">
                              <Go
                                busy={act.busy}
                                disabled={!!editBad}
                                onClick={async () => {
                                  if (
                                    await act.run(
                                      K5.patchRoot(edit.id),
                                      "PATCH",
                                      {
                                        name: edit.name.trim(),
                                        description: edit.desc.trim() || null,
                                      },
                                      "Competency updated.",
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
                          <>
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <div className="font-medium">{str(c.name)}</div>
                                <div className="text-xs text-ink/70">{str(c.description)}</div>
                                <div className="mt-1 text-xs text-ink/60">
                                  Taught in:{" "}
                                  {units.length
                                    ? units
                                        .map((u) => `${str(u.code)} ${str(u.title)}`.trim())
                                        .join(", ")
                                    : "no unit yet"}
                                </div>
                              </div>
                              <div className="flex flex-wrap gap-2">
                                <Go
                                  quiet
                                  onClick={() =>
                                    setEdit({
                                      id: str(c.id),
                                      name: str(c.name),
                                      desc: str(c.description),
                                    })
                                  }
                                >
                                  Edit
                                </Go>
                                <TwoStep
                                  label="Delete"
                                  sure="Yes, delete it"
                                  danger
                                  onYes={() =>
                                    void act.run(
                                      K5.deleteRoot(str(c.id)),
                                      "DELETE",
                                      undefined,
                                      "Competency deleted.",
                                    )
                                  }
                                />
                              </div>
                            </div>
                            {units.length > 0 && (
                              <p className="mt-1 text-xs text-ink/60">
                                A competency with learner records or evidence cannot be deleted; the
                                system will say so.
                              </p>
                            )}
                          </>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )
            }
          </Loaded>
          <FormCard
            title="Add a competency"
            submit="Add"
            busy={act.busy}
            disabled={!!addBad}
            onSubmit={async () => {
              if (
                await act.run(
                  K5.postRoot,
                  "POST",
                  { programmeId: prog, name: name.trim(), description: desc.trim() || undefined },
                  "Competency added.",
                )
              ) {
                setName("");
                setDesc("");
              }
            }}
          >
            {addBad && <p className="text-xs text-ink/60">Adding is off because: {addBad}</p>}
            <Field label="Name" value={name} onChange={setName} max={200} />
            <Field label="What it means" value={desc} onChange={setDesc} area />
          </FormCard>
        </>
      )}
    </div>
  );
}

const LEVELS = [
  { id: "auto", label: "Pick from the score" },
  { id: "developing", label: "Developing" },
  { id: "competent", label: "Competent" },
  { id: "advanced", label: "Advanced" },
];
export function RecordPanel() {
  const progs = useProgrammes();
  const [stu, setStu] = useState<StudentRow | null>(null);
  const [prog, setProg] = useState("");
  const comps = useProgrammeCompetencies(prog);
  const act = useAction();
  const [comp, setComp] = useState("");
  const [level, setLevel] = useState("auto");
  const [score, setScore] = useState("");
  const [ev, setEv] = useState("");
  const sc = score.trim() === "" ? undefined : Number(score);
  const problem = !stu
    ? "Find the learner."
    : !comp
      ? "Choose the competency."
      : level === "auto" && sc == null
        ? "To pick the level from a score, enter the score."
        : sc != null && !(sc >= 0 && sc <= 100)
          ? "The score must be between 0 and 100."
          : "";
  return (
    <FormCard
      title="Record what a learner can do"
      submit="Save the record"
      busy={act.busy}
      disabled={!!problem}
      onSubmit={async () => {
        if (
          await act.run(
            K5.postRecords,
            "POST",
            {
              studentId: stu!.id,
              competencyId: comp,
              level,
              assessmentScore: sc,
              evidenceSummary: ev.trim() || undefined,
            },
            "Record saved. Your sign-off is attached to it.",
          )
        ) {
          setEv("");
          setScore("");
        }
      }}
    >
      <Banner>
        Your name is attached as the person who verified it. Record only what you have seen.
      </Banner>
      <Status act={act} />
      {problem && <p className="text-xs text-ink/60">Saving is off because: {problem}</p>}
      <StudentFinder value={stu} onChange={setStu} />
      <Choose1
        label="Programme"
        value={prog}
        onChange={(v) => {
          setProg(v);
          setComp("");
        }}
        options={progs.options}
        none="Choose a programme…"
        wide
      />
      {prog && (
        <Select
          label="Competency"
          value={comp}
          onChange={setComp}
          options={comps.options}
          none="Choose…"
        />
      )}
      <Select label="Level reached" value={level} onChange={setLevel} options={LEVELS} />
      <Field label="Score out of 100 (optional)" type="number" value={score} onChange={setScore} />
      <Field label="Evidence you saw" value={ev} onChange={setEv} area />
    </FormCard>
  );
}

export function MicroPanel({ canCreate }: { canCreate: boolean }) {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(K5.getMicrocredentials, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const progs = useProgrammes();
  const [prog, setProg] = useState("");
  const comps = useProgrammeCompetencies(prog);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [comp, setComp] = useState("");
  const [stu, setStu] = useState<StudentRow | null>(null);
  const [mc, setMc] = useState("");
  const rows = rowsOf(q.data, "items", "microcredentials");
  const addBad = name.trim().length < 2 ? "Name the credential (2+ letters)." : "";
  const awardBad = !stu ? "Find the learner." : !mc ? "Choose the credential." : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Section title="Credentials on offer">
        <Loaded q={q}>
          {() =>
            rows.length === 0 ? (
              <Empty>No microcredential has been created.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {rows.map((m) => (
                  <li key={str(m.id)} className="rounded border border-line bg-white p-2">
                    <span className="font-medium">{str(m.name)}</span>{" "}
                    <span className="text-xs text-ink/70">{str(m.description)}</span>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Award a credential to a learner"
        submit="Award it"
        busy={act.busy}
        disabled={!!awardBad}
        onSubmit={async () => {
          if (
            await act.run(
              K5.postMicrocredentialsAward,
              "POST",
              { studentId: stu!.id, microcredentialId: mc },
              "Credential awarded.",
            )
          )
            setMc("");
        }}
      >
        {awardBad && <p className="text-xs text-ink/60">Awarding is off because: {awardBad}</p>}
        <StudentFinder value={stu} onChange={setStu} />
        <Select
          label="Credential"
          value={mc}
          onChange={setMc}
          options={rows.map((m) => ({ id: str(m.id), label: str(m.name) }))}
          none="Choose…"
        />
      </FormCard>
      {canCreate && (
        <FormCard
          title="Create a credential"
          submit="Create"
          busy={act.busy}
          disabled={!!addBad}
          onSubmit={async () => {
            if (
              await act.run(
                K5.postMicrocredentials,
                "POST",
                {
                  name: name.trim(),
                  description: desc.trim() || undefined,
                  competencyId: comp || undefined,
                },
                "Credential created.",
              )
            ) {
              setName("");
              setDesc("");
              setComp("");
            }
          }}
        >
          {addBad && <p className="text-xs text-ink/60">Creating is off because: {addBad}</p>}
          <Field label="Name" value={name} onChange={setName} max={200} />
          <Field label="What it proves" value={desc} onChange={setDesc} area />
          <Choose1
            label="Tied to a competency in programme (optional)"
            value={prog}
            onChange={setProg}
            options={progs.options}
            none="Not tied to a competency"
            wide
          />
          {prog && (
            <Select
              label="Competency"
              value={comp}
              onChange={setComp}
              options={comps.options}
              none="Choose…"
            />
          )}
        </FormCard>
      )}
      <p className="text-xs text-ink/60">
        <StatusPill status="Note" /> Employers verify records from the employer portal.
      </p>
    </div>
  );
}
