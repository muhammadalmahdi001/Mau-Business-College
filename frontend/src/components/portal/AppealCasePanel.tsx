// A40 APL009/010/011/013/015 — staff controls on one appeal: see the case and who is handling it, rank reviewers with conflicts shown, assign a named or an independent reviewer, mark the case confidential, and re-send the outcome message.
import { useState } from "react";
import { apiFetch } from "../../lib/api";
type Rank = {
  userId: string;
  role: string;
  openCases: number;
  clear: boolean;
  conflicts: string[];
};
type Suggest = { suggested: { userId: string } | null; ranking: Rank[] };
export default function AppealCasePanel({
  appealId,
  decided,
}: {
  appealId: string;
  decided: boolean;
}) {
  const [open, setOpen] = useState(false),
    [s, setS] = useState<Suggest | null>(null),
    [msg, setMsg] = useState<string | null>(null),
    [err, setErr] = useState<string | null>(null),
    [reason, setReason] = useState("");
  const base = "/registry-apl40";
  const run = async (label: string, path: string, body?: unknown) => {
    setErr(null);
    setMsg(null);
    try {
      await apiFetch(`${base}${path}`, {
        method: "POST",
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      setMsg(label);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed.");
    }
  };
  const load = async () => {
    setOpen(true);
    try {
      setS(await apiFetch<Suggest>(`${base}/cases/${appealId}/suggest`));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed.");
    }
  };
  return (
    <div className="mt-2 text-xs">
      {!open ? (
        <button type="button" onClick={load} className="underline decoration-dotted">
          Case tools
        </button>
      ) : (
        <div className="space-y-2 rounded-sm border border-line p-2">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                run("Independent reviewer assigned.", `/cases/${appealId}/assign-independent`)
              }
              className="rounded-sm border border-line px-2 py-1"
            >
              Assign independent reviewer
            </button>
            {decided && (
              <button
                type="button"
                onClick={() => run("Outcome message sent again.", `/outcome/${appealId}/notify`)}
                className="rounded-sm border border-line px-2 py-1"
              >
                Re-send outcome
              </button>
            )}
          </div>
          <table className="w-full">
            <caption className="sr-only">Reviewers ranked by workload</caption>
            <thead>
              <tr className="text-left">
                <th>Reviewer</th>
                <th>Open</th>
                <th>Conflicts</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {s?.ranking.map((r) => (
                <tr key={r.userId} className="border-t border-line">
                  <td>
                    {r.role} · {r.userId.slice(-6)}
                    {s.suggested?.userId === r.userId ? " ★" : ""}
                  </td>
                  <td>{r.openCases}</td>
                  <td>{r.clear ? "None" : r.conflicts.join("; ")}</td>
                  <td>
                    <button
                      type="button"
                      disabled={!r.clear}
                      onClick={() =>
                        run("Reviewer assigned.", `/cases/${appealId}/assign`, {
                          reviewerUserId: r.userId,
                        })
                      }
                      className="underline disabled:opacity-40"
                    >
                      Assign
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex gap-2">
            <input
              aria-label="Reason for confidentiality"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason (min. 10 characters)"
              className="flex-1 rounded-sm border border-line px-2 py-1"
            />
            <button
              type="button"
              disabled={reason.trim().length < 10}
              onClick={() => run("Marked confidential.", `/confidential/${appealId}`, { reason })}
              className="rounded-sm border border-line px-2 py-1 disabled:opacity-40"
            >
              Mark confidential
            </button>
            <button
              type="button"
              onClick={() => run("Confidentiality lifted.", `/confidential/${appealId}/lift`)}
              className="rounded-sm border border-line px-2 py-1"
            >
              Lift
            </button>
          </div>
        </div>
      )}
      {msg && (
        <p role="status" className="mt-1 text-green-800">
          {msg}
        </p>
      )}
      {err && (
        <p role="alert" className="mt-1 text-red-700">
          {err}
        </p>
      )}
    </div>
  );
}
