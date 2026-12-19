// B2 APP-011 — ask admissions to correct a detail on the application.
// Routes called: GET /registry-b2-applicant/me/applications/:id/corrections, POST /registry-b2-applicant/me/applications/:id/corrections,
//   POST /registry-b2-applicant/me/corrections/:id/withdraw
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, when } from "../ui51";
import { Card, Field, TwoStep } from "../ui56";
import { Empty, PageHeader, ToneBadge } from "../ui57";
import { WithApplication } from "./applicantShared";

const BASE = "/registry-b2-applicant";
type Data = {
  fields: { id: string; label: string; current: string }[];
  requests: {
    id: string;
    label: string;
    oldValue: string | null;
    newValue: string;
    reason: string;
    status: string;
    decisionNote: string | null;
    createdAt: string;
  }[];
};

export default function ApplicantCorrectionsScreen() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Correct my details"
        intro="Spotted a mistake? Ask admissions to fix it. They check the change before it is applied."
      />
      <WithApplication>{(app) => <Body id={app.id} />}</WithApplication>
    </div>
  );
}

function Body({ id }: { id: string }) {
  const q = useGet<Data>(`${BASE}/me/applications/${id}/corrections`, [id]);
  const [field, setField] = useState("");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const act = useAction(() => {
    setValue("");
    setReason("");
    q.reload();
  });
  return (
    <Loaded q={q}>
      {(d) => {
        const f = d.fields.find((x) => x.id === field);
        return (
          <div className="space-y-4">
            <Card title="Ask for a correction">
              <div className="space-y-2">
                <label className="block text-sm font-medium">
                  Which detail is wrong?
                  <select
                    className="input mt-1 w-full"
                    value={field}
                    onChange={(e) => setField(e.target.value)}
                  >
                    <option value="">Choose one</option>
                    {d.fields.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.label}
                      </option>
                    ))}
                  </select>
                </label>
                {f && (
                  <p className="text-sm">
                    Now on your application: <strong>{f.current || "(blank)"}</strong>
                  </p>
                )}
                <Field
                  label="What it should be"
                  value={value}
                  onChange={setValue}
                  max={120}
                  disabled={!field}
                />
                <Field
                  label="Why it needs changing"
                  value={reason}
                  onChange={setReason}
                  area
                  rows={2}
                  max={400}
                  disabled={!field}
                />
                <button
                  type="button"
                  disabled={act.busy || !field}
                  className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
                  onClick={() =>
                    void act.run(
                      `${BASE}/me/applications/${id}/corrections`,
                      "POST",
                      { field, newValue: value, reason },
                      "Sent. Admissions will check and reply.",
                    )
                  }
                >
                  {act.busy ? "Sending…" : "Send request"}
                </button>
                <Notice msg={act.msg} err={act.err} />
              </div>
            </Card>
            <Card title="My requests">
              {d.requests.length === 0 ? (
                <Empty>You have not asked for any corrections.</Empty>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {d.requests.map((r) => (
                    <li key={r.id} className="space-y-1 py-2">
                      <p>
                        <strong>{r.label}</strong>: {r.oldValue || "(blank)"} → {r.newValue}{" "}
                        <ToneBadge
                          text={
                            r.status === "pending"
                              ? "Waiting"
                              : r.status === "approved"
                                ? "Applied"
                                : r.status === "rejected"
                                  ? "Not approved"
                                  : "Withdrawn"
                          }
                          tone={
                            r.status === "approved"
                              ? "ok"
                              : r.status === "rejected"
                                ? "danger"
                                : "neutral"
                          }
                        />
                      </p>
                      <p className="text-xs text-ink/65">
                        {r.reason} · {when(r.createdAt)}
                      </p>
                      {r.decisionNote && (
                        <p className="text-xs">Admissions said: {r.decisionNote}</p>
                      )}
                      {r.status === "pending" && (
                        <TwoStep
                          label="Withdraw"
                          sure="Yes, withdraw"
                          onYes={() =>
                            void act.run(
                              `${BASE}/me/corrections/${r.id}/withdraw`,
                              "POST",
                              undefined,
                              "Withdrawn.",
                            )
                          }
                        />
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        );
      }}
    </Loaded>
  );
}
