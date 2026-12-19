// A63 SUP — the daily work of a support team: who gets which request, repeats, appointments, live chats and one ticket's record.
// Real routes (under /registry-sup37): GET|POST /routing, DELETE /routing/:id, POST /routing/preview, GET /duplicates, POST /duplicates/:id/decide,
// GET /appointments/queue, POST /appointments/:id/offer, POST /appointments/:id/decline, POST /appointments/:id/conclude, GET /chat-queue, GET /chat/:id, POST /chat/:id/close,
// GET /tickets/:id/history, GET /tickets/:id/transcript, GET|POST /tickets/:id/privacy, POST /privacy/suggest.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field, TwoStep } from "../ui56";
import {
  Banner,
  Segmented,
  asArr,
  label as words,
  num,
  rec,
  str,
  toLocalInput,
  type Rec,
} from "../ui57";
import { PersonPicker, Timeline, useDirectory } from "../ui58";
import { Go, ItemList, NoteBox } from "../ui59";
import { FormCard, LineList, Select } from "../ui60";
import { AutoTable, FactList } from "../ui61";
import { NumBox, ResultView, Section, Stat, Stats, useResult, whole } from "../ui62";
import { S } from "./supRoutes";

export const CATEGORIES = [
  { id: "academic", label: "Marks, units and timetables" },
  { id: "fees", label: "Fees and payments" },
  { id: "technical", label: "Using the system" },
  { id: "learning_support", label: "Learning support" },
  { id: "accommodation", label: "Accommodation" },
  { id: "library", label: "Library" },
  { id: "other", label: "Something else" },
];
const TEAMS = [
  { id: "REGISTRAR", label: "Registry" },
  { id: "FINANCE_OFFICER", label: "Finance" },
  { id: "ICT_ADMIN", label: "ICT support" },
  { id: "COUNSELLOR", label: "Counselling" },
  { id: "LIBRARIAN", label: "Library" },
  { id: "STUDENT_SERVICES", label: "Student services" },
];

/* ---------- who gets which request ---------- */

function RuleForm({
  edit,
  onDone,
  onClear,
}: {
  edit: Rec | null;
  onDone: () => void;
  onClear: () => void;
}) {
  const dir = useDirectory();
  const [category, setCategory] = useState(str(edit?.category, "academic"));
  const [words2, setWords] = useState<string[]>(asArr<string>(edit?.keywords));
  const [team, setTeam] = useState(str(edit?.teamRole, "REGISTRAR"));
  const [who, setWho] = useState(str(edit?.assigneeUserId));
  const [boost, setBoost] = useState(edit?.priorityBoost === true);
  const [order, setOrder] = useState(edit ? String(num(edit.order)) : "10");
  const [active, setActive] = useState(edit ? edit.active !== false : true);
  const act = useAction(onDone);
  const o = whole(order);
  const problem = o === null || o < 0 ? "Enter an order of 0 or more." : "";
  return (
    <FormCard
      title={edit ? "Change this rule" : "Add a rule"}
      note="Rules are tried from the lowest order number up. The first rule that fits decides who gets the request."
      submit={edit ? "Save changes" : "Add the rule"}
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={async () => {
        const body: Rec = {
          category,
          keywords: words2.map((w) => w.trim()).filter(Boolean),
          teamRole: team,
          priorityBoost: boost,
          order: o,
          active,
        };
        if (edit) body.id = str(edit.id);
        if (who) body.assigneeUserId = who;
        if (await act.run(S.saveRouting, "POST", body, "Rule saved.")) onClear();
      }}
    >
      {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
      <Select
        label="Kind of request"
        value={category}
        onChange={setCategory}
        options={CATEGORIES}
      />
      <LineList
        label="Words that must appear (optional)"
        items={words2}
        onChange={setWords}
        max={20}
        placeholder="receipt, refund…"
        addLabel="Add a word"
      />
      <Select label="Team that handles it" value={team} onChange={setTeam} options={TEAMS} />
      <PersonPicker
        labelText="Or always give it to one person (optional)"
        value={who}
        onChange={setWho}
        people={dir.people}
        ok={dir.ok}
      />
      <NumBox
        label="Order"
        value={order}
        onChange={setOrder}
        min={0}
        max={1000}
        hint="Lower is tried first."
      />
      <Check label="Move it to the front of the queue" checked={boost} onChange={setBoost} />
      <Check label="This rule is on" checked={active} onChange={setActive} />
      {edit && (
        <button type="button" className="min-h-[44px] text-sm underline" onClick={onClear}>
          Stop editing
        </button>
      )}
    </FormCard>
  );
}

function Preview() {
  const [category, setCategory] = useState("academic");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const r = useResult<unknown>();
  const o = rec(r.data);
  return (
    <Section
      title="Try it before a real request arrives"
      note="Type a pretend request and see who the rules would give it to. Nothing is sent."
    >
      <Select
        label="Kind of request"
        value={category}
        onChange={setCategory}
        options={CATEGORIES}
      />
      <Field label="Title" value={subject} onChange={setSubject} max={150} />
      <Field label="Message" value={body} onChange={setBody} area rows={3} max={2000} />
      <Go
        busy={r.busy}
        disabled={!subject.trim()}
        onClick={() =>
          void r.run(S.previewRouting, "POST", { category, subject: subject.trim(), body })
        }
      >
        Who would get it
      </Go>
      {!subject.trim() && <span className="ml-2 text-xs text-ink/60">Type a title first.</span>}
      {r.err && (
        <p role="alert" className="text-sm text-red-700">
          {r.err}
        </p>
      )}
      {r.data !== null && (
        <div className="space-y-2">
          <Stats>
            <Stat
              label="Goes to"
              value={str(o.assigneeName ?? o.assigneeId) || "Nobody (it waits in the queue)"}
            />
            <Stat label="Because" value={str(o.reason) || "—"} />
            <Stat label="Moved to the front" value={o.boost ? "Yes" : "No"} />
          </Stats>
        </div>
      )}
    </Section>
  );
}

export function RoutingPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(S.routing, [n]);
  const [edit, setEdit] = useState<Rec | null>(null);
  const act = useAction(() => setN((x) => x + 1));
  const rows = asArr<Rec>(rec(q.data).rules ?? q.data);
  return (
    <div className="space-y-4">
      <Banner>
        Rules decide who a new request goes to. Without any rule, requests wait in a shared queue.
      </Banner>
      <Section title="Rules in order">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No rules yet."
              title={(r) => `${num(r.order)}. ${words(str(r.category))}`}
              status={(r) => (r.active === false ? "off" : "on")}
              meta={(r) => [
                { k: "Team", v: words(str(r.teamRole)) },
                { k: "Words", v: asArr<string>(r.keywords).join(", ") },
                { k: "Person", v: str(r.assigneeName ?? r.assigneeUserId) },
                { k: "Front of queue", v: r.priorityBoost ? "Yes" : "" },
              ]}
              actions={(r) => (
                <>
                  <Go quiet onClick={() => setEdit(r)}>
                    Change
                  </Go>
                  <TwoStep
                    danger
                    label="Remove"
                    sure="Yes, remove"
                    onYes={() =>
                      void act.run(S.removeRouting(str(r.id)), "DELETE", undefined, "Rule removed.")
                    }
                  />
                </>
              )}
            />
          )}
        </Loaded>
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
      <RuleForm
        key={edit ? str(edit.id) : "new"}
        edit={edit}
        onDone={() => setN((x) => x + 1)}
        onClear={() => setEdit(null)}
      />
      <Preview />
    </div>
  );
}

/* ---------- the same question twice ---------- */

export function DuplicatesPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(S.duplicates, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = asArr<Rec>(rec(q.data).suggestions ?? rec(q.data).duplicates ?? q.data);
  return (
    <Section
      title="Requests that look the same"
      note="Merging keeps one request and moves the others into it, so one answer reaches everyone."
    >
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="No look-alike requests."
            title={(r) => str(r.subject ?? r.ticketSubject) || "A request"}
            meta={(r) => [
              {
                k: "Looks like",
                v: str(r.duplicateOfSubject ?? r.originalSubject ?? r.duplicateOf),
              },
              {
                k: "How alike",
                v: r.similarity !== undefined ? `${Math.round(num(r.similarity) * 100)}%` : "",
              },
              { k: "Raised by", v: str(r.studentName ?? r.student) },
            ]}
            actions={(r) => (
              <>
                <Go
                  onClick={() =>
                    void act.run(S.decideDuplicate(str(r.id)), "POST", { merge: true }, "Merged.")
                  }
                >
                  Merge them
                </Go>
                <Go
                  quiet
                  onClick={() =>
                    void act.run(
                      S.decideDuplicate(str(r.id)),
                      "POST",
                      { merge: false },
                      "Kept apart.",
                    )
                  }
                >
                  They are different
                </Go>
              </>
            )}
          />
        )}
      </Loaded>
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
  );
}

/* ---------- appointments ---------- */

function OfferForm({ id, onDone }: { id: string; onDone: () => void }) {
  const [start, setStart] = useState(toLocalInput(new Date(Date.now() + 86_400_000)));
  const [mins, setMins] = useState("30");
  const [place, setPlace] = useState("Student services");
  const [confirm, setConfirm] = useState(false);
  const act = useAction(onDone);
  const m = whole(mins);
  const bad = !start
    ? "Pick a start time."
    : new Date(start).getTime() < Date.now()
      ? "The time must be in the future."
      : m === null || m < 5 || m > 240
        ? "Length is 5 to 240 minutes."
        : "";
  return (
    <div className="space-y-2 border-t border-line pt-2">
      <label className="block text-sm font-medium">
        Offer this time
        <input
          type="datetime-local"
          className="input mt-1 block"
          min={toLocalInput(new Date())}
          value={start}
          onChange={(e) => setStart(e.target.value)}
        />
      </label>
      <NumBox label="Length" value={mins} onChange={setMins} min={5} max={240} suffix="minutes" />
      <Field label="Where" value={place} onChange={setPlace} max={120} />
      <Check
        label="Confirm it now (the learner does not need to accept)"
        checked={confirm}
        onChange={setConfirm}
      />
      {bad && <p className="text-xs text-ink/60">Offer is off because: {bad}</p>}
      <Go
        busy={act.busy}
        disabled={!!bad}
        onClick={() => {
          const s = new Date(start);
          const e = new Date(s.getTime() + (m ?? 30) * 60_000);
          void act.run(
            S.offer(id),
            "POST",
            {
              startsAt: s.toISOString(),
              endsAt: e.toISOString(),
              location: place.trim() || "Student services",
              confirmNow: confirm,
            },
            confirm ? "Confirmed." : "Offered.",
          );
        }}
      >
        {confirm ? "Confirm the time" : "Offer the time"}
      </Go>
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
    </div>
  );
}

export function AppointmentsPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(S.apptQueue, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [open, setOpen] = useState("");
  const rows = asArr<Rec>(rec(q.data).appointments ?? rec(q.data).queue ?? q.data);
  return (
    <Section
      title="Appointment requests"
      note="Learners ask for up to three times. Offer one, or decline with a reason."
    >
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="No appointment requests."
            title={(r) => `${str(r.studentName ?? r.student) || "A learner"}: ${str(r.topic)}`}
            status={(r) => str(r.status)}
            meta={(r) => [
              {
                k: "Preferred times",
                v: asArr<string>(r.options)
                  .map((o) => when(o))
                  .join("; "),
              },
              { k: "Booked for", v: str(r.startsAt) ? when(str(r.startsAt)) : "" },
              { k: "Where", v: str(r.location) },
              { k: "Asked", v: str(r.createdAt) ? when(str(r.createdAt)) : "" },
            ]}
            body={(r) => (
              <div className="space-y-2">
                {str(r.reason) && <p className="whitespace-pre-line">{str(r.reason)}</p>}
                {open === str(r.id) && (
                  <OfferForm
                    id={str(r.id)}
                    onDone={() => {
                      setOpen("");
                      setN((x) => x + 1);
                    }}
                  />
                )}
              </div>
            )}
            actions={(r) => {
              const st = str(r.status);
              if (st === "confirmed") {
                return (
                  <>
                    <Go
                      onClick={() =>
                        void act.run(
                          S.conclude(str(r.id)),
                          "POST",
                          { outcome: "completed" },
                          "Marked as held.",
                        )
                      }
                    >
                      It took place
                    </Go>
                    <Go
                      quiet
                      onClick={() =>
                        void act.run(
                          S.conclude(str(r.id)),
                          "POST",
                          { outcome: "no_show" },
                          "Marked as a no-show.",
                        )
                      }
                    >
                      The learner did not come
                    </Go>
                  </>
                );
              }
              if (st === "requested" || st === "offered") {
                return (
                  <>
                    <Go onClick={() => setOpen(open === str(r.id) ? "" : str(r.id))}>
                      {open === str(r.id) ? "Close" : "Offer a time"}
                    </Go>
                    <NoteBox
                      labelText="Why it is declined"
                      submit="Decline"
                      min={5}
                      danger
                      onSubmit={async (note) => {
                        await act.run(S.declineAppt(str(r.id)), "POST", { note }, "Declined.");
                      }}
                    />
                  </>
                );
              }
              return null;
            }}
          />
        )}
      </Loaded>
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
  );
}

/* ---------- live chats ---------- */

function ChatView({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useGet<unknown>(S.chat(id), [id]);
  const act = useAction(onClose);
  const o = rec(q.data);
  const lines = asArr<Rec>(o.messages ?? o.lines ?? o.transcript);
  return (
    <Section
      title={`Chat with ${str(o.studentName ?? o.student) || "a learner"}`}
      note={str(o.status) ? `Status: ${words(str(o.status))}` : undefined}
    >
      <Loaded q={q}>
        {() => (
          <Timeline
            items={lines.map((l, i) => ({
              id: str(l.id) || String(i),
              at: str(l.at ?? l.createdAt),
              title:
                str(l.from) === "bot" || str(l.role) === "assistant"
                  ? "Helper"
                  : str(l.fromName ?? l.from ?? l.role) || "Message",
              note: str(l.text ?? l.body),
              tone: str(l.from) === "bot" ? "neutral" : "ok",
            }))}
            empty="No messages."
          />
        )}
      </Loaded>
      <div className="flex flex-wrap gap-2">
        <TwoStep
          label="Close the chat"
          sure="Yes, close it"
          onYes={() => void act.run(S.closeChat(id), "POST", undefined, "Chat closed.")}
        />
        <Go quiet onClick={onClose}>
          Back to the queue
        </Go>
      </div>
      {act.err && (
        <p role="alert" className="text-sm text-red-700">
          {act.err}
        </p>
      )}
    </Section>
  );
}

export function ChatPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(S.chatQueue, [n]);
  const [open, setOpen] = useState("");
  const rows = asArr<Rec>(rec(q.data).chats ?? rec(q.data).queue ?? q.data);
  if (open)
    return (
      <ChatView
        id={open}
        onClose={() => {
          setOpen("");
          setN((x) => x + 1);
        }}
      />
    );
  return (
    <Section
      title="Chats waiting for a person"
      note="The automatic helper hands over when it cannot answer or the learner asks for a person."
    >
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="No chats are waiting."
            title={(r) => str(r.studentName ?? r.student) || "A learner"}
            meta={(r) => [
              {
                k: "Waiting since",
                v: str(r.handoverAt ?? r.createdAt) ? when(str(r.handoverAt ?? r.createdAt)) : "",
              },
              { k: "Messages", v: r.messageCount !== undefined ? String(num(r.messageCount)) : "" },
              { k: "About", v: str(r.topic ?? r.lastMessage) },
            ]}
            actions={(r) => <Go onClick={() => setOpen(str(r.id))}>Open the chat</Go>}
          />
        )}
      </Loaded>
    </Section>
  );
}

/* ---------- one ticket's record ---------- */

export function TicketRecordPanel() {
  const dir = useDirectory();
  const [id, setId] = useState("");
  const [shown, setShown] = useState("");
  const [part, setPart] = useState("history");
  const [find, setFind] = useState("");
  const [size, setSize] = useState("50");
  const hist = useGet<unknown>(
    shown && part === "history"
      ? `${S.history(shown)}?size=${whole(size) ?? 50}${find ? `&q=${encodeURIComponent(find)}` : ""}`
      : null,
    [shown, part, find, size],
  );
  const tr = useGet<unknown>(shown && part === "transcript" ? S.transcript(shown) : null, [
    shown,
    part,
  ]);
  const pv = useGet<unknown>(shown && part === "privacy" ? S.privacy(shown) : null, [shown, part]);
  const [conf, setConf] = useState(false);
  const [allowed, setAllowed] = useState<string[]>([]);
  const [why, setWhy] = useState("");
  const act = useAction(() => pv.reload());
  const events = asArr<Rec>(rec(hist.data).events ?? rec(hist.data).history ?? hist.data);
  const lines = asArr<Rec>(rec(tr.data).messages ?? rec(tr.data).transcript ?? tr.data);
  const p = rec(pv.data);
  return (
    <div className="space-y-4">
      <Section title="Open a request's record">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[14rem] flex-1">
            <Field label="Request number" value={id} onChange={setId} max={40} />
          </div>
          <Go disabled={!id.trim()} onClick={() => setShown(id.trim())}>
            Open
          </Go>
        </div>
        {!id.trim() && <p className="text-xs text-ink/60">Type a request number to open it.</p>}
      </Section>
      {shown && (
        <>
          <Segmented
            name="What to see"
            value={part}
            onChange={setPart}
            options={[
              { id: "history", label: "Everything that happened" },
              { id: "transcript", label: "Printable transcript" },
              { id: "privacy", label: "Privacy" },
            ]}
          />
          {part === "history" && (
            <Section title="Everything that happened">
              <div className="flex flex-wrap gap-3">
                <Field label="Search words" value={find} onChange={setFind} max={80} />
                <NumBox
                  label="Show"
                  value={size}
                  onChange={setSize}
                  min={10}
                  max={200}
                  suffix="events"
                />
              </div>
              <Loaded q={hist}>
                {() => (
                  <Timeline
                    items={events.map((e, i) => ({
                      id: str(e.id) || String(i),
                      at: str(e.at ?? e.createdAt),
                      title: words(str(e.kind ?? e.type ?? e.action)) || "Event",
                      note: str(e.text ?? e.body ?? e.note),
                    }))}
                    empty="Nothing matches."
                  />
                )}
              </Loaded>
            </Section>
          )}
          {part === "transcript" && (
            <Section
              title="Transcript"
              note="All messages in order, as the learner and staff saw them."
            >
              <Loaded q={tr}>
                {() =>
                  lines.length ? (
                    <AutoTable rows={lines} caption="Transcript" max={100} />
                  ) : (
                    <ResultView data={tr.data} />
                  )
                }
              </Loaded>
            </Section>
          )}
          {part === "privacy" && (
            <div className="space-y-4">
              <Section title="Who can see this request">
                <Loaded q={pv}>
                  {() => (
                    <div className="space-y-2">
                      <Banner tone={p.confidential ? "warn" : "neutral"}>
                        {p.confidential
                          ? "This request is confidential. Only the people listed can open it."
                          : "This request is open to the support team."}
                      </Banner>
                      <FactList data={p} skip={["confidential"]} />
                    </div>
                  )}
                </Loaded>
              </Section>
              <FormCard
                title="Change privacy"
                submit="Save"
                busy={act.busy}
                msg={act.msg}
                err={act.err}
                disabled={conf && why.trim().length < 5}
                onSubmit={async () => {
                  await act.run(
                    S.setPrivacy(shown),
                    "POST",
                    { confidential: conf, allowedUserIds: allowed, reason: why.trim() },
                    "Privacy saved.",
                  );
                }}
              >
                {conf && why.trim().length < 5 && (
                  <p className="text-xs text-ink/60">Save is off until you give a reason.</p>
                )}
                <Check label="Make this request confidential" checked={conf} onChange={setConf} />
                {conf && (
                  <>
                    <PersonPicker
                      labelText="Add a person who may see it"
                      value=""
                      onChange={(v) => v && !allowed.includes(v) && setAllowed([...allowed, v])}
                      people={dir.people}
                      ok={dir.ok}
                    />
                    <p className="text-xs text-ink/60">
                      {allowed.length} person{allowed.length === 1 ? "" : "s"} added.
                    </p>
                    <Field label="Why" value={why} onChange={setWhy} max={300} />
                  </>
                )}
              </FormCard>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* ---------- should this be private? ---------- */

export function PrivacySuggest() {
  const [category, setCategory] = useState("other");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const r = useResult<unknown>();
  const o = rec(r.data);
  return (
    <Section
      title="Should a request be private?"
      note="Checks the words of a request for signs it is sensitive, so it can be hidden from most of the team before it is read."
    >
      <Select
        label="Kind of request"
        value={category}
        onChange={setCategory}
        options={CATEGORIES}
      />
      <Field label="Title" value={subject} onChange={setSubject} max={150} />
      <Field label="Message" value={body} onChange={setBody} area rows={3} max={2000} />
      <Go
        busy={r.busy}
        disabled={!subject.trim()}
        onClick={() =>
          void r.run(S.privacySuggest, "POST", { category, subject: subject.trim(), body })
        }
      >
        Check
      </Go>
      {r.err && (
        <p role="alert" className="text-sm text-red-700">
          {r.err}
        </p>
      )}
      {r.data !== null && (
        <Banner tone={o.confidential === true || o.suggest === true ? "warn" : "ok"}>
          {o.confidential === true || o.suggest === true
            ? "This looks sensitive. Make it confidential."
            : "Nothing sensitive was found."}
        </Banner>
      )}
    </Section>
  );
}
