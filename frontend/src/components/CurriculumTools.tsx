import { useState } from "react";
import { apiFetch } from "../lib/api";

// A5 — unit prerequisites (CMP006/013), change impact (CMP022) and programme version history (CMP020).

type U = { id: string; code: string; title: string; prerequisiteUnitIds?: string[] };
type Impact = {
  courses: { id: string; title: string; state: string }[];
  activeEnrolments: number;
  assessments: number;
  assignments: number;
  learningOutcomes: number;
  competencyMappings: number;
  dependantUnits: { id: string; code: string; title: string }[];
};

export function UnitCurriculumTools({
  unit,
  siblings,
  onChanged,
}: {
  unit: U;
  siblings: U[];
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [prereqs, setPrereqs] = useState<string[]>(unit.prerequisiteUnitIds ?? []);
  const [impact, setImpact] = useState<Impact | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function save() {
    setMsg(null);
    try {
      await apiFetch(`/curriculum/units/${unit.id}`, {
        method: "PATCH",
        body: JSON.stringify({ prerequisiteUnitIds: prereqs }),
      });
      setMsg("Prerequisites saved.");
      onChanged();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Could not save.");
    }
  }
  async function loadImpact() {
    setMsg(null);
    try {
      setImpact(await apiFetch<Impact>(`/curriculum/units/${unit.id}/impact`));
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Could not load impact.");
    }
  }

  return (
    <div className="w-full pt-2 text-xs">
      <button onClick={() => setOpen(!open)} className="font-medium text-navy hover:underline">
        {open ? "Hide prerequisites & impact" : "Prerequisites & impact"}
      </button>
      {open && (
        <div className="mt-2 space-y-3 border border-line bg-paper p-3">
          <div>
            <p className="mb-1 text-ink/60">
              Students must complete these units before registering for {unit.code}:
            </p>
            <div className="flex flex-wrap gap-3">
              {siblings
                .filter((s) => s.id !== unit.id)
                .map((s) => (
                  <label key={s.id} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={prereqs.includes(s.id)}
                      onChange={() =>
                        setPrereqs(
                          prereqs.includes(s.id)
                            ? prereqs.filter((x) => x !== s.id)
                            : [...prereqs, s.id],
                        )
                      }
                    />
                    {s.code}
                  </label>
                ))}
            </div>
            <button onClick={() => void save()} className="btn-secondary mt-2 px-2 py-1">
              Save prerequisites
            </button>
          </div>
          <div>
            <button onClick={() => void loadImpact()} className="btn-secondary px-2 py-1">
              Show what a change here affects
            </button>
            {impact && (
              <ul className="mt-2 space-y-0.5 text-ink/70">
                <li>{impact.activeEnrolments} learners currently enrolled</li>
                <li>
                  {impact.courses.length} course(s):{" "}
                  {impact.courses.map((c) => `${c.title} (${c.state})`).join(", ") || "none"}
                </li>
                <li>
                  {impact.assessments} assessments, {impact.assignments} assignments
                </li>
                <li>
                  {impact.learningOutcomes} learning outcomes, {impact.competencyMappings}{" "}
                  competency mappings
                </li>
                <li>
                  Units that depend on it:{" "}
                  {impact.dependantUnits.map((d) => d.code).join(", ") || "none"}
                </li>
              </ul>
            )}
          </div>
          {msg && (
            <p role="status" className="text-navy-dark">
              {msg}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

type Diff = {
  added: U[];
  removed: U[];
  changed: { code: string; fields: Record<string, { from: unknown; to: unknown }> }[];
  programme: Record<string, { from: unknown; to: unknown }>;
};

export function ProgrammeVersions({ programmeId }: { programmeId: string }) {
  const [versions, setVersions] = useState<
    { version: number; action: string; createdAt: string }[] | null
  >(null);
  const [current, setCurrent] = useState(0);
  const [diff, setDiff] = useState<{ from: number; to: number; diff: Diff } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const text = (v: unknown) =>
    Array.isArray(v) ? v.join(", ") || "—" : v === null || v === undefined ? "—" : String(v);

  async function load() {
    try {
      const r = await apiFetch<{
        currentVersion: number;
        versions: { version: number; action: string; createdAt: string }[];
      }>(`/curriculum/programmes/${programmeId}/versions`);
      setVersions(r.versions);
      setCurrent(r.currentVersion);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Could not load versions.");
    }
  }
  async function compare(version: number) {
    setMsg(null);
    try {
      const prior = versions?.find((v) => v.version < version)?.version;
      if (!prior) return setMsg("There is no earlier recorded version to compare with.");
      setDiff(
        await apiFetch(
          `/curriculum/programmes/${programmeId}/versions/diff?from=${prior}&to=${version}`,
        ),
      );
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Could not compare.");
    }
  }

  return (
    <div className="mt-3 text-xs">
      <button
        onClick={() => (versions ? setVersions(null) : void load())}
        className="font-medium text-navy hover:underline"
      >
        {versions ? "Hide version history" : "Version history"}
      </button>
      {msg && (
        <p className="mt-1 text-navy-dark" role="status">
          {msg}
        </p>
      )}
      {versions && (
        <div className="mt-2">
          <p className="text-ink/60">
            Current version: {current}. Snapshots exist from the first change made after this
            update.
          </p>
          <ul className="mt-1 space-y-1">
            {versions.map((v) => (
              <li key={v.version}>
                v{v.version} · {v.action.replace(/_/g, " ").toLowerCase()} ·{" "}
                {new Date(v.createdAt).toLocaleString()}{" "}
                <button
                  onClick={() => void compare(v.version)}
                  className="text-navy hover:underline"
                >
                  What changed
                </button>
              </li>
            ))}
          </ul>
          {diff && (
            <div className="mt-2 border border-line bg-paper p-2">
              <p className="font-medium">
                v{diff.from} → v{diff.to}
              </p>
              {diff.diff.added.map((u) => (
                <p key={u.id}>
                  + Added {u.code} {u.title}
                </p>
              ))}
              {diff.diff.removed.map((u) => (
                <p key={u.id}>
                  − Removed {u.code} {u.title}
                </p>
              ))}
              {diff.diff.changed.map((c) =>
                Object.entries(c.fields).map(([k, v]) => (
                  <p key={c.code + k}>
                    {c.code} {k}: {text(v.from)} → {text(v.to)}
                  </p>
                )),
              )}
              {Object.entries(diff.diff.programme).map(([k, v]) => (
                <p key={k}>
                  Programme {k}: {text(v.from)} → {text(v.to)}
                </p>
              ))}
              {!diff.diff.added.length &&
                !diff.diff.removed.length &&
                !diff.diff.changed.length &&
                !Object.keys(diff.diff.programme).length && <p>No differences.</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// A6 (CMP021) — send a programme through a real multi-stage approval and see where it stands.
type ApprovalInstance = {
  id: string;
  status: string;
  currentStageOrder: number;
  startedAt: string;
  definition: { name: string; stages: { order: number; name: string; approverRole: string }[] };
};
type ApprovalDefinition = { id: string; name: string; isActive: boolean; stages: unknown[] };

export function ProgrammeApproval({
  programmeId,
  approvalStatus,
  onChanged,
}: {
  programmeId: string;
  approvalStatus: string;
  onChanged?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [instances, setInstances] = useState<ApprovalInstance[] | null>(null);
  const [defs, setDefs] = useState<ApprovalDefinition[]>([]);
  const [defId, setDefId] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function load() {
    try {
      const [list, defsRes] = await Promise.all([
        apiFetch<ApprovalInstance[]>(
          `/workflows/instances?entityType=programme&entityId=${encodeURIComponent(programmeId)}`,
        ),
        apiFetch<ApprovalDefinition[]>("/workflows/definitions"),
      ]);
      setInstances(list);
      const usable = defsRes.filter((d) => d.isActive && d.stages.length > 0);
      setDefs(usable);
      setDefId((cur) => cur || usable[0]?.id || "");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Could not load approvals.");
    }
  }

  async function send() {
    setBusy(true);
    setMsg(null);
    try {
      await apiFetch(`/curriculum/programmes/${programmeId}/route-for-approval`, {
        method: "POST",
        body: JSON.stringify({ definitionId: defId }),
      });
      setMsg("Sent for approval.");
      await load();
      onChanged?.();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Could not start the approval.");
    } finally {
      setBusy(false);
    }
  }

  const inProgress = instances?.some((i) => i.status === "in_progress") ?? false;
  const stageName = (i: ApprovalInstance) =>
    i.definition.stages.find((s) => s.order === i.currentStageOrder);

  return (
    <div className="mt-3 text-xs">
      <button
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void load();
        }}
        className="font-medium text-navy hover:underline"
      >
        {open ? "Hide approval" : "Approval"}
      </button>
      {open && (
        <div className="mt-2">
          <p className="text-ink/60">Status: {approvalStatus}.</p>
          {msg && (
            <p className="mt-1 text-navy-dark" role="status">
              {msg}
            </p>
          )}
          {instances && instances.length === 0 && (
            <p className="mt-1 text-ink/60">
              This programme hasn&apos;t been sent through an approval yet.
            </p>
          )}
          <ul className="mt-1 space-y-1">
            {instances?.map((i) => (
              <li key={i.id}>
                {i.definition.name} · {i.status.replace("_", " ")}
                {i.status === "in_progress" && stageName(i)
                  ? ` · waiting at “${stageName(i)!.name}” (${stageName(i)!.approverRole.replace(/_/g, " ").toLowerCase()})`
                  : ""}{" "}
                · started {new Date(i.startedAt).toLocaleDateString()}
              </li>
            ))}
          </ul>
          {approvalStatus !== "accredited" &&
            !inProgress &&
            (defs.length ? (
              <div className="mt-2 flex items-center gap-2">
                <select
                  aria-label="Approval workflow"
                  value={defId}
                  onChange={(e) => setDefId(e.target.value)}
                  className="border border-line px-2 py-1"
                >
                  {defs.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
                <button
                  disabled={busy || !defId}
                  onClick={() => void send()}
                  className="btn-secondary px-2 py-1 disabled:opacity-50"
                >
                  Send for approval
                </button>
              </div>
            ) : (
              instances && (
                <p className="mt-1 text-ink/60">
                  No active approval workflow exists yet. Create one under Workflows first.
                </p>
              )
            ))}
        </div>
      )}
    </div>
  );
}
