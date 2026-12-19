// A65 FDB — Giving feedback: a short survey after an assessment, and feedback on a lesson or library resource (with a way to say it is broken or out of date).
// Real routes (under /registry-fdb): GET|POST /assessments/:id/survey, GET /assessments/:id/survey/summary, GET|POST /resources/:id/feedback, GET /resources/:id/form.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Choose1 } from "../ui61";
import { Section } from "../ui62";
import { AssessmentChoice } from "../grd64/grdShared";
import { ResourceFinder, type Found } from "../lib65/LibResource";
import { F } from "./fdbRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
export type Answers = Record<string, unknown>;

/** Draws one question of a survey and reports the answer. Reads the type defensively. */
export function QuestionInput({
  q,
  value,
  onChange,
}: {
  q: Rec;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const type = str(q.type);
  const id = str(q.id);
  const options = asArr<unknown>(q.options).map(String);
  const req = bool(q.required);
  const legend = `${str(q.prompt)}${req ? " (needed)" : ""}`;
  if (type === "likert" || type === "rating" || type === "scale") {
    const labels = ["Strongly disagree", "Disagree", "Neutral", "Agree", "Strongly agree"];
    return (
      <fieldset className="rounded border border-line bg-white p-3">
        <legend className="px-1 text-sm font-medium">{legend}</legend>
        <div className="flex flex-wrap gap-2">
          {[1, 2, 3, 4, 5].map((n) => (
            <label
              key={n}
              className={`flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded border px-3 text-sm ${value === n ? "border-forest bg-sand font-medium" : "border-line"}`}
              title={type === "likert" ? labels[n - 1] : undefined}
            >
              <input
                type="radio"
                className="sr-only"
                name={id}
                checked={value === n}
                onChange={() => onChange(n)}
              />
              {n}
            </label>
          ))}
        </div>
        <p className="mt-1 text-xs text-ink/60">
          1 = {type === "likert" ? "strongly disagree" : "poor"}, 5 ={" "}
          {type === "likert" ? "strongly agree" : "excellent"}
        </p>
      </fieldset>
    );
  }
  if (type === "yes_no") {
    return (
      <fieldset className="rounded border border-line bg-white p-3">
        <legend className="px-1 text-sm font-medium">{legend}</legend>
        <Segmented
          name={id}
          value={value === true ? "yes" : value === false ? "no" : ""}
          onChange={(v) => onChange(v === "yes")}
          options={[
            { id: "yes", label: "Yes" },
            { id: "no", label: "No" },
          ]}
        />
      </fieldset>
    );
  }
  if (options.length > 0) {
    const multi = type === "multi" || type === "multiple" || type === "checkbox";
    const chosen = Array.isArray(value) ? (value as string[]) : [];
    return (
      <fieldset className="rounded border border-line bg-white p-3">
        <legend className="px-1 text-sm font-medium">{legend}</legend>
        {options.map((o) => (
          <label key={o} className="flex min-h-[44px] items-center gap-2 text-sm">
            <input
              type={multi ? "checkbox" : "radio"}
              name={id}
              checked={multi ? chosen.includes(o) : value === o}
              onChange={() =>
                onChange(
                  multi ? (chosen.includes(o) ? chosen.filter((x) => x !== o) : [...chosen, o]) : o,
                )
              }
            />{" "}
            {o}
          </label>
        ))}
      </fieldset>
    );
  }
  return (
    <Field
      label={legend}
      value={typeof value === "string" ? value : ""}
      onChange={onChange}
      area
      rows={3}
      max={2000}
    />
  );
}

export const toAnswers = (qs: Rec[], a: Answers) =>
  qs
    .filter(
      (q) =>
        a[str(q.id)] !== undefined &&
        a[str(q.id)] !== "" &&
        !(Array.isArray(a[str(q.id)]) && (a[str(q.id)] as unknown[]).length === 0),
    )
    .map((q) => ({ questionId: str(q.id), value: a[str(q.id)] }));
export const missingRequired = (qs: Rec[], a: Answers) =>
  qs.filter(
    (q) =>
      bool(q.required) &&
      (a[str(q.id)] === undefined ||
        a[str(q.id)] === "" ||
        (Array.isArray(a[str(q.id)]) && (a[str(q.id)] as unknown[]).length === 0)),
  ).length;

export function AfterAssessmentSurvey() {
  const avail = useGet<unknown>("/exams/available/mine");
  const opts = rowsOf(avail.data, "items")
    .filter((a) => num(a.attemptsUsed) > 0)
    .map((a) => ({ id: str(a.id), label: `${str(a.title)} · ${str(a.courseTitle)}` }));
  const [id, setId] = useState("");
  const form = useGet<Rec>(id ? F.getAssessmentsSurvey(id) : null, [id]);
  const act = useAction(form.reload);
  const [ans, setAns] = useState<Answers>({});
  return (
    <div className="space-y-4">
      <Banner>
        Tell us how an assessment went. It is anonymous: your lecturer sees only the totals once
        enough people have answered.
      </Banner>
      <Choose1
        label="Which assessment have you sat?"
        value={id}
        onChange={(v) => {
          setId(v);
          setAns({});
        }}
        options={opts}
        none={
          avail.busy ? "Loading…" : opts.length ? "Choose…" : "You have not sat an assessment yet"
        }
        wide
      />
      {id && (
        <Loaded q={form}>
          {(d) => {
            const qs = asArr<Rec>(d.questions);
            if (!d.surveyId || qs.length === 0)
              return (
                <Empty>
                  There is no survey to answer for this assessment, or you have already answered it.
                </Empty>
              );
            const need = missingRequired(qs, ans);
            return (
              <FormCard
                title={str(d.title) || "Assessment survey"}
                submit="Send my answers"
                busy={act.busy}
                msg={act.msg}
                err={act.err}
                disabled={need > 0}
                onSubmit={async () => {
                  if (
                    await act.run(
                      F.postAssessmentsSurvey(id),
                      "POST",
                      { answers: toAnswers(qs, ans) },
                      "Thank you. Your answers were sent.",
                    )
                  )
                    setAns({});
                }}
              >
                {need > 0 && (
                  <p className="text-xs text-ink/60">
                    Sending is off: {need} needed question{need === 1 ? " is" : "s are"} still
                    blank.
                  </p>
                )}
                {qs.map((q) => (
                  <QuestionInput
                    key={str(q.id)}
                    q={q}
                    value={ans[str(q.id)]}
                    onChange={(v) => setAns({ ...ans, [str(q.id)]: v })}
                  />
                ))}
              </FormCard>
            );
          }}
        </Loaded>
      )}
    </div>
  );
}

const REASONS = [
  { id: "", label: "Nothing is wrong" },
  { id: "broken", label: "It does not open or work" },
  { id: "outdated", label: "It is out of date" },
  { id: "inaccurate", label: "It has mistakes" },
  { id: "inaccessible", label: "I cannot use it (access)" },
];
export function ResourceFeedbackForm() {
  const [res, setRes] = useState<Found | null>(null);
  const type = "library_resource";
  const form = useGet<Rec>(res ? `${F.getResourcesForm(res.id)}?type=${type}` : null, [
    res?.id,
    type,
  ]);
  const act = useAction();
  const [ans, setAns] = useState<Answers>({});
  const [reason, setReason] = useState("");
  const [detail, setDetail] = useState("");
  return (
    <div className="space-y-4">
      <Banner>
        Rate a library resource and say if something is wrong with it. Problems you report go to the
        library or quality team.
      </Banner>
      <ResourceFinder
        value={res}
        onChange={(r) => {
          setRes(r);
          setAns({});
        }}
      />
      {res && (
        <Loaded q={form}>
          {(d) => {
            const qs = asArr<Rec>(d.questions);
            const need = missingRequired(qs, ans);
            return (
              <FormCard
                title={`Feedback on ${str(rec(d.resource).title) || res.title}`}
                submit="Send feedback"
                busy={act.busy}
                msg={act.msg}
                err={act.err}
                disabled={need > 0 || (!!reason && detail.trim().length < 5)}
                onSubmit={async () => {
                  if (
                    await act.run(
                      F.postResourcesFeedback(res.id),
                      "POST",
                      {
                        type,
                        answers: toAnswers(qs, ans),
                        reason: reason || null,
                        detail: detail.trim() || null,
                      },
                      "Thank you. Your feedback was sent.",
                    )
                  ) {
                    setAns({});
                    setReason("");
                    setDetail("");
                  }
                }}
              >
                {need > 0 && (
                  <p className="text-xs text-ink/60">
                    Sending is off: {need} needed question{need === 1 ? " is" : "s are"} still
                    blank.
                  </p>
                )}
                {qs.map((q) => (
                  <QuestionInput
                    key={str(q.id)}
                    q={q}
                    value={ans[str(q.id)]}
                    onChange={(v) => setAns({ ...ans, [str(q.id)]: v })}
                  />
                ))}
                <Select
                  label="Is something wrong with it?"
                  value={reason}
                  onChange={setReason}
                  options={REASONS.filter((r) => r.id)}
                  none="Nothing is wrong"
                />
                {reason && (
                  <>
                    <Field label="What is wrong?" value={detail} onChange={setDetail} max={500} />
                    {detail.trim().length < 5 && (
                      <p className="text-xs text-ink/60">
                        Sending is off until you describe the problem.
                      </p>
                    )}
                  </>
                )}
              </FormCard>
            );
          }}
        </Loaded>
      )}
    </div>
  );
}

export function ResourceFeedbackSummary() {
  const [res, setRes] = useState<Found | null>(null);
  const q = useGet<Rec>(res ? `${F.getResourcesFeedback(res.id)}?type=library_resource` : null, [
    res?.id,
  ]);
  return (
    <div className="space-y-4">
      <ResourceFinder value={res} onChange={setRes} />
      {res && <Loaded q={q}>{(d) => <SummaryBlock d={d} />}</Loaded>}
    </div>
  );
}

export function SummaryBlock({ d }: { d: Rec }) {
  const qs = asArr<Rec>(d.questions);
  return (
    <div className="space-y-3">
      <Tally
        items={[
          { k: "Responses", v: num(d.responses ?? d.count) },
          ...(str(d.visibility)
            ? [{ k: "You can see", v: str(d.visibility).replace(/_/g, " ") }]
            : []),
        ]}
      />
      {str(d.note) && <Banner>{str(d.note)}</Banner>}
      {qs.length === 0 ? (
        <Empty>Nothing to show yet.</Empty>
      ) : (
        <ul className="space-y-2">
          {qs.map((x, i) => (
            <li
              key={str(x.questionId) || str(x.id) || i}
              className="rounded border border-line bg-white p-3 text-sm"
            >
              <p className="font-medium">{str(x.prompt)}</p>
              {x.suppressed ? (
                <p className="text-xs text-ink/65">
                  Hidden until more people have answered, to protect them.
                </p>
              ) : (
                <>
                  {x.average !== undefined && x.average !== null && (
                    <p className="text-xs">
                      Average <b>{String(x.average)}</b> out of 5 from {num(x.n)} answers
                    </p>
                  )}
                  {asArr<unknown>(x.comments).length > 0 && (
                    <ul className="mt-1 list-disc pl-5 text-xs text-ink/75">
                      {asArr<unknown>(x.comments)
                        .slice(0, 6)
                        .map((c, k) => (
                          <li key={k}>{typeof c === "string" ? c : str(rec(c).text)}</li>
                        ))}
                    </ul>
                  )}
                  {asArr<Rec>(x.counts).length > 0 && (
                    <p className="text-xs text-ink/70">
                      {asArr<Rec>(x.counts)
                        .map((c) => `${str(c.value ?? c.label)}: ${num(c.count)}`)
                        .join(" · ")}
                    </p>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function AssessmentSurveySummary() {
  const [id, setId] = useState("");
  const q = useGet<Rec>(id ? F.getAssessmentsSurveySummary(id) : null, [id]);
  return (
    <div className="space-y-4">
      <AssessmentChoice value={id} onChange={setId} />
      {id && (
        <Loaded q={q}>
          {(d) => (
            <Panel title={str(d.assessment) || "Assessment feedback"}>
              <SummaryBlock d={d} />
            </Panel>
          )}
        </Loaded>
      )}
    </div>
  );
}

export { Go, Section, StatusPill };
