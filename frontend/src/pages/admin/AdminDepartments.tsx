import { confirmAction } from "../../lib/confirmAction"; // A30 UX003
import { FormEvent, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";

const links = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/command-centre", label: "Command Centre" },
  { to: "/admin/admissions", label: "Admissions" },
  { to: "/admin/students", label: "Students" },
  { to: "/admin/staff", label: "Staff Management" },
  { to: "/admin/academic-calendar", label: "Academic Calendar" },
  { to: "/admin/timetable-admin", label: "Timetable Management" },
  { to: "/admin/communication", label: "Communication Centre" },
  { to: "/admin/permission-audit", label: "Permission Audit" },
  { to: "/admin/security", label: "Security Centre" },
  { to: "/admin/reports", label: "Report Builder" },
  { to: "/admin/admin-assistant", label: "AI Admin Assistant" },
  { to: "/admin/ai-governance", label: "AI Governance Centre" },
  { to: "/admin/registry", label: "Registry Actions" },
  { to: "/admin/statistics", label: "Academic Statistics" },
  { to: "/admin/qualifications", label: "Qualification Register" },
  { to: "/admin/exams", label: "Examinations" },
  { to: "/admin/results-approval", label: "Results Approval" },
  { to: "/admin/curriculum", label: "Curriculum" },
  { to: "/admin/library", label: "Digital Library" },
  { to: "/admin/library-admin", label: "Library Administration" },
  { to: "/admin/finance", label: "Finance" },
  { to: "/admin/ledger", label: "General Ledger" },
  { to: "/admin/receivable-payable", label: "AR / AP" },
  { to: "/admin/installments", label: "Installment Plans" },
  { to: "/admin/budgets", label: "Budgets" },
  { to: "/admin/inventory", label: "Inventory" },
  { to: "/admin/financial-planning", label: "Financial Planning" },
  { to: "/admin/fee-structure", label: "Fee Structure" },
  { to: "/admin/procurement", label: "Procurement & Assets" },
  { to: "/admin/compliance", label: "Compliance & QA" },
  { to: "/admin/qa-governance", label: "QA Governance" },
  { to: "/admin/course-evaluations", label: "Course & Trainer Evaluations" },
  { to: "/admin/internal-audits", label: "Internal Audits" },
  { to: "/admin/corrective-actions", label: "Corrective Actions" },
  { to: "/admin/complaints", label: "Complaints" },
  { to: "/admin/governance", label: "Governance" },
  { to: "/admin/integrity", label: "Academic Integrity" },
  { to: "/admin/appeals", label: "Appeals" },
  { to: "/admin/rpl", label: "RPL Applications" },
  { to: "/admin/graduation", label: "Graduation Audit" },
  { to: "/admin/kuccps", label: "KUCCPS Exchange" },
  { to: "/admin/users", label: "Users & RBAC" },
  { to: "/admin/audit-log", label: "Audit Log" },
  { to: "/admin/operations", label: "Operations & Data Governance" },
  { to: "/admin/departments", label: "Departments & Tasks" },
  { to: "/admin/research", label: "Research & Innovation" },
  { to: "/admin/trainers", label: "Trainers & HR" },
  { to: "/admin/support-tickets", label: "Support Tickets" },
  { to: "/admin/documents", label: "Document Management" },
  { to: "/admin/data-export", label: "Data Export" },
  { to: "/admin/data-import", label: "Data Import" },
  { to: "/admin/integrations", label: "Integration Centre" },
  { to: "/admin/role-permissions", label: "Role Permissions" },
  { to: "/admin/semesters", label: "Semester Management" },
  { to: "/admin/programme-accreditation", label: "Programme Accreditation" },
  { to: "/admin/credit-transfer", label: "Credit Transfer" },
  { to: "/admin/exam-security", label: "Exam Security" },
  { to: "/admin/similarity-checking", label: "Similarity Checking" },
  { to: "/admin/knowledge-base", label: "Knowledge Base" },
  { to: "/admin/notifications", label: "Notifications" },
  { to: "/admin/workflows", label: "Workflow Engine" },
  { to: "/admin/institutional-analytics", label: "Institutional Analytics" },
  { to: "/admin/decision-centre", label: "Executive Decision Centre" },
];

type DeptProgramme = { id: string; name: string; unitCount: number };
type Department = {
  id: string;
  name: string;
  roles?: string[];
  programmes?: DeptProgramme[];
  unitCount?: number;
};
type ProgrammeOption = { id: string; name: string };
type TaskRow = {
  id: string;
  title: string;
  status: string;
  dueDate: string | null;
  assignedToId: string;
};

export default function AdminDepartments() {
  const userName = useCurrentUserName();
  const [departments, setDepartments] = useState<Department[] | null>(null);
  const [deptName, setDeptName] = useState("");
  const [newDepartmentRoles, setNewDepartmentRoles] = useState<string[]>([]);
  const [staffRoles, setStaffRoles] = useState<string[]>([]);
  const [tasks, setTasks] = useState<TaskRow[] | null>(null);
  const [taskTitle, setTaskTitle] = useState("");
  const [assignedToId, setAssignedToId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  // LMS003 — editing a department and choosing the programmes it owns
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [pickedRoles, setPickedRoles] = useState<Set<string>>(new Set());
  const [allProgrammes, setAllProgrammes] = useState<ProgrammeOption[]>([]);

  function loadDepartments() {
    apiFetch<Department[]>("/departments")
      .then(setDepartments)
      .catch(() => setDepartments([]));
  }
  function loadTasks() {
    apiFetch<TaskRow[]>("/tasks/assigned-to-me")
      .then(setTasks)
      .catch(() => setTasks([]));
  }
  useEffect(() => {
    loadDepartments();
    loadTasks();
    apiFetch<ProgrammeOption[]>("/curriculum/programmes")
      .then(setAllProgrammes)
      .catch(() => setAllProgrammes([]));
    apiFetch<string[]>("/departments/role-catalog")
      .then(setStaffRoles)
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load staff roles."));
  }, []);

  function startEdit(d: Department) {
    setEditing(d.id);
    setEditName(d.name);
    setPicked(new Set((d.programmes ?? []).map((p) => p.id)));
    setPickedRoles(new Set(d.roles ?? []));
  }
  async function saveEdit(d: Department) {
    setError(null);
    try {
      if (editName.trim() !== d.name)
        await apiFetch(`/departments/${d.id}`, {
          method: "PATCH",
          body: JSON.stringify({ name: editName.trim() }),
        });
      await apiFetch(`/departments/${d.id}/programmes`, {
        method: "PUT",
        body: JSON.stringify({ programmeIds: [...picked] }),
      });
      await apiFetch(`/departments/${d.id}/roles`, {
        method: "PUT",
        body: JSON.stringify({ roles: [...pickedRoles] }),
      });
      setEditing(null);
      loadDepartments();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save department.");
    }
  }
  async function removeDepartment(d: Department) {
    if (!(await confirmAction(`Delete department "${d.name}"?`))) return;
    setError(null);
    try {
      await apiFetch(`/departments/${d.id}`, { method: "DELETE" });
      loadDepartments();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete department.");
    }
  }

  async function addDepartment(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/departments", {
        method: "POST",
        body: JSON.stringify({ name: deptName, roles: newDepartmentRoles }),
      });
      setDeptName("");
      setNewDepartmentRoles([]);
      loadDepartments();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create department.");
    }
  }

  async function addTask(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/tasks", {
        method: "POST",
        body: JSON.stringify({
          title: taskTitle,
          assignedToId,
          dueDate: dueDate ? new Date(dueDate).toISOString() : undefined,
        }),
      });
      setTaskTitle("");
      setAssignedToId("");
      setDueDate("");
      loadTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create task.");
    }
  }

  async function markDone(id: string) {
    try {
      await apiFetch(`/tasks/${id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: "done" }),
      });
      loadTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update task.");
    }
  }

  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Departments &amp; tasks</h1>
      {error && <p className="mt-4 text-sm text-navy-dark">{error}</p>}

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <PortalSection title="Departments">
          <ul className="divide-y divide-line">
            {departments?.map((d) => (
              <li key={d.id} className="py-3 text-sm">
                {editing === d.id ? (
                  <div className="space-y-2">
                    <input
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="input"
                      aria-label="Department name"
                    />
                    <fieldset className="max-h-40 space-y-1 overflow-auto rounded border border-line p-2">
                      <legend className="px-1 text-xs text-ink/55">
                        Programmes in this department
                      </legend>
                      {allProgrammes.map((p) => (
                        <label key={p.id} className="flex items-center gap-2 text-xs">
                          <input
                            type="checkbox"
                            checked={picked.has(p.id)}
                            onChange={(e) =>
                              setPicked((prev) => {
                                const n = new Set(prev);
                                if (e.target.checked) n.add(p.id);
                                else n.delete(p.id);
                                return n;
                              })
                            }
                          />
                          {p.name}
                        </label>
                      ))}
                      {allProgrammes.length === 0 && (
                        <p className="text-xs text-ink/50">No programmes found.</p>
                      )}
                    </fieldset>
                    <fieldset className="max-h-40 space-y-1 overflow-auto rounded border border-line p-2">
                      <legend className="px-1 text-xs text-ink/55">Staff roles in this department</legend>
                      {staffRoles.map((role) => (
                        <label key={role} className="flex items-center gap-2 text-xs">
                          <input
                            type="checkbox"
                            checked={pickedRoles.has(role)}
                            onChange={(e) =>
                              setPickedRoles((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(role);
                                else next.delete(role);
                                return next;
                              })
                            }
                          />
                          {role.replace(/_/g, " ")}
                        </label>
                      ))}
                      {staffRoles.length === 0 && (
                        <p className="text-xs text-ink/50">No staff roles found.</p>
                      )}
                    </fieldset>
                    <div className="flex gap-3">
                      <button
                        onClick={() => saveEdit(d)}
                        className="text-xs font-medium text-forest hover:underline"
                      >
                        Save
                      </button>
                      <button
                        onClick={() => setEditing(null)}
                        className="text-xs text-ink/55 hover:underline"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-medium">{d.name}</p>
                      <p className="text-xs text-ink/50">
                        {(d.programmes ?? []).length} programme(s) · {d.unitCount ?? 0} unit(s)
                        {(d.programmes ?? []).length > 0 &&
                          ` — ${(d.programmes ?? []).map((p) => p.name).join(", ")}`}
                      </p>
                      <p className="mt-1 text-xs text-ink/55">
                        Roles: {(d.roles ?? []).map((role) => role.replace(/_/g, " ")).join(", ") || "None assigned"}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-3">
                      <button
                        onClick={() => startEdit(d)}
                        className="text-xs font-medium text-forest hover:underline"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => removeDepartment(d)}
                        className="text-xs text-ink/55 hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                )}
              </li>
            ))}
            {departments && departments.length === 0 && (
              <p className="text-sm text-ink/50">No departments yet.</p>
            )}
          </ul>
          <form onSubmit={addDepartment} className="mt-4 space-y-3">
            <input
              aria-label="Department name"
              required
              minLength={2}
              value={deptName}
              onChange={(e) => setDeptName(e.target.value)}
              placeholder="Department name"
              className="input w-full"
            />
            <fieldset className="max-h-40 space-y-1 overflow-auto rounded border border-line p-2">
              <legend className="px-1 text-xs text-ink/55">Staff roles in this department</legend>
              {staffRoles.map((role) => (
                <label key={role} className="flex min-h-11 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={newDepartmentRoles.includes(role)}
                    onChange={(e) =>
                      setNewDepartmentRoles((previous) =>
                        e.target.checked
                          ? [...new Set([...previous, role])]
                          : previous.filter((item) => item !== role),
                      )
                    }
                  />
                  {role.replace(/_/g, " ")}
                </label>
              ))}
            </fieldset>
            <button type="submit" className="btn-secondary">
              Add department
            </button>
          </form>
        </PortalSection>

        <PortalSection title="Institutional tasks assigned to you">
          <ul className="divide-y divide-line">
            {tasks?.map((t) => (
              <li key={t.id} className="flex items-center justify-between py-3 text-sm">
                <div>
                  <p>{t.title}</p>
                  {t.dueDate && (
                    <p className="text-xs text-ink/45">
                      Due {new Date(t.dueDate).toLocaleDateString()}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={t.status === "done" ? "ok" : "warn"}>
                    {t.status.replace("_", " ")}
                  </Badge>
                  {t.status !== "done" && (
                    <button
                      onClick={() => markDone(t.id)}
                      className="text-xs font-medium text-forest hover:underline"
                    >
                      Mark done
                    </button>
                  )}
                </div>
              </li>
            ))}
            {tasks && tasks.length === 0 && (
              <p className="text-sm text-ink/50">Nothing assigned to you.</p>
            )}
          </ul>

          <form onSubmit={addTask} className="mt-4 space-y-2">
            <input
              aria-label="Task title"
              required
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="Task title"
              className="input"
            />
            <input
              aria-label="Assign to (user ID)"
              required
              value={assignedToId}
              onChange={(e) => setAssignedToId(e.target.value)}
              placeholder="Assign to (user ID)"
              className="input"
            />
            <input
              aria-label="Due date"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="input"
            />
            <button type="submit" className="btn-secondary w-full justify-center">
              Create task
            </button>
          </form>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
