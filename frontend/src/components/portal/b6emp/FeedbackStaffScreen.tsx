// B6 EMP-006 staff list of supervisor feedback, with low scores flagged for follow-up.
// Routes called: GET /registry-b6-emp/feedback/staff?flagged=1; POST /feedback/:id/acknowledge
import { useState } from "react";
import { Loaded, useGet, day, words } from "../ui51";
import { Check, Figure, FigureRow } from "../ui56";
import { Empty, PageHeader, ToneBadge } from "../ui57";
import { ActionButton } from "../b3shared";
import { Item, useDo } from "../b6shared/b6kit";

const BASE = "/registry-b6-emp";
type D = {
  dimensions: { id: string; label: string }[];
  items: {
    id: string;
    trainee: string;
    employer: string;
    author: string;
    periodEnd: string;
    ratings: Record<string, number>;
    mean: number;
    flags: string[];
    strengths: string;
    improvements: string;
    acknowledged: boolean;
  }[];
  tally: { total: number; flagged: number; unacknowledged: number };
};
export default function FeedbackStaffScreen() {
  const [flagged, setFlagged] = useState(true);
  const q = useGet<D>(`${BASE}/feedback/staff${flagged ? "?flagged=1" : ""}`);
  const act = useDo(q.reload);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Employer feedback on trainees"
        intro="Low ratings on safety, attendance or overall need a follow-up call. Mark them seen once you have acted."
      />
      <Check label="Only show low ratings" checked={flagged} onChange={setFlagged} />
      {act.view}
      <Loaded q={q}>
        {(d) => (
          <div className="space-y-3">
            <FigureRow>
              <Figure label="Feedback received" value={d.tally.total} />
              <Figure label="Low ratings" value={d.tally.flagged} />
              <Figure
                label="Not yet followed up"
                value={d.tally.unacknowledged}
                tone={d.tally.unacknowledged ? "warn" : undefined}
              />
            </FigureRow>
            {d.items.length === 0 && <Empty>No feedback to show.</Empty>}
            {d.items.map((f) => (
              <Item
                key={f.id}
                title={f.trainee}
                sub={`${f.employer} · from ${f.author} · period ending ${day(f.periodEnd)}`}
                badges={
                  <>
                    <ToneBadge
                      text={`Average ${f.mean}`}
                      tone={f.flags.length ? "danger" : "neutral"}
                    />
                    {f.flags.map((x) => (
                      <ToneBadge key={x} text={words(x)} tone="danger" />
                    ))}
                    {f.acknowledged && <ToneBadge text="Followed up" tone="ok" />}
                  </>
                }
                actions={
                  f.flags.length && !f.acknowledged ? (
                    <ActionButton
                      busy={act.busy}
                      onClick={() =>
                        void act.run(
                          `${BASE}/feedback/${f.id}/acknowledge`,
                          "POST",
                          {},
                          "Marked as followed up.",
                        )
                      }
                    >
                      Mark followed up
                    </ActionButton>
                  ) : undefined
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
