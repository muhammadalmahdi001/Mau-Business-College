// A40 DASH004–009 / DASH011 / DASH028 — one page for the six staff dashboards and the guardian summary: /dashboard/role/:slug and /guardian/summary. Each block shows its count and the oldest waiting items; the layout is each person's own (saved through /registry-dash40/layout).
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import PortalShell from "../../components/portal/PortalShell";
import { formatDateTime } from "../../lib/formatDateTime";
type Block = {
  label: string;
  count: number;
  queue: { id: string; title: string; at: string; ageDays: number }[];
};
type Dash = { role: string; generatedAt: string; blocks: Block[] };
type Guardian = { generatedAt: string; learners: Record<string, unknown>[] };
type Layout = { source: string; layout: { widget: string; hidden?: boolean }[] };
export const DASH_TITLES: Record<string, string> = {
  "academic-coordinator": "Academic coordinator",
  "course-manager": "Course manager",
  "examination-officer": "Examination officer",
  assessor: "Assessor",
  "external-examiner": "External examiner",
  "learning-support": "Learning support",
};
export default function RoleDashboardPage({ guardian = false }: { guardian?: boolean }) {
  const { slug = "" } = useParams(),
    name = useCurrentUserName(),
    [dash, setDash] = useState<Dash | null>(null),
    [g, setG] = useState<Guardian | null>(null),
    [err, setErr] = useState<string | null>(null),
    [hidden, setHidden] = useState<Set<string>>(new Set());
  useEffect(() => {
    setErr(null);
    if (guardian)
      apiFetch<Guardian>("/registry-dash40/guardian-summary")
        .then(setG)
        .catch((e) => setErr(e.message));
    else
      apiFetch<Dash>(`/registry-dash40/${slug}`)
        .then(setDash)
        .catch((e) => setErr(e.message));
  }, [slug, guardian]);
  useEffect(() => {
    apiFetch<Layout>("/registry-dash40/layout")
      .then((l) => setHidden(new Set(l.layout.filter((p) => p.hidden).map((p) => p.widget))))
      .catch(() => undefined);
  }, []);
  const toggle = (label: string) => {
    const n = new Set(hidden);
    if (n.has(label)) n.delete(label);
    else n.add(label);
    setHidden(n);
    try {
      localStorage.setItem(`kv-dash-hidden:${slug}`, JSON.stringify([...n]));
    } catch {
      /* ignore */
    }
  };
  useEffect(() => {
    try {
      const s = localStorage.getItem(`kv-dash-hidden:${slug}`);
      if (s) setHidden(new Set(JSON.parse(s) as string[]));
    } catch {
      /* ignore */
    }
  }, [slug]);
  return (
    <PortalShell
      role={guardian ? "Guardian" : "Staff"}
      links={[{ to: "/", label: "Home" }]}
      userName={name}
    >
      <h1 className="font-display text-2xl">
        {guardian ? "Learning summary" : `${DASH_TITLES[slug] ?? "Role"} dashboard`}
      </h1>
      {err && (
        <p role="alert" className="mt-4 text-sm text-red-700">
          {err}
        </p>
      )}
      {dash && (
        <>
          <p className="mt-1 text-xs text-ink/50">As of {formatDateTime(dash.generatedAt)}</p>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {dash.blocks
              .filter((b) => !hidden.has(b.label))
              .map((b) => (
                <section
                  key={b.label}
                  aria-label={b.label}
                  className="rounded-sm border border-line p-4"
                >
                  <div className="flex items-baseline justify-between">
                    <h2 className="font-medium">{b.label}</h2>
                    <span className="font-display text-2xl">{b.count}</span>
                  </div>
                  {b.queue.length > 0 && (
                    <ul className="mt-2 divide-y divide-line text-sm">
                      {b.queue.map((q) => (
                        <li key={q.id} className="flex justify-between gap-2 py-1">
                          <span>{q.title}</span>
                          <span className="text-xs text-ink/50">{q.ageDays} d</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <button
                    type="button"
                    onClick={() => toggle(b.label)}
                    className="mt-2 text-xs underline decoration-dotted"
                  >
                    Hide this block
                  </button>
                </section>
              ))}
          </div>
          {hidden.size > 0 && (
            <p className="mt-3 text-xs">
              Hidden:{" "}
              {[...hidden].map((h) => (
                <button key={h} type="button" onClick={() => toggle(h)} className="mr-2 underline">
                  {h} (show)
                </button>
              ))}
            </p>
          )}
        </>
      )}
      {g &&
        g.learners.map((l, i) => (
          <section key={i} className="mt-4 rounded-sm border border-line p-4 text-sm">
            <h2 className="font-medium">
              {String(l.learner)}{" "}
              <span className="text-xs text-ink/50">
                · {String(l.programme)} · {String(l.relationship)}
              </span>
            </h2>
            <dl className="mt-2 grid gap-1 sm:grid-cols-2">
              {(["attendance", "grades", "fees"] as const).map((k) =>
                l[k] ? (
                  <div key={k}>
                    <dt className="text-xs uppercase text-ink/50">{k}</dt>
                    <dd>
                      {Object.entries(l[k] as object)
                        .map(([a, b]) => `${a}: ${b ?? "n/a"}`)
                        .join(" · ")}
                    </dd>
                  </div>
                ) : null,
              )}
            </dl>
            {Array.isArray(l.nextDeadlines) && l.nextDeadlines.length > 0 && (
              <p className="mt-2 text-xs">
                Next deadlines:{" "}
                {(l.nextDeadlines as { title: string; at: string }[])
                  .map((d) => `${d.title} (${formatDateTime(d.at, false)})`)
                  .join(", ")}
              </p>
            )}
          </section>
        ))}
      {g && g.learners.length === 0 && (
        <p className="mt-4 text-sm">Nothing has been shared with you.</p>
      )}
      <p className="mt-6 text-xs">
        <Link to="/" className="underline">
          Back
        </Link>
      </p>
    </PortalShell>
  );
}
