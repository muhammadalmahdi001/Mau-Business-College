// B2 APP-006 / APP-007 — read the offer letter, accept or decline it.
// Routes called: GET /registry-b2-applicant/me/applications/:id/offer, POST /registry-b2-applicant/me/offers/:id/respond
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, day } from "../ui51";
import { Field, TwoStep } from "../ui56";
import { Banner, Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { INTAKE_WORDS, WithApplication } from "./applicantShared";

const BASE = "/registry-b2-applicant";
type Offer = {
  id: string;
  status: string;
  letterText: string;
  expiresAt: string;
  issuedAt: string;
  intakeKey: string;
  respondedAt: string | null;
  canRespond: boolean;
};
type Data = { refNumber: string; offer: Offer | null };

const WORDS: Record<string, string> = {
  issued: "Waiting for your reply",
  accepted: "You accepted",
  declined: "You declined",
  withdrawn: "Withdrawn by the college",
  expired: "Expired",
  superseded: "Replaced",
};

export default function ApplicantOfferScreen() {
  return (
    <div className="space-y-4">
      <PageHeader title="My offer of admission" intro="Your offer letter and your reply." />
      <WithApplication>
        {(app, reloadAll) => <OfferView id={app.id} onChanged={reloadAll} />}
      </WithApplication>
    </div>
  );
}

function OfferView({ id, onChanged }: { id: string; onChanged: () => void }) {
  const q = useGet<Data>(`${BASE}/me/applications/${id}/offer`, [id]);
  const [note, setNote] = useState("");
  const act = useAction(() => {
    q.reload();
    onChanged();
  });
  return (
    <Loaded q={q}>
      {(d) => {
        const o = d.offer;
        if (!o)
          return (
            <Empty>You have no offer yet. When admissions issues one it will appear here.</Empty>
          );
        return (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <ToneBadge
                text={WORDS[o.status] ?? o.status}
                tone={o.status === "accepted" ? "ok" : o.status === "issued" ? "warn" : "neutral"}
              />
              <span className="text-sm">{INTAKE_WORDS(o.intakeKey)}</span>
            </div>
            {o.canRespond && (
              <Banner tone="warn" title={`Please reply by ${day(o.expiresAt)}`}>
                After that date the place is released to other applicants.
              </Banner>
            )}
            <pre
              className="whitespace-pre-wrap border border-line bg-white p-4 text-sm leading-relaxed"
              aria-label="Offer letter"
            >
              {o.letterText}
            </pre>
            {o.canRespond ? (
              <div className="space-y-2 border border-line bg-white p-4">
                <Field
                  label="A note for admissions (optional)"
                  value={note}
                  onChange={setNote}
                  area
                  rows={2}
                  max={400}
                />
                <div className="flex flex-wrap items-center gap-4">
                  <TwoStep
                    label="Accept this offer"
                    sure="Yes, accept"
                    disabled={act.busy}
                    onYes={() =>
                      void act.run(
                        `${BASE}/me/offers/${o.id}/respond`,
                        "POST",
                        { decision: "accept", note },
                        "You accepted the offer. Admissions will contact you about enrolment.",
                      )
                    }
                  />
                  <TwoStep
                    label="Decline this offer"
                    sure="Yes, decline"
                    danger
                    disabled={act.busy}
                    onYes={() =>
                      void act.run(
                        `${BASE}/me/offers/${o.id}/respond`,
                        "POST",
                        { decision: "decline", note },
                        "You declined the offer. Your application is now closed.",
                      )
                    }
                  />
                </div>
                <Hint>Declining closes your application. You can apply again later.</Hint>
                <Notice msg={act.msg} err={act.err} />
              </div>
            ) : o.respondedAt ? (
              <Hint>You replied on {day(o.respondedAt)}.</Hint>
            ) : null}
          </div>
        );
      }}
    </Loaded>
  );
}
