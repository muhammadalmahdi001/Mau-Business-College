// Routes called: GET /registry-b6-dpr/vendors, /vendors/options; POST /vendors, /vendors/:id/agreements|status|subprocessors|reassess, /subprocessors/:id/decide
import { useState } from "react";
import { Loaded, useGet, day, words } from "../ui51";
import { Card, Check, Field, Figure, FigureRow } from "../ui56";
import { Banner, Empty, ToneBadge } from "../ui57";
import { ActionButton, DateBox, NumberBox, tone } from "../b3shared";
import {
  FactorPicker,
  Item,
  ReasonAction,
  Ticks,
  emptyFactors,
  inputDate,
  levelTone,
  useDo,
} from "../b6shared/b6kit";

const BASE = "/registry-b6-dpr";
type Sub = {
  id: string;
  name: string;
  service: string;
  country: string;
  status: string;
  decisionNote: string | null;
};
type Ven = {
  id: string;
  name: string;
  service: string;
  country: string;
  crossBorder: boolean;
  dataCategories: string[];
  riskScore: number;
  riskLevel: string;
  status: string;
  owner: string;
  reviewDue: string;
  reviewOverdue: boolean;
  agreements: {
    id: string;
    kind: string;
    signedAt: string;
    expiresAt: string | null;
    state: string;
    breachNoticeHours: number | null;
  }[];
  completeness: { score: number; missing: string[]; ok: boolean };
  blocker: string | null;
  subprocessors: Sub[];
};
type Board = {
  items: Ven[];
  tally: {
    total: number;
    approved: number;
    high: number;
    noAgreement: number;
    expiring: number;
    subprocessorsWaiting: number;
  };
};
type Opts = {
  factors: { id: string; label: string }[];
  clauses: { id: string; label: string; required: boolean }[];
  kinds: { id: string; label: string }[];
  maxBreachHours: number;
  canWork: boolean;
  canApprove: boolean;
};
const CATS = [
  "identity",
  "contact",
  "academic",
  "financial",
  "health",
  "counselling",
  "employment",
];

export default function VendorPanel() {
  const q = useGet<Board>(`${BASE}/vendors`);
  const o = useGet<Opts>(`${BASE}/vendors/options`);
  const act = useDo(q.reload);
  const [adding, setAdding] = useState(false);
  const [agr, setAgr] = useState<string | null>(null);
  return (
    <Loaded q={q}>
      {(d) => (
        <Loaded q={o}>
          {(opt) => (
            <div className="space-y-4">
              {act.view}
              <FigureRow>
                <Figure label="Suppliers" value={d.tally.total} />
                <Figure label="Approved" value={d.tally.approved} />
                <Figure
                  label="High risk"
                  value={d.tally.high}
                  tone={d.tally.high ? "warn" : undefined}
                />
                <Figure
                  label="Agreement gaps"
                  value={d.tally.noAgreement}
                  tone={d.tally.noAgreement ? "danger" : undefined}
                  hint={`${d.tally.expiring} expiring, ${d.tally.subprocessorsWaiting} subprocessors waiting`}
                />
              </FigureRow>
              {opt.canWork && (
                <ActionButton
                  kind={adding ? "plain" : "primary"}
                  onClick={() => setAdding(!adding)}
                >
                  {adding ? "Close" : "Assess a supplier"}
                </ActionButton>
              )}
              {adding && (
                <Assess
                  opt={opt}
                  done={() => {
                    setAdding(false);
                    q.reload();
                  }}
                />
              )}
              {d.items.length === 0 && <Empty>No suppliers assessed yet.</Empty>}
              {d.items.map((v) => (
                <Item
                  key={v.id}
                  title={v.name}
                  sub={`${v.service} · ${v.country} · owner ${v.owner}`}
                  badges={
                    <>
                      <ToneBadge text={words(v.status)} tone={tone(v.status)} />
                      <ToneBadge
                        text={`Risk ${v.riskScore} (${v.riskLevel})`}
                        tone={levelTone(v.riskLevel)}
                      />
                      {v.crossBorder && <ToneBadge text="Data abroad" tone="warn" />}
                      {v.reviewOverdue && <ToneBadge text="Review overdue" tone="danger" />}
                    </>
                  }
                  actions={
                    <>
                      {opt.canApprove && v.status !== "approved" && v.status !== "exited" && (
                        <ReasonAction
                          label="Approve supplier"
                          kind="primary"
                          min={10}
                          busy={act.busy}
                          onGo={(note) =>
                            void act.run(
                              `${BASE}/vendors/${v.id}/status`,
                              "POST",
                              { status: "approved", note },
                              "Approved.",
                            )
                          }
                        />
                      )}
                      {opt.canApprove && v.status === "approved" && (
                        <ReasonAction
                          label="Suspend"
                          min={10}
                          busy={act.busy}
                          onGo={(note) =>
                            void act.run(
                              `${BASE}/vendors/${v.id}/status`,
                              "POST",
                              { status: "suspended", note },
                              "Suspended.",
                            )
                          }
                        />
                      )}
                      {opt.canApprove && v.status !== "exited" && (
                        <ReasonAction
                          label="Record exit"
                          min={10}
                          placeholder="Has the data been returned or deleted?"
                          busy={act.busy}
                          onGo={(note) =>
                            void act.run(
                              `${BASE}/vendors/${v.id}/status`,
                              "POST",
                              { status: "exited", note },
                              "Marked as exited.",
                            )
                          }
                        />
                      )}
                      {opt.canWork && (
                        <button
                          type="button"
                          className="min-h-[44px] text-sm underline"
                          onClick={() => setAgr(agr === v.id ? null : v.id)}
                        >
                          {agr === v.id ? "Close agreement form" : "Record an agreement"}
                        </button>
                      )}
                    </>
                  }
                >
                  {v.blocker && v.status !== "exited" && (
                    <Banner tone="warn" title="Cannot be approved yet">
                      {v.blocker}
                    </Banner>
                  )}
                  <p className="text-xs text-ink/60">
                    Handles: {v.dataCategories.join(", ")} · agreement {v.completeness.score}%
                    complete
                    {v.completeness.missing.length
                      ? ` · missing: ${v.completeness.missing.join("; ")}`
                      : ""}{" "}
                    · review {day(v.reviewDue)}
                  </p>
                  {v.agreements.map((a) => (
                    <p key={a.id} className="text-sm">
                      {a.kind.toUpperCase()} signed {day(a.signedAt)}
                      {a.expiresAt ? `, ends ${day(a.expiresAt)}` : ""}
                      {a.breachNoticeHours ? `, breach notice ${a.breachNoticeHours}h` : ""}{" "}
                      <ToneBadge
                        text={words(a.state)}
                        tone={
                          a.state === "expired" ? "danger" : a.state === "expiring" ? "warn" : "ok"
                        }
                      />
                    </p>
                  ))}
                  <Subs v={v} opt={opt} reload={q.reload} />
                  {agr === v.id && (
                    <AgreementForm
                      v={v}
                      opt={opt}
                      done={() => {
                        setAgr(null);
                        q.reload();
                      }}
                    />
                  )}
                </Item>
              ))}
            </div>
          )}
        </Loaded>
      )}
    </Loaded>
  );
}
function Subs({ v, opt, reload }: { v: Ven; opt: Opts; reload: () => void }) {
  const act = useDo(reload);
  const [n, setN] = useState({ name: "", service: "", country: "" });
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-1 border-t border-line pt-2">
      {act.view}
      <h4 className="text-sm font-semibold">Subprocessors</h4>
      {v.subprocessors.length === 0 && <p className="text-sm text-ink/60">None listed.</p>}
      {v.subprocessors.map((s) => (
        <div key={s.id} className="flex flex-wrap items-center gap-2 text-sm">
          {s.name} — {s.service} ({s.country}){" "}
          <ToneBadge text={words(s.status)} tone={tone(s.status)} />
          {s.status === "proposed" && opt.canApprove && (
            <>
              <ActionButton
                kind="plain"
                busy={act.busy}
                onClick={() =>
                  void act.run(
                    `${BASE}/subprocessors/${s.id}/decide`,
                    "POST",
                    { status: "approved", note: "" },
                    "Approved.",
                  )
                }
              >
                Approve
              </ActionButton>
              <ReasonAction
                label="Object"
                min={10}
                busy={act.busy}
                onGo={(note) =>
                  void act.run(
                    `${BASE}/subprocessors/${s.id}/decide`,
                    "POST",
                    { status: "objected", note },
                    "Objection recorded.",
                  )
                }
              />
            </>
          )}
          {s.status === "approved" && opt.canApprove && (
            <ReasonAction
              label="Remove"
              min={10}
              busy={act.busy}
              onGo={(note) =>
                void act.run(
                  `${BASE}/subprocessors/${s.id}/decide`,
                  "POST",
                  { status: "removed", note },
                  "Removed.",
                )
              }
            />
          )}
        </div>
      ))}
      {opt.canWork &&
        v.status !== "exited" &&
        (open ? (
          <div className="grid gap-2 sm:grid-cols-4">
            <Field label="Name" value={n.name} onChange={(x) => setN({ ...n, name: x })} />
            <Field
              label="What it does"
              value={n.service}
              onChange={(x) => setN({ ...n, service: x })}
            />
            <Field label="Country" value={n.country} onChange={(x) => setN({ ...n, country: x })} />
            <ActionButton
              busy={act.busy}
              disabled={
                n.name.trim().length < 2 ||
                n.service.trim().length < 8 ||
                n.country.trim().length < 2
              }
              why="Fill in all three."
              onClick={() =>
                void act
                  .run(`${BASE}/vendors/${v.id}/subprocessors`, "POST", n, "Sent for a decision.")
                  .then((ok) => {
                    if (ok) {
                      setN({ name: "", service: "", country: "" });
                      setOpen(false);
                    }
                  })
              }
            >
              Propose
            </ActionButton>
          </div>
        ) : (
          <button
            type="button"
            className="min-h-[44px] text-sm underline"
            onClick={() => setOpen(true)}
          >
            Propose a subprocessor
          </button>
        ))}
    </div>
  );
}
function AgreementForm({ v, opt, done }: { v: Ven; opt: Opts; done: () => void }) {
  const [kind, setKind] = useState("dpa");
  const [signed, setSigned] = useState(inputDate(0));
  const [ends, setEnds] = useState(inputDate(365));
  const [hours, setHours] = useState("24");
  const [cl, setCl] = useState<string[]>([]);
  const act = useDo(done);
  const why = !signed
    ? "Enter the signing date."
    : cl.includes("breachNotice") && (!hours || Number(hours) < 1)
      ? "Enter the breach-notice hours."
      : "";
  return (
    <Card title="Record an agreement">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="text-sm font-medium">
          Kind
          <select
            className="input mt-1 min-h-[44px] w-full"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          >
            {opt.kinds.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
        <DateBox label="Signed" value={signed} onChange={setSigned} />
        <DateBox label="Ends (blank if open)" value={ends} onChange={setEnds} />
        <NumberBox
          label={`Breach notice hours (max ${opt.maxBreachHours})`}
          value={hours}
          onChange={setHours}
          min={1}
          max={opt.maxBreachHours}
        />
      </div>
      <Ticks
        label="What the agreement says"
        options={opt.clauses.map((c) => ({
          id: c.id,
          label: c.label,
          hint: c.required ? "Required for approval" : undefined,
        }))}
        value={cl}
        onChange={setCl}
      />
      {v.crossBorder && (
        <Check
          label=""
          checked
          disabled
          onChange={() => undefined}
          hint="This supplier holds data abroad. Tick “states the basis for sending data abroad”."
        />
      )}
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/vendors/${v.id}/agreements`,
            "POST",
            {
              kind,
              signedAt: new Date(`${signed}T12:00:00`).toISOString(),
              expiresAt: ends ? new Date(`${ends}T12:00:00`).toISOString() : null,
              clauses: Object.fromEntries(opt.clauses.map((c) => [c.id, cl.includes(c.id)])),
              breachNoticeHours: cl.includes("breachNotice") ? Number(hours) : null,
            },
            "Agreement recorded.",
          )
        }
      >
        Save agreement
      </ActionButton>
    </Card>
  );
}
function Assess({ opt, done }: { opt: Opts; done: () => void }) {
  const [f, setF] = useState({ name: "", service: "", country: "Kenya" });
  const [cats, setCats] = useState<string[]>([]);
  const [fa, setFa] = useState(emptyFactors(opt.factors));
  const act = useDo(done);
  const why =
    f.name.trim().length < 2
      ? "Enter the name."
      : f.service.trim().length < 10
        ? "Say what they do (10 characters or more)."
        : cats.length === 0
          ? "Choose the data they handle."
          : "";
  return (
    <Card title="Assess a supplier">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Name" value={f.name} onChange={(v) => setF({ ...f, name: v })} max={200} />
        <Field
          label="What they do for us"
          value={f.service}
          onChange={(v) => setF({ ...f, service: v })}
          max={600}
        />
        <Field
          label="Country where data is held"
          value={f.country}
          onChange={(v) => setF({ ...f, country: v })}
          max={80}
        />
      </div>
      <Ticks
        label="Data they handle"
        options={CATS.map((c) => ({ id: c, label: c }))}
        value={cats}
        onChange={setCats}
      />
      <FactorPicker factors={opt.factors} value={fa} onChange={setFa} />
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/vendors`,
            "POST",
            { ...f, dataCategories: cats, factors: fa },
            "Assessed.",
          )
        }
      >
        Save assessment
      </ActionButton>
    </Card>
  );
}
