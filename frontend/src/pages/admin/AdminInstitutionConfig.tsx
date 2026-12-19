// A31 EXTN016 / EXTN018 — per-institution workflow stages and programme expansion from a template.
import { useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { confirmAction } from "../../lib/confirmAction";

type Wf = {
  id: string;
  name: string;
  category: string;
  stages: { order: number; name: string; approverRole: string }[];
  settings: { disabledStageOrders: number[] };
};
type Prog = { id: string; name: string; slug: string };
const links = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/institution-config", label: "Institution configuration" },
];

export default function AdminInstitutionConfig() {
  const userName = useCurrentUserName();
  const [wfs, setWfs] = useState<Wf[]>([]);
  const [progs, setProgs] = useState<Prog[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [c, setC] = useState({ templateId: "", name: "", slug: "", durationSemesters: "" });
  const load = useCallback(async () => {
    try {
      const [w, p] = await Promise.all([
        apiFetch<Wf[]>("/institution-config/workflows"),
        apiFetch<Prog[]>("/programmes"),
      ]);
      setWfs(w);
      setProgs(p);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load.");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  async function toggle(w: Wf, order: number) {
    const cur = w.settings.disabledStageOrders;
    const next = cur.includes(order) ? cur.filter((x) => x !== order) : [...cur, order];
    if (
      !cur.includes(order) &&
      !(await confirmAction(
        `Skip the "${w.stages.find((s) => s.order === order)?.name}" stage for new and waiting requests?`,
      ))
    )
      return;
    try {
      await apiFetch(`/institution-config/workflows/${w.id}/settings`, {
        method: "PUT",
        body: JSON.stringify({ disabledStageOrders: next }),
      });
      setMsg("Workflow saved.");
      setErr(null);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save.");
    }
  }
  async function clone(e: React.FormEvent) {
    e.preventDefault();
    try {
      const r = await apiFetch<{ units: number; competencies: number }>(
        `/institution-config/programmes/${c.templateId}/clone`,
        {
          method: "POST",
          body: JSON.stringify({
            name: c.name,
            slug: c.slug,
            durationSemesters: c.durationSemesters ? Number(c.durationSemesters) : null,
          }),
        },
      );
      setMsg(
        `Created ${c.name} with ${r.units} units and ${r.competencies} competencies. It starts as pending approval.`,
      );
      setErr(null);
      setC({ templateId: "", name: "", slug: "", durationSemesters: "" });
      await load();
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Could not create the programme.");
    }
  }
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="text-xl font-semibold">Institution configuration</h1>
      {err && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {err}
        </p>
      )}
      {msg && (
        <p role="status" className="mt-2 text-sm text-green-800">
          {msg}
        </p>
      )}
      <PortalSection title="Approval workflows — turn stages on or off">
        {wfs.map((w) => (
          <fieldset key={w.id} className="border-b border-line py-2 text-sm">
            <legend className="font-medium">{w.name}</legend>
            {w.stages.map((s) => (
              <label key={s.order} className="mr-4 inline-flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={!w.settings.disabledStageOrders.includes(s.order)}
                  onChange={() => void toggle(w, s.order)}
                />
                {s.order}. {s.name} <span className="text-xs text-ink/50">({s.approverRole})</span>
              </label>
            ))}
          </fieldset>
        ))}
        {wfs.length === 0 && <p className="text-sm text-ink/50">No workflows defined.</p>}
      </PortalSection>
      <PortalSection title="Add a programme from a template">
        <form className="grid gap-2 sm:grid-cols-2" onSubmit={clone}>
          <label className="text-sm">
            Template
            <select
              className="input"
              value={c.templateId}
              onChange={(e) => setC({ ...c, templateId: e.target.value })}
              required
            >
              <option value="">Choose…</option>
              {progs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            New programme name
            <input
              className="input"
              value={c.name}
              onChange={(e) => setC({ ...c, name: e.target.value })}
              required
            />
          </label>
          <label className="text-sm">
            Short name (slug)
            <input
              className="input"
              value={c.slug}
              onChange={(e) => setC({ ...c, slug: e.target.value })}
              required
            />
          </label>
          <label className="text-sm">
            Semesters (optional)
            <input
              type="number"
              min={1}
              max={12}
              className="input"
              value={c.durationSemesters}
              onChange={(e) => setC({ ...c, durationSemesters: e.target.value })}
            />
          </label>
          <button className="btn-primary sm:col-span-2">Create programme</button>
        </form>
      </PortalSection>
    </PortalShell>
  );
}
