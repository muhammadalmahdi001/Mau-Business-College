// B2 APP-008 — choose how admissions contacts you.
// Routes called: GET /registry-b2-applicant/me/preferences, PUT /registry-b2-applicant/me/preferences
import { useEffect, useState } from "react";
import { Loaded, Notice, useAction, useGet, when } from "../ui51";
import { Card, Check } from "../ui56";
import { Hint, PageHeader } from "../ui57";

const BASE = "/registry-b2-applicant";
type Prefs = {
  emailEnabled: boolean;
  smsEnabled: boolean;
  statusUpdates: boolean;
  offers: boolean;
  reminders: boolean;
};
type Data = {
  prefs: Prefs;
  history: { id: string; at: string; snapshot: Record<string, unknown> }[];
};

export default function ApplicantPreferencesScreen() {
  const q = useGet<Data>(`${BASE}/me/preferences`);
  const [p, setP] = useState<Prefs | null>(null);
  useEffect(() => {
    if (q.data) setP(q.data.prefs);
  }, [q.data]);
  const act = useAction(q.reload);
  return (
    <div className="space-y-4">
      <PageHeader
        title="How we contact you"
        intro="Messages always appear in your portal inbox. Choose what else you want."
      />
      <Loaded q={q}>
        {(d) =>
          p && (
            <div className="space-y-4">
              <Card title="Channels">
                <div className="space-y-3">
                  <Check
                    label="E-mail me"
                    checked={p.emailEnabled}
                    onChange={(v) => setP({ ...p, emailEnabled: v })}
                  />
                  <Check
                    label="Text me (SMS)"
                    checked={p.smsEnabled}
                    onChange={(v) => setP({ ...p, smsEnabled: v })}
                    hint="Standard SMS charges from your network may apply."
                  />
                </div>
              </Card>
              <Card title="What to contact me about">
                <div className="space-y-3">
                  <Check
                    label="Changes to my application status"
                    checked={p.statusUpdates}
                    onChange={(v) => setP({ ...p, statusUpdates: v })}
                  />
                  <Check
                    label="My offer of admission"
                    checked={p.offers}
                    onChange={(v) => setP({ ...p, offers: v })}
                    hint="Offers are important, so you will still see them in your inbox even if you turn this off."
                  />
                  <Check
                    label="Reminders about things I still need to do"
                    checked={p.reminders}
                    onChange={(v) => setP({ ...p, reminders: v })}
                  />
                </div>
              </Card>
              <button
                type="button"
                disabled={act.busy}
                className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
                onClick={() =>
                  void act.run(`${BASE}/me/preferences`, "PUT", p, "Your choices were saved.")
                }
              >
                {act.busy ? "Saving…" : "Save my choices"}
              </button>
              <Notice msg={act.msg} err={act.err} />
              {d.history.length > 0 && <Hint>Last changed {when(d.history[0].at)}.</Hint>}
            </div>
          )
        }
      </Loaded>
    </div>
  );
}
