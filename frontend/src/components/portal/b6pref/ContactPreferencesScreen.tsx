// B6 ALU-008 contact preferences (alumni; the same screen works for employers).
// Routes called: GET /registry-b6-pref/contact-preferences/mine; PUT /contact-preferences/mine
import { useEffect, useState } from "react";
import { Loaded, useGet, when } from "../ui51";
import { Card, Check } from "../ui56";
import { Banner, Hint, PageHeader } from "../ui57";
import { ActionButton, DateBox, SelectField } from "../b3shared";
import { dateOnly, inputDate, useDo } from "../b6shared/b6kit";

const BASE = "/registry-b6-pref";
type P = {
  recorded: boolean;
  pref: {
    email: boolean;
    sms: boolean;
    inApp: boolean;
    topics: Record<string, boolean>;
    frequency: string;
    pausedUntil: string | null;
  };
  topics: { id: string; label: string }[];
  frequencies: { id: string; label: string }[];
  history: {
    at: string;
    after: { topics: Record<string, boolean>; email: boolean; sms: boolean; inApp: boolean };
  }[];
  serviceNote: string;
};
export default function ContactPreferencesScreen() {
  const q = useGet<P>(`${BASE}/contact-preferences/mine`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Contact preferences"
        intro="Choose how and about what the college may contact you. You can change this at any time."
      />
      <Loaded q={q}>{(d) => <Form d={d} onSaved={q.reload} />}</Loaded>
    </div>
  );
}
function Form({ d, onSaved }: { d: P; onSaved: () => void }) {
  const [p, setP] = useState(d.pref);
  const [pause, setPause] = useState(!!d.pref.pausedUntil);
  const [until, setUntil] = useState(d.pref.pausedUntil?.slice(0, 10) ?? inputDate(30));
  const act = useDo(onSaved);
  useEffect(() => {
    setP(d.pref);
    setPause(!!d.pref.pausedUntil);
  }, [d]);
  const allOff = !p.email && !p.sms && !p.inApp;
  return (
    <div className="space-y-4">
      {act.view}
      {!d.recorded && (
        <Banner>
          You have not chosen yet. Until you do, you get the college newsletter, events,
          opportunities and surveys in your portal and by email, and no fundraising appeals or text
          messages.
        </Banner>
      )}
      <Card title="How we reach you">
        <Check
          label="In your portal inbox"
          checked={p.inApp}
          onChange={(v) => setP({ ...p, inApp: v })}
        />
        <Check label="Email" checked={p.email} onChange={(v) => setP({ ...p, email: v })} />
        <Check
          label="Text message"
          checked={p.sms}
          onChange={(v) => setP({ ...p, sms: v })}
          hint="Needs a phone number on your profile."
        />
        {allOff && (
          <Banner tone="warn">
            With every channel off, nothing optional will reach you and every topic below is
            switched off.
          </Banner>
        )}
      </Card>
      <Card title="What we may tell you about">
        {d.topics.map((t) => (
          <Check
            key={t.id}
            label={t.label}
            checked={!allOff && !!p.topics[t.id]}
            disabled={allOff}
            onChange={(v) => setP({ ...p, topics: { ...p.topics, [t.id]: v } })}
          />
        ))}
        <Hint>{d.serviceNote}</Hint>
      </Card>
      <Card title="How often">
        <SelectField
          label="Frequency"
          value={p.frequency}
          options={d.frequencies}
          onChange={(v) => setP({ ...p, frequency: v })}
        />
        <Check label="Pause everything optional for a while" checked={pause} onChange={setPause} />
        {pause && (
          <DateBox label="Pause until" value={until} onChange={setUntil} hint="At most 180 days." />
        )}
      </Card>
      <ActionButton
        busy={act.busy}
        onClick={() =>
          void act.run(
            `${BASE}/contact-preferences/mine`,
            "PUT",
            {
              email: p.email,
              sms: p.sms,
              inApp: p.inApp,
              topics: p.topics,
              frequency: p.frequency,
              pausedUntil: pause ? dateOnly(until) : null,
            },
            "Your preferences were saved.",
          )
        }
      >
        Save my preferences
      </ActionButton>
      {d.history.length > 0 && <Hint>Last changed {when(d.history[0].at)}.</Hint>}
    </div>
  );
}
