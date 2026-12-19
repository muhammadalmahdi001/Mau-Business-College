// B3 ADS-013 — find applicants who may have applied twice and decide each case.
// Routes called: GET /registry-b3-applicant/staff/duplicates, /staff/duplicates/summary; POST /staff/duplicates/scan, /staff/duplicates/:id/decide
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, when, words } from "../ui51";
import { Card, Chip, Field, Figure, FigureRow } from "../ui56";
import { Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { ActionButton, NumberBox } from "../b3shared";

const BASE = "/registry-b3-applicant";
type Sig = { key: string; points: number; text: string };
type Person = {
  id: string;
  refNumber: string;
  name: string;
  email: string;
  phone: string | null;
  programme: string;
  status: string;
  appliedAt: string;
} | null;
type Case = {
  id: string;
  score: number;
  confidence: string;
  signals: Sig[];
  a: Person;
  b: Person;
  status: string;
  decisionNote: string | null;
  decidedBy: string;
  decidedAt: string | null;
};
const FILTERS = [
  { id: "open", label: "Open" },
  { id: "merged", label: "Merged" },
  { id: "dismissed", label: "Dismissed" },
];

export default function DuplicatesScreen() {
  const [status, setStatus] = useState("open");
  const [days, setDays] = useState("180");
  const sum = useGet<{ open: number; merged: number; dismissed: number }>(
    `${BASE}/staff/duplicates/summary`,
  );
  const list = useGet<Case[]>(`${BASE}/staff/duplicates?status=${status}`, [status]);
  const refresh = () => {
    sum.reload();
    list.reload();
  };
  const scan = useAction(refresh);
  const n = Number(days);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Possible duplicate applications"
        intro="The system compares e-mail, phone, KCSE number, name and programme to spot someone who applied twice. It only suggests. A person decides. Merging closes the later application and keeps both records."
      />
      <Loaded q={sum}>
        {(s) => (
          <FigureRow>
            <Figure label="Open" value={s.open} tone={s.open ? "warn" : "ok"} />
            <Figure label="Merged" value={s.merged} />
            <Figure label="Dismissed" value={s.dismissed} />
          </FigureRow>
        )}
      </Loaded>
      <Card title="Look for new duplicates">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-48">
            <NumberBox
              label="Applications from the last (days)"
              value={days}
              onChange={setDays}
              min={1}
              max={730}
            />
          </div>
          <ActionButton
            busy={scan.busy}
            disabled={!Number.isInteger(n) || n < 1 || n > 730}
            why="Enter 1 to 730 days."
            onClick={() =>
              void scan.run(`${BASE}/staff/duplicates/scan`, "POST", { days: n }, "Scan finished.")
            }
          >
            Scan now
          </ActionButton>
        </div>
        <Notice msg={scan.msg} err={scan.err} />
      </Card>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Status">
        {FILTERS.map((f) => (
          <Chip key={f.id} on={status === f.id} onClick={() => setStatus(f.id)}>
            {f.label}
          </Chip>
        ))}
      </div>
      <Loaded q={list} empty={<Empty>No cases here.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No cases here.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((c) => (
                <li key={c.id}>
                  <CaseCard c={c} onDone={refresh} />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

function Side({ p, label }: { p: Person; label: string }) {
  if (!p) return <div className="border p-3 text-sm">{label}: record no longer available</div>;
  return (
    <div className="border p-3 text-sm">
      <p className="font-medium">
        {label}: {p.name}
      </p>
      <p>
        {p.refNumber} · {words(p.status.toLowerCase())}
      </p>
      <p>{p.programme}</p>
      <p className="text-ink/70">
        {p.email}
        {p.phone ? ` · ${p.phone}` : ""}
      </p>
      <p className="text-xs text-ink/60">Applied {when(p.appliedAt)}</p>
    </div>
  );
}

function CaseCard({ c, onDone }: { c: Case; onDone: () => void }) {
  const [note, setNote] = useState("");
  const act = useAction(() => {
    setNote("");
    onDone();
  });
  return (
    <Card
      title={`${c.a?.name ?? "Applicant"} and ${c.b?.name ?? "applicant"}`}
      tone={c.confidence === "high" ? "warn" : "neutral"}
    >
      <p className="text-sm">
        <ToneBadge
          text={`${c.score} points · ${c.confidence}`}
          tone={c.confidence === "high" ? "danger" : "warn"}
        />{" "}
        {c.status !== "open" && <ToneBadge text={words(c.status)} tone="neutral" />}
      </p>
      <div className="mt-2 grid gap-3 md:grid-cols-2">
        <Side p={c.a} label="Earlier" />
        <Side p={c.b} label="Later" />
      </div>
      <ul className="mt-2 list-disc pl-5 text-sm">
        {c.signals.map((s) => (
          <li key={s.key}>
            {s.text} (+{s.points})
          </li>
        ))}
      </ul>
      {c.status !== "open" && (
        <p className="mt-2 text-sm text-ink/70">
          {c.decidedBy} · {when(c.decidedAt)}
          {c.decisionNote ? `: ${c.decisionNote}` : ""}
        </p>
      )}
      {c.status === "open" && (
        <div className="mt-3 space-y-2">
          <Field
            label="Why?"
            value={note}
            onChange={setNote}
            area
            rows={2}
            max={500}
            hint="Needed for both choices. It stays on the case."
          />
          <div className="flex flex-wrap gap-2">
            <ActionButton
              busy={act.busy}
              disabled={note.trim().length < 5}
              why="Write a short reason."
              onClick={() =>
                void act.run(
                  `${BASE}/staff/duplicates/${c.id}/decide`,
                  "POST",
                  { to: "merged", note },
                  "Merged. The later application is closed.",
                )
              }
            >
              Same person: merge
            </ActionButton>
            <ActionButton
              kind="plain"
              busy={act.busy}
              disabled={note.trim().length < 5}
              why="Write a short reason."
              onClick={() =>
                void act.run(
                  `${BASE}/staff/duplicates/${c.id}/decide`,
                  "POST",
                  { to: "dismissed", note },
                  "Dismissed.",
                )
              }
            >
              Different people: dismiss
            </ActionButton>
          </div>
          <Hint>Only registrars, admissions heads and the Principal can decide.</Hint>
        </div>
      )}
      <Notice msg={act.msg} err={act.err} />
    </Card>
  );
}
