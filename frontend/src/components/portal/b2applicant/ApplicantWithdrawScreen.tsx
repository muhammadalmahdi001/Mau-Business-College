// B2 APP-013 — withdraw an application and see how long records are kept.
// Routes called: GET /registry-b2-applicant/me/applications/:id/closure, POST /registry-b2-applicant/me/applications/:id/withdraw
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, day } from "../ui51";
import { Card, Field, TwoStep } from "../ui56";
import { Banner, Hint, PageHeader } from "../ui57";
import { WithApplication } from "./applicantShared";

const BASE = "/registry-b2-applicant";
type Closure = {
  kind: string;
  reason: string;
  closedAt: string;
  retainUntil: string;
  retentionMonths: number;
} | null;

export default function ApplicantWithdrawScreen() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Withdraw my application"
        intro="Change your mind? You can withdraw at any time before you enrol."
      />
      <WithApplication>
        {(app, reloadAll) => <Body id={app.id} onChanged={reloadAll} />}
      </WithApplication>
    </div>
  );
}

function Body({ id, onChanged }: { id: string; onChanged: () => void }) {
  const q = useGet<Closure>(`${BASE}/me/applications/${id}/closure`, [id]);
  const [reason, setReason] = useState("");
  const act = useAction(() => {
    q.reload();
    onChanged();
  });
  return (
    <Loaded q={q}>
      {(c) =>
        c ? (
          <Banner tone="warn" title={`Closed on ${day(c.closedAt)}`}>
            {c.reason}. We keep your application records until {day(c.retainUntil)} (
            {c.retentionMonths} months), then review them for removal. You may ask for earlier
            removal under the data protection rules.
          </Banner>
        ) : (
          <Card title="Withdraw">
            <div className="space-y-2">
              <Hint>
                Withdrawing closes your application and cancels any offer. Your records are kept for
                12 months and then reviewed for removal.
              </Hint>
              <Field
                label="Why are you withdrawing?"
                value={reason}
                onChange={setReason}
                area
                rows={2}
                max={400}
              />
              <TwoStep
                label="Withdraw my application"
                sure="Yes, withdraw it"
                danger
                disabled={act.busy || reason.trim().length < 5}
                onYes={() =>
                  void act.run(
                    `${BASE}/me/applications/${id}/withdraw`,
                    "POST",
                    { reason },
                    "Your application was withdrawn.",
                  )
                }
              />
              <Notice msg={act.msg} err={act.err} />
            </div>
          </Card>
        )
      }
    </Loaded>
  );
}
