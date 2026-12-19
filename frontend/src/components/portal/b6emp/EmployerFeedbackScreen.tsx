// B6 EMP-006 supervisor feedback on a trainee (employer portal).
// Routes called: GET /registry-b6-emp/feedback/mine; POST /feedback/placements/:id
import { useState } from "react";
import { Loaded, useGet, day } from "../ui51";
import { Field, Scale } from "../ui56";
import { Empty, PageHeader, ToneBadge } from "../ui57";
import { ActionButton, DateBox, SelectField } from "../b3shared";
import { Item, useDo, inputDate, dateOnly } from "../b6shared/b6kit";

const BASE = "/registry-b6-emp";
type Dim = { id: string; label: string };
type D = {
  canGive: boolean;
  dimensions: Dim[];
  placements: { id: string; trainee: string; startDate: string; endDate: string }[];
  items: {
    id: string;
    trainee: string;
    periodEnd: string;
    ratings: Record<string, number>;
    mean: number;
    strengths: string;
    improvements: string;
    acknowledged: boolean;
  }[];
};

export default function EmployerFeedbackScreen() {
  const q = useGet<D>(`${BASE}/feedback/mine`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Feedback on trainees"
        intro="Tell the college how each trainee is doing. Low scores on safety or attendance reach the attachment office straight away."
      />
      <Loaded q={q}>
        {(d) => (
          <div className="space-y-4">
            {d.canGive ? (
              <Form d={d} reload={q.reload} />
            ) : (
              <p className="text-sm text-ink/70">Viewers cannot give feedback.</p>
            )}
            <h2 className="text-lg font-semibold">What you have sent</h2>
            {d.items.length === 0 && <Empty>No feedback sent yet.</Empty>}
            {d.items.map((f) => (
              <Item
                key={f.id}
                title={f.trainee}
                sub={`Period ending ${day(f.periodEnd)}`}
                badges={
                  <>
                    <ToneBadge
                      text={`Average ${f.mean} of 5`}
                      tone={f.mean <= 2.2 ? "danger" : "neutral"}
                    />
                    {f.acknowledged && <ToneBadge text="Seen by college" tone="ok" />}
                  </>
                }
              >
                <p className="text-xs text-ink/60">
                  {d.dimensions.map((x) => `${x.label}: ${f.ratings[x.id] ?? "—"}`).join(" · ")}
                </p>
                <p>
                  <strong>Strengths:</strong> {f.strengths}
                </p>
                <p>
                  <strong>To improve:</strong> {f.improvements}
                </p>
              </Item>
            ))}
          </div>
        )}
      </Loaded>
    </div>
  );
}
function Form({ d, reload }: { d: D; reload: () => void }) {
  const [pl, setPl] = useState("");
  const [end, setEnd] = useState(inputDate(0));
  const [r, setR] = useState<Record<string, number>>({});
  const [s, setS] = useState("");
  const [i, setI] = useState("");
  const act = useDo(reload);
  const why = !pl
    ? "Choose the trainee."
    : d.dimensions.some((x) => !r[x.id])
      ? "Rate every area from 1 to 5."
      : s.trim().length < 15
        ? "Say what the trainee does well (15 characters or more)."
        : i.trim().length < 15
          ? "Say what they should improve (15 characters or more)."
          : "";
  return (
    <div className="space-y-3 rounded border border-line p-4">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label="Trainee"
          value={pl}
          options={[
            { id: "", label: "Choose…" },
            ...d.placements.map((p) => ({ id: p.id, label: p.trainee })),
          ]}
          onChange={setPl}
        />
        <DateBox label="Feedback covers up to" value={end} onChange={setEnd} />
      </div>
      {d.dimensions.map((x) => (
        <Scale
          key={x.id}
          name={x.id}
          label={x.label}
          value={r[x.id] ?? 0}
          onChange={(v) => setR({ ...r, [x.id]: v })}
          low="Poor"
          high="Excellent"
        />
      ))}
      <Field label="Strengths" area rows={3} value={s} onChange={setS} max={2000} />
      <Field label="What to improve" area rows={3} value={i} onChange={setI} max={2000} />
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act
            .run(
              `${BASE}/feedback/placements/${pl}`,
              "POST",
              { periodEnd: dateOnly(end), ratings: r, strengths: s.trim(), improvements: i.trim() },
              "Feedback sent.",
            )
            .then((ok) => {
              if (ok) {
                setR({});
                setS("");
                setI("");
              }
            })
        }
      >
        Send feedback
      </ActionButton>
    </div>
  );
}
