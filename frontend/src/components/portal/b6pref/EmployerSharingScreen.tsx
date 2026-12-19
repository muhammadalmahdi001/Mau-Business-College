// B6 EMP-011 employer side: read and accept the data-sharing notice, and see what is shared about each trainee.
// Routes called: GET /registry-b6-pref/employer/notice, /employer/sharing; POST /employer/notice/:id/accept
import { Loaded, useGet, day } from "../ui51";
import { Card } from "../ui56";
import { Banner, DataTable, PageHeader, ToneBadge } from "../ui57";
import { ActionButton } from "../b3shared";
import { useDo } from "../b6shared/b6kit";

const BASE = "/registry-b6-pref";
type N = {
  notice: null | {
    id: string;
    version: number;
    title: string;
    body: string;
    categories: { id: string; label: string; why: string }[];
    neverShared: string[];
    publishedAt: string;
  };
  accepted: boolean;
  acceptedBy?: string;
  acceptedAt?: string;
  canAccept?: boolean;
};
export default function EmployerSharingScreen() {
  const q = useGet<N>(`${BASE}/employer/notice`);
  const s = useGet<{
    items: {
      id: string;
      trainee: string;
      categories: string[];
      grantedAt: string;
      expiresAt: string;
      state: string;
      revokeReason: string | null;
    }[];
  }>(`${BASE}/employer/sharing`);
  const act = useDo(() => {
    q.reload();
    s.reload();
  });
  return (
    <div className="space-y-4">
      <PageHeader
        title="Data sharing"
        intro="What the college may show your organisation about trainees placed with you, and for how long."
      />
      {act.view}
      <Loaded q={q}>
        {(d) =>
          !d.notice ? (
            <Banner>
              The college has not published a data-sharing notice yet. Until it does, you see only
              the name and dates of each trainee.
            </Banner>
          ) : (
            <>
              <Banner
                tone={d.accepted ? "ok" : "warn"}
                title={
                  d.accepted
                    ? `Accepted by ${d.acceptedBy} on ${day(d.acceptedAt)}`
                    : "You have not accepted the current notice"
                }
              >
                {d.accepted
                  ? "Your organisation can now be given access to details for trainees placed with you."
                  : "The college cannot share anything beyond the trainee's name and dates until an owner or manager accepts."}
              </Banner>
              <Card title={`Version ${d.notice.version}: ${d.notice.title}`}>
                <p className="whitespace-pre-wrap text-sm">{d.notice.body}</p>
                <h4 className="mt-3 text-sm font-medium">What may be shared</h4>
                <ul className="list-disc pl-5 text-sm">
                  {d.notice.categories.map((c) => (
                    <li key={c.id}>
                      <strong>{c.label}</strong>: {c.why}
                    </li>
                  ))}
                </ul>
                <h4 className="mt-3 text-sm font-medium">Never shared</h4>
                <p className="text-sm">{d.notice.neverShared.join("; ")}.</p>
                {!d.accepted && (
                  <div className="mt-3">
                    <ActionButton
                      busy={act.busy}
                      disabled={!d.canAccept}
                      why="Only an owner or manager can accept."
                      onClick={() =>
                        void act.run(
                          `${BASE}/employer/notice/${d.notice!.id}/accept`,
                          "POST",
                          {},
                          "Accepted.",
                        )
                      }
                    >
                      I accept on behalf of my organisation
                    </ActionButton>
                  </div>
                )}
              </Card>
            </>
          )
        }
      </Loaded>
      <Loaded q={s}>
        {(d) => (
          <DataTable
            caption="What is shared about each trainee"
            rows={d.items}
            rowKey={(r) => r.id}
            empty="Nothing has been shared yet."
            columns={[
              { key: "t", head: "Trainee", cell: (r) => r.trainee, sort: (r) => r.trainee },
              { key: "c", head: "Shared", cell: (r) => r.categories.join(", ") },
              { key: "e", head: "Until", cell: (r) => day(r.expiresAt), sort: (r) => r.expiresAt },
              {
                key: "s",
                head: "State",
                cell: (r) => (
                  <ToneBadge
                    text={
                      r.state === "active"
                        ? "Active"
                        : r.state === "revoked"
                          ? "Withdrawn"
                          : "Expired"
                    }
                    tone={r.state === "active" ? "ok" : "neutral"}
                  />
                ),
              },
            ]}
          />
        )}
      </Loaded>
    </div>
  );
}
