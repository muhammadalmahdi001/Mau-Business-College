// A31 CBA005 — assessors create simulated workplace assignments and sign off submissions.
import { useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { trainerLinks } from "./trainerLinks";

type Comp = { id: string; name: string; programme: string };
type Row = {
  id: string;
  title: string;
  brief: string;
  dueAt: string | null;
  competencyId: string;
  waiting: number;
};
type Sub = {
  id: string;
  studentName: string;
  studentNumber: string;
  attemptNo: number;
  narrative: string;
  evidenceUrl: string | null;
  status: string;
  late: boolean;
  feedback: string | null;
};

export default function WorkplaceAssignmentsStaff({
  adminLinks,
}: {
  adminLinks?: { to: string; label: string }[];
}) {
  const userName = useCurrentUserName();
  const [comps, setComps] = useState<Comp[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [subs, setSubs] = useState<Sub[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState({
    title: "",
    brief: "",
    workplaceContext: "",
    competencyId: "",
    dueAt: "",
  });
  const [fb, setFb] = useState<Record<string, string>>({});
  const load = useCallback(async () => {
    try {
      const [c, r] = await Promise.all([
        apiFetch<Comp[]>("/workplace-assignments/competencies"),
        apiFetch<Row[]>("/workplace-assignments"),
      ]);
      setComps(c);
      setRows(r);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load.");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  async function create(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/workplace-assignments", {
        method: "POST",
        body: JSON.stringify({
          ...f,
          workplaceContext: f.workplaceContext || null,
          dueAt: f.dueAt ? new Date(f.dueAt).toISOString() : null,
        }),
      });
      setF({ title: "", brief: "", workplaceContext: "", competencyId: "", dueAt: "" });
      await load();
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Could not create.");
    }
  }
  async function show(id: string) {
    setOpen(id);
    try {
      setSubs(await apiFetch<Sub[]>(`/workplace-assignments/${id}/submissions`));
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Could not load submissions.");
    }
  }
  async function sign(id: string, outcome: "competent" | "not_yet_competent") {
    try {
      await apiFetch(`/workplace-assignments/submissions/${id}/sign-off`, {
        method: "POST",
        body: JSON.stringify({ outcome, feedback: fb[id] ?? "" }),
      });
      if (open) await show(open);
      await load();
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Could not sign off.");
    }
  }
  return (
    <PortalShell
      role={adminLinks ? "Admin portal" : "Trainer portal"}
      links={adminLinks ?? trainerLinks}
      userName={userName}
    >
      <h1 className="text-xl font-semibold">Simulated workplace assignments</h1>
      {err && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {err}
        </p>
      )}
      <PortalSection title="New assignment">
        <form className="grid gap-2 sm:grid-cols-2" onSubmit={create}>
          <label className="text-sm">
            Title
            <input
              className="input"
              value={f.title}
              onChange={(e) => setF({ ...f, title: e.target.value })}
              required
            />
          </label>
          <label className="text-sm">
            Competency
            <select
              className="input"
              value={f.competencyId}
              onChange={(e) => setF({ ...f, competencyId: e.target.value })}
              required
            >
              <option value="">Choose…</option>
              {comps.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.programme} — {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm sm:col-span-2">
            Workplace task
            <textarea
              className="input"
              rows={3}
              value={f.brief}
              onChange={(e) => setF({ ...f, brief: e.target.value })}
              required
            />
          </label>
          <label className="text-sm">
            Workplace context
            <input
              className="input"
              value={f.workplaceContext}
              onChange={(e) => setF({ ...f, workplaceContext: e.target.value })}
            />
          </label>
          <label className="text-sm">
            Due
            <input
              type="datetime-local"
              className="input"
              value={f.dueAt}
              onChange={(e) => setF({ ...f, dueAt: e.target.value })}
            />
          </label>
          <button className="btn-primary sm:col-span-2">Create assignment</button>
        </form>
      </PortalSection>
      <PortalSection title="Assignments">
        <ul className="text-sm">
          {rows.map((r) => (
            <li key={r.id} className="border-b border-line py-2">
              <button className="font-medium underline" onClick={() => void show(r.id)}>
                {r.title}
              </button>{" "}
              {r.waiting > 0 && <Badge tone="warn">{r.waiting} waiting</Badge>}
              {open === r.id && (
                <ul className="mt-2 grid gap-2">
                  {subs.map((s) => (
                    <li key={s.id} className="border border-line p-2">
                      <p className="text-xs text-ink/60">
                        {s.studentName} ({s.studentNumber}) · attempt {s.attemptNo}
                        {s.late ? " · late" : ""} · {s.status.replace(/_/g, " ")}
                      </p>
                      <p>{s.narrative}</p>
                      {s.evidenceUrl && (
                        <a
                          className="underline"
                          href={s.evidenceUrl}
                          target="_blank"
                          rel="noreferrer noopener"
                        >
                          Evidence
                        </a>
                      )}
                      {s.status === "submitted" ? (
                        <div className="mt-1 grid gap-1">
                          <label className="sr-only" htmlFor={`fb-${s.id}`}>
                            Comment
                          </label>
                          <input
                            id={`fb-${s.id}`}
                            className="input"
                            placeholder="Comment for the student"
                            value={fb[s.id] ?? ""}
                            onChange={(e) => setFb({ ...fb, [s.id]: e.target.value })}
                          />
                          <div className="flex gap-2">
                            <button
                              className="btn-primary"
                              onClick={() => void sign(s.id, "competent")}
                            >
                              Competent
                            </button>
                            <button
                              className="btn-secondary"
                              onClick={() => void sign(s.id, "not_yet_competent")}
                            >
                              Not yet competent
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs">{s.feedback}</p>
                      )}
                    </li>
                  ))}
                  {subs.length === 0 && <li className="text-ink/50">No submissions yet.</li>}
                </ul>
              )}
            </li>
          ))}
          {rows.length === 0 && <li className="text-ink/50">No assignments yet.</li>}
        </ul>
      </PortalSection>
    </PortalShell>
  );
}
