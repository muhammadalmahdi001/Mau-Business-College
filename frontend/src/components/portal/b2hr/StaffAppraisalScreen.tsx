// B2 HRM-015 (staff self-service) — your appraisal: self-assessment, results, acknowledgement; and appraisals you review.
// Routes called: GET /registry-b2-hr/appraisals/mine, GET /registry-b2-hr/appraisals/to-review, POST /registry-b2-hr/appraisals/:id/{self,review,acknowledge}
import { useState } from "react";
import { Loaded, Notice, Tabs, useAction, useGet } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";
import { tone } from "./hrShared";

const BASE = "/registry-b2-hr";
type Goal = {
  title: string;
  weight: number;
  selfScore?: number | null;
  managerScore?: number | null;
};
type A = {
  id: string;
  cycle: string;
  staff: string;
  reviewer: string;
  status: string;
  goals: Goal[];
  selfComment: string | null;
  managerComment: string | null;
  overallScore: number | null;
  rating: string | null;
  selfAverage: number;
  managerAverage: number;
  needsCalibration: boolean;
  staffResponse: string | null;
};
const STATUS: Record<string, string> = {
  draft: "Waiting for your self-assessment",
  self_submitted: "With your reviewer",
  reviewed: "Reviewed, waiting for HR to finalise",
  finalised: "Final: please read and respond",
  acknowledged: "Complete",
};

export default function StaffAppraisalScreen() {
  const [tab, setTab] = useState("mine");
  const mine = useGet<A[]>(`${BASE}/appraisals/mine`);
  const rev = useGet<A[]>(`${BASE}/appraisals/to-review`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Performance appraisal"
        intro="Score your own goals honestly, then your reviewer scores them. HR finalises the result and you can respond to it."
      />
      <Tabs
        tabs={[
          { id: "mine", label: "My appraisal" },
          { id: "review", label: "Appraisals I review" },
        ]}
        value={tab}
        onChange={setTab}
        label="Appraisal"
      />
      {tab === "mine" ? (
        <Loaded q={mine} empty={<Empty>You have no appraisal in this cycle yet.</Empty>}>
          {(rows) =>
            rows.length === 0 ? (
              <Empty>You have no appraisal in this cycle yet.</Empty>
            ) : (
              <div className="space-y-4">
                {rows.map((a) => (
                  <Form key={a.id} a={a} mode="self" onDone={mine.reload} />
                ))}
              </div>
            )
          }
        </Loaded>
      ) : (
        <Loaded q={rev} empty={<Empty>Nothing is waiting for your review.</Empty>}>
          {(rows) =>
            rows.length === 0 ? (
              <Empty>Nothing is waiting for your review.</Empty>
            ) : (
              <div className="space-y-4">
                {rows.map((a) => (
                  <Form key={a.id} a={a} mode="review" onDone={rev.reload} />
                ))}
              </div>
            )
          }
        </Loaded>
      )}
    </div>
  );
}

function Form({ a, mode, onDone }: { a: A; mode: "self" | "review"; onDone: () => void }) {
  const [scores, setScores] = useState<number[]>(
    a.goals.map((g) => (mode === "self" ? g.selfScore : g.managerScore) ?? 0),
  );
  const [comment, setComment] = useState(
    mode === "self" ? (a.selfComment ?? "") : (a.managerComment ?? ""),
  );
  const [resp, setResp] = useState("");
  const act = useAction(onDone);
  const canSelf = mode === "self" && a.status === "draft";
  const canReview = mode === "review" && ["self_submitted", "reviewed"].includes(a.status);
  const editable = canSelf || canReview;
  return (
    <Card
      title={`${mode === "review" ? a.staff : a.cycle}`}
      action={<ToneBadge text={STATUS[a.status] ?? a.status} tone={tone(a.status)} />}
    >
      <div className="space-y-3">
        <ul className="space-y-2 text-sm">
          {a.goals.map((g, n) => (
            <li key={n} className="border border-line p-2">
              <p className="font-medium">
                {g.title} <span className="text-xs font-normal text-ink/60">({g.weight}%)</span>
              </p>
              {mode === "review" && g.selfScore ? (
                <p className="text-xs text-ink/70">Self score: {g.selfScore}</p>
              ) : null}
              {editable ? (
                <div
                  role="radiogroup"
                  aria-label={`Score for ${g.title}`}
                  className="mt-1 flex gap-2"
                >
                  {[1, 2, 3, 4, 5].map((s) => (
                    <button
                      key={s}
                      type="button"
                      role="radio"
                      aria-checked={scores[n] === s}
                      className={`min-h-[44px] min-w-[44px] border ${scores[n] === s ? "border-navy bg-navy text-white" : "border-line"}`}
                      onClick={() => setScores(scores.map((x, i) => (i === n ? s : x)))}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-ink/70">
                  Self {g.selfScore ?? "—"}
                  {(a.status !== "draft" && a.status !== "self_submitted") || mode === "review"
                    ? ` · reviewer ${g.managerScore ?? "—"}`
                    : ""}
                </p>
              )}
            </li>
          ))}
        </ul>
        {editable ? (
          <Field
            label={mode === "self" ? "Your self-assessment" : "Your comment on this person's year"}
            value={comment}
            onChange={setComment}
            area
            rows={4}
            max={3000}
          />
        ) : (
          <div className="space-y-1 text-sm">
            {a.selfComment && (
              <p>
                <strong>Self-assessment:</strong> {a.selfComment}
              </p>
            )}
            {a.managerComment && ["finalised", "acknowledged"].includes(a.status) && (
              <p>
                <strong>Reviewer:</strong> {a.managerComment}
              </p>
            )}
          </div>
        )}
        {a.needsCalibration && mode === "review" && (
          <Banner tone="warn" title="Big gap between self and reviewer scores">
            Talk it through with {a.staff} before HR finalises.
          </Banner>
        )}
        {["finalised", "acknowledged"].includes(a.status) && mode === "self" && (
          <FigureRow>
            <Figure label="Overall score" value={a.overallScore ?? "—"} />
            <Figure label="Rating" value={a.rating ?? "—"} tone="ok" />
          </FigureRow>
        )}
        {canSelf && (
          <button
            type="button"
            disabled={act.busy || scores.some((s) => !s)}
            className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
            onClick={() =>
              void act.run(
                `${BASE}/appraisals/${a.id}/self`,
                "POST",
                { scores, comment },
                "Submitted to your reviewer.",
              )
            }
          >
            Submit my self-assessment
          </button>
        )}
        {canReview && (
          <button
            type="button"
            disabled={act.busy || scores.some((s) => !s)}
            className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
            onClick={() =>
              void act.run(
                `${BASE}/appraisals/${a.id}/review`,
                "POST",
                { scores, comment },
                "Review saved. HR will finalise it.",
              )
            }
          >
            Save my review
          </button>
        )}
        {mode === "self" && a.status === "finalised" && (
          <div className="space-y-2">
            <Field
              label="Your response (optional)"
              value={resp}
              onChange={setResp}
              area
              rows={2}
              max={1500}
            />
            <button
              type="button"
              disabled={act.busy}
              className="min-h-[44px] bg-navy px-4 text-white"
              onClick={() =>
                void act.run(
                  `${BASE}/appraisals/${a.id}/acknowledge`,
                  "POST",
                  { response: resp || undefined },
                  "Thank you. Your appraisal is complete.",
                )
              }
            >
              I have read it
            </button>
          </div>
        )}
        <Notice msg={act.msg} err={act.err} />
      </div>
    </Card>
  );
}
