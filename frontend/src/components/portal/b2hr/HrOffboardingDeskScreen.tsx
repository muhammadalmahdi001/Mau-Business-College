// B2 HRM-020 / HRM-022 — leavers, what still blocks their exit, and assets not yet returned.
// Routes called: GET /registry-b2-hr/offboarding, POST /people/:id/offboarding, POST /people/:id/offboarding/{exit-interview,complete}, GET /assets/outstanding
import { useState } from "react";
import { Loaded, Notice, Tabs, useAction, useGet, day } from "../ui51";
import { Card, Field, TwoStep } from "../ui56";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";
import { StaffPicker, type Person } from "./hrShared";

const BASE = "/registry-b2-hr";
type Off = {
  userId: string;
  who: string;
  lastDay: string;
  reason: string;
  blockers: string[];
  canComplete: boolean;
};
const REASONS = [
  { id: "resignation", label: "Resignation" },
  { id: "termination", label: "Termination" },
  { id: "retirement", label: "Retirement" },
  { id: "end_of_contract", label: "End of contract" },
  { id: "redundancy", label: "Redundancy" },
];

export default function HrOffboardingDeskScreen() {
  const [tab, setTab] = useState("leavers");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Offboarding"
        intro="A leaver cannot be signed off while they hold college assets or an active contract, or before an exit interview is recorded. Closing their account is done on the Identity screens."
      />
      <Tabs
        tabs={[
          { id: "leavers", label: "Leavers" },
          { id: "start", label: "Start offboarding" },
          { id: "assets", label: "Assets not returned" },
        ]}
        value={tab}
        onChange={setTab}
        label="Offboarding"
      />
      {tab === "leavers" ? (
        <Leavers />
      ) : tab === "start" ? (
        <Start onDone={() => setTab("leavers")} />
      ) : (
        <Outstanding />
      )}
    </div>
  );
}

function Leavers() {
  const q = useGet<Off[]>(`${BASE}/offboarding`);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const act = useAction(q.reload);
  return (
    <div className="space-y-3">
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q} empty={<Empty>Nobody is leaving.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>Nobody is leaving.</Empty>
          ) : (
            rows.map((o) => (
              <Card
                key={o.userId}
                title={`${o.who} · last day ${day(o.lastDay)}`}
                action={
                  <ToneBadge
                    text={o.canComplete ? "Ready to sign off" : "Blocked"}
                    tone={o.canComplete ? "ok" : "warn"}
                  />
                }
              >
                <p className="text-sm">{o.reason.replace("_", " ")}</p>
                {o.blockers.length > 0 && (
                  <Banner tone="warn" title="Still to do">
                    <ul className="list-disc pl-5">
                      {o.blockers.map((b) => (
                        <li key={b}>{b}</li>
                      ))}
                    </ul>
                  </Banner>
                )}
                <div className="mt-2 space-y-2">
                  <Field
                    label="Exit interview notes"
                    value={notes[o.userId] ?? ""}
                    onChange={(v) => setNotes({ ...notes, [o.userId]: v })}
                    area
                    rows={3}
                    max={4000}
                  />
                  <div className="flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      disabled={act.busy || (notes[o.userId] ?? "").trim().length < 20}
                      className="min-h-[44px] border border-navy px-3 text-navy disabled:opacity-50"
                      onClick={() =>
                        void act.run(
                          `${BASE}/people/${o.userId}/offboarding/exit-interview`,
                          "POST",
                          { notes: notes[o.userId] },
                          "Exit interview recorded.",
                        )
                      }
                    >
                      Save exit interview
                    </button>
                    <TwoStep
                      label="Sign off this exit"
                      sure="Yes, complete"
                      disabled={act.busy || !o.canComplete}
                      onYes={() =>
                        void act.run(
                          `${BASE}/people/${o.userId}/offboarding/complete`,
                          "POST",
                          undefined,
                          "Offboarding complete.",
                        )
                      }
                    />
                  </div>
                </div>
              </Card>
            ))
          )
        }
      </Loaded>
    </div>
  );
}

function Start({ onDone }: { onDone: () => void }) {
  const [p, setP] = useState<Person | null>(null);
  const [lastDay, setLastDay] = useState("");
  const [reason, setReason] = useState("resignation");
  const act = useAction(onDone);
  return (
    <Card title="Start offboarding">
      <div className="space-y-2">
        <p className="text-sm font-medium">Staff member: {p?.name ?? "not chosen"}</p>
        <StaffPicker base={BASE} picked={p?.id} onPick={setP} />
        <Field label="Last working day" type="date" value={lastDay} onChange={setLastDay} />
        <label className="block text-sm font-medium">
          Why are they leaving?
          <select
            className="input mt-1 block"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          >
            {REASONS.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={act.busy || !p || !lastDay}
          className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
          onClick={() =>
            void act.run(
              `${BASE}/people/${p!.id}/offboarding`,
              "POST",
              { lastDay, reason },
              "Offboarding started and the staff member told.",
            )
          }
        >
          Start
        </button>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </Card>
  );
}

function Outstanding() {
  const q = useGet<
    {
      id: string;
      who: string;
      name: string;
      tag: string;
      assignedAt: string;
      leavingOn: string | null;
    }[]
  >(`${BASE}/assets/outstanding`);
  return (
    <Loaded q={q} empty={<Empty>Every asset is accounted for.</Empty>}>
      {(rows) =>
        rows.length === 0 ? (
          <Empty>Every asset is accounted for.</Empty>
        ) : (
          <ul className="divide-y divide-line border border-line bg-white text-sm">
            {rows.map((a) => (
              <li key={a.id} className="p-2">
                <strong>{a.who}</strong> has {a.name} ({a.tag}) since {day(a.assignedAt)}{" "}
                {a.leavingOn && <ToneBadge text={`Leaving ${day(a.leavingOn)}`} tone="warn" />}
              </li>
            ))}
          </ul>
        )
      }
    </Loaded>
  );
}
