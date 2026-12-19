// A65 MDL — Early-warning model (completion prediction). Real routes (under /registry-ana42): POST /model/train, GET /model/runs, GET /model/live-validation, GET /monitoring,
// GET /scores, GET /scores/student/:id, POST /fairness, GET /fairness, POST /fairness/:id/decision.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, Meter, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, asArr, num, rec, str, type Rec } from "../ui57";
import { Go, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable, FactList, Choose1, nice } from "../ui61";
import { Section } from "../ui62";
import { StudentFinder } from "../enr64/enrShared";
import type { StudentRow } from "../enr64/enrShared";
import { useProgrammes } from "../cmp64/MapPanels";
import { M5 } from "./mdlRoutes";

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
const pct = (v: unknown) => `${Math.round(num(v) * 100)}%`;
const bandTone = (b: string) => (/high/i.test(b) ? "danger" : /med|mod/i.test(b) ? "warn" : "ok");
const LIMITS_NOTE =
  "A score is a prompt to talk to the learner, not a verdict. It only sees what the system records.";

export function ModelPanel() {
  const [n, setN] = useState(0);
  const runs = useGet<unknown>(M5.getModelRuns, [n]);
  const live = useGet<unknown>(M5.getModelLiveValidation, [n]);
  const mon = useGet<unknown>(M5.getMonitoring, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = rowsOf(runs.data, "items", "runs");
  const m = rec(mon.data);
  const issues = asArr<string>(m.issues);
  return (
    <div className="space-y-4">
      <Banner tone="warn">
        Training uses the records of past learners and makes a new version. The new version becomes
        active only if it passes the held-out check.
      </Banner>
      <Status act={act} />
      <div className="flex flex-wrap items-center gap-3">
        <TwoStep
          label="Train a new version"
          sure="Yes, train it now"
          onYes={() =>
            void act.run(
              M5.postModelTrain,
              "POST",
              {},
              "A new version was trained. See the list below for its result.",
            )
          }
        />
      </div>
      <Section title="How the active model is doing">
        <Loaded q={mon}>
          {() => (
            <div className="space-y-2">
              <Tally
                items={[
                  {
                    k: "Status",
                    v: nice(str(m.status) || "unknown"),
                    tone: /ok|healthy/i.test(str(m.status)) ? "ok" : "warn",
                  },
                  { k: "Version", v: str(m.modelVersion) || "—" },
                  { k: "Learners checked", v: num(m.learnersChecked) },
                ]}
              />
              {issues.length > 0 && (
                <ul className="list-disc pl-5 text-sm text-red-700">
                  {issues.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              )}
              {str(m.driftNote) && <p className="text-sm text-ink/70">{str(m.driftNote)}</p>}
              {m.drift != null && (
                <FactList data={m.drift} title="Has learner data drifted from the training data?" />
              )}
            </div>
          )}
        </Loaded>
      </Section>
      <Section title="Check against what really happened">
        <Loaded q={live}>{() => <FactList data={live.data} skip={["modelVersion"]} />}</Loaded>
      </Section>
      <Section title="Versions">
        <Loaded q={runs}>
          {() =>
            rows.length === 0 ? (
              <Empty>No model has been trained yet.</Empty>
            ) : (
              <AutoTable
                rows={rows}
                caption="Model versions"
                skip={["weights", "standardisation", "featureStats", "id", "kind"]}
              />
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

export function ScoresPanel() {
  const progs = useProgrammes();
  const [prog, setProg] = useState("");
  const [limit, setLimit] = useState("50");
  const lim = Math.max(1, Math.min(500, Number(limit) || 50));
  const q = useGet<unknown>(
    `${M5.getScores}?limit=${lim}${prog ? `&programmeId=${encodeURIComponent(prog)}` : ""}`,
    [prog, lim],
  );
  const [stu, setStu] = useState<StudentRow | null>(null);
  const one = useGet<unknown>(stu ? M5.getScoresStudent(stu.id) : null, [stu?.id]);
  const body = rec(q.data);
  const rows = rowsOf(q.data, "items", "scores", "learners");
  const d = rec(one.data);
  const factors = asArr<Rec>(d.factors);
  return (
    <div className="space-y-4">
      <Banner>{LIMITS_NOTE}</Banner>
      <Section title="Learners most likely not to finish">
        <div className="grid gap-2 sm:grid-cols-2">
          <Select
            label="Programme"
            value={prog}
            onChange={setProg}
            options={progs.options}
            none="All programmes"
          />
          <Field
            label="Show up to"
            type="number"
            value={limit}
            onChange={setLimit}
            hint="1 to 500"
          />
        </div>
        <Loaded q={q}>
          {() =>
            rows.length === 0 ? (
              <Empty>{str(body.message) || "No scores. The model may not be trained yet."}</Empty>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <caption className="sr-only">Scored learners</caption>
                  <thead>
                    <tr className="border-b border-line text-xs uppercase text-ink/60">
                      <th className="p-2">Learner</th>
                      <th className="p-2">Chance of not finishing</th>
                      <th className="p-2">Level</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <tr
                        key={str(r.studentId ?? r.id, String(i))}
                        className="border-b border-line"
                      >
                        <td className="p-2">
                          {str(r.name ?? r.studentName ?? r.studentNumber ?? r.studentId)}
                        </td>
                        <td className="p-2 w-56">
                          <Meter
                            value={Math.round(num(r.probability ?? r.risk) * 100)}
                            label="Score"
                            tone={bandTone(str(r.band)) as "danger" | "warn" | "ok"}
                          />
                        </td>
                        <td className="p-2">{nice(str(r.band))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          }
        </Loaded>
      </Section>
      <Section title="One learner and the reasons behind the score">
        <StudentFinder value={stu} onChange={setStu} />
        {stu && (
          <Loaded q={one}>
            {() => (
              <div className="space-y-2">
                <Tally
                  items={[
                    {
                      k: "Score",
                      v: pct(d.probability),
                      tone: bandTone(str(d.band)) as "danger" | "warn" | "ok",
                    },
                    { k: "Level", v: nice(str(d.band)) },
                    { k: "Model", v: str(d.modelVersion) },
                  ]}
                />
                {factors.length === 0 ? (
                  <Empty>No reasons were given.</Empty>
                ) : (
                  <AutoTable rows={factors} caption="What pushed the score up or down" />
                )}
                {str(d.limits) && <p className="text-xs text-ink/60">{str(d.limits)}</p>}
              </div>
            )}
          </Loaded>
        )}
      </Section>
    </div>
  );
}

const GROUPS = [
  { id: "programme", label: "Programme" },
  { id: "intake", label: "Intake" },
  { id: "studyMode", label: "Study mode" },
];
const DECISIONS = [
  { id: "accepted", label: "Accept the model as it is" },
  { id: "needs_work", label: "It needs work" },
  { id: "retire_model", label: "Retire this model" },
];
export function FairnessPanel() {
  const [n, setN] = useState(0);
  const hist = useGet<unknown>(M5.getFairness, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [group, setGroup] = useState("programme");
  const [last, setLast] = useState<Rec | null>(null);
  const [pick, setPick] = useState("");
  const [dec, setDec] = useState("accepted");
  const [note, setNote] = useState("");
  const rows = rowsOf(hist.data, "items", "reviews");
  const noteBad = dec !== "accepted" && note.trim().length < 10;
  const problem = !pick
    ? "Choose the review to decide on."
    : noteBad
      ? "Explain the decision in at least 10 letters."
      : "";
  return (
    <div className="space-y-4">
      <Banner>
        Compares how often the model is wrong for each group. Small groups are hidden. A gap is a
        reason to look closer, not proof of unfairness.
      </Banner>
      <Status act={act} />
      <FormCard
        title="Run a fairness check"
        submit="Run the check"
        busy={act.busy}
        onSubmit={async () => {
          const r = await act.run(M5.postFairness, "POST", { groupBy: group }, "Check finished.");
          if (r && typeof r === "object") {
            setLast(r as Rec);
            setN((x) => x + 1);
          }
        }}
      >
        <Select label="Compare by" value={group} onChange={setGroup} options={GROUPS} />
      </FormCard>
      {last && (
        <Section title="Result of this check">
          <Tally
            items={[
              { k: "Model", v: str(last.modelVersion) },
              { k: "Held-out learners", v: num(last.heldOutLearners) },
              {
                k: "Hidden small groups",
                v: asArr(last.hiddenSmallGroups).length || num(last.hiddenSmallGroups),
              },
            ]}
          />
          <AutoTable rows={asArr<Rec>(last.groups)} caption="Error rates by group" />
          {asArr<unknown>(last.flags).length > 0 && (
            <ul className="list-disc pl-5 text-sm text-red-700">
              {asArr<unknown>(last.flags).map((f, i) => (
                <li key={i}>
                  {typeof f === "string"
                    ? f
                    : Object.values(rec(f))
                        .map((x) => str(x))
                        .join(" · ")}
                </li>
              ))}
            </ul>
          )}
          {str(last.limits) && <p className="text-xs text-ink/60">{str(last.limits)}</p>}
        </Section>
      )}
      <Section title="Earlier checks">
        <Loaded q={hist}>
          {() =>
            rows.length === 0 ? (
              <Empty>No fairness check has been run.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {rows.map((r) => (
                  <li
                    key={str(r.id)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2"
                  >
                    <span>
                      {nice(str(r.groupBy))} · {stamp(str(r.createdAt))} · {asArr(r.flags).length}{" "}
                      flags
                    </span>
                    <StatusPill status={str(r.decision) || "Awaiting a decision"} />
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <Section title="Record a decision">
        <Choose1
          label="Check"
          value={pick}
          onChange={setPick}
          options={rows
            .filter((r) => !str(r.decision))
            .map((r) => ({
              id: str(r.id),
              label: `${nice(str(r.groupBy))} · ${stamp(str(r.createdAt))}`,
            }))}
          none="Choose a check…"
          wide
        />
        <Select label="Decision" value={dec} onChange={setDec} options={DECISIONS} />
        <Field
          label="Reason (required unless you accept)"
          value={note}
          onChange={setNote}
          max={600}
          area
        />
        {problem && <p className="text-xs text-ink/60">Saving is off because: {problem}</p>}
        {dec === "retire_model" ? (
          <TwoStep
            label="Retire the model"
            sure="Yes, retire it. Early-warning scores stop."
            danger
            disabled={!!problem}
            onYes={async () => {
              if (
                await act.run(
                  M5.postFairnessDecision(pick),
                  "POST",
                  { decision: dec, note: note.trim() },
                  "Decision recorded.",
                )
              ) {
                setPick("");
                setNote("");
              }
            }}
          />
        ) : (
          <Go
            busy={act.busy}
            disabled={!!problem}
            onClick={async () => {
              if (
                await act.run(
                  M5.postFairnessDecision(pick),
                  "POST",
                  { decision: dec, note: note.trim() },
                  "Decision recorded.",
                )
              ) {
                setPick("");
                setNote("");
              }
            }}
          >
            Record the decision
          </Go>
        )}
      </Section>
    </div>
  );
}
