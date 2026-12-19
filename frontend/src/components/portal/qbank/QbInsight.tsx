// A61 QBN010-QBN020 — what the bank tells you: which questions are used again and again, which have been seen by too many learners,
// which do not separate strong from weak candidates, which are near-copies, and a close look at one question (reuse, exposure, discrimination, distractors).
// Real routes (under /registry-qbn): GET /units/:id/most-reused|overexposed|weak-items|duplicates|fairness-concerns|accessibility-concerns,
// POST /units/:id/similar, GET /questions/:id/reuse|exposure|item-analysis|distractors.
import { useState } from "react";
import { Loaded, useGet } from "../ui51";
import { BarList, Figure, FigureRow, Meter, useCall } from "../ui56";
import { Banner, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Panel, Tally, stampOf } from "../ui59";
import { Aside, Block, FormCard, Select } from "../ui60";
import { AutoTable, FactList, Pane, rowsIn, nz, tx } from "../ui61";
import { Field } from "../ui56";
import { QB, QuestionPick, readFlag, useQuestions } from "./QbShared";

/* ---------- unit-wide scans ---------- */
function ScanList({
  title,
  note,
  path,
  empty,
  children,
}: {
  title: string;
  note: string;
  path: string;
  empty: string;
  children: (rows: Rec[]) => React.ReactNode;
}) {
  const q = useGet<unknown>(path);
  return (
    <Pane title={title} note={note}>
      <Loaded q={q}>
        {(d) => {
          const rows = rowsIn(d);
          return rows.length ? (
            <>{children(rows)}</>
          ) : (
            <p className="text-sm text-forest">{empty}</p>
          );
        }}
      </Loaded>
    </Pane>
  );
}

function UnitScans({ unitId }: { unitId: string }) {
  const bank = useQuestions(unitId);
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Questions in the bank" value={bank.questions.length} />
        <Figure
          label="Approved"
          value={bank.questions.filter((q) => q.approved && !q.retired).length}
          tone="ok"
        />
        <Figure
          label="Waiting for approval"
          value={bank.questions.filter((q) => !q.approved && !q.retired).length}
          tone={bank.questions.some((q) => !q.approved && !q.retired) ? "warn" : undefined}
        />
        <Figure label="Retired" value={bank.questions.filter((q) => q.retired).length} />
      </FigureRow>
      <div className="grid gap-4 lg:grid-cols-2">
        <ScanList
          title="Used again the most"
          note="Questions that appear in the most assessments. A question used everywhere is easy to memorise."
          path={`${QB}/units/${unitId}/most-reused`}
          empty="No question has been reused yet."
        >
          {(rows) => (
            <BarList
              items={rows.slice(0, 10).map((r) => ({
                label: tx(r, "prompt") || bank.name(str(r.id)),
                value: nz(r, "assessments", "count"),
              }))}
            />
          )}
        </ScanList>
        <ScanList
          title="Seen by too many learners"
          note="The share of this unit's learners who have already met each question in a sitting."
          path={`${QB}/units/${unitId}/overexposed`}
          empty="No question is overexposed."
        >
          {(rows) => (
            <ul className="space-y-2 text-sm">
              {rows.slice(0, 10).map((r) => (
                <li key={str(r.questionId)} className="border border-line p-2">
                  <p>{bank.name(str(r.questionId))}</p>
                  <Meter
                    value={nz(r, "ratePercent")}
                    max={100}
                    label={`${nz(r, "ratePercent")} percent of learners have seen it`}
                    tone={nz(r, "ratePercent") >= 80 ? "danger" : "warn"}
                  />
                  <p className="text-xs text-ink/60">
                    {nz(r, "seenBy")} of {nz(r, "cohort")} learners
                  </p>
                </li>
              ))}
            </ul>
          )}
        </ScanList>
        <ScanList
          title="Weak questions"
          note="Multiple-choice questions that strong candidates get wrong as often as weak ones. They tell you little about who has learned the material."
          path={`${QB}/units/${unitId}/weak-items`}
          empty="Every question that has been sat separates candidates well enough."
        >
          {(rows) => (
            <ul className="space-y-2 text-sm">
              {rows.slice(0, 10).map((r) => (
                <li key={str(r.questionId)} className="border border-line p-2">
                  <p>{tx(r, "prompt") || bank.name(str(r.questionId))}</p>
                  <Tally
                    items={[
                      {
                        k: "Separation (D)",
                        v: r.d === null || r.d === undefined ? "—" : num(r.d).toFixed(2),
                        tone: readFlag(r) === "negative" ? "danger" : "warn",
                      },
                      { k: "Verdict", v: words(readFlag(r)) },
                      { k: "Sat by", v: nz(r, "n", "sat", "total") || "—" },
                    ]}
                  />
                </li>
              ))}
            </ul>
          )}
        </ScanList>
        <ScanList
          title="Near-copies"
          note="Pairs of questions whose wording is very close. Keep one and retire the other."
          path={`${QB}/units/${unitId}/duplicates`}
          empty="No near-copies found."
        >
          {(rows) => (
            <ul className="space-y-2 text-sm">
              {rows.slice(0, 10).map((r, i) => (
                <li key={i} className="border border-line p-2">
                  <p className="text-xs text-ink/60">{Math.round(nz(r, "score") * 100)}% alike</p>
                  <p>{bank.name(str(r.a))}</p>
                  <p className="text-ink/70">{bank.name(str(r.b))}</p>
                </li>
              ))}
            </ul>
          )}
        </ScanList>
        <ScanList
          title="Fairness concerns"
          note="Questions whose latest fairness review raised a concern."
          path={`${QB}/units/${unitId}/fairness-concerns`}
          empty="No open fairness concerns."
        >
          {(rows) => <AutoTable rows={rows} caption="Questions with fairness concerns" max={4} />}
        </ScanList>
        <ScanList
          title="Accessibility concerns"
          note="Questions whose latest accessibility review raised a concern."
          path={`${QB}/units/${unitId}/accessibility-concerns`}
          empty="No open accessibility concerns."
        >
          {(rows) => (
            <AutoTable rows={rows} caption="Questions with accessibility concerns" max={4} />
          )}
        </ScanList>
      </div>
    </div>
  );
}

/* ---------- is this question already in the bank? ---------- */
function SimilarCheck({ unitId }: { unitId: string }) {
  const c = useCall<unknown>();
  const [prompt, setPrompt] = useState("");
  const [level, setLevel] = useState("0.8");
  const rows = rowsIn(c.data, "matches", "similar", "items");
  return (
    <FormCard
      title="Is this question already in the bank?"
      note="Type or paste a draft question. Anything close to it is listed so you can reuse it instead of writing a copy."
      submit="Look for matches"
      busy={c.busy}
      err={c.err}
      disabled={prompt.trim().length < 8}
      onSubmit={() =>
        c.call(`${QB}/units/${unitId}/similar`, "POST", {
          prompt: prompt.trim(),
          threshold: Number(level),
        })
      }
    >
      <Field label="Draft question" area rows={3} value={prompt} onChange={setPrompt} max={4000} />
      <Select
        label="How close counts as a match"
        value={level}
        onChange={setLevel}
        options={[
          { id: "0.9", label: "Almost identical" },
          { id: "0.8", label: "Very close (usual)" },
          { id: "0.6", label: "Roughly similar" },
          { id: "0.4", label: "Loosely similar" },
        ]}
      />
      {c.data !== null &&
        (rows.length ? (
          <ul className="space-y-1 text-sm">
            {rows.map((r, i) => (
              <li key={i} className="border border-line p-2">
                <span className="text-xs text-ink/60">
                  {Math.round(nz(r, "score") * 100)}% alike ·{" "}
                </span>
                {tx(r, "prompt") || "A question in this bank"}
              </li>
            ))}
          </ul>
        ) : (
          <Banner tone="ok">Nothing in this bank is close to that wording.</Banner>
        ))}
    </FormCard>
  );
}

/* ---------- one question under the microscope ---------- */
function Inspector({ unitId }: { unitId: string }) {
  const bank = useQuestions(unitId);
  const [qid, setQid] = useState("");
  const [view, setView] = useState("reuse");
  const path = qid ? `${QB}/questions/${qid}/${view === "item" ? "item-analysis" : view}` : null;
  const data = useGet<unknown>(path, [qid, view]);
  const picked = bank.questions.find((x) => x.id === qid);
  return (
    <div className="space-y-3">
      <QuestionPick
        questions={bank.questions}
        value={qid}
        onChange={setQid}
        hint="Pick a question to see how it has behaved in real sittings."
      />
      {picked && (
        <div className="border border-line bg-white p-3 text-sm">
          <p className="font-medium">{picked.prompt}</p>
          <p className="text-xs text-ink/60">
            {[
              picked.type,
              picked.difficulty,
              picked.topic,
              picked.marks ? `${picked.marks} marks` : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      )}
      {qid && (
        <>
          <Select
            label="Look at"
            value={view}
            onChange={setView}
            options={[
              { id: "reuse", label: "Where it has been used" },
              { id: "exposure", label: "How many learners have seen it" },
              { id: "item", label: "Does it separate strong and weak candidates" },
              { id: "distractors", label: "How the wrong answers were chosen" },
            ]}
          />
          <Loaded q={data}>
            {(d) => {
              const o = rec(d);
              if (view === "reuse") {
                const uses = asArr<Rec>(o.uses);
                return (
                  <div className="space-y-2">
                    <Tally
                      items={[
                        {
                          k: "Assessments",
                          v: nz(o, "assessments", "count", "total") || uses.length,
                        },
                        { k: "Times sat", v: nz(o, "sat", "timesSat", "totalSat") },
                        { k: "Last used", v: stampOf(o.lastUsed ?? o.lastUsedAt) || "—" },
                      ]}
                    />
                    <AutoTable
                      rows={uses}
                      caption="Assessments that used this question"
                      only={["title", "sat", "at"]}
                      heads={{ sat: "Times sat", at: "Scheduled" }}
                      empty="This question has not been used in an assessment."
                    />
                  </div>
                );
              }
              if (view === "exposure") {
                const rate = nz(o, "ratePercent");
                return (
                  <div className="space-y-2">
                    <Meter
                      value={rate}
                      max={100}
                      label={`${rate} percent of learners have seen this question`}
                      tone={readFlag(o) === "overexposed" ? "danger" : "ok"}
                    />
                    <Tally
                      items={[
                        { k: "Seen by", v: `${nz(o, "seenBy")} of ${nz(o, "cohort")} learners` },
                        {
                          k: "Verdict",
                          v: words(readFlag(o)) || "—",
                          tone: readFlag(o) === "overexposed" ? "danger" : "ok",
                        },
                      ]}
                    />
                  </div>
                );
              }
              if (view === "item")
                return (
                  <div className="space-y-2">
                    <FactList data={o} skip={["questionId"]} />
                    <Aside>
                      The separation figure (D) runs from −1 to 1. Above 0.3 is good. Near zero
                      means strong and weak candidates do equally well on it; negative means strong
                      candidates do worse, which usually points to a wrong key or a misleading
                      question.
                    </Aside>
                  </div>
                );
              const opts = asArr<Rec>(o.options);
              return (
                <div className="space-y-2">
                  <p className="text-sm text-ink/70">{nz(o, "sat")} candidates answered.</p>
                  <AutoTable
                    rows={opts}
                    caption="How each option was chosen"
                    max={5}
                    empty="No answers to analyse yet."
                  />
                </div>
              );
            }}
          </Loaded>
        </>
      )}
    </div>
  );
}

export default function QbInsight({ unitId }: { unitId: string }) {
  return (
    <div className="space-y-5">
      <Block title="Unit health" hint="Six scans of the whole bank for this unit.">
        <UnitScans unitId={unitId} />
      </Block>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Look closely at one question">
          <Inspector unitId={unitId} />
        </Panel>
        <SimilarCheck unitId={unitId} />
      </div>
    </div>
  );
}
