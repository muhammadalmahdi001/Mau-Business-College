// B3 APP-010 — the applicant reads the current data-protection notice and acknowledges it.
// Routes called: GET /registry-b3-applicant/me/notice; POST /registry-b3-applicant/me/notice/acknowledge
import { Loaded, Notice, useAction, useGet, when } from "../ui51";
import { Card } from "../ui56";
import { Banner, Empty, PageHeader } from "../ui57";
import { ActionButton } from "../b3shared";

const BASE = "/registry-b3-applicant";
type Data = {
  notice: {
    version: number;
    title: string;
    summary: string;
    body: string;
    changeNote: string;
    publishedAt: string;
  } | null;
  acknowledged: boolean;
  acknowledgedAt: string | null;
  applications?: { id: string; refNumber: string; programme: string }[];
};

export default function ApplicantNoticeScreen() {
  const q = useGet<Data>(`${BASE}/me/notice`);
  const act = useAction(q.reload);
  return (
    <div className="space-y-4">
      <PageHeader
        title="How we use your personal data"
        intro="Before you accept an offer or file an appeal you need to confirm you have read this notice. It takes a minute."
      />
      <Loaded q={q} empty={<Empty>No notice has been published.</Empty>}>
        {(d) => {
          if (!d.notice)
            return <Empty>There is no data-protection notice to acknowledge at the moment.</Empty>;
          const n = d.notice;
          return (
            <>
              {d.acknowledged ? (
                <Banner tone="ok" title="You have acknowledged this notice">
                  Version {n.version}, on {when(d.acknowledgedAt)}.
                </Banner>
              ) : (
                <Banner tone="warn" title="Please read and acknowledge">
                  You cannot respond to an offer or file an appeal until you do.
                </Banner>
              )}
              <Card title={`${n.title} (version ${n.version})`}>
                <p className="text-sm font-medium">{n.summary}</p>
                {n.changeNote && (
                  <p className="mt-1 text-sm text-ink/70">What changed: {n.changeNote}</p>
                )}
                <div
                  className="mt-3 max-h-[28rem] overflow-y-auto whitespace-pre-wrap border-t pt-3 text-sm"
                  tabIndex={0}
                  aria-label="Full notice text"
                >
                  {n.body}
                </div>
                <p className="mt-2 text-xs text-ink/60">Published {when(n.publishedAt)}</p>
              </Card>
              {!d.acknowledged && (
                <div>
                  <ActionButton
                    busy={act.busy}
                    onClick={() =>
                      void act.run(
                        `${BASE}/me/notice/acknowledge`,
                        "POST",
                        { version: n.version, applicationId: d.applications?.[0]?.id },
                        "Thank you. Your acknowledgement is recorded.",
                      )
                    }
                  >
                    I have read this notice
                  </ActionButton>
                </div>
              )}
              <Notice msg={act.msg} err={act.err} />
            </>
          );
        }}
      </Loaded>
    </div>
  );
}
