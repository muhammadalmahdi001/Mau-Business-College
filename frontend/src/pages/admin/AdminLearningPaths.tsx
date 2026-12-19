import { confirmAction } from "../../lib/confirmAction"; // A30 UX003
import { useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, getRole, useCurrentUserName } from "../../lib/api";
import { LoadingState } from "../../components/portal/StateViews";

const links = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/curriculum", label: "Curriculum" },
  { to: "/admin/learning-paths", label: "Learning Paths" },
];

type Unit = { id: string; code: string; title: string };
type Programme = { id: string; name: string; units: Unit[] };
type PathStep = {
  unitId: string;
  order: number;
  isOptional: boolean;
  note?: string | null;
  unit: { code: string; title: string };
};
type LearningPath = {
  id: string;
  title: string;
  description: string | null;
  isPublished: boolean;
  steps: PathStep[];
};

// LMS021 — a real, ordered, programme-scoped sequence of units a
// coordinator recommends, distinct from LMS020's hard prerequisite gate.
export default function AdminLearningPaths() {
  const userName = useCurrentUserName();
  const [programmes, setProgrammes] = useState<Programme[] | null>(null);
  const [programmeId, setProgrammeId] = useState("");
  const [paths, setPaths] = useState<LearningPath[] | null>(null);
  // A25 (ADM012, trap 1): the page opens for trainers and registrars too, but the API writes (POST/PATCH/DELETE /learning-paths) are for these three roles only.
  const canWrite = ["PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "SUPER_ADMIN"].includes(
    getRole() ?? "",
  );
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [stepUnitIds, setStepUnitIds] = useState<string[]>([]);
  const [optionalIds, setOptionalIds] = useState<string[]>([]); // CRS042: steps a learner may skip
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch<Programme[]>("/curriculum/programmes")
      .then((list) => {
        setProgrammes(list);
        if (list.length > 0) setProgrammeId(list[0].id);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load programmes."));
  }, []);

  function loadPaths(pid: string) {
    if (!pid) return;
    apiFetch<LearningPath[]>(`/learning-paths/programme/${pid}`)
      .then(setPaths)
      .catch(() => setPaths(null));
  }
  useEffect(() => {
    loadPaths(programmeId);
  }, [programmeId]);

  const programme = programmes?.find((p) => p.id === programmeId);

  function toggleStep(unitId: string) {
    setStepUnitIds((ids) =>
      ids.includes(unitId) ? ids.filter((i) => i !== unitId) : [...ids, unitId],
    );
  }
  function move(unitId: string, dir: -1 | 1) {
    setStepUnitIds((ids) => {
      const i = ids.indexOf(unitId);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= ids.length) return ids;
      const next = [...ids];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }

  function resetForm() {
    setTitle("");
    setDescription("");
    setStepUnitIds([]);
    setOptionalIds([]);
    setEditingId(null);
  }

  function startEdit(p: LearningPath) {
    setEditingId(p.id);
    setTitle(p.title);
    setDescription(p.description ?? "");
    const ordered = [...p.steps].sort((a, b) => a.order - b.order);
    setStepUnitIds(ordered.map((s) => s.unitId));
    setOptionalIds(ordered.filter((s) => s.isOptional).map((s) => s.unitId));
    setNotice(null);
    setError(null);
  }

  async function create() {
    if (!programmeId || !title.trim() || stepUnitIds.length === 0) {
      setError("Pick a programme, a title, and at least one unit.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const steps = stepUnitIds.map((unitId) => ({
        unitId,
        isOptional: optionalIds.includes(unitId),
      }));
      if (editingId) {
        await apiFetch(`/learning-paths/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify({
            title: title.trim(),
            description: description.trim() || null,
            steps,
          }),
        });
        setNotice("Path updated.");
      } else {
        await apiFetch("/learning-paths", {
          method: "POST",
          body: JSON.stringify({
            programmeId,
            title: title.trim(),
            description: description.trim() || undefined,
            steps,
          }),
        });
        setNotice("Path created (as a draft — publish it below to show students).");
      }
      resetForm();
      loadPaths(programmeId);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : editingId
            ? "Could not update the path."
            : "Could not create the path.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function togglePublish(id: string, isPublished: boolean) {
    try {
      setError(null);
      await apiFetch(`/learning-paths/${id}/publish`, {
        method: "PATCH",
        body: JSON.stringify({ isPublished: !isPublished }),
      });
      loadPaths(programmeId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update that path.");
    }
  }

  async function remove(id: string) {
    if (!(await confirmAction("Delete this learning path? Students will no longer see it.")))
      return;
    try {
      if (editingId === id) resetForm();
      await apiFetch(`/learning-paths/${id}`, { method: "DELETE" });
      loadPaths(programmeId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete that path.");
    }
  }

  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Learning paths</h1>
      <p className="mt-2 max-w-prose text-sm text-ink/60">
        Recommend an order through a programme's units. Unpublished paths are only visible here —
        publish to show them on students' roadmap.
      </p>

      <label className="mt-4 block max-w-md">
        <span className="text-sm font-medium text-ink/80">Programme</span>
        <select
          value={programmeId}
          onChange={(e) => setProgrammeId(e.target.value)}
          className="input mt-1.5"
        >
          {programmes?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>

      {error && <p className="mt-4 text-sm text-navy-dark">{error}</p>}
      {notice && <p className="mt-4 text-sm text-forest">{notice}</p>}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {canWrite ? (
          <PortalSection title={editingId ? "Edit path" : "New path"}>
            <div className="space-y-3 text-sm">
              <input
                aria-label="Path title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Path title"
                className="input"
              />
              <textarea
                aria-label="Description (optional)"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Description (optional)"
                rows={2}
                className="input"
              />
              <div>
                <p className="mb-1 text-xs text-ink/50">
                  Steps, in order (click to add, use arrows to reorder):
                </p>
                <div className="max-h-40 space-y-1 overflow-y-auto border border-line p-2">
                  {programme?.units.map((u) => (
                    <label key={u.id} className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={stepUnitIds.includes(u.id)}
                        onChange={() => toggleStep(u.id)}
                      />
                      {u.code} — {u.title}
                    </label>
                  ))}
                </div>
                {stepUnitIds.length > 0 && (
                  <ol className="mt-2 space-y-1 text-xs">
                    {stepUnitIds.map((id, i) => {
                      const u = programme?.units.find((x) => x.id === id);
                      return (
                        <li key={id} className="flex items-center justify-between">
                          <span>
                            {i + 1}. {u?.code}
                          </span>
                          <span className="flex items-center gap-2">
                            <label className="flex items-center gap-1 text-ink/60">
                              <input
                                type="checkbox"
                                checked={optionalIds.includes(id)}
                                onChange={() =>
                                  setOptionalIds((o) =>
                                    o.includes(id) ? o.filter((x) => x !== id) : [...o, id],
                                  )
                                }
                              />{" "}
                              optional
                            </label>
                            <button
                              type="button"
                              onClick={() => move(id, -1)}
                              className="text-ink/50 hover:text-navy"
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              onClick={() => move(id, 1)}
                              className="text-ink/50 hover:text-navy"
                            >
                              ↓
                            </button>
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
              <button
                onClick={create}
                disabled={busy}
                className="btn-primary w-full justify-center disabled:opacity-50"
              >
                {editingId ? "Save changes" : "Create path"}
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="w-full text-center text-xs text-ink/60 underline"
                >
                  Cancel edit
                </button>
              )}
            </div>
          </PortalSection>
        ) : (
          <p className="text-sm text-ink/60">
            You can view learning paths here. Creating or changing one is for programme coordinators
            and department heads.
          </p>
        )}

        <PortalSection title="Existing paths">
          {!paths && <LoadingState />}
          {paths && paths.length === 0 && (
            <p className="text-sm text-ink/50">No paths yet for this programme.</p>
          )}
          <ul className="divide-y divide-line">
            {paths?.map((p) => (
              <li key={p.id} className="py-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium">{p.title}</p>
                    <p className="text-xs text-ink/50">
                      {p.steps.length} step(s)
                      {p.steps.some((s) => s.isOptional)
                        ? `, ${p.steps.filter((s) => s.isOptional).length} optional`
                        : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Badge tone={p.isPublished ? "ok" : "neutral"}>
                      {p.isPublished ? "published" : "draft"}
                    </Badge>
                    {canWrite && (
                      <>
                        <button
                          onClick={() => startEdit(p)}
                          className="text-xs font-medium text-navy hover:underline"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => togglePublish(p.id, p.isPublished)}
                          className="text-xs font-medium text-navy hover:underline"
                        >
                          {p.isPublished ? "Unpublish" : "Publish"}
                        </button>
                        <button
                          onClick={() => remove(p.id)}
                          className="text-xs font-medium text-navy-dark hover:underline"
                        >
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
