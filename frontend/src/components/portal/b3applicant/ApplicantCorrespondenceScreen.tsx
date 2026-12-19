// B3 APP-008 / APP-009 — everything the college has sent me about this application, and how each copy was delivered.
// Routes called: GET /registry-b3-applicant/me/applications/:id/correspondence
import { Loaded, useGet, when } from "../ui51";
import { Card } from "../ui56";
import { Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { WithApplication } from "../b2applicant/applicantShared";

const BASE = "/registry-b3-applicant";
type Msg = {
  id: string;
  direction: string;
  subject: string;
  body: string;
  at: string;
  read: boolean;
  copies: { channel: string; status: string; reason: string | null }[];
};

export default function ApplicantCorrespondenceScreen() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Messages from the college"
        intro="Every message about your application is kept here, even if an e-mail or SMS copy did not reach you."
      />
      <WithApplication>{(app) => <List applicationId={app.id} />}</WithApplication>
    </div>
  );
}

function List({ applicationId }: { applicationId: string }) {
  const q = useGet<Msg[]>(`${BASE}/me/applications/${applicationId}/correspondence`, [
    applicationId,
  ]);
  return (
    <Loaded q={q} empty={<Empty>No messages yet.</Empty>}>
      {(rows) => (
        <>
          {rows.length === 0 ? (
            <Empty>No messages yet.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((m) => (
                <li key={m.id}>
                  <Card title={m.subject}>
                    <p className="text-xs text-ink/60">
                      {m.direction === "inbound" ? "You sent this" : "From the college"} ·{" "}
                      {when(m.at)}{" "}
                      {!m.read && m.direction !== "inbound" && <ToneBadge text="New" tone="warn" />}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-sm">{m.body}</p>
                    {m.copies.length > 0 && (
                      <ul className="mt-2 space-y-1 text-xs text-ink/70">
                        {m.copies.map((c, i) => (
                          <li key={i}>
                            {c.channel.toUpperCase()} copy:{" "}
                            {c.status === "failed"
                              ? "not delivered"
                              : c.status === "skipped"
                                ? "not sent"
                                : "sent"}
                            {c.reason ? `. ${c.reason}` : ""}
                          </li>
                        ))}
                      </ul>
                    )}
                  </Card>
                </li>
              ))}
            </ul>
          )}
          <Hint>Change how you receive messages in your preferences.</Hint>
        </>
      )}
    </Loaded>
  );
}
