// B6 ATT-013 attachment office reviews employer completion confirmations.
// Routes called: GET /registry-b6-emp/completion-review; POST /completion-review/:id/accept, /completion-review/:id/query
import { useState } from "react";
import { Loaded, Tabs, TabPanel, useGet, day, when, words } from "../ui51";
import { Figure, FigureRow } from "../ui56";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";
import { ActionButton, tone } from "../b3shared";
import { Item, ReasonAction, useDo } from "../b6shared/b6kit";

const BASE = "/registry-b6-emp";
type Row = {
  id: string;
  trainee: string;
  studentNumber: string;
  employer: string;
  startDate: string;
  endDate: string;
  logbookWeeks: number;
  outcome: string;
  hours: number;
  daysAbsent: number;
  competencies: { name: string; level: string }[];
  comment: string;
  status: string;
  confirmedBy: string;
  submittedAt: string;
  reviewedBy: string;
  reviewNote: string | null;
};
type D = {
  canReview: boolean;
  items: Row[];
  tally: { toReview: number; queried: number; accepted: number };
};

export default function CompletionReviewScreen() {
  const q = useGet<D>(`${BASE}/completion-review`);
  const act = useDo(q.reload);
  const [tab, setTab] = useState("submitted");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Placement completion review"
        intro="Check what employers confirmed against the logbook and attendance. Accepting closes the placement; a query sends it back to the employer."
      />
      <Loaded q={q}>
        {(d) => {
          const rows = d.items.filter((i) => i.status === tab);
          return (
            <div className="space-y-3">
              {act.view}
              <FigureRow>
                <Figure
                  label="To review"
                  value={d.tally.toReview}
                  tone={d.tally.toReview ? "warn" : undefined}
                />
                <Figure label="Sent back" value={d.tally.queried} />
                <Figure label="Accepted" value={d.tally.accepted} />
              </FigureRow>
              <Tabs
                label="Status"
                value={tab}
                onChange={setTab}
                tabs={[
                  { id: "submitted", label: "To review" },
                  { id: "queried", label: "Sent back" },
                  { id: "accepted", label: "Accepted" },
                ]}
              />
              <TabPanel id={tab}>
                {rows.length === 0 ? (
                  <Empty>Nothing here.</Empty>
                ) : (
                  <div className="space-y-3">
                    {rows.map((r) => (
                      <Item
                        key={r.id}
                        title={`${r.trainee} (${r.studentNumber})`}
                        sub={`${r.employer} · ${day(r.startDate)} to ${day(r.endDate)} · confirmed by ${r.confirmedBy} on ${when(r.submittedAt)}`}
                        badges={<ToneBadge text={words(r.status)} tone={tone(r.status)} />}
                        actions={
                          d.canReview && r.status === "submitted" ? (
                            <>
                              <ActionButton
                                busy={act.busy}
                                onClick={() =>
                                  void act.run(
                                    `${BASE}/completion-review/${r.id}/accept`,
                                    "POST",
                                    {},
                                    "Accepted. The placement is closed.",
                                  )
                                }
                              >
                                Accept
                              </ActionButton>
                              <ReasonAction
                                label="Send back with a query"
                                min={10}
                                placeholder="What does the employer need to fix?"
                                busy={act.busy}
                                onGo={(note) =>
                                  void act.run(
                                    `${BASE}/completion-review/${r.id}/query`,
                                    "POST",
                                    { note },
                                    "Sent back to the employer.",
                                  )
                                }
                              />
                            </>
                          ) : undefined
                        }
                      >
                        <p>
                          {words(r.outcome)} · {r.hours} hours · {r.daysAbsent} days absent ·{" "}
                          {r.logbookWeeks} logbook weeks
                        </p>
                        {r.logbookWeeks === 0 && (
                          <Banner tone="warn" title="No logbook">
                            The trainee has no logbook entries. Check before accepting.
                          </Banner>
                        )}
                        {r.competencies.length > 0 && (
                          <p className="text-ink/70">
                            {r.competencies.map((c) => `${c.name} (${c.level})`).join(", ")}
                          </p>
                        )}
                        {r.comment && (
                          <p className="whitespace-pre-wrap text-ink/70">{r.comment}</p>
                        )}
                        {r.reviewNote && (
                          <p className="text-xs text-ink/60">
                            Review note by {r.reviewedBy}: {r.reviewNote}
                          </p>
                        )}
                      </Item>
                    ))}
                  </div>
                )}
              </TabPanel>
            </div>
          );
        }}
      </Loaded>
    </div>
  );
}
