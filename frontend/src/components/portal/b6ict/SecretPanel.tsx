// Routes called: GET /registry-b6-ict/secrets; POST /secrets, /secrets/remind, /secrets/:id/rotated|interval|retire
import { useState } from "react";
import { Loaded, useGet, day } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Banner, Empty, ToneBadge } from "../ui57";
import { ActionButton, DateBox, NumberBox, SelectField } from "../b3shared";
import { Item, ReasonAction, inputDate, useDo } from "../b6shared/b6kit";

const BASE = "/registry-b6-ict";
type S = {
  id: string;
  name: string;
  kind: string;
  kindLabel: string;
  location: string;
  owner: string;
  rotateEveryDays: number;
  lastRotatedAt: string;
  dueAt: string;
  note: string | null;
  daysLeft: number;
  state: "overdue" | "due_soon" | "ok";
};
type Board = {
  items: S[];
  kinds: { id: string; label: string; days: number }[];
  limits: { min: number; max: number };
  canWork: boolean;
  tally: { total: number; overdue: number; dueSoon: number };
};

export default function SecretPanel() {
  const q = useGet<Board>(`${BASE}/secrets`);
  const act = useDo(q.reload);
  const [adding, setAdding] = useState(false);
  const [rot, setRot] = useState<string | null>(null);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-4">
          {act.view}
          <Banner tone="neutral" title="Never type a secret here">
            This list records where each secret is kept and when it was last changed. If you type a
            password, key or token, the page refuses it.
          </Banner>
          <FigureRow>
            <Figure label="Secrets tracked" value={d.tally.total} />
            <Figure
              label="Overdue"
              value={d.tally.overdue}
              tone={d.tally.overdue ? "danger" : undefined}
            />
            <Figure
              label="Due in 14 days"
              value={d.tally.dueSoon}
              tone={d.tally.dueSoon ? "warn" : undefined}
            />
          </FigureRow>
          {d.canWork && (
            <div className="flex gap-3">
              <ActionButton kind={adding ? "plain" : "primary"} onClick={() => setAdding(!adding)}>
                {adding ? "Close" : "List a secret"}
              </ActionButton>
              <ActionButton
                kind="plain"
                busy={act.busy}
                onClick={() =>
                  void act.run(`${BASE}/secrets/remind`, "POST", {}, "Owners reminded.")
                }
              >
                Send reminders
              </ActionButton>
            </div>
          )}
          {adding && (
            <Add
              d={d}
              done={() => {
                setAdding(false);
                q.reload();
              }}
            />
          )}
          {d.items.length === 0 && <Empty>No secrets listed yet.</Empty>}
          {d.items.map((s) => (
            <Item
              key={s.id}
              title={s.name}
              sub={`${s.kindLabel} · kept in ${s.location} · owner ${s.owner}`}
              badges={
                <ToneBadge
                  text={
                    s.state === "overdue"
                      ? `${-s.daysLeft} days overdue`
                      : `${s.daysLeft} days left`
                  }
                  tone={s.state === "overdue" ? "danger" : s.state === "due_soon" ? "warn" : "ok"}
                />
              }
              actions={
                d.canWork ? (
                  <>
                    <button
                      type="button"
                      className="min-h-[44px] text-sm underline"
                      onClick={() => setRot(rot === s.id ? null : s.id)}
                    >
                      {rot === s.id ? "Close" : "I changed it"}
                    </button>
                    <ReasonAction
                      label="Retire"
                      min={10}
                      busy={act.busy}
                      onGo={(reason) =>
                        void act.run(
                          `${BASE}/secrets/${s.id}/retire`,
                          "POST",
                          { reason },
                          "Retired.",
                        )
                      }
                    />
                  </>
                ) : undefined
              }
            >
              <p className="text-xs text-ink/60">
                Changed every {s.rotateEveryDays} days · last {day(s.lastRotatedAt)} · next{" "}
                {day(s.dueAt)}
                {s.note ? ` · ${s.note}` : ""}
              </p>
              {rot === s.id && (
                <Rotated
                  s={s}
                  done={() => {
                    setRot(null);
                    q.reload();
                  }}
                />
              )}
            </Item>
          ))}
        </div>
      )}
    </Loaded>
  );
}
function Rotated({ s, done }: { s: S; done: () => void }) {
  const [at, setAt] = useState(inputDate(0));
  const [n, setN] = useState("");
  const act = useDo(done);
  return (
    <div className="space-y-2 border-t border-line pt-2">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-2">
        <DateBox label="Changed on" value={at} onChange={setAt} />
        <Field label="Note (optional, never the value)" value={n} onChange={setN} max={500} />
      </div>
      <ActionButton
        busy={act.busy}
        disabled={!at}
        why="Choose the date."
        onClick={() =>
          void act.run(
            `${BASE}/secrets/${s.id}/rotated`,
            "POST",
            { at: new Date(`${at}T12:00:00`).toISOString(), note: n },
            "Recorded.",
          )
        }
      >
        Record the change
      </ActionButton>
    </div>
  );
}
function Add({ d, done }: { d: Board; done: () => void }) {
  const [f, setF] = useState({
    name: "",
    kind: "database",
    location: "",
    every: "",
    last: inputDate(0),
  });
  const act = useDo(done);
  const std = d.kinds.find((k) => k.id === f.kind)?.days ?? 365;
  const why =
    f.name.trim().length < 3
      ? "Name the secret."
      : f.location.trim().length < 5
        ? "Say where it is kept (5 characters or more)."
        : "";
  return (
    <Card title="List a secret">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Name"
          value={f.name}
          onChange={(v) => setF({ ...f, name: v })}
          hint="For example “Production database”"
        />
        <SelectField
          label="Kind"
          value={f.kind}
          options={d.kinds.map((k) => ({ id: k.id, label: k.label }))}
          onChange={(v) => setF({ ...f, kind: v })}
        />
        <Field
          label="Where it is kept"
          value={f.location}
          onChange={(v) => setF({ ...f, location: v })}
          hint="For example “Render environment variable DATABASE_URL”"
        />
        <DateBox label="Last changed" value={f.last} onChange={(v) => setF({ ...f, last: v })} />
        <NumberBox
          label={`Change every (days). Standard ${std}`}
          value={f.every}
          onChange={(v) => setF({ ...f, every: v })}
          min={d.limits.min}
          max={d.limits.max}
        />
      </div>
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/secrets`,
            "POST",
            {
              name: f.name,
              kind: f.kind,
              location: f.location,
              rotateEveryDays: f.every ? Number(f.every) : undefined,
              lastRotatedAt: new Date(`${f.last}T12:00:00`).toISOString(),
            },
            "Listed.",
          )
        }
      >
        List it
      </ActionButton>
    </Card>
  );
}
