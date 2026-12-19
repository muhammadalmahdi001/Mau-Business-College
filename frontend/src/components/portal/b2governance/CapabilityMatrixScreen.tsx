// B2 DIR-027 — what the Principal and the Deputy Principal can each do, and who changed it.
// Routes called: GET /registry-b2-governance/capabilities, GET /capabilities/history, POST /capabilities
import { useState } from "react";
import { Loaded, Notice, Tabs, useAction, useGet, when } from "../ui51";
import { Card, Field } from "../ui56";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";

const BASE = "/registry-b2-governance";
type Row = {
  key: string;
  label: string;
  description: string;
  PRINCIPAL: boolean;
  DEPUTY_PRINCIPAL: boolean;
  differs: boolean;
  defaultPrincipal: boolean;
  defaultDeputy: boolean;
};
type Hist = {
  id: string;
  role: string;
  capability: string;
  label: string;
  granted: boolean;
  reason: string;
  by: string;
  at: string;
}[];
const roleName = (r: string) => (r === "PRINCIPAL" ? "Principal" : "Deputy Principal");

export default function CapabilityMatrixScreen() {
  const [tab, setTab] = useState("matrix");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Who can do what: Principal and Deputy"
        intro="The decisions each office may take. Only the Principal can change this table, and every change needs a reason that stays on record."
      />
      <Tabs
        tabs={[
          { id: "matrix", label: "Current rules" },
          { id: "history", label: "Change history" },
        ]}
        value={tab}
        onChange={setTab}
        label="Capability matrix"
      />
      {tab === "matrix" ? <Matrix /> : <History />}
    </div>
  );
}

function Matrix() {
  const q = useGet<{ rows: Row[] }>(`${BASE}/capabilities`);
  const [reason, setReason] = useState<Record<string, string>>({});
  const act = useAction(q.reload);
  const flip = (r: Row, role: "PRINCIPAL" | "DEPUTY_PRINCIPAL") =>
    void act.run(
      `${BASE}/capabilities`,
      "POST",
      { role, capability: r.key, granted: !r[role], reason: reason[r.key] ?? "" },
      `${roleName(role)} ${!r[role] ? "can now" : "can no longer"} ${r.label.toLowerCase()}.`,
    );
  return (
    <Loaded q={q}>
      {({ rows }) => (
        <div className="space-y-3">
          <Notice msg={act.msg} err={act.err} />
          {rows.length === 0 ? (
            <Empty>No capabilities defined.</Empty>
          ) : (
            rows.map((r) => (
              <Card key={r.key} title={r.label}>
                <p className="text-sm text-ink/80">{r.description}</p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {(["PRINCIPAL", "DEPUTY_PRINCIPAL"] as const).map((role) => (
                    <div
                      key={role}
                      className="flex items-center justify-between border border-line bg-white p-2 text-sm"
                    >
                      <span>
                        {roleName(role)}{" "}
                        <ToneBadge
                          text={r[role] ? "allowed" : "not allowed"}
                          tone={r[role] ? "ok" : "neutral"}
                        />
                        {(role === "PRINCIPAL" ? r.defaultPrincipal : r.defaultDeputy) !==
                          r[role] && (
                          <span className="ml-1 text-xs text-amber-800">
                            changed from the default
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        disabled={act.busy || !(reason[r.key] ?? "").trim()}
                        className="min-h-[44px] border border-line px-3 disabled:opacity-50"
                        onClick={() => flip(r, role)}
                      >
                        {r[role] ? "Withdraw" : "Allow"}
                      </button>
                    </div>
                  ))}
                </div>
                <div className="mt-2">
                  <Field
                    label="Reason for any change to this line"
                    value={reason[r.key] ?? ""}
                    onChange={(v) => setReason({ ...reason, [r.key]: v })}
                    max={400}
                    hint="Required before the buttons work."
                  />
                </div>
              </Card>
            ))
          )}
        </div>
      )}
    </Loaded>
  );
}

function History() {
  const q = useGet<Hist>(`${BASE}/capabilities/history`);
  return (
    <Loaded q={q}>
      {(rows) =>
        rows.length === 0 ? (
          <Banner tone="ok" title="No changes yet">
            Everything is still at the defaults.
          </Banner>
        ) : (
          <ul className="space-y-2">
            {rows.map((h) => (
              <li key={h.id} className="border border-line bg-white p-3 text-sm">
                <p className="font-medium">
                  {h.label}: {roleName(h.role)} {h.granted ? "allowed" : "withdrawn"}
                </p>
                <p className="text-xs text-ink/70">
                  {h.by} · {when(h.at)}
                </p>
                <p>{h.reason}</p>
              </li>
            ))}
          </ul>
        )
      }
    </Loaded>
  );
}
