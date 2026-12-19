// Routes called: GET /registry-b7-att/employer-verification, /employer-verification/readiness, /employer-verification/employers/:id/contacts; POST /employer-verification/employers/:id/contacts, /employer-verification/employers/:id/checks/:check, /employer-verification/employers/:id/decide, /employer-verification/sweep
import { useState } from "react";
import { Loaded, useGet, day, when } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Banner, Empty } from "../ui57";
import { ActionButton, DateBox, SelectField } from "../b3shared";
import { Item, ReasonAction, inputDate, useDo } from "../b6shared/b6kit";
import { Status, asList, firstProblem } from "../b7shared/b7kit";

const BASE = "/registry-b7-att";
type Check = { id: string; label: string; ask: string; required: boolean };
type Emp = {
  id: string;
  name: string;
  sector: string | null;
  location: string | null;
  standing: string;
  verificationId: string | null;
  status: string | null;
  validUntil: string | null;
  insuranceUntil: string | null;
  maxStudents: number | null;
  hosting: number;
  requestedBy: string | null;
  decidedBy: string | null;
  decisionNote: string | null;
  checks: Record<string, { ok: boolean; note: string; at?: string }>;
};
type Board = {
  checks: Check[];
  channels: string[];
  canWork: boolean;
  canDecide: boolean;
  tally: { verified: number; expiring: number; expired: number; unverifiedHosting: number };
  items: Emp[];
};
type Ready = {
  items: {
    placementId: string;
    student: string;
    employer: string;
    status: string;
    startDate: string;
    endDate: string;
    ready: boolean;
    reasons: string[];
  }[];
  blocked: number;
};
type Contact = {
  id: string;
  at: string;
  channel: string;
  spokeTo: string;
  role: string;
  independent: boolean;
  summary: string;
  by: string;
};
const STANDING: Record<string, string> = {
  verified: "Verified",
  expiring: "Expiring soon",
  expired: "Expired",
  pending: "In review",
  rejected: "Rejected",
  none: "Not verified",
};
const CHANNEL: Record<string, string> = {
  phone: "Phone",
  email: "Email",
  visit: "Site visit",
  video: "Video call",
};

export default function EmployerVerificationPanel() {
  const q = useGet<Board>(`${BASE}/employer-verification`);
  const ready = useGet<Ready>(`${BASE}/employer-verification/readiness`);
  const act = useDo(() => {
    q.reload();
    ready.reload();
  });
  const [standing, setStanding] = useState("");
  const [text, setText] = useState("");
  return (
    <Loaded q={q}>
      {(d) => {
        const items = d.items.filter(
          (e) =>
            (!standing || e.standing === standing) &&
            (!text || e.name.toLowerCase().includes(text.toLowerCase())),
        );
        return (
          <div className="space-y-4">
            {act.view}
            <FigureRow>
              <Figure label="Verified" value={d.tally.verified} />
              <Figure
                label="Expiring"
                value={d.tally.expiring}
                tone={d.tally.expiring ? "warn" : undefined}
              />
              <Figure
                label="Expired"
                value={d.tally.expired}
                tone={d.tally.expired ? "danger" : undefined}
              />
              <Figure
                label="Hosting learners without verification"
                value={d.tally.unverifiedHosting}
                tone={d.tally.unverifiedHosting ? "danger" : undefined}
              />
            </FigureRow>
            {ready.data && ready.data.blocked > 0 && (
              <Banner tone="warn" title={`${ready.data.blocked} placement(s) cannot start safely`}>
                <ul className="list-disc pl-5">
                  {ready.data.items
                    .filter((r) => !r.ready)
                    .slice(0, 6)
                    .map((r) => (
                      <li key={r.placementId}>
                        {r.student} at {r.employer}: {r.reasons.join(" ")}
                      </li>
                    ))}
                </ul>
              </Banner>
            )}
            <div className="grid items-end gap-3 sm:grid-cols-3">
              <Field label="Search employers" value={text} onChange={setText} />
              <SelectField
                label="Standing"
                blank="Any"
                value={standing}
                onChange={setStanding}
                options={Object.entries(STANDING).map(([id, label]) => ({ id, label }))}
              />
              {d.canWork && (
                <ActionButton
                  kind="plain"
                  busy={act.busy}
                  onClick={() =>
                    void act.run(
                      `${BASE}/employer-verification/sweep`,
                      "POST",
                      {},
                      "Expiry check finished.",
                    )
                  }
                >
                  Check for expiries now
                </ActionButton>
              )}
            </div>
            {items.length === 0 && <Empty>No employers match.</Empty>}
            {items.map((e) => (
              <EmployerCard
                key={e.id}
                e={e}
                d={d}
                reload={() => {
                  q.reload();
                  ready.reload();
                }}
              />
            ))}
          </div>
        );
      }}
    </Loaded>
  );
}

function EmployerCard({ e, d, reload }: { e: Emp; d: Board; reload: () => void }) {
  const [open, setOpen] = useState(false);
  const act = useDo(reload);
  const done = d.checks.filter((c) => e.checks[c.id]?.ok).length;
  return (
    <Item
      title={e.name}
      sub={`${e.sector ?? "Sector not recorded"} · ${e.location ?? "Location not recorded"} · hosting ${e.hosting} learner(s)`}
      badges={
        <>
          <Status
            s={e.standing === "none" ? "unassessed" : e.standing}
            text={STANDING[e.standing]}
          />
          {e.status === "in_review" && (
            <Status
              s="pending"
              text={`${done} of ${d.checks.filter((c) => c.required).length} checks done`}
            />
          )}
        </>
      }
      actions={
        d.canWork ? (
          <button
            type="button"
            className="min-h-[44px] text-sm underline"
            onClick={() => setOpen(!open)}
          >
            {open
              ? "Close the checklist"
              : e.status === "in_review"
                ? "Continue the checks"
                : "Run the checks"}
          </button>
        ) : undefined
      }
    >
      {e.validUntil && (
        <p className="text-xs text-ink/70">
          Valid until {day(e.validUntil)}
          {e.insuranceUntil ? ` · injury cover until ${day(e.insuranceUntil)}` : ""}
          {e.maxStudents ? ` · up to ${e.maxStudents} learners` : ""}
        </p>
      )}
      {e.decisionNote && <p className="text-xs text-ink/70">Decision note: {e.decisionNote}</p>}
      {open && <Checklist e={e} d={d} reload={reload} />}
      {act.view}
    </Item>
  );
}

function Checklist({ e, d, reload }: { e: Emp; d: Board; reload: () => void }) {
  const contacts = useGet<{ items: Contact[] }>(
    `${BASE}/employer-verification/employers/${e.id}/contacts`,
  );
  return (
    <div className="space-y-3 border-t border-line pt-3">
      <Banner tone="neutral" title="Independent checking">
        The person who runs the checks cannot approve the verification. Contact details must come
        from a source the learner did not supply.
      </Banner>
      {d.checks.map((c) => (
        <CheckRow key={c.id} c={c} e={e} reload={reload} />
      ))}
      <Card title="Contacts with the employer">
        <Loaded q={contacts}>
          {(r) => (
            <ul className="space-y-1 text-sm">
              {asList<Contact>(r.items).length === 0 && (
                <li className="text-ink/70">No contact recorded yet.</li>
              )}
              {asList<Contact>(r.items).map((x) => (
                <li key={x.id}>
                  {when(x.at)} — {CHANNEL[x.channel] ?? x.channel} with {x.spokeTo} ({x.role}){" "}
                  {x.independent && <Status s="verified" text="Independent" />}
                  <span className="block text-xs text-ink/70">
                    {x.summary} — {x.by}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Loaded>
        <ContactForm e={e} d={d} done={contacts.reload} />
      </Card>
      {d.canDecide && e.status === "in_review" && <Decide e={e} reload={reload} />}
    </div>
  );
}

function CheckRow({ c, e, reload }: { c: Check; e: Emp; reload: () => void }) {
  const act = useDo(reload);
  const have = e.checks[c.id];
  const [note, setNote] = useState(have?.note ?? "");
  const [until, setUntil] = useState(
    e.insuranceUntil ? e.insuranceUntil.slice(0, 10) : inputDate(365),
  );
  const [editing, setEditing] = useState(!have);
  const isIns = c.id === "insurance";
  return (
    <div className="border border-line p-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">
          {c.label}{" "}
          {!c.required && <span className="text-xs font-normal text-ink/60">(optional)</span>}
        </p>
        {have && (
          <Status s={have.ok ? "approved" : "rejected"} text={have.ok ? "Passed" : "Failed"} />
        )}
      </div>
      <p className="text-xs text-ink/60">{c.ask}</p>
      {have && !editing && (
        <p className="text-sm">
          {have.note}{" "}
          <button
            type="button"
            className="min-h-[44px] text-xs underline"
            onClick={() => setEditing(true)}
          >
            Change
          </button>
        </p>
      )}
      {editing && (
        <div className="mt-2 space-y-2">
          {act.view}
          <Field
            label="What you saw"
            area
            rows={2}
            max={800}
            hint="At least 10 characters."
            value={note}
            onChange={setNote}
          />
          {isIns && (
            <DateBox
              label="Injury cover runs until"
              value={until}
              onChange={setUntil}
              hint="Must be at least 60 days away."
            />
          )}
          <div className="flex flex-wrap gap-3">
            <ActionButton
              busy={act.busy}
              disabled={note.trim().length < 10}
              why="Write at least 10 characters."
              onClick={() =>
                void act.run(
                  `${BASE}/employer-verification/employers/${e.id}/checks/${c.id}`,
                  "POST",
                  {
                    ok: true,
                    note: note.trim(),
                    insuranceUntil: isIns ? new Date(`${until}T12:00:00`).toISOString() : null,
                  },
                  "Recorded as passed.",
                )
              }
            >
              It passes
            </ActionButton>
            <ActionButton
              kind="warn"
              busy={act.busy}
              disabled={note.trim().length < 10}
              why="Say what is wrong (10+ characters)."
              onClick={() =>
                void act.run(
                  `${BASE}/employer-verification/employers/${e.id}/checks/${c.id}`,
                  "POST",
                  { ok: false, note: note.trim() },
                  "Recorded as failed.",
                )
              }
            >
              It fails
            </ActionButton>
          </div>
        </div>
      )}
    </div>
  );
}

function ContactForm({ e, d, done }: { e: Emp; d: Board; done: () => void }) {
  const act = useDo(done);
  const [f, setF] = useState({
    channel: "phone",
    name: "",
    role: "",
    summary: "",
    date: inputDate(0),
    ind: true,
  });
  const why = firstProblem([
    [f.name.trim().length < 3, "Enter the name of the person you spoke to."],
    [f.role.trim().length < 3, "Enter their job title."],
    [f.summary.trim().length < 20, "Summarise the conversation (20+ characters)."],
  ]);
  return (
    <div className="mt-3 space-y-2 border-t border-line pt-2">
      {act.view}
      <p className="text-sm font-medium">Record a contact</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <SelectField
          label="How"
          value={f.channel}
          onChange={(v) => setF({ ...f, channel: v })}
          options={d.channels.map((c) => ({ id: c, label: CHANNEL[c] ?? c }))}
        />
        <DateBox label="Date" value={f.date} onChange={(v) => setF({ ...f, date: v })} />
        <Field
          label="Spoke to"
          value={f.name}
          max={120}
          onChange={(v) => setF({ ...f, name: v })}
        />
        <Field
          label="Their job title"
          value={f.role}
          max={120}
          onChange={(v) => setF({ ...f, role: v })}
        />
      </div>
      <Field
        label="What was confirmed"
        area
        rows={2}
        max={1000}
        value={f.summary}
        onChange={(v) => setF({ ...f, summary: v })}
      />
      <label className="flex min-h-[44px] items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={f.ind}
          onChange={(x) => setF({ ...f, ind: x.target.checked })}
        />
        I used contact details the learner did not give me
      </label>
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/employer-verification/employers/${e.id}/contacts`,
            "POST",
            {
              channel: f.channel,
              spokeTo: f.name.trim(),
              spokeToRole: f.role.trim(),
              summary: f.summary.trim(),
              contactedAt: new Date(`${f.date}T10:00:00`).toISOString(),
              independent: f.ind,
            },
            "Contact recorded.",
          )
        }
      >
        Save contact
      </ActionButton>
    </div>
  );
}

function Decide({ e, reload }: { e: Emp; reload: () => void }) {
  const act = useDo(reload);
  const [max, setMax] = useState("3");
  return (
    <Card title="Decision" tone="warn">
      {act.view}
      <div className="max-w-xs">
        <Field label="Most learners at one time" value={max} type="number" onChange={setMax} />
      </div>
      <div className="mt-2 flex flex-wrap items-start gap-4">
        <ActionButton
          busy={act.busy}
          disabled={Number(max) < 1}
          why="Allow at least 1 learner."
          onClick={() =>
            void act.run(
              `${BASE}/employer-verification/employers/${e.id}/decide`,
              "POST",
              { decision: "verify", note: "", maxStudents: Number(max) },
              "Employer verified for 12 months.",
            )
          }
        >
          Verify this employer
        </ActionButton>
        <ReasonAction
          label="Reject"
          min={15}
          busy={act.busy}
          placeholder="Why is it not suitable?"
          onGo={(note) =>
            void act.run(
              `${BASE}/employer-verification/employers/${e.id}/decide`,
              "POST",
              { decision: "reject", note },
              "Employer rejected.",
            )
          }
        />
      </div>
      <p className="mt-1 text-xs text-ink/60">
        The person who ran the checks cannot approve; the system will refuse it.
      </p>
    </Card>
  );
}
