// B6 respondent side of the survey engine, used in the alumni and student portals.
// Routes called: GET /registry-b6-srv/my-surveys, /my-surveys/:id; POST /my-surveys/:id/answer
import { useState } from "react";
import { Loaded, useGet, day, words } from "../ui51";
import { Card, Field, Check, Scale } from "../ui56";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";
import { ActionButton } from "../b3shared";
import { useDo } from "../b6shared/b6kit";
import type { Q } from "./QuestionBuilder";

const BASE = "/registry-b6-srv";
type Mine = {
  items: {
    id: string;
    title: string;
    kind: string;
    intro: string;
    closesAt: string | null;
    anonymous: boolean;
    state: string;
    respondedAt: string | null;
    questions: number;
  }[];
};
type Form = {
  id: string;
  title: string;
  intro: string;
  anonymous: boolean;
  closesAt: string | null;
  questions: Q[];
  state: string;
  privacy: string;
};

export default function SurveyTaker() {
  const q = useGet<Mine>(`${BASE}/my-surveys`);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Surveys"
        intro="Short surveys from the college. Your answers help us improve courses and show the regulator how graduates fare."
      />
      <Loaded q={q}>
        {(d) => (
          <>
            {d.items.length === 0 && <Empty>You have no surveys at the moment.</Empty>}
            {d.items.map((s) => (
              <Card
                key={s.id}
                title={s.title}
                action={
                  <ToneBadge
                    text={s.state === "done" ? "Answered" : s.state === "open" ? "Open" : "Closed"}
                    tone={s.state === "open" ? "warn" : s.state === "done" ? "ok" : "neutral"}
                  />
                }
              >
                <p className="text-sm text-ink/80">{s.intro}</p>
                <p className="mt-1 text-xs text-ink/60">
                  {s.questions} questions · closes {day(s.closesAt)}
                  {s.respondedAt ? ` · you answered on ${day(s.respondedAt)}` : ""}
                </p>
                {s.state === "open" && (
                  <div className="mt-2">
                    <ActionButton kind="plain" onClick={() => setOpen(open === s.id ? null : s.id)}>
                      {open === s.id ? "Hide the questions" : "Answer the survey"}
                    </ActionButton>
                  </div>
                )}
                {open === s.id && (
                  <Answer
                    id={s.id}
                    onDone={() => {
                      setOpen(null);
                      q.reload();
                    }}
                  />
                )}
              </Card>
            ))}
          </>
        )}
      </Loaded>
    </div>
  );
}
function Answer({ id, onDone }: { id: string; onDone: () => void }) {
  const f = useGet<Form>(`${BASE}/my-surveys/${id}`);
  const [a, setA] = useState<Record<string, unknown>>({});
  const act = useDo(onDone);
  return (
    <Loaded q={f}>
      {(form) => {
        const missing = form.questions.filter(
          (q) =>
            q.required &&
            (a[q.id] === undefined ||
              a[q.id] === "" ||
              (Array.isArray(a[q.id]) && (a[q.id] as unknown[]).length === 0)),
        );
        return (
          <div className="mt-3 space-y-4 border-t border-line pt-3">
            <Banner>{form.privacy}</Banner>
            {form.questions.map((q, i) => (
              <div key={q.id} className="space-y-1">
                <p className="text-sm font-medium">
                  {i + 1}. {q.prompt}
                  {q.required && <span aria-hidden="true"> *</span>}
                </p>
                {q.type === "single" && (
                  <div className="space-y-1">
                    {q.options?.map((o) => (
                      <label key={o.id} className="flex min-h-[36px] items-center gap-2 text-sm">
                        <input
                          type="radio"
                          name={`${id}-${q.id}`}
                          checked={a[q.id] === o.id}
                          onChange={() => setA({ ...a, [q.id]: o.id })}
                        />
                        {o.label}
                      </label>
                    ))}
                  </div>
                )}
                {q.type === "multi" && (
                  <div className="space-y-1">
                    {q.options?.map((o) => (
                      <Check
                        key={o.id}
                        label={o.label}
                        checked={((a[q.id] as string[]) ?? []).includes(o.id)}
                        onChange={(on) => {
                          const cur = (a[q.id] as string[]) ?? [];
                          setA({
                            ...a,
                            [q.id]: on ? [...cur, o.id] : cur.filter((x) => x !== o.id),
                          });
                        }}
                      />
                    ))}
                  </div>
                )}
                {q.type === "yesno" && (
                  <div className="flex gap-4 text-sm">
                    {[true, false].map((v) => (
                      <label key={String(v)} className="flex min-h-[36px] items-center gap-2">
                        <input
                          type="radio"
                          name={`${id}-${q.id}`}
                          checked={a[q.id] === v}
                          onChange={() => setA({ ...a, [q.id]: v })}
                        />
                        {v ? "Yes" : "No"}
                      </label>
                    ))}
                  </div>
                )}
                {q.type === "scale" && (q.min ?? 1) === 1 && (
                  <Scale
                    label="Your rating"
                    value={typeof a[q.id] === "number" ? (a[q.id] as number) : null}
                    onChange={(v) => setA({ ...a, [q.id]: v })}
                    max={q.max ?? 5}
                    low={q.lowLabel}
                    high={q.highLabel}
                  />
                )}
                {q.type === "scale" && (q.min ?? 1) !== 1 && (
                  <Field
                    label={`Your rating (${q.min} to ${q.max})`}
                    type="number"
                    value={a[q.id] === undefined ? "" : String(a[q.id])}
                    onChange={(v) => setA({ ...a, [q.id]: v === "" ? undefined : Number(v) })}
                  />
                )}
                {q.type === "number" && (
                  <Field
                    label="Your answer"
                    type="number"
                    value={a[q.id] === undefined ? "" : String(a[q.id])}
                    onChange={(v) => setA({ ...a, [q.id]: v === "" ? undefined : Number(v) })}
                  />
                )}
                {q.type === "text" && (
                  <Field
                    label="Your answer"
                    area
                    rows={3}
                    max={2000}
                    value={String(a[q.id] ?? "")}
                    onChange={(v) => setA({ ...a, [q.id]: v })}
                  />
                )}
              </div>
            ))}
            {act.view}
            <ActionButton
              busy={act.busy}
              disabled={missing.length > 0}
              why={missing.length ? `Still to answer: ${missing[0].prompt}` : ""}
              onClick={() =>
                void act.run(
                  `${BASE}/my-surveys/${id}/answer`,
                  "POST",
                  { answers: a },
                  "Thank you. Your answers were saved.",
                )
              }
            >
              Send my answers
            </ActionButton>
            <p className="text-xs text-ink/55">{words(form.state)} · you can answer once.</p>
          </div>
        );
      }}
    </Loaded>
  );
}
