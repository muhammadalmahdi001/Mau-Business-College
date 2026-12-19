// A63 LIVE — running one live class: who is let in, who may speak, share and draw, and how people without video still take part.
// Real routes (under /registry-live43): GET /sessions/:id/provider, POST /sessions/:id/join-audio, PUT /sessions/:id/dial-in, POST /sessions/:id/screen-share/:userId/grant,
// POST /sessions/:id/screen-share/:userId/revoke, PUT /chat/:id/hidden, PUT /sessions/:id/chat-mute/:userId, GET /sessions/:id/chat-transcript,
// PUT /sessions/:id/whiteboard/:userId/pen, GET /sessions/:id/whiteboard/snapshot, GET|PUT /providers.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field } from "../ui56";
import { Banner, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { Go, ItemList } from "../ui59";
import { FormCard, LineList, Select } from "../ui60";
import { Choose1, FactList, useCourseList } from "../ui61";
import { ResultView, Section, Stat, Stats, useResult } from "../ui62";
import { L } from "./liveRoutes";

/* ---------- pick the class ---------- */

export function SessionPick({
  value,
  onChange,
}: {
  value: string;
  onChange: (id: string) => void;
}) {
  const q = useGet<unknown>(`${L.sessions}?days=30`);
  const rows = asArr<Rec>(rec(q.data).sessions ?? rec(q.data).classes ?? q.data);
  const [typed, setTyped] = useState("");
  return (
    <div className="space-y-2 border border-line bg-cream/40 p-3">
      <Loaded q={q}>
        {() => (
          <Select
            label="Which live class"
            value={value}
            onChange={onChange}
            none="Choose a class…"
            options={rows.map((s) => ({
              id: str(s.id ?? s.sessionId),
              label: `${str(s.title ?? s.name) || "Class"}${(s.startsAt ?? s.startAt) ? `, ${when(str(s.startsAt ?? s.startAt))}` : ""}`,
            }))}
          />
        )}
      </Loaded>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Or type the class number" value={typed} onChange={setTyped} max={40} />
        <Go quiet disabled={!typed.trim()} onClick={() => onChange(typed.trim())}>
          Use it
        </Go>
      </div>
    </div>
  );
}

/* ---------- who may do what ---------- */

function Who({ id, who, setWho }: { id: string; who: string; setWho: (v: string) => void }) {
  const dir = useDirectory();
  return (
    <PersonPicker
      labelText={`Person in class ${id.slice(0, 6)}`}
      value={who}
      onChange={setWho}
      people={dir.people}
      ok={dir.ok}
      roles={["STUDENT", "TRAINER"]}
    />
  );
}

export function PermissionsPanel({ id }: { id: string }) {
  const [who, setWho] = useState("");
  const act = useAction();
  const need = !who ? "Choose a person first." : "";
  return (
    <div className="space-y-4">
      <Section
        title="Give or take away a permission"
        note="Applies to one person for this class only."
      >
        <Who id={id} who={who} setWho={setWho} />
        {need && <p className="text-xs text-ink/60">The buttons are off because: {need}</p>}
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="space-y-1 border border-line bg-white p-3">
            <p className="text-sm font-medium">Sharing their screen</p>
            <div className="flex flex-wrap gap-2">
              <Go
                disabled={!!need}
                busy={act.busy}
                onClick={() =>
                  void act.run(
                    L.grantShare(id, who),
                    "POST",
                    undefined,
                    "They may share their screen.",
                  )
                }
              >
                Allow
              </Go>
              <Go
                quiet
                disabled={!!need}
                busy={act.busy}
                onClick={() =>
                  void act.run(
                    L.revokeShare(id, who),
                    "POST",
                    undefined,
                    "Screen sharing taken away.",
                  )
                }
              >
                Take away
              </Go>
            </div>
          </div>
          <div className="space-y-1 border border-line bg-white p-3">
            <p className="text-sm font-medium">Drawing on the whiteboard</p>
            <div className="flex flex-wrap gap-2">
              <Go
                disabled={!!need}
                busy={act.busy}
                onClick={() =>
                  void act.run(L.pen(id, who), "PUT", { canDraw: true }, "They may draw.")
                }
              >
                Give the pen
              </Go>
              <Go
                quiet
                disabled={!!need}
                busy={act.busy}
                onClick={() =>
                  void act.run(L.pen(id, who), "PUT", { canDraw: false }, "Pen taken away.")
                }
              >
                Take the pen
              </Go>
            </div>
          </div>
          <div className="space-y-1 border border-line bg-white p-3">
            <p className="text-sm font-medium">Writing in the chat</p>
            <div className="flex flex-wrap gap-2">
              <Go
                quiet
                disabled={!!need}
                busy={act.busy}
                onClick={() =>
                  void act.run(L.mute(id, who), "PUT", { muted: true }, "Muted in chat.")
                }
              >
                Mute
              </Go>
              <Go
                disabled={!!need}
                busy={act.busy}
                onClick={() =>
                  void act.run(L.mute(id, who), "PUT", { muted: false }, "May write again.")
                }
              >
                Unmute
              </Go>
            </div>
          </div>
        </div>
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
        {act.msg && (
          <p role="status" className="text-sm text-green-800">
            {act.msg}
          </p>
        )}
      </Section>
      <ChatReview id={id} />
      <BoardSnapshot id={id} />
    </div>
  );
}

function ChatReview({ id }: { id: string }) {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(L.chatTranscript(id), [id, n]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = asArr<Rec>(rec(q.data).messages ?? q.data);
  return (
    <Section
      title="Everything said in the chat"
      note="Hide a message that should not stay. It is hidden from learners but kept for the record."
    >
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="Nobody has written in the chat."
            title={(m) => str(m.body)}
            status={(m) => (m.hidden ? "hidden" : "")}
            meta={(m) => [
              { k: "From", v: str(m.userName ?? m.authorName ?? m.userId) },
              { k: "At", v: str(m.createdAt) ? when(str(m.createdAt)) : "" },
            ]}
            actions={(m) => (
              <Go
                quiet
                onClick={() =>
                  void act.run(
                    L.hideChat(str(m.id)),
                    "PUT",
                    { hidden: !m.hidden },
                    m.hidden ? "Shown again." : "Hidden.",
                  )
                }
              >
                {m.hidden ? "Show again" : "Hide"}
              </Go>
            )}
          />
        )}
      </Loaded>
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
    </Section>
  );
}

function BoardSnapshot({ id }: { id: string }) {
  const r = useResult<unknown>();
  const o = rec(r.data);
  return (
    <Section
      title="The whiteboard as it is now"
      note="A copy you can keep as a record of what was drawn."
    >
      <Go busy={r.busy} onClick={() => void r.run(L.board(id))}>
        Get a copy
      </Go>
      {r.err && (
        <p role="alert" className="text-sm text-red-700">
          {r.err}
        </p>
      )}
      {r.data !== null && (
        <div className="space-y-2">
          <Stats>
            <Stat
              label="Marks on the board"
              value={num(o.count ?? asArr<unknown>(o.ops ?? o.strokes).length)}
            />
            <Stat label="Last change" value={o.updatedAt ? when(str(o.updatedAt)) : "—"} />
          </Stats>
          <ResultView data={o} skip={["ops", "strokes"]} />
        </div>
      )}
    </Section>
  );
}

/* ---------- joining without video ---------- */

export function AudioPanel({ id }: { id: string }) {
  const prov = useGet<unknown>(L.provider(id), [id]);
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [country, setCountry] = useState("Kenya");
  const act = useAction();
  const join = useResult<unknown>();
  const p = rec(prov.data);
  const phoneBad = phone.trim() && !/^\+?[0-9 ()-]{7,20}$/.test(phone.trim());
  const problem = !phone.trim()
    ? "Enter the phone number."
    : phoneBad
      ? "A phone number has only digits, spaces, dashes and brackets."
      : !/^[0-9]{3,12}$/.test(pin.trim())
        ? "The PIN is 3 to 12 digits."
        : "";
  const o = rec(join.data);
  return (
    <div className="space-y-4">
      <Section title="How this class is hosted">
        <Loaded q={prov}>
          {() => (
            <div className="space-y-2">
              <Stats>
                <Stat label="Service" value={words(str(p.provider)) || "—"} />
                <Stat
                  label="Ready"
                  value={p.configured === false ? "Not set up" : "Yes"}
                  tone={p.configured === false ? "danger" : "ok"}
                />
                <Stat label="Audio-only fallback" value={p.audioOnlyFallback ? "On" : "Off"} />
              </Stats>
              <FactList data={p} skip={["provider", "configured", "audioOnlyFallback"]} />
            </div>
          )}
        </Loaded>
      </Section>
      <FormCard
        title="Phone number for people who cannot use video"
        note="Learners on weak connections dial in and listen. Give the number and the meeting PIN."
        submit="Save the number"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          await act.run(
            L.dialIn(id),
            "PUT",
            { phone: phone.trim(), pin: pin.trim(), country: country.trim() || undefined },
            "Saved.",
          );
        }}
      >
        {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
        <Field
          label="Phone number"
          value={phone}
          onChange={setPhone}
          max={25}
          placeholder="+254 20 000 0000"
        />
        <Field label="Meeting PIN" value={pin} onChange={setPin} max={12} />
        <Field label="Country" value={country} onChange={setCountry} max={40} />
      </FormCard>
      <Section
        title="Join by audio myself"
        note="Trainers can check what a learner would get when they choose audio only."
      >
        <Go busy={join.busy} onClick={() => void join.run(L.joinAudio(id), "POST")}>
          Get the audio details
        </Go>
        {join.err && (
          <p role="alert" className="text-sm text-red-700">
            {join.err}
          </p>
        )}
        {join.data !== null && (
          <Banner tone="ok">
            {str(o.phone)
              ? `Dial ${str(o.phone)}${str(o.pin) ? ` and enter ${str(o.pin)}` : ""}.`
              : "You are in the audio-only room."}
          </Banner>
        )}
      </Section>
    </div>
  );
}

/* ---------- admin: which video service ---------- */

export function ProvidersPanel() {
  const courses = useCourseList();
  const [n, setN] = useState(0);
  const q = useGet<unknown>(L.providers, [n]);
  const [courseId, setCourseId] = useState("");
  const [provider, setProvider] = useState("jitsi");
  const [base, setBase] = useState("");
  const [secret, setSecret] = useState("");
  const [fallback, setFallback] = useState(true);
  const [features, setFeatures] = useState<string[]>([]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = asArr<Rec>(rec(q.data).providers ?? q.data);
  const baseBad = !/^https:\/\/[^\s]+$/.test(base.trim())
    ? "The address must start with https://."
    : "";
  const secretBad =
    secret.trim() && !/^[A-Z][A-Z0-9_]{2,60}$/.test(secret.trim())
      ? "The secret name uses capital letters, digits and underscores, like JITSI_APP_SECRET."
      : "";
  const problem = baseBad || secretBad;
  return (
    <div className="space-y-4">
      <Section title="Video services in use">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No service is configured."
              title={(r) => `${words(str(r.provider))}${r.courseId ? "" : " (default)"}`}
              meta={(r) => [
                { k: "Address", v: str(r.baseUrl) },
                { k: "Course", v: str(r.courseTitle ?? r.courseId) || "All courses" },
                { k: "Audio-only fallback", v: r.audioOnlyFallback ? "On" : "Off" },
                { k: "Secret", v: str(r.secretRef) },
              ]}
            />
          )}
        </Loaded>
      </Section>
      <FormCard
        title="Set the video service"
        note="Secrets are never typed here. Give the name of the secret kept on the server."
        submit="Save"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          await act.run(
            L.setProviders,
            "PUT",
            {
              courseId: courseId || null,
              provider,
              baseUrl: base.trim(),
              features,
              secretRef: secret.trim() || null,
              audioOnlyFallback: fallback,
            },
            "Saved.",
          );
        }}
      >
        {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
        <Choose1
          label="For"
          value={courseId}
          onChange={setCourseId}
          options={courses.options}
          none="All courses"
        />
        <Select
          label="Service"
          value={provider}
          onChange={setProvider}
          options={[
            { id: "jitsi", label: "Jitsi" },
            { id: "generic", label: "Another service (link only)" },
          ]}
        />
        <Field
          label="Service address"
          value={base}
          onChange={setBase}
          max={300}
          required
          placeholder="https://meet.example.org"
        />
        <Field
          label="Name of the secret on the server (optional)"
          value={secret}
          onChange={setSecret}
          max={60}
        />
        <LineList
          label="Features to switch on"
          items={features}
          onChange={setFeatures}
          max={12}
          placeholder="chat, polls, breakouts"
          addLabel="Add a feature"
        />
        <Check
          label="Offer audio-only when the connection is weak"
          checked={fallback}
          onChange={setFallback}
        />
      </FormCard>
    </div>
  );
}
