import { confirmAction } from "../lib/confirmAction"; // A30 UX003
import { useEffect, useState } from "react";
import { apiFetch } from "../lib/api";
import { Badge } from "./portal/Primitives";

// A5 — one panel for everything about a course beyond its title and trainer: settings (CRS007/011-014/019-021/029/030/032),
// archive/restore/template/duplicate (CRS003-006), team (CRS016-018/035), reuse (CRS039) and history (CRS033/034/036).

export type LifecycleCourse = {
  id: string;
  title: string;
  archivedAt?: string | null;
  archiveReason?: string | null;
  isTemplate?: boolean;
  category?: string | null;
  tags?: string[];
  deliveryMode?: string | null;
  workloadHours?: number | null;
  capacity?: number | null;
  enrolmentOpensAt?: string | null;
  enrolmentClosesAt?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  language?: string | null;
  policies?: string | null;
  managerUserId?: string | null;
  corequisiteCourseIds?: string[];
  activeEnrolments?: number;
  trainer: { id: string; fullName: string } | null;
  coTrainers?: { trainerId: string; role: string; trainer: { id: string; fullName: string } }[];
};
type TrainerOpt = { id: string; fullName: string };
type Revision = {
  id: string;
  revision: number;
  action: string;
  changedByEmail: string | null;
  changes: Record<string, { from: unknown; to: unknown }>;
  note: string | null;
  createdAt: string;
};

const toLocal = (iso?: string | null) => (iso ? new Date(iso).toISOString().slice(0, 16) : "");
const toIso = (local: string) => (local ? new Date(local + ":00Z").toISOString() : null);
const show = (v: unknown) =>
  v === null || v === undefined || v === ""
    ? "—"
    : Array.isArray(v)
      ? v.join(", ") || "—"
      : typeof v === "object"
        ? JSON.stringify(v)
        : String(v);

export default function CourseLifecyclePanel({
  course,
  trainers,
  allCourses,
  onChanged,
}: {
  course: LifecycleCourse;
  trainers: TrainerOpt[];
  allCourses: { id: string; title: string }[];
  onChanged: () => void;
}) {
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({
    category: course.category ?? "",
    tags: (course.tags ?? []).join(", "),
    deliveryMode: course.deliveryMode ?? "",
    workloadHours: course.workloadHours?.toString() ?? "",
    capacity: course.capacity?.toString() ?? "",
    enrolmentOpensAt: toLocal(course.enrolmentOpensAt),
    enrolmentClosesAt: toLocal(course.enrolmentClosesAt),
    startDate: toLocal(course.startDate),
    endDate: toLocal(course.endDate),
    language: course.language ?? "",
    policies: course.policies ?? "",
    corequisiteCourseIds: course.corequisiteCourseIds ?? [],
  });
  const [managers, setManagers] = useState<{ id: string; label: string; role: string }[]>([]);
  const [manager, setManager] = useState(course.managerUserId ?? "");
  const [coTrainer, setCoTrainer] = useState({ trainerId: "", role: "CO_TRAINER" });
  const [transfer, setTransfer] = useState({ toTrainerId: "", reason: "", keepFormer: true });
  const [history, setHistory] = useState<Revision[] | null>(null);
  const [reuse, setReuse] = useState({ fromCourseId: "" });
  const [audit, setAudit] = useState<
    | { id: string; at: string; action: string; byEmail: string | null; byRole: string | null }[]
    | null
  >(null);
  const archived = Boolean(course.archivedAt);

  useEffect(() => {
    apiFetch<typeof managers>("/courses/admin/manager-options")
      .then(setManagers)
      .catch(() => setManagers([]));
  }, []);

  async function run<T>(label: string, fn: () => Promise<T>, after?: (r: T) => void) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fn();
      setMsg({ tone: "ok", text: label });
      after?.(r);
      onChanged();
    } catch (err) {
      setMsg({ tone: "err", text: err instanceof Error ? err.message : "That didn't work." });
    } finally {
      setBusy(false);
    }
  }
  const post = (path: string, body: unknown = {}) =>
    apiFetch(`/courses/${course.id}${path}`, { method: "POST", body: JSON.stringify(body) });

  const saveSettings = () =>
    run("Settings saved.", () =>
      apiFetch(`/courses/${course.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          category: f.category.trim() || null,
          tags: f.tags
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean),
          deliveryMode: f.deliveryMode || null,
          workloadHours: f.workloadHours ? Number(f.workloadHours) : null,
          capacity: f.capacity ? Number(f.capacity) : null,
          enrolmentOpensAt: toIso(f.enrolmentOpensAt),
          enrolmentClosesAt: toIso(f.enrolmentClosesAt),
          startDate: toIso(f.startDate),
          endDate: toIso(f.endDate),
          language: f.language.trim() || null,
          policies: f.policies.trim() || null,
          corequisiteCourseIds: f.corequisiteCourseIds,
        }),
      }),
    );

  async function archive() {
    const reason = window.prompt(`Why is "${course.title}" being archived?`);
    if (!reason) return;
    const attempt = async (force: boolean) =>
      apiFetch(`/courses/${course.id}/archive${force ? "?force=true" : ""}`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
    await run("Course archived.", async () => {
      try {
        return await attempt(false);
      } catch (err) {
        const text = err instanceof Error ? err.message : "";
        if (/still enrolled/i.test(text) && (await confirmAction(text))) return attempt(true);
        throw err;
      }
    });
  }

  const loadHistory = () =>
    apiFetch<Revision[]>(`/courses/${course.id}/history`)
      .then(setHistory)
      .catch((e) =>
        setMsg({ tone: "err", text: e instanceof Error ? e.message : "Could not load history." }),
      );

  const loadAudit = () =>
    apiFetch<NonNullable<typeof audit>>(`/courses/${course.id}/audit`)
      .then(setAudit)
      .catch((e) =>
        setMsg({
          tone: "err",
          text: e instanceof Error ? e.message : "Could not load the audit trail.",
        }),
      );

  const field = "block text-xs text-ink/60";
  return (
    <div className="mt-3 space-y-5 border border-line bg-paper p-3 text-sm">
      {msg && (
        <p className={msg.tone === "ok" ? "text-forest" : "text-navy-dark"} role="status">
          {msg.text}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {archived && (
          <Badge tone="warn">
            Archived{course.archiveReason ? `: ${course.archiveReason}` : ""}
          </Badge>
        )}
        {course.isTemplate && <Badge tone="neutral">Template</Badge>}
        {course.capacity != null && (
          <Badge tone="neutral">
            {course.activeEnrolments ?? 0}/{course.capacity} seats
          </Badge>
        )}
        {archived ? (
          <button
            disabled={busy}
            onClick={() => void run("Course restored.", () => post("/restore"))}
            className="btn-secondary px-2 py-1 text-xs"
          >
            Restore
          </button>
        ) : (
          <>
            <button
              disabled={busy}
              onClick={() => void archive()}
              className="btn-secondary px-2 py-1 text-xs"
            >
              Archive
            </button>
            <button
              disabled={busy}
              onClick={() =>
                void run(
                  course.isTemplate ? "No longer a template." : "Marked as a template.",
                  () =>
                    apiFetch(`/courses/${course.id}/template`, {
                      method: "PATCH",
                      body: JSON.stringify({ isTemplate: !course.isTemplate }),
                    }),
                )
              }
              className="btn-secondary px-2 py-1 text-xs"
            >
              {course.isTemplate ? "Unmark template" : "Use as template"}
            </button>
            <button
              disabled={busy}
              onClick={() => {
                const title = window.prompt("Title for the copy:", `${course.title} (copy)`);
                if (title)
                  void run("Copy created as an unpublished draft.", () =>
                    post("/duplicate", { title }),
                  );
              }}
              className="btn-secondary px-2 py-1 text-xs"
            >
              {course.isTemplate ? "New course from template" : "Duplicate"}
            </button>
          </>
        )}
      </div>

      {!archived && (
        <>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-xs font-medium text-ink/70">Settings</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className={field}>
                Category
                <input
                  className="input w-full"
                  value={f.category}
                  onChange={(e) => setF({ ...f, category: e.target.value })}
                />
              </label>
              <label className={field}>
                Tags (comma-separated)
                <input
                  className="input w-full"
                  value={f.tags}
                  onChange={(e) => setF({ ...f, tags: e.target.value })}
                />
              </label>
              <label className={field}>
                Delivery mode
                <select
                  className="input w-full"
                  value={f.deliveryMode}
                  onChange={(e) => setF({ ...f, deliveryMode: e.target.value })}
                >
                  <option value="">Not set</option>
                  <option value="in_person">In person</option>
                  <option value="online">Online</option>
                  <option value="blended">Blended</option>
                </select>
              </label>
              <label className={field}>
                Language (e.g. en, sw)
                <input
                  className="input w-full"
                  value={f.language}
                  onChange={(e) => setF({ ...f, language: e.target.value })}
                />
              </label>
              <label className={field}>
                Workload (hours)
                <input
                  type="number"
                  min={1}
                  className="input w-full"
                  value={f.workloadHours}
                  onChange={(e) => setF({ ...f, workloadHours: e.target.value })}
                />
              </label>
              <label className={field}>
                Capacity (blank = unlimited)
                <input
                  type="number"
                  min={1}
                  className="input w-full"
                  value={f.capacity}
                  onChange={(e) => setF({ ...f, capacity: e.target.value })}
                />
              </label>
              <label className={field}>
                Enrolment opens
                <input
                  type="datetime-local"
                  className="input w-full"
                  value={f.enrolmentOpensAt}
                  onChange={(e) => setF({ ...f, enrolmentOpensAt: e.target.value })}
                />
              </label>
              <label className={field}>
                Enrolment closes
                <input
                  type="datetime-local"
                  className="input w-full"
                  value={f.enrolmentClosesAt}
                  onChange={(e) => setF({ ...f, enrolmentClosesAt: e.target.value })}
                />
              </label>
              <label className={field}>
                Course starts
                <input
                  type="datetime-local"
                  className="input w-full"
                  value={f.startDate}
                  onChange={(e) => setF({ ...f, startDate: e.target.value })}
                />
              </label>
              <label className={field}>
                Course ends
                <input
                  type="datetime-local"
                  className="input w-full"
                  value={f.endDate}
                  onChange={(e) => setF({ ...f, endDate: e.target.value })}
                />
              </label>
            </div>
            <label className={field}>
              Course policies (attendance, late work, conduct — shown to enrolled students)
              <textarea
                rows={3}
                className="input w-full"
                value={f.policies}
                onChange={(e) => setF({ ...f, policies: e.target.value })}
              />
            </label>
            <div>
              <p className="mb-1 text-xs text-ink/60">
                Co-requisites (must be taken together with this course)
              </p>
              <div className="flex max-h-24 flex-wrap gap-2 overflow-y-auto">
                {allCourses
                  .filter((c) => c.id !== course.id)
                  .map((c) => (
                    <label key={c.id} className="flex items-center gap-1 text-xs">
                      <input
                        type="checkbox"
                        checked={f.corequisiteCourseIds.includes(c.id)}
                        onChange={() =>
                          setF({
                            ...f,
                            corequisiteCourseIds: f.corequisiteCourseIds.includes(c.id)
                              ? f.corequisiteCourseIds.filter((x) => x !== c.id)
                              : [...f.corequisiteCourseIds, c.id],
                          })
                        }
                      />
                      {c.title}
                    </label>
                  ))}
              </div>
            </div>
            <button
              disabled={busy}
              onClick={() => void saveSettings()}
              className="btn-primary px-3 py-1.5 text-xs"
            >
              Save settings
            </button>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="mb-1 text-xs font-medium text-ink/70">Teaching team</legend>
            <p className="text-xs text-ink/60">Lead: {course.trainer?.fullName ?? "unassigned"}</p>
            <ul className="space-y-1">
              {(course.coTrainers ?? []).map((c) => (
                <li key={c.trainerId} className="flex items-center justify-between text-xs">
                  <span>
                    {c.trainer.fullName} · {c.role.replace("_", "-").toLowerCase()}
                  </span>
                  <button
                    disabled={busy}
                    onClick={() =>
                      void run("Co-trainer removed.", () =>
                        apiFetch(`/courses/${course.id}/co-trainers/${c.trainerId}`, {
                          method: "DELETE",
                        }),
                      )
                    }
                    className="text-navy-dark hover:underline"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-end gap-2">
              <label className={field}>
                Add co-trainer
                <select
                  className="input"
                  value={coTrainer.trainerId}
                  onChange={(e) => setCoTrainer({ ...coTrainer, trainerId: e.target.value })}
                >
                  <option value="">Choose…</option>
                  {trainers
                    .filter((t) => t.id !== course.trainer?.id)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.fullName}
                      </option>
                    ))}
                </select>
              </label>
              <select
                aria-label="Co-trainer role"
                className="input"
                value={coTrainer.role}
                onChange={(e) => setCoTrainer({ ...coTrainer, role: e.target.value })}
              >
                <option value="CO_TRAINER">Co-trainer</option>
                <option value="ASSISTANT">Assistant</option>
                <option value="GUEST">Guest (read-only)</option>
              </select>
              <button
                disabled={busy || !coTrainer.trainerId}
                onClick={() =>
                  void run(
                    "Co-trainer added.",
                    () => post("/co-trainers", coTrainer),
                    () => setCoTrainer({ trainerId: "", role: "CO_TRAINER" }),
                  )
                }
                className="btn-secondary px-2 py-1 text-xs"
              >
                Add
              </button>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <label className={field}>
                Course manager
                <select
                  className="input"
                  value={manager}
                  onChange={(e) => setManager(e.target.value)}
                >
                  <option value="">None</option>
                  {managers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} ({m.role.toLowerCase().replace(/_/g, " ")})
                    </option>
                  ))}
                </select>
              </label>
              <button
                disabled={busy || manager === (course.managerUserId ?? "")}
                onClick={() =>
                  void run("Course manager saved.", () =>
                    apiFetch(`/courses/${course.id}/manager`, {
                      method: "PATCH",
                      body: JSON.stringify({ userId: manager || null }),
                    }),
                  )
                }
                className="btn-secondary px-2 py-1 text-xs"
              >
                Save manager
              </button>
            </div>
            <div className="space-y-1 border-t border-line pt-2">
              <p className="text-xs text-ink/60">
                Replace or hand over the lead trainer (notifies the new lead, the former lead and
                enrolled learners)
              </p>
              <div className="flex flex-wrap items-end gap-2">
                <select
                  aria-label="New lead trainer"
                  className="input"
                  value={transfer.toTrainerId}
                  onChange={(e) => setTransfer({ ...transfer, toTrainerId: e.target.value })}
                >
                  <option value="">New lead…</option>
                  {trainers
                    .filter((t) => t.id !== course.trainer?.id)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.fullName}
                      </option>
                    ))}
                </select>
                <input
                  aria-label="Reason for handover"
                  className="input flex-1"
                  placeholder="Reason"
                  value={transfer.reason}
                  onChange={(e) => setTransfer({ ...transfer, reason: e.target.value })}
                />
                <label className="flex items-center gap-1 text-xs">
                  <input
                    type="checkbox"
                    checked={transfer.keepFormer}
                    onChange={(e) => setTransfer({ ...transfer, keepFormer: e.target.checked })}
                  />
                  Keep former lead as co-trainer
                </label>
                <button
                  disabled={busy || !transfer.toTrainerId || transfer.reason.trim().length < 3}
                  onClick={() =>
                    void run(
                      "Handover complete.",
                      () =>
                        post("/transfer", {
                          toTrainerId: transfer.toTrainerId,
                          reason: transfer.reason,
                          keepFormerAsCoTrainer: transfer.keepFormer,
                        }),
                      () => setTransfer({ toTrainerId: "", reason: "", keepFormer: true }),
                    )
                  }
                  className="btn-secondary px-2 py-1 text-xs"
                >
                  Hand over
                </button>
              </div>
            </div>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="mb-1 text-xs font-medium text-ink/70">
              Reuse content from another course
            </legend>
            <div className="flex flex-wrap items-end gap-2">
              <select
                aria-label="Source course"
                className="input"
                value={reuse.fromCourseId}
                onChange={(e) => setReuse({ fromCourseId: e.target.value })}
              >
                <option value="">Source course…</option>
                {allCourses
                  .filter((c) => c.id !== course.id)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
              </select>
              <button
                disabled={busy || !reuse.fromCourseId}
                onClick={() =>
                  void run(
                    "Modules copied as drafts.",
                    () => post("/reuse-content", { fromCourseId: reuse.fromCourseId }),
                    () => setReuse({ fromCourseId: "" }),
                  )
                }
                className="btn-secondary px-2 py-1 text-xs"
              >
                Copy all modules as drafts
              </button>
            </div>
          </fieldset>
        </>
      )}

      <div>
        <button
          onClick={() => (history ? setHistory(null) : void loadHistory())}
          className="text-xs font-medium text-navy hover:underline"
        >
          {history ? "Hide history" : "Show change history"}
        </button>
        {history && (
          <ul className="mt-2 max-h-64 space-y-2 overflow-y-auto">
            {history.length === 0 && (
              <li className="text-xs text-ink/50">No recorded changes yet.</li>
            )}
            {history.map((r) => (
              <li key={r.id} className="border-l-2 border-line pl-2 text-xs">
                <p>
                  <span className="font-medium">
                    #{r.revision} {r.action.replace(/_/g, " ").toLowerCase()}
                  </span>{" "}
                  · {new Date(r.createdAt).toLocaleString()} · {r.changedByEmail ?? "system"}
                </p>
                {r.note && <p className="text-ink/60">{r.note}</p>}
                {Object.entries(r.changes ?? {}).map(([k, v]) => (
                  <p key={k} className="text-ink/60">
                    {k}: {show(v.from)} → {show(v.to)}
                  </p>
                ))}
                {!archived && ["UPDATED", "RESTORED_REVISION"].includes(r.action) && (
                  <button
                    disabled={busy}
                    onClick={async () => {
                      if (await confirmAction(`Undo revision ${r.revision}?`))
                        void run(
                          "Revision undone.",
                          () => post(`/history/${r.id}/restore`),
                          () => void loadHistory(),
                        );
                    }}
                    className="text-navy-dark hover:underline"
                  >
                    Undo this change
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <button
          onClick={() => (audit ? setAudit(null) : void loadAudit())}
          className="text-xs font-medium text-navy hover:underline"
        >
          {audit ? "Hide access & audit trail" : "Show access & audit trail"}
        </button>
        {audit && (
          <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-xs">
            {audit.length === 0 && (
              <li className="text-ink/50">Nothing recorded for this course yet.</li>
            )}
            {audit.map((a) => (
              <li key={a.id}>
                {new Date(a.at).toLocaleString()} · {a.action.replace(/_/g, " ").toLowerCase()} ·{" "}
                {a.byEmail ?? "system"}
                {a.byRole ? ` (${a.byRole.toLowerCase().replace(/_/g, " ")})` : ""}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
