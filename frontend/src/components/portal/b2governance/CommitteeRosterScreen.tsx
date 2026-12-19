// B2 BRD-015 — committees: purpose, responsibilities, members and their terms.
// Routes called: GET /registry-b2-governance/committees, POST /committees, POST /committees/:id/members, POST /committee-members/:id/end, GET /people
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, day } from "../ui51";
import { Card, Field, TwoStep } from "../ui56";
import { Empty, PageHeader, ToneBadge } from "../ui57";

const BASE = "/registry-b2-governance";
type M = {
  id: string;
  userId: string;
  name: string;
  role: string;
  startDate: string;
  endDate: string | null;
};
type C = {
  id: string;
  name: string;
  purpose: string;
  responsibilities: string[];
  meetingLabel: string | null;
  quorumPercent: number;
  chair: string;
  secretary: string;
  members: M[];
};
type P = { id: string; name: string; email: string };

export default function CommitteeRosterScreen() {
  const q = useGet<C[]>(`${BASE}/committees`);
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Committees"
        intro="Who sits on each committee, in what role, and what the committee is responsible for. A committee has one chair and one secretary at a time."
        actions={
          <button
            type="button"
            className="min-h-[44px] bg-navy px-4 text-sm text-white"
            onClick={() => setAdding(!adding)}
          >
            {adding ? "Close the form" : "New committee"}
          </button>
        }
      />
      {adding && (
        <NewCommittee
          onDone={() => {
            setAdding(false);
            q.reload();
          }}
        />
      )}
      <Loaded q={q} empty={<Empty>No committees yet.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No committees yet.</Empty>
          ) : (
            <div className="space-y-4">
              {rows.map((c) => (
                <Committee key={c.id} c={c} onDone={q.reload} />
              ))}
            </div>
          )
        }
      </Loaded>
    </div>
  );
}

function NewCommittee({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({
    name: "",
    purpose: "",
    responsibilities: "",
    meetingLabel: "",
    quorumPercent: "50",
  });
  const act = useAction(onDone);
  return (
    <Card title="New committee">
      <div className="space-y-2">
        <Field label="Name" value={f.name} onChange={(v) => setF({ ...f, name: v })} max={120} />
        <Field
          label="Purpose"
          value={f.purpose}
          onChange={(v) => setF({ ...f, purpose: v })}
          area
          rows={2}
          max={1000}
        />
        <Field
          label="Responsibilities (one per line)"
          value={f.responsibilities}
          onChange={(v) => setF({ ...f, responsibilities: v })}
          area
          rows={4}
          max={3000}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">
            Its meetings are recorded as
            <select
              className="input mt-1 w-full"
              value={f.meetingLabel}
              onChange={(e) => setF({ ...f, meetingLabel: e.target.value })}
            >
              <option value="">Not linked</option>
              {["Board", "Academic Board", "QA Committee", "Examination Board"].map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          <Field
            label="Quorum %"
            type="number"
            value={f.quorumPercent}
            onChange={(v) => setF({ ...f, quorumPercent: v })}
          />
        </div>
        <button
          type="button"
          disabled={act.busy}
          className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
          onClick={() =>
            void act.run(
              `${BASE}/committees`,
              "POST",
              {
                name: f.name,
                purpose: f.purpose,
                responsibilities: f.responsibilities
                  .split("\n")
                  .map((s) => s.trim())
                  .filter(Boolean),
                meetingLabel: f.meetingLabel || undefined,
                quorumPercent: Number(f.quorumPercent),
              },
              "Committee created.",
            )
          }
        >
          Create
        </button>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </Card>
  );
}

function Committee({ c, onDone }: { c: C; onDone: () => void }) {
  const [text, setText] = useState("");
  const [who, setWho] = useState<P | null>(null);
  const [role, setRole] = useState("member");
  const [start, setStart] = useState("");
  const found = useGet<P[]>(
    text.trim().length >= 2 ? `${BASE}/people?q=${encodeURIComponent(text.trim())}` : null,
    [text],
  );
  const act = useAction(() => {
    setWho(null);
    setText("");
    onDone();
  });
  return (
    <Card title={c.name} action={<ToneBadge text={`Quorum ${c.quorumPercent}%`} tone="neutral" />}>
      <p className="text-sm">{c.purpose}</p>
      <ul className="mt-2 list-disc pl-5 text-sm">
        {c.responsibilities.map((r, n) => (
          <li key={n}>{r}</li>
        ))}
      </ul>
      <p className="mt-2 text-sm">
        <strong>Chair:</strong> {c.chair || "vacant"} · <strong>Secretary:</strong>{" "}
        {c.secretary || "vacant"}
      </p>
      <ul className="mt-2 divide-y divide-line text-sm">
        {c.members.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>
              {m.name} <ToneBadge text={m.role} tone={m.role === "member" ? "neutral" : "ok"} />{" "}
              <span className="text-xs text-ink/60">
                since {day(m.startDate)}
                {m.endDate ? `, until ${day(m.endDate)}` : ""}
              </span>
            </span>
            <TwoStep
              label="End term today"
              sure="Yes, end"
              disabled={act.busy}
              onYes={() =>
                void act.run(
                  `${BASE}/committee-members/${m.id}/end`,
                  "POST",
                  { endDate: new Date(Date.now() + 86_400_000).toISOString() },
                  "Term ended.",
                )
              }
            />
          </li>
        ))}
      </ul>
      <div className="mt-3 space-y-2 border-t border-line pt-3">
        <p className="text-sm font-medium">Add a member: {who?.name ?? "not chosen"}</p>
        <Field label="Find a person" value={text} onChange={setText} />
        {found.data && found.data.length > 0 && (
          <ul className="space-y-1">
            {found.data.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="min-h-[44px] w-full border border-line bg-white p-2 text-left text-sm"
                  onClick={() => {
                    setWho(p);
                    setText("");
                  }}
                >
                  {p.name} · {p.email}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">
            Role
            <select
              className="input mt-1 w-full"
              value={role}
              onChange={(e) => setRole(e.target.value)}
            >
              <option>member</option>
              <option>chair</option>
              <option>secretary</option>
            </select>
          </label>
          <Field label="Starts" type="date" value={start} onChange={setStart} />
        </div>
        <button
          type="button"
          disabled={act.busy || !who || !start}
          className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
          onClick={() =>
            void act.run(
              `${BASE}/committees/${c.id}/members`,
              "POST",
              { userId: who!.id, role, startDate: start },
              "Member added and told.",
            )
          }
        >
          Add
        </button>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </Card>
  );
}
