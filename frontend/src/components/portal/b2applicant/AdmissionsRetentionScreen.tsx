// B2 APP-013 (staff) — closed applications and when their records are due for a retention review.
// Routes called: GET /registry-b2-applicant/retention, POST /registry-b2-applicant/retention/:id/reviewed
import { Loaded, Notice, useAction, useGet, day } from "../ui51";
import { Card, Figure, FigureRow, TwoStep } from "../ui56";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";

const BASE = "/registry-b2-applicant";
type Row = {
  id: string;
  refNumber: string;
  applicant: string;
  kind: string;
  reason: string;
  closedAt: string;
  retainUntil: string;
  retentionMonths: number;
  reviewDue: boolean;
  purgeReviewedAt: string | null;
  reviewedBy: string | null;
};
const KIND: Record<string, string> = {
  withdrawn_by_applicant: "Withdrawn by applicant",
  closed_by_staff: "Closed by admissions",
  offer_declined: "Offer declined",
  offer_expired: "Offer expired",
  enrolled: "Enrolled",
};

export default function AdmissionsRetentionScreen() {
  const q = useGet<Row[]>(`${BASE}/retention`);
  const act = useAction(q.reload);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Record retention"
        intro="Closed applications are kept for a fixed period, then flagged here for a person to decide on removal. Nothing is deleted automatically."
      />
      <Banner title="Policy to confirm">
        The 12-month period is a working default. The Registrar should confirm it against the
        college's data protection policy.
      </Banner>
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q} empty={<Empty>No closed applications yet.</Empty>}>
        {(rows) => (
          <div className="space-y-3">
            <FigureRow>
              <Figure label="Closed applications" value={rows.length} />
              <Figure
                label="Review due"
                value={rows.filter((r) => r.reviewDue).length}
                tone={rows.some((r) => r.reviewDue) ? "warn" : "ok"}
              />
            </FigureRow>
            {rows.length === 0 ? (
              <Empty>No closed applications yet.</Empty>
            ) : (
              rows.map((r) => (
                <Card
                  key={r.id}
                  title={`${r.applicant} · ${r.refNumber}`}
                  action={
                    <ToneBadge
                      text={
                        r.purgeReviewedAt
                          ? "Reviewed"
                          : r.reviewDue
                            ? "Review due"
                            : r.retentionMonths === 0
                              ? "Kept with student record"
                              : "Within retention"
                      }
                      tone={r.reviewDue ? "warn" : "neutral"}
                    />
                  }
                >
                  <p className="text-sm">
                    {KIND[r.kind] ?? r.kind} · closed {day(r.closedAt)} · {r.reason}
                  </p>
                  <p className="text-xs text-ink/65">
                    {r.retentionMonths > 0
                      ? `Keep until ${day(r.retainUntil)}`
                      : "No separate retention period"}
                    {r.reviewedBy
                      ? ` · reviewed by ${r.reviewedBy} on ${day(r.purgeReviewedAt)}`
                      : ""}
                  </p>
                  {r.reviewDue && (
                    <div className="mt-2">
                      <TwoStep
                        label="I have reviewed this record"
                        sure="Yes, mark reviewed"
                        disabled={act.busy}
                        onYes={() =>
                          void act.run(
                            `${BASE}/retention/${r.id}/reviewed`,
                            "POST",
                            undefined,
                            "Marked as reviewed.",
                          )
                        }
                      />
                    </div>
                  )}
                </Card>
              ))
            )}
          </div>
        )}
      </Loaded>
    </div>
  );
}
