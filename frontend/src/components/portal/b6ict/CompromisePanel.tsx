// Routes called: GET /registry-b6-ict/compromise; POST /compromise, /compromise/:id/steps/:step, /compromise/:id/close
import { useState } from "react";
import { Loaded, useGet, when, words } from "../ui51";
import { Card, Field } from "../ui56";
import { Banner, Empty, ToneBadge } from "../ui57";
import { ActionButton, SelectField, tone } from "../b3shared";
import { Item, useDo } from "../b6shared/b6kit";

const BASE = "/registry-b6-ict";
type Step = {
  id: string;
  label: string;
  auto: boolean;
  done: { doneAt: string; note: string } | null;
  blocked: boolean;
};
type Case = {
  id: string;
  code: string;
  person: string;
  email: string;
  role: string;
  accountActive: boolean;
  reason: string;
  suspectedBy: string;
  status: string;
  openedBy: string;
  openedAt: string;
  closedAt: string | null;
  lessons: string | null;
  progress: { done: number; total: number };
  steps: Step[];
};
type Board = { reasons: { id: string; label: string }[]; canWork: boolean; items: Case[] };

export default function CompromisePanel() {
  const q = useGet<Board>(`${BASE}/compromise`);
  const [adding, setAdding] = useState(false);
  const [pw, setPw] = useState<string | null>(null);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-4">
          <Banner tone="warn" title="If someone's account is stolen">
            Open a case. The first step locks the account and ends every session at once. Work
            through the steps in order; the account is only re-opened after the password is replaced
            and the person has been told.
          </Banner>
          {pw && (
            <Banner tone="warn" title="One-time temporary password">
              <p className="font-mono text-base">{pw}</p>
              <p>Give it to the person by phone or in person. It is shown only once.</p>
              <button
                type="button"
                className="min-h-[44px] text-sm underline"
                onClick={() => setPw(null)}
              >
                I have passed it on
              </button>
            </Banner>
          )}
          {d.canWork && (
            <ActionButton kind={adding ? "plain" : "primary"} onClick={() => setAdding(!adding)}>
              {adding ? "Close" : "Open a case"}
            </ActionButton>
          )}
          {adding && (
            <Open
              d={d}
              done={() => {
                setAdding(false);
                q.reload();
              }}
            />
          )}
          {d.items.length === 0 && <Empty>No cases.</Empty>}
          {d.items.map((c) => (
            <CaseCard key={c.id} c={c} d={d} reload={q.reload} onPw={setPw} />
          ))}
        </div>
      )}
    </Loaded>
  );
}
function CaseCard({
  c,
  d,
  reload,
  onPw,
}: {
  c: Case;
  d: Board;
  reload: () => void;
  onPw: (p: string) => void;
}) {
  const act = useDo(reload);
  const [note, setNote] = useState<Record<string, string>>({});
  const [lessons, setLessons] = useState("");
  const run = async (s: Step) => {
    const { apiFetch } = await import("../../../lib/api");
    try {
      const r = await apiFetch<{ temporaryPassword?: string }>(
        `${BASE}/compromise/${c.id}/steps/${s.id}`,
        { method: "POST", body: JSON.stringify({ note: note[s.id] ?? "" }) },
      );
      if (r.temporaryPassword) onPw(r.temporaryPassword);
      reload();
    } catch (e) {
      await act.run(`${BASE}/compromise/${c.id}/steps/${s.id}`, "POST", { note: note[s.id] ?? "" });
      void e;
    }
  };
  return (
    <Item
      title={`${c.person} (${c.email})`}
      sub={`${c.code} · ${words(c.role.toLowerCase())} · ${c.reason} · noticed by ${c.suspectedBy} · opened ${when(c.openedAt)} by ${c.openedBy}`}
      badges={
        <>
          <ToneBadge text={words(c.status)} tone={tone(c.status)} />
          <ToneBadge text={`${c.progress.done} of ${c.progress.total} steps`} tone="neutral" />
          <ToneBadge
            text={c.accountActive ? "Account open" : "Account locked"}
            tone={c.accountActive ? "ok" : "danger"}
          />
        </>
      }
    >
      {act.view}
      <ol className="space-y-2">
        {c.steps.map((s, i) => (
          <li key={s.id} className="rounded border border-line p-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {i + 1}. {s.label}
              </span>
              {s.done ? (
                <ToneBadge text={`Done ${when(s.done.doneAt)}`} tone="ok" />
              ) : c.status !== "closed" && d.canWork ? (
                <ActionButton
                  kind={s.blocked ? "plain" : "primary"}
                  busy={act.busy}
                  disabled={s.blocked}
                  why="Finish the earlier steps first."
                  onClick={() => void run(s)}
                >
                  {s.auto ? "Do it now" : "Mark done"}
                </ActionButton>
              ) : null}
            </div>
            {s.done?.note && <p className="text-xs text-ink/60">{s.done.note}</p>}
            {!s.done && !s.auto && !s.blocked && c.status !== "closed" && (
              <Field
                label="What you did or found"
                value={note[s.id] ?? ""}
                onChange={(v) => setNote({ ...note, [s.id]: v })}
                max={1500}
              />
            )}
          </li>
        ))}
      </ol>
      {c.status === "closed" ? (
        <p className="text-xs text-ink/60">Lessons: {c.lessons}</p>
      ) : c.progress.done === c.progress.total && d.canWork ? (
        <div className="space-y-2">
          <Field
            label="What was learned"
            area
            rows={2}
            value={lessons}
            onChange={setLessons}
            max={3000}
          />
          <ActionButton
            busy={act.busy}
            disabled={lessons.trim().length < 30}
            why="Write at least 30 characters."
            onClick={() =>
              void act.run(`${BASE}/compromise/${c.id}/close`, "POST", { lessons }, "Case closed.")
            }
          >
            Close the case
          </ActionButton>
        </div>
      ) : null}
    </Item>
  );
}
function Open({ d, done }: { d: Board; done: () => void }) {
  const [f, setF] = useState({ email: "", reason: "phishing", suspectedBy: "" });
  const act = useDo(done);
  const why = !/^[^@\s]+@[^@\s]+$/.test(f.email.trim())
    ? "Enter the account's email address."
    : f.suspectedBy.trim().length < 3
      ? "Say who noticed."
      : "";
  return (
    <Card title="Open a case">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Account email" value={f.email} onChange={(v) => setF({ ...f, email: v })} />
        <SelectField
          label="Why do you think it is stolen?"
          value={f.reason}
          options={d.reasons}
          onChange={(v) => setF({ ...f, reason: v })}
        />
        <Field
          label="Who noticed"
          value={f.suspectedBy}
          onChange={(v) => setF({ ...f, suspectedBy: v })}
        />
      </div>
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(`${BASE}/compromise`, "POST", f, "Case opened. Start with step 1.")
        }
      >
        Open case
      </ActionButton>
    </Card>
  );
}
