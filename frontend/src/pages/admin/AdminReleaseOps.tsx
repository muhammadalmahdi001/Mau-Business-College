// A41 REL014/015/016/019/020 — release operations for ICT administrators: staged feature rollouts, maintenance windows, dependency update plans and production incident rollbacks, plus a check that the deployment audit chain is intact.
import { confirmAction } from "../../lib/confirmAction"; // A55 UX003
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../../lib/api";
type Rollout = {
  id: string;
  flagKey: string;
  status: string;
  percentNow: number;
  nextInMinutes: number | null;
  haltedReason: string | null;
};
type Win = {
  windowId: string;
  kind: string;
  status: string;
  startsAt: string;
  endsAt: string;
  reason: string;
  owner: string;
};
type Dep = {
  id: string;
  packageName: string;
  area: string;
  currentVersion: string;
  targetVersion: string;
  bump: string;
  risk: string;
  status: string;
  advisory: string | null;
};
type Inc = {
  id: string;
  incidentRef: string;
  fromVersion: string;
  toVersion: string;
  severity: string;
  status: string;
  verification: Record<string, boolean>;
};
const STEPS = [
  "version_endpoint_matches_target",
  "smoke_tests_passed",
  "error_rate_back_to_normal",
  "users_informed",
];
const post = (p: string, body?: unknown) =>
  apiFetch(`/registry-rel41${p}`, {
    method: "POST",
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
export default function AdminReleaseOps() {
  const [tab, setTab] = useState<"rollouts" | "maintenance" | "dependencies" | "incidents">(
      "rollouts",
    ),
    [ro, setRo] = useState<Rollout[]>([]),
    [win, setWin] = useState<Win[]>([]),
    [dep, setDep] = useState<Dep[]>([]),
    [inc, setInc] = useState<Inc[]>([]),
    [msg, setMsg] = useState(""),
    [audit, setAudit] = useState<string>("");
  const load = useCallback(() => {
    apiFetch<Rollout[]>("/registry-rel41/rollouts")
      .then(setRo)
      .catch(() => undefined);
    apiFetch<Win[]>("/registry-rel41/maintenance")
      .then(setWin)
      .catch(() => undefined);
    apiFetch<Dep[]>("/registry-rel41/dependencies")
      .then(setDep)
      .catch(() => undefined);
    apiFetch<Inc[]>("/registry-rel41/incident-rollbacks")
      .then(setInc)
      .catch(() => undefined);
  }, []);
  useEffect(load, [load]);
  const run = (fn: () => Promise<unknown>, ok: string) =>
    fn()
      .then(() => {
        setMsg(ok);
        load();
      })
      .catch((e: Error) => setMsg(e.message));
  const [nf, setNf] = useState({ flagKey: "" }),
    [nw, setNw] = useState({ startsAt: "", endsAt: "", kind: "planned", reason: "", owner: "" }),
    [ni, setNi] = useState({ incidentRef: "", reason: "", severity: "high" });
  return (
    <main className="mx-auto max-w-5xl p-4 space-y-4">
      <h1 className="text-xl font-semibold">Release operations</h1>
      <div className="flex items-center gap-3">
        <button
          className="underline text-sm"
          onClick={() =>
            apiFetch<{ ok: boolean; checked: number; brokenAt: number | null }>(
              "/registry-rel41/audit/verify",
            )
              .then((r) =>
                setAudit(
                  r.ok
                    ? `Audit chain intact (${r.checked} entries).`
                    : `Audit chain broken at entry ${r.brokenAt}.`,
                ),
              )
              .catch((e: Error) => setAudit(e.message))
          }
        >
          Verify deployment audit chain
        </button>
        <span role="status" className="text-sm">
          {audit}
        </span>
      </div>
      <div role="tablist" className="flex gap-2">
        {(["rollouts", "maintenance", "dependencies", "incidents"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`rounded-sm border px-3 py-1 ${tab === t ? "bg-slate-900 text-white" : ""}`}
          >
            {t}
          </button>
        ))}
      </div>
      {msg && (
        <p role="status" className="text-sm">
          {msg}
        </p>
      )}
      {tab === "rollouts" && (
        <section>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => post("/rollouts", { flagKey: nf.flagKey }), "Rollout started at 5%.");
            }}
          >
            <input
              aria-label="Feature flag key"
              required
              value={nf.flagKey}
              onChange={(e) => setNf({ flagKey: e.target.value })}
              placeholder="feature-flag-key"
              className="rounded-sm border border-line px-2"
            />
            <button className="rounded-sm bg-slate-900 px-3 py-1 text-white">
              Start staged rollout
            </button>
          </form>
          <ul className="mt-3 space-y-2">
            {ro.map((r) => (
              <li key={r.id} className="rounded border border-line p-2 text-sm">
                <strong>{r.flagKey}</strong> — {r.status}, {r.percentNow}%{" "}
                {r.nextInMinutes != null ? `(next stage in ${r.nextInMinutes} min)` : ""}{" "}
                {r.haltedReason && `· ${r.haltedReason}`}
                {r.status === "running" && (
                  <>
                    <button
                      className="ml-2 underline"
                      onClick={() => run(() => post(`/rollouts/${r.id}/advance`), "Advanced.")}
                    >
                      Advance
                    </button>
                    <button
                      className="ml-2 underline"
                      onClick={() => {
                        const reason = window.prompt("Why are you halting this rollout?");
                        if (reason)
                          void run(
                            () => post(`/rollouts/${r.id}/halt`, { reason }),
                            "Halted and switched off.",
                          );
                      }}
                    >
                      Halt
                    </button>
                  </>
                )}
                {r.status === "halted" && (
                  <button
                    className="ml-2 underline"
                    onClick={() =>
                      run(() => post(`/rollouts/${r.id}/resume`), "Restarted at the first stage.")
                    }
                  >
                    Resume
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {tab === "maintenance" && (
        <section>
          <form
            className="grid gap-2 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              void run(
                () =>
                  post("/maintenance", {
                    ...nw,
                    startsAt: new Date(nw.startsAt).toISOString(),
                    endsAt: new Date(nw.endsAt).toISOString(),
                  }),
                "Maintenance window planned. Everyone will be notified.",
              );
            }}
          >
            <label className="text-sm">
              Starts
              <input
                required
                type="datetime-local"
                value={nw.startsAt}
                onChange={(e) => setNw({ ...nw, startsAt: e.target.value })}
                className="block w-full rounded-sm border border-line"
              />
            </label>
            <label className="text-sm">
              Ends
              <input
                required
                type="datetime-local"
                value={nw.endsAt}
                onChange={(e) => setNw({ ...nw, endsAt: e.target.value })}
                className="block w-full rounded-sm border border-line"
              />
            </label>
            <label className="text-sm">
              Kind
              <select
                value={nw.kind}
                onChange={(e) => setNw({ ...nw, kind: e.target.value })}
                className="block w-full rounded-sm border border-line"
              >
                <option value="planned">Planned (48 hours notice)</option>
                <option value="emergency">Emergency</option>
              </select>
            </label>
            <label className="text-sm">
              Person in charge
              <input
                required
                value={nw.owner}
                onChange={(e) => setNw({ ...nw, owner: e.target.value })}
                className="block w-full rounded-sm border border-line"
              />
            </label>
            <label className="text-sm sm:col-span-2">
              What is being done
              <input
                required
                value={nw.reason}
                onChange={(e) => setNw({ ...nw, reason: e.target.value })}
                className="block w-full rounded-sm border border-line"
              />
            </label>
            <button className="rounded-sm bg-slate-900 px-3 py-1 text-white sm:col-span-2">
              Plan window
            </button>
          </form>
          <ul className="mt-3 space-y-2">
            {win.map((w) => (
              <li key={w.windowId} className="rounded border border-line p-2 text-sm">
                {new Date(w.startsAt).toLocaleString()} → {new Date(w.endsAt).toLocaleString()} ·{" "}
                {w.kind} · <strong>{w.status}</strong> · {w.reason}
                {w.status === "scheduled" && (
                  <button
                    className="ml-2 underline"
                    onClick={() =>
                      run(
                        () => post(`/maintenance/${w.windowId}/cancel`),
                        "Cancelled. Everyone has been told.",
                      )
                    }
                  >
                    Cancel
                  </button>
                )}
                {w.status === "active" && (
                  <button
                    className="ml-2 underline"
                    onClick={() => {
                      const closingNote = window.prompt("What was done?");
                      if (closingNote)
                        void run(
                          () => post(`/maintenance/${w.windowId}/close`, { closingNote }),
                          "Window closed.",
                        );
                    }}
                  >
                    Close
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {tab === "dependencies" && (
        <section>
          <p className="text-sm text-slate-600">
            Paste the output of <code>npm outdated --json</code> through the API (POST
            /registry-rel41/dependencies/ingest); plans appear here, highest risk first.
          </p>
          <table className="mt-2 min-w-full text-sm">
            <caption className="sr-only">Dependency update plans</caption>
            <thead>
              <tr>
                <th className="text-left">Package</th>
                <th>From</th>
                <th>To</th>
                <th>Risk</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {dep.map((d) => (
                <tr key={d.id}>
                  <td>
                    {d.area}/{d.packageName}
                    {d.advisory ? " ⚠" : ""}
                  </td>
                  <td>{d.currentVersion}</td>
                  <td>
                    {d.targetVersion} ({d.bump})
                  </td>
                  <td>{d.risk}</td>
                  <td>{d.status}</td>
                  <td>
                    {(
                      {
                        proposed: ["testing"],
                        testing: ["approved", "rejected"],
                        approved: ["applied"],
                      } as Record<string, string[]>
                    )[d.status]?.map((to) => (
                      <button
                        key={to}
                        className="mr-1 underline"
                        onClick={async () => {
                          const note =
                            to === "rejected" || d.risk === "high"
                              ? (window.prompt("Note") ?? undefined)
                              : undefined;
                          const testPassed =
                            to === "approved"
                              ? await confirmAction("Did the test run pass?", {
                                  confirmLabel: "Yes, it passed",
                                })
                              : undefined;
                          void run(
                            () => post(`/dependencies/${d.id}/move`, { to, note, testPassed }),
                            `Moved to ${to}.`,
                          );
                        }}
                      >
                        {to}
                      </button>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {tab === "incidents" && (
        <section>
          <form
            className="grid gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void run(
                () => post("/incident-rollbacks", ni),
                "Rollback requested. A second person must approve it.",
              );
            }}
          >
            <div className="grid gap-2 sm:grid-cols-3">
              <input
                aria-label="Incident reference"
                required
                value={ni.incidentRef}
                onChange={(e) => setNi({ ...ni, incidentRef: e.target.value })}
                placeholder="INC-2026-014"
                className="rounded-sm border border-line px-2"
              />
              <select
                aria-label="Severity"
                value={ni.severity}
                onChange={(e) => setNi({ ...ni, severity: e.target.value })}
                className="rounded-sm border border-line"
              >
                <option value="critical">critical</option>
                <option value="high">high</option>
                <option value="medium">medium</option>
              </select>
              <button className="rounded-sm bg-red-800 px-3 py-1 text-white">
                Request rollback
              </button>
            </div>
            <textarea
              aria-label="What is wrong"
              required
              minLength={15}
              value={ni.reason}
              onChange={(e) => setNi({ ...ni, reason: e.target.value })}
              className="rounded-sm border border-line p-2"
              placeholder="What is wrong in production?"
            />
          </form>
          <ul className="mt-3 space-y-2">
            {inc.map((r) => (
              <li key={r.id} className="rounded border border-line p-2 text-sm">
                <strong>{r.incidentRef}</strong> {r.fromVersion} → {r.toVersion} · {r.severity} ·{" "}
                {r.status}
                {r.status === "requested" && (
                  <button
                    className="ml-2 underline"
                    onClick={() =>
                      run(() => post(`/incident-rollbacks/${r.id}/approve`), "Approved.")
                    }
                  >
                    Approve
                  </button>
                )}
                {r.status === "approved" && (
                  <button
                    className="ml-2 underline"
                    onClick={() => run(() => post(`/incident-rollbacks/${r.id}/start`), "Started.")}
                  >
                    Start
                  </button>
                )}
                {r.status === "executing" && (
                  <span className="ml-2">
                    {STEPS.map((s) => (
                      <label key={s} className="mr-2">
                        <input
                          type="checkbox"
                          checked={!!r.verification[s]}
                          onChange={(e) =>
                            run(
                              () =>
                                post(`/incident-rollbacks/${r.id}/verify`, {
                                  step: s,
                                  ok: e.target.checked,
                                }),
                              "Saved.",
                            )
                          }
                        />{" "}
                        {s.replace(/_/g, " ")}
                      </label>
                    ))}
                    <button
                      className="underline"
                      onClick={() =>
                        run(
                          () => post(`/incident-rollbacks/${r.id}/complete`),
                          "Rollback completed.",
                        )
                      }
                    >
                      Complete
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
