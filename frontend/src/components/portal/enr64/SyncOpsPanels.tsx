// A64 ENR — keeping enrolments and the other systems in step: failed syncs to retry or close, alerts, withdrawn learners still showing elsewhere, and a reconciliation report.
// Real routes (under /enrolment-ops): GET /sync/failures, POST /sync/failures/:id/retry, POST /sync/failures/:id/resolve, POST /sync/alerts/run,
// POST /sync/repair-withdrawals, GET /reconciliation.
import { useState } from "react";
import { confirmAction } from "../../../lib/confirmAction";
import { Loaded, useAction, useGet } from "../ui51";
import { Banner, Empty, asArr, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { State } from "../ui60";
import { AutoTable, Choose1 } from "../ui61";
import { ResultView, Section, Stat, Stats, useResult } from "../ui62";
import { E } from "./enrRoutes";
import { rowsOf } from "./enrShared";

export function SyncFailuresPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(E.getSyncFailures, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const alerts = useResult<Rec>();
  const repair = useResult<Rec>();
  const rows = rowsOf(q.data, "items", "failures");
  const byTarget = rows.reduce<Record<string, number>>(
    (m, r) => ({ ...m, [str(r.target, "other")]: (m[str(r.target, "other")] ?? 0) + 1 }),
    {},
  );
  return (
    <div className="space-y-4">
      <Banner>
        When an enrolment change could not be passed on, for example to the Virtual Business Lab, it
        is listed here. Try again once the other side is working, or close it if it no longer
        matters.
      </Banner>
      <Stats>
        <Stat label="Failed" value={rows.length} tone={rows.length ? "warn" : "ok"} />
        {Object.entries(byTarget)
          .slice(0, 3)
          .map(([k, v]) => (
            <Stat key={k} label={`To ${k}`} value={v} />
          ))}
      </Stats>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>Nothing has failed. Every enrolment change reached its destination.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((f) => (
                <li key={str(f.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {str(f.action).replace(/_/g, " ")} → {str(f.target)}
                    </span>
                    <span className="text-xs text-ink/60">{num(f.attempts)} tries</span>
                  </div>
                  {str(f.errorMessage) && (
                    <p className="mt-1 text-xs text-red-700">{str(f.errorMessage).slice(0, 220)}</p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Go
                      busy={act.busy}
                      onClick={() =>
                        void act.run(
                          E.postSyncFailuresRetry(str(f.id)),
                          "POST",
                          undefined,
                          "Tried again.",
                        )
                      }
                    >
                      Try again
                    </Go>
                    <Go
                      quiet
                      busy={act.busy}
                      onClick={async () => {
                        if (
                          await confirmAction(
                            "Close this failure without sending it? Only do this if it no longer matters.",
                          )
                        )
                          void act.run(
                            E.postSyncFailuresResolve(str(f.id)),
                            "POST",
                            undefined,
                            "Closed.",
                          );
                      }}
                    >
                      Close it
                    </Go>
                  </div>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      {act.err && <State tone="danger">{act.err}</State>}
      {act.msg && (
        <p role="status" className="text-sm text-green-800">
          {act.msg}
        </p>
      )}
      <Section
        title="Alerts"
        note="Sends a message to the registry team about failures that have waited too long. The system also does this by itself."
      >
        <Go quiet busy={alerts.busy} onClick={() => void alerts.run(E.postSyncAlertsRun, "POST")}>
          Send alerts now
        </Go>
        {alerts.err && <State tone="danger">{alerts.err}</State>}
        {alerts.data && <ResultView data={alerts.data} caption="Alerts sent" />}
      </Section>
      <Section
        title="Withdrawn learners"
        note="Looks for learners who withdrew here but still show as active in the Lab, and fixes them."
      >
        <Go
          quiet
          busy={repair.busy}
          onClick={() => void repair.run(E.postSyncRepairWithdrawals, "POST")}
        >
          Repair withdrawals
        </Go>
        {repair.err && <State tone="danger">{repair.err}</State>}
        {repair.data && <ResultView data={repair.data} caption="Repair result" />}
      </Section>
    </div>
  );
}

export function ReconciliationPanel() {
  const units = useGet<unknown>("/registry/enrolment-options");
  const [unitId, setUnitId] = useState("");
  const q = useGet<unknown>(`${E.getReconciliation}${unitId ? `?unitId=${unitId}` : ""}`, [unitId]);
  const r = rec(q.data);
  const issues = asArr<Rec>(r.issues);
  const totals = Object.entries(rec(r.totals));
  return (
    <div className="space-y-4">
      <Banner>
        Compares each enrolment here with what other parts of the college system hold, and lists any that
        disagree. Run it for one unit to keep it quick.
      </Banner>
      <Choose1
        label="Unit"
        value={unitId}
        onChange={setUnitId}
        options={rowsOf(units.data).map((u) => ({
          id: str(u.id),
          label: `${str(u.code)} · ${str(u.title)}`,
        }))}
        none="All units"
        wide
      />
      <Loaded q={q}>
        {() => (
          <div className="space-y-3">
            <Tally
              items={[
                { k: "Enrolments checked", v: num(r.checked) },
                { k: "Problems", v: issues.length, tone: issues.length ? "warn" : "ok" },
                ...totals.slice(0, 3).map(([k, v]) => ({ k: k.replace(/_/g, " "), v: String(v) })),
              ]}
            />
            {issues.length === 0 ? (
              <State tone="ok">Everything agrees.</State>
            ) : (
              <Panel title="Where they disagree">
                <AutoTable
                  caption="Differences"
                  rows={issues.map((i) => ({
                    Enrolment: str(i.enrollmentId).slice(0, 10),
                    Problem: str(i.issue),
                  }))}
                  max={4}
                />
              </Panel>
            )}
          </div>
        )}
      </Loaded>
    </div>
  );
}
