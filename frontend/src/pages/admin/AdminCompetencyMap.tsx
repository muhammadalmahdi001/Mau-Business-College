// A31 CMP006/007/008/010/017/019/030 — competency elements, criteria, assessment mapping, assessors, history, export.
import { useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { confirmAction } from "../../lib/confirmAction";
import { getToken } from "../../lib/token-store";

type Comp = { id: string; name: string; programmeId: string; programme: string };
type Crit = {
  id: string;
  kind: string;
  text: string;
  assessments: { id: string; title: string }[];
};
type Map = {
  competency: { id: string; name: string };
  elements: { id: string; position: number; text: string; criteria: Crit[] }[];
  gaps: {
    total: number;
    mapped: number;
    percent: number;
    knowledgeUnmapped: number;
    unmapped: { id: string; kind: string; text: string }[];
  };
  assessors: { id: string; userId: string; email: string }[];
};
type Ev = {
  id: string;
  from: string | null;
  to: string;
  by: string;
  reason: string | null;
  at: string;
};
const links = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/competency-map", label: "Competency map" },
];

export default function AdminCompetencyMap() {
  const userName = useCurrentUserName();
  const [comps, setComps] = useState<Comp[]>([]);
  const [sel, setSel] = useState("");
  const [map, setMap] = useState<Map | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [el, setEl] = useState("");
  const [cr, setCr] = useState<Record<string, { text: string; kind: string }>>({});
  const [link, setLink] = useState<Record<string, string>>({});
  const [assessor, setAssessor] = useState("");
  const [hist, setHist] = useState({ studentId: "", rows: [] as Ev[] });
  useEffect(() => {
    apiFetch<Comp[]>("/competency-map/competencies")
      .then(setComps)
      .catch((e) => setErr(e instanceof Error ? e.message : "Could not load."));
  }, []);
  const load = useCallback(
    async (id = sel) => {
      if (!id) return;
      try {
        setMap(await apiFetch<Map>(`/competency-map/competencies/${id}`));
        setErr(null);
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Could not load.");
      }
    },
    [sel],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "That did not work.");
    }
  };
  const post = (url: string, body: unknown) =>
    apiFetch(url, { method: "POST", body: JSON.stringify(body) });
  async function download() {
    const c = comps.find((x) => x.id === sel);
    if (!c) return;
    const token = getToken();
    const r = await fetch(`/api/competency-map/programmes/${c.programmeId}/export.csv`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!r.ok) {
      setErr("Could not export.");
      return;
    }
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = "curriculum-map.csv";
    a.click();
    URL.revokeObjectURL(url);
  }
  async function history() {
    try {
      setHist({
        ...hist,
        rows: await apiFetch<Ev[]>(
          `/competency-map/history?studentId=${encodeURIComponent(hist.studentId.trim())}&competencyId=${sel}`,
        ),
      });
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load history.");
    }
  }
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="text-xl font-semibold">Competency map</h1>
      {err && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {err}
        </p>
      )}
      <div className="mt-2 flex gap-2 text-sm">
        <label className="sr-only" htmlFor="cm-sel">
          Competency
        </label>
        <select
          id="cm-sel"
          className="input"
          value={sel}
          onChange={(e) => {
            setSel(e.target.value);
            setMap(null);
          }}
        >
          <option value="">Choose a competency…</option>
          {comps.map((c) => (
            <option key={c.id} value={c.id}>
              {c.programme} — {c.name}
            </option>
          ))}
        </select>
        {sel && (
          <button className="btn-secondary" onClick={() => void download()}>
            Export programme map (CSV)
          </button>
        )}
      </div>
      {map && (
        <>
          <PortalSection
            title={`Assessment coverage: ${map.gaps.percent}% (${map.gaps.mapped}/${map.gaps.total})`}
          >
            {map.gaps.unmapped.length === 0 ? (
              <p className="text-sm text-ink/50">Every criterion is checked by an assessment.</p>
            ) : (
              <ul className="text-sm">
                {map.gaps.unmapped.map((u) => (
                  <li key={u.id}>
                    <Badge tone="warn">{u.kind}</Badge> {u.text}
                  </li>
                ))}
              </ul>
            )}
          </PortalSection>
          <PortalSection title="Elements and criteria">
            <ol className="text-sm">
              {map.elements.map((e) => (
                <li key={e.id} className="border-b border-line py-2">
                  <strong>
                    {e.position}. {e.text}
                  </strong>
                  <button
                    className="ml-2 underline"
                    disabled={e.position === 1}
                    onClick={() =>
                      void act(() =>
                        post(`/competency-map/elements/${e.id}/move`, { position: e.position - 1 }),
                      )
                    }
                  >
                    Up
                  </button>
                  <button
                    className="ml-2 underline"
                    onClick={() =>
                      void act(() =>
                        post(`/competency-map/elements/${e.id}/move`, { position: e.position + 1 }),
                      )
                    }
                  >
                    Down
                  </button>
                  <button
                    className="ml-2 underline"
                    onClick={async () => {
                      if (await confirmAction("Delete this element and its criteria?"))
                        await act(() =>
                          apiFetch(`/competency-map/elements/${e.id}`, { method: "DELETE" }),
                        );
                    }}
                  >
                    Delete
                  </button>
                  <ul className="ml-4">
                    {e.criteria.map((c) => (
                      <li key={c.id}>
                        <Badge tone={c.kind === "knowledge" ? "neutral" : "ok"}>{c.kind}</Badge>{" "}
                        {c.text}
                        {c.assessments.map((a) => (
                          <span key={a.id} className="ml-1 rounded bg-line px-1 text-xs">
                            {a.title || a.id}
                            <button
                              aria-label={`Unlink ${a.title}`}
                              className="ml-1"
                              onClick={() =>
                                void act(() =>
                                  apiFetch(`/competency-map/criteria/${c.id}/assessments/${a.id}`, {
                                    method: "DELETE",
                                  }),
                                )
                              }
                            >
                              ×
                            </button>
                          </span>
                        ))}
                        <input
                          className="input ml-2 w-40"
                          aria-label="Assessment ID to link"
                          placeholder="Assessment ID"
                          value={link[c.id] ?? ""}
                          onChange={(x) => setLink({ ...link, [c.id]: x.target.value })}
                        />
                        <button
                          className="ml-1 underline"
                          onClick={() =>
                            void act(() =>
                              post(`/competency-map/criteria/${c.id}/assessments`, {
                                assessmentId: (link[c.id] ?? "").trim(),
                              }).then(() => setLink({ ...link, [c.id]: "" })),
                            )
                          }
                        >
                          Link
                        </button>
                        <button
                          className="ml-2 underline"
                          onClick={() =>
                            void act(() =>
                              apiFetch(`/competency-map/criteria/${c.id}`, { method: "DELETE" }),
                            )
                          }
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                  <form
                    className="ml-4 mt-1 flex gap-1"
                    onSubmit={(x) => {
                      x.preventDefault();
                      const v = cr[e.id] ?? { text: "", kind: "performance" };
                      void act(() =>
                        post(`/competency-map/elements/${e.id}/criteria`, v).then(() =>
                          setCr({ ...cr, [e.id]: { text: "", kind: v.kind } }),
                        ),
                      );
                    }}
                  >
                    <select
                      className="input"
                      aria-label="Criterion type"
                      value={cr[e.id]?.kind ?? "performance"}
                      onChange={(x) =>
                        setCr({
                          ...cr,
                          [e.id]: { text: cr[e.id]?.text ?? "", kind: x.target.value },
                        })
                      }
                    >
                      <option value="performance">Performance</option>
                      <option value="knowledge">Knowledge evidence</option>
                    </select>
                    <input
                      className="input flex-1"
                      aria-label="New criterion"
                      placeholder="New criterion"
                      value={cr[e.id]?.text ?? ""}
                      onChange={(x) =>
                        setCr({
                          ...cr,
                          [e.id]: { kind: cr[e.id]?.kind ?? "performance", text: x.target.value },
                        })
                      }
                    />
                    <button className="btn-secondary">Add</button>
                  </form>
                </li>
              ))}
            </ol>
            <form
              className="mt-2 flex gap-1 text-sm"
              onSubmit={(x) => {
                x.preventDefault();
                void act(() =>
                  post(`/competency-map/competencies/${sel}/elements`, { text: el }).then(() =>
                    setEl(""),
                  ),
                );
              }}
            >
              <input
                className="input flex-1"
                aria-label="New element"
                placeholder="New element, e.g. Prepare the work area"
                value={el}
                onChange={(x) => setEl(x.target.value)}
              />
              <button className="btn-primary">Add element</button>
            </form>
          </PortalSection>
          <PortalSection title="Assigned assessors (none = any trainer of the programme)">
            <ul className="text-sm">
              {map.assessors.map((a) => (
                <li key={a.id}>
                  {a.email}{" "}
                  <button
                    className="ml-2 underline"
                    onClick={() =>
                      void act(() =>
                        apiFetch(`/competency-map/assessors/${a.id}`, { method: "DELETE" }),
                      )
                    }
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-1 flex gap-1">
              <input
                className="input"
                aria-label="Assessor user ID"
                placeholder="User ID"
                value={assessor}
                onChange={(x) => setAssessor(x.target.value)}
              />
              <button
                className="btn-secondary"
                onClick={() =>
                  void act(() =>
                    post(`/competency-map/competencies/${sel}/assessors`, {
                      userId: assessor.trim(),
                    }).then(() => setAssessor("")),
                  )
                }
              >
                Assign
              </button>
            </div>
          </PortalSection>
          <PortalSection title="Status history for a student">
            <div className="flex gap-1 text-sm">
              <input
                className="input"
                aria-label="Student ID"
                placeholder="Student ID"
                value={hist.studentId}
                onChange={(x) => setHist({ ...hist, studentId: x.target.value })}
              />
              <button className="btn-secondary" onClick={() => void history()}>
                Show
              </button>
            </div>
            <ul className="mt-1 text-sm">
              {hist.rows.map((r) => (
                <li key={r.id}>
                  {new Date(r.at).toLocaleString()} · {r.from ?? "—"} → <strong>{r.to}</strong> ·{" "}
                  {r.by}
                  {r.reason ? ` · ${r.reason}` : ""}
                </li>
              ))}
            </ul>
          </PortalSection>
        </>
      )}
    </PortalShell>
  );
}
