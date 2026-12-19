// B2 ADS-019 (applicant side) — read the decision and appeal it once within the window.
// Routes called: GET /registry-b2-applicant/me/applications/:id/appeals, POST /registry-b2-applicant/me/applications/:id/appeals,
//   GET /registry-b2-applicant/me/applications/:id/summary, POST /registry-b2-applicant/me/appeals/:id/withdraw
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, day, when } from "../ui51";
import { Card, Field, TwoStep } from "../ui56";
import { Banner, Hint, PageHeader, ToneBadge } from "../ui57";
import { STATUS_WORDS, WithApplication, statusTone } from "./applicantShared";

const BASE = "/registry-b2-applicant";
type Summary = { status: string; decisionNote: string | null; decidedAt: string | null };
type Appeals = {
  canFile: boolean;
  cannotFileBecause: string | null;
  windowEnds: string | null;
  appeals: {
    id: string;
    status: string;
    grounds: string;
    outcomeNote: string | null;
    createdAt: string;
    decidedAt: string | null;
  }[];
};
const WORDS: Record<string, string> = {
  filed: "Received",
  in_review: "Being reviewed",
  referred: "Referred to the Principal",
  upheld: "Upheld: your application is being reviewed again",
  dismissed: "Not upheld",
  withdrawn: "Withdrawn",
};

export default function ApplicantAppealScreen() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="My decision and appeal"
        intro="What admissions decided and, if you disagree, how to appeal."
      />
      <WithApplication>{(app) => <Body id={app.id} />}</WithApplication>
    </div>
  );
}

function Body({ id }: { id: string }) {
  const sum = useGet<Summary>(`${BASE}/me/applications/${id}/summary`, [id]);
  const ap = useGet<Appeals>(`${BASE}/me/applications/${id}/appeals`, [id]);
  const [grounds, setGrounds] = useState("");
  const act = useAction(() => {
    setGrounds("");
    ap.reload();
    sum.reload();
  });
  return (
    <div className="space-y-4">
      <Loaded q={sum}>
        {(s) => (
          <Card title="Decision">
            <div className="flex flex-wrap items-center gap-2">
              <ToneBadge text={STATUS_WORDS[s.status] ?? s.status} tone={statusTone(s.status)} />
              {s.decidedAt && <span className="text-xs text-ink/60">{day(s.decidedAt)}</span>}
            </div>
            <p className="mt-2 text-sm">
              {s.decisionNote ??
                (["SUBMITTED", "UNDER_REVIEW"].includes(s.status)
                  ? "No decision yet. Admissions is still reviewing your application."
                  : "No note was left with this decision.")}
            </p>
          </Card>
        )}
      </Loaded>
      <Loaded q={ap}>
        {(a) => (
          <div className="space-y-3">
            {a.appeals.map((x) => (
              <Card key={x.id} title={`Appeal sent ${when(x.createdAt)}`}>
                <ToneBadge
                  text={WORDS[x.status] ?? x.status}
                  tone={
                    x.status === "upheld" ? "ok" : x.status === "dismissed" ? "danger" : "neutral"
                  }
                />
                <p className="mt-2 text-sm text-ink/80">Your grounds: {x.grounds}</p>
                {x.outcomeNote && <p className="mt-1 text-sm">Outcome: {x.outcomeNote}</p>}
                {x.status === "filed" && (
                  <div className="mt-2">
                    <TwoStep
                      label="Withdraw this appeal"
                      sure="Yes, withdraw"
                      danger
                      disabled={act.busy}
                      onYes={() =>
                        void act.run(
                          `${BASE}/me/appeals/${x.id}/withdraw`,
                          "POST",
                          undefined,
                          "Appeal withdrawn.",
                        )
                      }
                    />
                  </div>
                )}
              </Card>
            ))}
            {a.canFile ? (
              <Card title="Appeal this decision">
                {a.windowEnds && (
                  <Hint>
                    You can appeal until {day(a.windowEnds)}. A decision can be appealed once.
                  </Hint>
                )}
                <Field
                  label="Why do you think the decision should change?"
                  value={grounds}
                  onChange={setGrounds}
                  area
                  rows={5}
                  max={3000}
                  hint="Give facts: a grade that was missed, a document that was not read, a mistake in the process."
                />
                <button
                  type="button"
                  disabled={act.busy || grounds.trim().length < 30}
                  className="mt-2 min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
                  onClick={() =>
                    void act.run(
                      `${BASE}/me/applications/${id}/appeals`,
                      "POST",
                      { grounds },
                      "Your appeal was sent. We will message you when it is decided.",
                    )
                  }
                >
                  {act.busy ? "Sending…" : "Send my appeal"}
                </button>
                <Notice msg={act.msg} err={act.err} />
              </Card>
            ) : a.appeals.length === 0 && a.cannotFileBecause ? (
              <Banner title="Appeal not available">{a.cannotFileBecause}</Banner>
            ) : (
              <Notice msg={act.msg} err={act.err} />
            )}
          </div>
        )}
      </Loaded>
    </div>
  );
}
