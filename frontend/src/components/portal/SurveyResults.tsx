// A56 — survey results for a trainer or the quality office: one block per question, drawn to suit the question type,
// then who can see the results, how anonymous the survey really is, and the spread of responses over time.
// Real routes (under /registry-fdb): GET /surveys/:id/results, /surveys/:id/anonymity, /surveys/:id/who-can-see, /surveys/:id/breakdown?by=week|course,
// PUT /surveys/:id/confidentiality, PUT /surveys/:id/anonymous, GET /confidentiality, GET /surveys/:id/export.csv.
import { useState } from "react";
import { Badge } from "./Primitives";
import { Loaded, Notice, useAction, useGet } from "./ui51";
import {
  BarList,
  Card,
  Check,
  Figure,
  FigureRow,
  Meter,
  SubHead,
  downloadFrom,
  pct,
  plural,
} from "./ui56";
import { Pick } from "./ui52";

const B = "/registry-fdb";

export type QuestionResult = {
  questionId: string;
  prompt: string;
  type: string;
  n: number;
  suppressed?: boolean;
  average?: number | null;
  distribution?: Record<string, number>;
  favourablePct?: number | null;
  promoters?: number;
  passives?: number;
  detractors?: number;
  score?: number | null;
  counts?: Record<string, number>;
  answered?: number;
  comments?: string[];
};
export type Results = {
  survey: {
    id: string;
    title: string;
    kind: string;
    anonymous: boolean;
    status: string;
    confidentiality: string;
  };
  responses: number;
  minResponses: number;
  visibility: string;
  note?: string | null;
  questions: QuestionResult[];
};
type Anonymity = {
  anonymous: boolean;
  responses: number;
  responsesWithUserId: number;
  guaranteed: boolean | null;
  minResponsesBeforeResults: number;
  statement: string;
};
type WhoCanSee = {
  level: string;
  rule: string;
  owner: { visibility: string; reason?: string };
  roles: { role: string; visibility: string; reason?: string }[];
};
type Guide =
  | { levels?: { level: string; rule: string }[] }
  | { level: string; rule: string }[]
  | Record<string, string>;
type Breakdown = { by: string; groups: Record<string, number>; note: string };

const visWords: Record<string, string> = {
  none: "Cannot see results",
  aggregate: "Totals only",
  comments: "Totals and comments",
};

function Distribution({ d, n }: { d: Record<string, number>; n: number }) {
  const labels = ["Strongly disagree", "Disagree", "Neutral", "Agree", "Strongly agree"];
  return (
    <ul className="mt-2 space-y-1">
      {[5, 4, 3, 2, 1].map((k) => (
        <li key={k} className="grid grid-cols-[8rem_1fr_3rem] items-center gap-2 text-xs">
          <span>
            {k} · {labels[k - 1]}
          </span>
          <Meter
            value={d[k] ?? 0}
            max={Math.max(1, n)}
            label={`${labels[k - 1]}: ${d[k] ?? 0}`}
            tone={k >= 4 ? "ok" : k === 3 ? "neutral" : "warn"}
          />
          <span className="text-right tabular-nums">{d[k] ?? 0}</span>
        </li>
      ))}
    </ul>
  );
}

function QuestionBlock({ q, index }: { q: QuestionResult; index: number }) {
  const [showAll, setShowAll] = useState(false);
  return (
    <li className="border border-line bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-sm font-medium">
          {index + 1}. {q.prompt}
        </p>
        <Badge tone="neutral">{q.type}</Badge>
      </div>
      {q.suppressed ? (
        <p className="mt-2 text-sm text-ink/70">
          Hidden until enough people have answered ({plural(q.n, "answer")} so far). This protects
          anyone who answered.
        </p>
      ) : (
        <div className="mt-2 text-sm">
          {(q.type === "likert" || q.type === "rating") && (
            <>
              <p>
                Average <strong>{q.average ?? "—"}</strong> out of 5
                {q.favourablePct !== null && q.favourablePct !== undefined && (
                  <>
                    {" "}
                    · <strong>{q.favourablePct}%</strong> favourable
                  </>
                )}
                <span className="text-ink/60"> · {plural(q.n, "answer")}</span>
              </p>
              {q.distribution && <Distribution d={q.distribution} n={q.n} />}
            </>
          )}
          {q.type === "nps" && (
            <>
              <p>
                Net promoter score <strong>{q.score ?? "—"}</strong>{" "}
                <span className="text-ink/60">· {plural(q.n, "answer")}</span>
              </p>
              <div className="mt-2 grid grid-cols-3 gap-2 text-center text-xs">
                <div className="border border-forest/40 bg-forest/5 p-2">
                  <p className="font-display text-xl">{q.promoters ?? 0}</p>Promoters (9–10)
                </div>
                <div className="border border-line p-2">
                  <p className="font-display text-xl">{q.passives ?? 0}</p>Passives (7–8)
                </div>
                <div className="border border-red-300 bg-red-50 p-2">
                  <p className="font-display text-xl">{q.detractors ?? 0}</p>Detractors (0–6)
                </div>
              </div>
            </>
          )}
          {(q.type === "single" || q.type === "multi") && (
            <BarList
              items={Object.entries(q.counts ?? {}).map(([label, value]) => ({ label, value }))}
              total={Math.max(1, q.n)}
            />
          )}
          {q.type === "text" && (
            <>
              <p className="text-ink/70">{plural(q.answered ?? 0, "written answer")}</p>
              {(q.comments ?? []).length > 0 ? (
                <>
                  <ul className="mt-2 space-y-1">
                    {(q.comments ?? []).slice(0, showAll ? 500 : 5).map((c, i) => (
                      <li key={i} className="border-l-2 border-navy/40 bg-cream/60 px-3 py-1">
                        {c}
                      </li>
                    ))}
                  </ul>
                  {(q.comments ?? []).length > 5 && (
                    <button
                      type="button"
                      className="mt-2 text-navy underline"
                      onClick={() => setShowAll(!showAll)}
                    >
                      {showAll ? "Show fewer" : `Show all ${(q.comments ?? []).length}`}
                    </button>
                  )}
                </>
              ) : (
                <p className="mt-1 text-xs text-ink/60">
                  Comments are not shown to you for this survey. See “Who can see the results”.
                </p>
              )}
            </>
          )}
        </div>
      )}
    </li>
  );
}

function Privacy({ id, onChanged }: { id: string; onChanged: () => void }) {
  const anon = useGet<Anonymity>(`${B}/surveys/${id}/anonymity`, [id]);
  const who = useGet<WhoCanSee>(`${B}/surveys/${id}/who-can-see`, [id]);
  const guide = useGet<Guide>(`${B}/confidentiality`);
  const act = useAction(() => {
    anon.reload();
    who.reload();
    onChanged();
  });
  const levels: { id: string; label: string; hint: string }[] = (() => {
    const g = guide.data;
    if (!g) return [];
    if (Array.isArray(g))
      return g.map((x) => ({ id: x.level, label: x.level.replace(/_/g, " "), hint: x.rule }));
    if ("levels" in g && Array.isArray(g.levels))
      return g.levels.map((x) => ({
        id: x.level,
        label: x.level.replace(/_/g, " "),
        hint: x.rule,
      }));
    return Object.entries(g as Record<string, string>).map(([k, v]) => ({
      id: k,
      label: k.replace(/_/g, " "),
      hint: String(v),
    }));
  })();
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card title="How anonymous is this survey?">
        <Loaded q={anon}>
          {(a) => (
            <div className="space-y-2 text-sm">
              <p className="flex items-center gap-2">
                {a.anonymous ? (
                  <Badge tone={a.guaranteed ? "ok" : "warn"}>
                    {a.guaranteed ? "Anonymity holds" : "Check anonymity"}
                  </Badge>
                ) : (
                  <Badge tone="neutral">Named responses</Badge>
                )}
                <span className="text-ink/60">
                  {plural(a.responses, "response")} · {a.responsesWithUserId} linked to an account
                </span>
              </p>
              <p className="text-ink/80">{a.statement}</p>
              <Check
                label="Collect answers anonymously"
                hint="Only possible before the first answer arrives."
                checked={a.anonymous}
                disabled={act.busy || a.responses > 0}
                onChange={(v) =>
                  act.run(
                    `${B}/surveys/${id}/anonymous`,
                    "PUT",
                    { anonymous: v },
                    "Anonymity updated.",
                  )
                }
              />
            </div>
          )}
        </Loaded>
      </Card>
      <Card title="Who can see the results">
        <Loaded q={who}>
          {(w) => (
            <div className="space-y-2 text-sm">
              <p className="text-ink/80">{w.rule}</p>
              <table className="w-full text-left text-xs">
                <tbody className="divide-y divide-line">
                  {w.roles.map((r) => (
                    <tr key={r.role}>
                      <th scope="row" className="py-1 pr-2 font-normal">
                        {r.role.replace(/_/g, " ").toLowerCase()}
                      </th>
                      <td className="py-1">{visWords[r.visibility] ?? r.visibility}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {levels.length > 0 && (
                <Pick
                  label="Confidentiality level"
                  value={w.level}
                  onChange={(v) =>
                    v &&
                    act.run(
                      `${B}/surveys/${id}/confidentiality`,
                      "PUT",
                      { level: v },
                      "Confidentiality updated.",
                    )
                  }
                  options={levels.map((l) => ({ id: l.id, label: `${l.label}` }))}
                  none="Choose…"
                  hint={levels.find((l) => l.id === w.level)?.hint}
                />
              )}
            </div>
          )}
        </Loaded>
      </Card>
      <div className="md:col-span-2">
        <Notice msg={act.msg} err={act.err} />
      </div>
    </div>
  );
}

function Breakdowns({ id }: { id: string }) {
  const [by, setBy] = useState<"week" | "course">("week");
  const q = useGet<Breakdown>(`${B}/surveys/${id}/breakdown?by=${by}`, [id, by]);
  return (
    <Card
      title="When and where answers came from"
      action={
        <div className="flex gap-1 text-xs">
          <button
            type="button"
            aria-pressed={by === "week"}
            className={`px-2 py-1 ${by === "week" ? "bg-navy text-white" : "border border-line"}`}
            onClick={() => setBy("week")}
          >
            By month
          </button>
          <button
            type="button"
            aria-pressed={by === "course"}
            className={`px-2 py-1 ${by === "course" ? "bg-navy text-white" : "border border-line"}`}
            onClick={() => setBy("course")}
          >
            By course
          </button>
        </div>
      }
    >
      <Loaded q={q}>
        {(d) => (
          <>
            <BarList
              items={Object.entries(d.groups).map(([label, value]) => ({ label, value }))}
              empty="No breakdown yet."
            />
            <p className="mt-2 text-xs text-ink/60">{d.note}</p>
          </>
        )}
      </Loaded>
    </Card>
  );
}

export default function SurveyResultsView({ id }: { id: string }) {
  const q = useGet<Results>(`${B}/surveys/${id}/results`, [id]);
  const [dlErr, setDlErr] = useState("");
  return (
    <Loaded q={q}>
      {(r) => {
        const answered = r.questions.filter((x) => !x.suppressed);
        const numeric = answered.filter((x) => typeof x.average === "number");
        const overall = numeric.length
          ? Math.round(
              (numeric.reduce((s, x) => s + (x.average as number), 0) / numeric.length) * 100,
            ) / 100
          : null;
        return (
          <div className="space-y-4">
            <FigureRow>
              <Figure
                label="Responses"
                value={r.responses}
                hint={`Results show from ${r.minResponses}`}
              />
              <Figure
                label="Response goal met"
                value={`${pct(r.responses, r.minResponses)}%`}
                tone={r.responses >= r.minResponses ? "ok" : "warn"}
              />
              <Figure
                label="Average of rating questions"
                value={overall ?? "—"}
                hint="Out of 5"
                tone={overall !== null && overall < 3 ? "danger" : undefined}
              />
              <Figure label="You can see" value={visWords[r.visibility] ?? r.visibility} />
            </FigureRow>
            {r.note && (
              <p className="border-l-2 border-gold bg-gold/5 px-3 py-2 text-sm">{r.note}</p>
            )}
            <SubHead
              title="Question by question"
              action={
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={async () => {
                    setDlErr("");
                    try {
                      await downloadFrom(`${B}/surveys/${id}/export.csv`, "survey-results.csv");
                    } catch (e) {
                      setDlErr((e as Error).message);
                    }
                  }}
                >
                  Download as spreadsheet (CSV)
                </button>
              }
            />
            <Notice err={dlErr} />
            {r.questions.length === 0 ? (
              <p className="text-sm text-ink/70">There is nothing to show yet.</p>
            ) : (
              <ol className="space-y-3">
                {r.questions.map((x, i) => (
                  <QuestionBlock key={x.questionId} q={x} index={i} />
                ))}
              </ol>
            )}
            <Breakdowns id={id} />
            <Privacy id={id} onChanged={q.reload} />
          </div>
        );
      }}
    </Loaded>
  );
}
