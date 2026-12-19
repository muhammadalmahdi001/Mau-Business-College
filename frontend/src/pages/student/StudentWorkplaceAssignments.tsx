// A31 CBA005 — the student's view: tasks, submit evidence, see the assessor's sign-off.
import { useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";
import { EmptyState } from "../../components/portal/StateViews";

type A = {
  id: string;
  title: string;
  brief: string;
  workplaceContext: string | null;
  dueAt: string | null;
  state: string;
  attemptsLeft: number;
  feedback: string | null;
};

export default function StudentWorkplaceAssignments() {
  const userName = useCurrentUserName();
  const [rows, setRows] = useState<A[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, { narrative: string; evidenceUrl: string }>>(
    {},
  );
  const load = useCallback(async () => {
    try {
      setRows(await apiFetch<A[]>("/workplace-assignments/mine"));
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load.");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  async function send(id: string) {
    const d = draft[id] ?? { narrative: "", evidenceUrl: "" };
    try {
      await apiFetch(`/workplace-assignments/${id}/submit`, {
        method: "POST",
        body: JSON.stringify({ narrative: d.narrative, evidenceUrl: d.evidenceUrl || null }),
      });
      setDraft({ ...draft, [id]: { narrative: "", evidenceUrl: "" } });
      await load();
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Could not submit.");
    }
  }
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="text-xl font-semibold">Workplace assignments</h1>
      {err && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {err}
        </p>
      )}
      <PortalSection title="Your tasks">
        {rows.length === 0 ? (
          <EmptyState
            title="No workplace assignments yet"
            hint="Placements and workplace tasks set by your trainer or supervisor will appear here."
          />
        ) : (
          rows.map((a) => (
            <div key={a.id} className="border-b border-line py-3 text-sm">
              <p className="font-medium">
                {a.title}{" "}
                <Badge tone={a.state === "competent" ? "ok" : "warn"}>
                  {a.state.replace(/_/g, " ")}
                </Badge>
              </p>
              <p>{a.brief}</p>
              {a.workplaceContext && <p className="text-xs text-ink/60">{a.workplaceContext}</p>}
              {a.dueAt && <p className="text-xs">Due {new Date(a.dueAt).toLocaleString()}</p>}
              {a.feedback && <p className="mt-1 text-xs">Assessor: {a.feedback}</p>}
              {["to_do", "overdue", "not_yet_competent"].includes(a.state) &&
                a.attemptsLeft > 0 && (
                  <div className="mt-2 grid gap-1">
                    <label className="sr-only" htmlFor={`n-${a.id}`}>
                      What you did
                    </label>
                    <textarea
                      id={`n-${a.id}`}
                      className="input"
                      rows={3}
                      placeholder="Describe what you did"
                      value={draft[a.id]?.narrative ?? ""}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          [a.id]: {
                            narrative: e.target.value,
                            evidenceUrl: draft[a.id]?.evidenceUrl ?? "",
                          },
                        })
                      }
                    />
                    <input
                      className="input"
                      aria-label="Evidence link (https)"
                      placeholder="Evidence link (https://…)"
                      value={draft[a.id]?.evidenceUrl ?? ""}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          [a.id]: {
                            narrative: draft[a.id]?.narrative ?? "",
                            evidenceUrl: e.target.value,
                          },
                        })
                      }
                    />
                    <button className="btn-primary" onClick={() => void send(a.id)}>
                      Submit ({a.attemptsLeft} attempt{a.attemptsLeft === 1 ? "" : "s"} left)
                    </button>
                  </div>
                )}
            </div>
          ))
        )}
      </PortalSection>
    </PortalShell>
  );
}
