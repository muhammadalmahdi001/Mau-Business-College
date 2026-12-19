// Routes called: GET /registry-b7-qa/audit-closure, /audit-closure/findings/:id/verifiers; POST /audit-closure/findings/:id/request, /audit-closure/verifications/:id/complete, /audit-closure/audits/:id/close, /audit-closure/chase
import { useState } from "react";
import { Loaded, useGet, day } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Empty } from "../ui57";
import { ActionButton, SelectField } from "../b3shared";
import { Item, useDo } from "../b6shared/b6kit";
import { Status, asList, firstProblem } from "../b7shared/b7kit";

const BASE = "/registry-b7-qa";
type Pending = {
  id: string;
  verifier: string;
  verifierId: string;
  method: string;
  requestedAt: string;
  late: boolean;
  mine: boolean;
};
type Finding = {
  id: string;
  description: string;
  severity: string;
  status: string;
  evidenceUrl: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  pending: Pending | null;
  latest: {
    verdict: string;
    verifiedAt: string | null;
    verifier: string;
    note: string | null;
    checked: string | null;
  } | null;
  rounds: number;
};
type Audit = {
  id: string;
  title: string;
  scope: string;
  status: string;
  auditor: string;
  scheduledAt: string;
  findings: Finding[];
  canClose: boolean;
  waiting: number;
};
type Board = {
  methods: { id: string; label: string; for: string[] }[];
  verdicts: { id: string; label: string }[];
  canRequest: boolean;
  audits: Audit[];
  tally: { pending: number; mine: number; failed: number };
};

export default function AuditClosurePanel() {
  const q = useGet<Board>(`${BASE}/audit-closure`);
  const act = useDo(q.reload);
  const [only, setOnly] = useState("open");
  return (
    <Loaded q={q}>
      {(d) => {
        const audits = d.audits.filter((a) =>
          only === "all" ? true : a.findings.some((f) => f.status !== "closed") || a.waiting > 0,
        );
        return (
          <div className="space-y-4">
            {act.view}
            <FigureRow>
              <Figure label="Checks waiting for a verifier" value={d.tally.pending} />
              <Figure
                label="Waiting for me"
                value={d.tally.mine}
                tone={d.tally.mine ? "warn" : undefined}
              />
              <Figure
                label="Fixes that did not hold"
                value={d.tally.failed}
                tone={d.tally.failed ? "danger" : undefined}
              />
            </FigureRow>
            <div className="flex flex-wrap items-end gap-3">
              <SelectField
                label="Show"
                value={only}
                onChange={setOnly}
                options={[
                  { id: "open", label: "Audits with work outstanding" },
                  { id: "all", label: "All audits" },
                ]}
              />
              {d.canRequest && (
                <ActionButton
                  kind="plain"
                  busy={act.busy}
                  onClick={() =>
                    void act.run(`${BASE}/audit-closure/chase`, "POST", {}, "Verifiers reminded.")
                  }
                >
                  Remind verifiers who are late
                </ActionButton>
              )}
            </div>
            {audits.length === 0 && <Empty>No audit findings are waiting for closure.</Empty>}
            {audits.map((a) => (
              <AuditCard key={a.id} a={a} d={d} reload={q.reload} />
            ))}
          </div>
        );
      }}
    </Loaded>
  );
}

function AuditCard({ a, d, reload }: { a: Audit; d: Board; reload: () => void }) {
  const act = useDo(reload);
  return (
    <Item
      title={a.title}
      sub={`${a.scope} · ${day(a.scheduledAt)} · auditor ${a.auditor}`}
      badges={<Status s={a.status} />}
      actions={
        d.canRequest && a.status === "completed" ? (
          <ActionButton
            busy={act.busy}
            disabled={!a.canClose}
            why={`${a.waiting} finding(s) still need a verified fix.`}
            onClick={() =>
              void act.run(
                `${BASE}/audit-closure/audits/${a.id}/close`,
                "POST",
                {},
                "Audit closed.",
              )
            }
          >
            Close the audit
          </ActionButton>
        ) : undefined
      }
    >
      {act.view}
      {a.findings.length === 0 && <p className="text-ink/70">No findings were recorded.</p>}
      {a.findings.map((f) => (
        <FindingRow key={f.id} f={f} d={d} reload={reload} />
      ))}
    </Item>
  );
}

function FindingRow({ f, d, reload }: { f: Finding; d: Board; reload: () => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <div className="border border-line p-2">
      <div className="flex flex-wrap items-center gap-2">
        <Status
          s={f.severity === "critical" || f.severity === "major" ? "high" : "medium"}
          text={f.severity}
        />
        <Status s={f.status} />
        {f.rounds > 0 && <span className="text-xs text-ink/60">{f.rounds} check(s) so far</span>}
      </div>
      <p className="text-sm">{f.description}</p>
      {f.evidenceUrl && (
        <p className="text-xs">
          Evidence of the fix:{" "}
          <a className="underline" href={f.evidenceUrl} target="_blank" rel="noreferrer">
            open
          </a>{" "}
          {f.resolvedBy ? `(by ${f.resolvedBy})` : ""}
        </p>
      )}
      {f.latest && (
        <p className="text-xs text-ink/70">
          Last check by {f.latest.verifier}: {f.latest.verdict.replace(/_/g, " ")}
          {f.latest.note ? ` — ${f.latest.note}` : ""}
        </p>
      )}
      {f.pending ? (
        <Verify p={f.pending} d={d} reload={reload} />
      ) : (
        f.status === "resolved" &&
        d.canRequest && (
          <div className="mt-1">
            <button
              type="button"
              className="min-h-[44px] text-sm underline"
              onClick={() => setAsking(!asking)}
            >
              {asking ? "Cancel" : "Ask someone independent to check the fix"}
            </button>
            {asking && (
              <Request
                f={f}
                d={d}
                done={() => {
                  setAsking(false);
                  reload();
                }}
              />
            )}
          </div>
        )
      )}
      {!f.pending && f.status === "open" && (
        <p className="text-xs text-ink/60">
          The audited team must record a fix before it can be checked.
        </p>
      )}
    </div>
  );
}

function Request({ f, d, done }: { f: Finding; d: Board; done: () => void }) {
  const v = useGet<{ items: { id: string; label: string }[] }>(
    `${BASE}/audit-closure/findings/${f.id}/verifiers`,
  );
  const act = useDo(done);
  const [who, setWho] = useState("");
  const methods = d.methods.filter((m) => m.for.includes(f.severity));
  const [method, setMethod] = useState(methods[0]?.id ?? "");
  const why = firstProblem([
    [!who, "Choose who will check."],
    [!method, "Choose how it will be checked."],
  ]);
  return (
    <Card title="Independent check">
      {act.view}
      <p className="text-xs text-ink/60">
        The auditor and the person who fixed it are not offered, so the check stays independent.
      </p>
      <Loaded q={v}>
        {(r) => (
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField
              label="Verifier"
              blank="Choose"
              value={who}
              onChange={setWho}
              options={asList<{ id: string; label: string }>(r.items)}
            />
            <SelectField
              label={`How (a ${f.severity} finding)`}
              value={method}
              onChange={setMethod}
              options={methods}
            />
          </div>
        )}
      </Loaded>
      <div className="mt-2">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/audit-closure/findings/${f.id}/request`,
              "POST",
              { verifierId: who, method },
              "Check requested.",
            )
          }
        >
          Request the check
        </ActionButton>
      </div>
    </Card>
  );
}

function Verify({ p, d, reload }: { p: Pending; d: Board; reload: () => void }) {
  const act = useDo(reload);
  const [verdict, setVerdict] = useState("verified");
  const [checked, setChecked] = useState("");
  const [note, setNote] = useState("");
  const method = d.methods.find((m) => m.id === p.method)?.label ?? p.method;
  if (!p.mine)
    return (
      <p className="mt-1 text-sm">
        <Status
          s={p.late ? "late" : "pending"}
          text={p.late ? "Check is late" : "Check requested"}
        />{" "}
        {p.verifier} will check this by: {method}.
      </p>
    );
  const why = firstProblem([
    [checked.trim().length < 30, "Say what you looked at (30+ characters)."],
    [
      verdict !== "verified" && note.trim().length < 20,
      "Explain what is still wrong (20+ characters).",
    ],
  ]);
  return (
    <Card title={`Your check — ${method}`} tone="warn">
      {act.view}
      <div className="space-y-3">
        <SelectField label="Result" value={verdict} onChange={setVerdict} options={d.verdicts} />
        <Field
          label="What you looked at"
          area
          rows={2}
          max={1500}
          value={checked}
          onChange={setChecked}
        />
        <Field
          label="Note"
          area
          rows={2}
          max={1500}
          hint="Required unless the fix is verified."
          value={note}
          onChange={setNote}
        />
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/audit-closure/verifications/${p.id}/complete`,
              "POST",
              { verdict, checked: checked.trim(), note: note.trim() },
              verdict === "verified" ? "Finding closed." : "The finding was sent back to the team.",
            )
          }
        >
          Record my check
        </ActionButton>
      </div>
    </Card>
  );
}
