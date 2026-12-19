// A61 QBN030, EXM — who may see, write or review a unit's bank, and whether an assessment covers the unit fairly.
// Real routes (under /registry-qbn): GET|POST /units/:id/access, POST /access/:id/revoke, GET /assessments/:id/coverage?minShare=.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Meter, TwoStep } from "../ui56";
import { Banner, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { ItemList, Panel, Tally, idOf, stampOf } from "../ui59";
import { Aside, FormCard, Select } from "../ui60";
import { AssessmentScope, AutoTable, Result, rowsIn, tx } from "../ui61";
import { QB } from "./QbShared";

const LEVELS = [
  { id: "view", label: "View — can read the bank" },
  { id: "author", label: "Author — can also add and edit questions" },
  { id: "review", label: "Review — can also approve questions" },
];

function Access({ unitId }: { unitId: string }) {
  const q = useGet<unknown>(`${QB}/units/${unitId}/access`);
  const dir = useDirectory();
  const [who, setWho] = useState("");
  const [level, setLevel] = useState("view");
  const act = useAction(q.reload);
  const rows = rowsIn(q.data, "access", "grants", "items");
  const nameOf = (r: Rec) =>
    dir.people.find((p) => p.id === str(r.userId))?.email ||
    tx(r, "email", "userEmail", "name") ||
    "A colleague";
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel
        title="Who can use this bank"
        note="Trainers of the unit always have access. Grants here extend it to other staff; students can never be given access."
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No extra access has been granted."
              title={nameOf}
              status={(r) => (r.revokedAt ? "revoked" : "active")}
              meta={(r) => [
                { k: "Level", v: words(tx(r, "level")) },
                { k: "Granted", v: stampOf(r.createdAt) },
                { k: "Revoked", v: stampOf(r.revokedAt) },
              ]}
              actions={(r) =>
                r.revokedAt ? null : (
                  <TwoStep
                    danger
                    label="Withdraw access"
                    sure="Yes, withdraw"
                    onYes={() =>
                      act.run(
                        `${QB}/access/${idOf(r)}/revoke`,
                        "POST",
                        undefined,
                        "Access withdrawn.",
                      )
                    }
                  />
                )
              }
            />
          )}
        </Loaded>
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
        {act.msg && (
          <p role="status" className="text-sm text-green-800">
            {act.msg}
          </p>
        )}
      </Panel>
      <FormCard
        title="Give someone access"
        submit="Grant access"
        busy={act.busy}
        disabled={!who}
        onSubmit={async () => {
          if (
            await act.run(
              `${QB}/units/${unitId}/access`,
              "POST",
              { userId: who, level },
              "Access granted.",
            )
          )
            setWho("");
        }}
      >
        <PersonPicker
          labelText="Person"
          value={who}
          onChange={setWho}
          people={dir.people}
          ok={dir.ok}
          roles={[
            "TRAINER",
            "EXAMINATION_OFFICER",
            "QA_OFFICER",
            "DEPARTMENT_HEAD",
            "PROGRAMME_COORDINATOR",
            "EXTERNAL_EXAMINER",
            "REGISTRAR",
          ]}
        />
        <Select label="What they may do" value={level} onChange={setLevel} options={LEVELS} />
      </FormCard>
    </div>
  );
}

function Coverage({ assessmentId }: { assessmentId: string }) {
  const [min, setMin] = useState("5");
  const q = useGet<unknown>(`${QB}/assessments/${assessmentId}/coverage?minShare=${min}`, [
    assessmentId,
    min,
  ]);
  return (
    <div className="space-y-3">
      <Select
        label="Smallest fair share of marks for any topic"
        value={min}
        onChange={setMin}
        options={[
          { id: "3", label: "3 percent" },
          { id: "5", label: "5 percent (usual)" },
          { id: "10", label: "10 percent" },
          { id: "15", label: "15 percent" },
        ]}
        hint="A topic below this share is flagged as under-covered."
      />
      <Loaded q={q}>
        {(d) => {
          const o = rec(d);
          const topics = asArr<Rec>(o.topics ?? o.coverage ?? o.outcomes);
          const ok = o.valid === true || o.ok === true || str(o.status) === "ok";
          const gaps = asArr<Rec>(o.gaps ?? o.missing ?? o.under);
          return (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <Result ok={ok || !gaps.length} yes="Coverage is fair" no="Coverage has gaps" />
                <Tally
                  items={[
                    { k: "Total marks", v: num(o.totalMarks ?? o.total) || "—" },
                    { k: "Topics", v: topics.length || "—" },
                  ]}
                />
              </div>
              {gaps.length > 0 && (
                <Banner tone="warn" title="Gaps">
                  {gaps
                    .map((g) => tx(g, "topic", "name", "outcome") || JSON.stringify(g))
                    .join(" · ")}
                </Banner>
              )}
              {topics.length > 0 && (
                <ul className="space-y-2 text-sm">
                  {topics.map((t, i) => {
                    const share = num(t.share ?? t.percent ?? t.sharePercent);
                    return (
                      <li key={i}>
                        <div className="flex justify-between">
                          <span>
                            {tx(t, "topic", "name", "outcome", "label") || `Topic ${i + 1}`}
                          </span>
                          <span className="tabular-nums">
                            {share ? `${Math.round(share * 10) / 10}%` : tx(t, "marks")}
                          </span>
                        </div>
                        <Meter
                          value={share}
                          max={100}
                          label={`${tx(t, "topic", "name", "label")}: ${share} percent`}
                          tone={share < Number(min) ? "warn" : "ok"}
                        />
                      </li>
                    );
                  })}
                </ul>
              )}
              {!topics.length && <AutoTable rows={[o]} caption="Coverage result" max={8} />}
            </div>
          );
        }}
      </Loaded>
    </div>
  );
}

export default function QbAccessCoverage({
  unitId,
  assessmentId,
  setAssessmentId,
}: {
  unitId: string;
  assessmentId: string;
  setAssessmentId: (v: string) => void;
}) {
  return (
    <div className="space-y-5">
      <Access unitId={unitId} />
      <Panel
        title="Does an assessment cover the unit fairly?"
        note="Each question counts toward a topic. If one topic takes nearly all the marks, or another gets almost none, the paper is not a fair test of the unit."
      >
        <AssessmentScope value={assessmentId} onChange={setAssessmentId}>
          {(id) => <Coverage assessmentId={id} />}
        </AssessmentScope>
        <Aside>
          Coverage reads the topics set on the questions in the assessment. Questions with no topic
          are counted as “untagged”.
        </Aside>
      </Panel>
    </div>
  );
}
