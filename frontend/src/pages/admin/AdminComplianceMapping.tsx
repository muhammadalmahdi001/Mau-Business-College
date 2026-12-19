import { confirmAction } from "../../lib/confirmAction"; // A30 UX003
// A18 — regulatory source/version, mapping to programmes/courses/units, and the gap report (CMP035, REG008, REG009).
import { useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, StatCard, Badge } from "../../components/portal/Primitives";
import SubjectPicker from "../../components/SubjectPicker";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { A18_LINKS } from "../../lib/a18-links";

type GapRow = {
  id: string;
  regulator: string;
  requirement: string;
  mandatory: boolean;
  sourceDocument: string | null;
  openActions: number;
  gaps: { code: string; message: string }[];
};
type Report = {
  total: number;
  withGaps: number;
  mandatoryWithGaps: number;
  byGap: Record<string, number>;
  rows: GapRow[];
};
type Mapping = { id: string; targetType: string; targetLabel: string; note: string | null };
const links = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/compliance", label: "Compliance & QA" },
  ...A18_LINKS,
];

export default function AdminComplianceMapping() {
  const userName = useCurrentUserName();
  const [rep, setRep] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [maps, setMaps] = useState<Mapping[]>([]);
  const [target, setTarget] = useState({ type: "programme", id: "" });
  const [src, setSrc] = useState({ sourceDocument: "", sourceVersion: "", effectiveFrom: "" });

  const load = useCallback(() => {
    apiFetch<Report>("/compliance-mapping/gaps")
      .then((r) => {
        setRep(r);
        setError("");
      })
      .catch((e) => setError(e.message));
  }, []);
  useEffect(load, [load]);
  const loadMaps = (id: string) =>
    apiFetch<Mapping[]>(`/compliance-mapping?requirementId=${id}`)
      .then(setMaps)
      .catch((e) => setError(e.message));
  const pick = (r: GapRow) => {
    setOpenId(r.id);
    setSrc({ sourceDocument: r.sourceDocument ?? "", sourceVersion: "", effectiveFrom: "" });
    void loadMaps(r.id);
  };
  const call = async (fn: () => Promise<unknown>, id: string) => {
    try {
      await fn();
      await loadMaps(id);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not work.");
    }
  };

  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Compliance mapping and gaps</h1>
      {error && (
        <p role="alert" className="mt-4 text-sm text-navy-dark">
          {error}
        </p>
      )}
      {rep && (
        <div className="mt-6 grid gap-4 sm:grid-cols-4">
          <StatCard label="Requirements" value={rep.total} />
          <StatCard
            label="With a gap"
            value={rep.withGaps}
            hint={`${rep.mandatoryWithGaps} mandatory`}
          />
          <StatCard label="No evidence" value={rep.byGap.no_evidence} />
          <StatCard label="Not mapped" value={rep.byGap.no_mapping} />
        </div>
      )}
      <PortalSection title="Outstanding, worst first">
        {!rep || rep.rows.length === 0 ? (
          <p className="text-sm text-ink/60">Nothing outstanding.</p>
        ) : (
          <ul className="divide-y divide-line">
            {rep.rows.map((r) => (
              <li key={r.id} className="py-3 text-sm">
                <button className="w-full text-left" onClick={() => pick(r)}>
                  <span className="font-medium">
                    {r.regulator}: {r.requirement}
                  </span>{" "}
                  {r.mandatory && <Badge tone="danger">mandatory</Badge>}
                  <span className="block text-xs text-ink/55">
                    {r.gaps.map((g) => g.message).join(" ")}
                    {r.openActions ? ` ${r.openActions} open action(s).` : ""}
                  </span>
                </button>
                {openId === r.id && (
                  <div className="mt-3 grid gap-4 bg-paper p-3 md:grid-cols-2">
                    <div>
                      <h3 className="text-xs font-semibold uppercase">Applies to</h3>
                      <ul className="mt-1">
                        {maps.map((m) => (
                          <li key={m.id} className="flex justify-between">
                            <span>
                              {m.targetType}: {m.targetLabel}
                            </span>
                            <button
                              className="text-xs underline"
                              onClick={async () => {
                                if (
                                  await confirmAction(
                                    `Remove the mapping to ${m.targetLabel}? Requirement coverage reports will change.`,
                                  )
                                )
                                  call(
                                    () =>
                                      apiFetch(`/compliance-mapping/mappings/${m.id}`, {
                                        method: "DELETE",
                                      }),
                                    r.id,
                                  );
                              }}
                            >
                              Remove
                            </button>
                          </li>
                        ))}
                        {maps.length === 0 && <li className="text-ink/60">Not mapped.</li>}
                      </ul>
                      <select
                        className="input mt-2"
                        value={target.type}
                        onChange={(e) => setTarget({ type: e.target.value, id: "" })}
                        aria-label="Applies to type"
                      >
                        <option value="programme">Programme</option>
                        <option value="unit">Unit</option>
                        <option value="course">Course</option>
                      </select>
                      <div className="mt-1">
                        <SubjectPicker
                          key={target.type}
                          type={target.type}
                          label={target.type}
                          value={target.id}
                          onChange={(id) => setTarget({ ...target, id })}
                        />
                      </div>
                      <button
                        disabled={!target.id}
                        className="btn-secondary mt-2"
                        onClick={() =>
                          call(
                            () =>
                              apiFetch(`/compliance-mapping/requirements/${r.id}/mappings`, {
                                method: "POST",
                                body: JSON.stringify({
                                  targetType: target.type,
                                  targetId: target.id,
                                }),
                              }),
                            r.id,
                          )
                        }
                      >
                        Map
                      </button>
                    </div>
                    <div className="grid content-start gap-2">
                      <h3 className="text-xs font-semibold uppercase">Source</h3>
                      <input
                        className="input"
                        value={src.sourceDocument}
                        onChange={(e) => setSrc({ ...src, sourceDocument: e.target.value })}
                        placeholder="Source document, e.g. TVET Act 2013"
                      />
                      <input
                        className="input"
                        value={src.sourceVersion}
                        onChange={(e) => setSrc({ ...src, sourceVersion: e.target.value })}
                        placeholder="Version or edition"
                      />
                      <input
                        type="date"
                        className="input"
                        value={src.effectiveFrom}
                        onChange={(e) => setSrc({ ...src, effectiveFrom: e.target.value })}
                        aria-label="Effective from"
                      />
                      <button
                        className="btn-secondary"
                        onClick={() =>
                          call(
                            () =>
                              apiFetch(`/compliance-mapping/requirements/${r.id}/source`, {
                                method: "PATCH",
                                body: JSON.stringify({
                                  sourceDocument: src.sourceDocument || null,
                                  sourceVersion: src.sourceVersion || null,
                                  effectiveFrom: src.effectiveFrom || null,
                                }),
                              }),
                            r.id,
                          )
                        }
                      >
                        Save source
                      </button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </PortalSection>
    </PortalShell>
  );
}
