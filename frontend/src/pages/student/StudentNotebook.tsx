import { confirmAction } from "../../lib/confirmAction"; // A30 UX003
import { FormEvent, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";

const links = [
  { to: "/student/dashboard", label: "Dashboard" },
  { to: "/student/profile", label: "My Profile" },
  { to: "/student/id-card", label: "Digital ID" },
  { to: "/student/roadmap", label: "Programme Roadmap" },
  { to: "/student/courses", label: "My Courses" },
  { to: "/student/assignments", label: "Assignment Centre" },
  { to: "/student/exams", label: "Assessment Centre" },
  { to: "/student/alerts", label: "Academic Alerts" },
  { to: "/student/notebook", label: "Knowledge Notebook" },
  { to: "/student/portfolio", label: "Digital Portfolio" },
  { to: "/student/advisor", label: "AI Study Advisor" },
  { to: "/student/letters", label: "Official Letters" },
  { to: "/student/receipts", label: "Payment Receipts" },
  { to: "/student/research", label: "Research Workspace" },
  { to: "/student/messages", label: "Messages & Office Hours" },
  { to: "/student/forums", label: "Discussion Forums" },
  { to: "/student/timetable", label: "Timetable" },
  { to: "/student/attendance", label: "Attendance" },
  { to: "/student/achievements", label: "Achievements" },
  { to: "/student/library", label: "Digital Library" },
  { to: "/student/tutor", label: "AI Tutor" },
  { to: "/student/career", label: "Career Services" },
  { to: "/student/job-matches", label: "Job Matches" },
  { to: "/student/simulation", label: "Business Simulation Lab" },
  { to: "/student/virtual-lab", label: "Virtual Business Lab" },
  { to: "/student/viva", label: "AI Viva Practice" },
  { to: "/student/passport", label: "Competency Passport" },
  { to: "/student/grades", label: "Grades & Transcript" },
  { to: "/student/appeals", label: "Appeals" },
  { to: "/student/fees", label: "Fees" },
  { to: "/student/attachment", label: "Industrial Attachment" },
  { to: "/student/graduation", label: "Graduation Status" },
  { to: "/student/wellbeing", label: "Counselling & Support" },
  { to: "/student/events", label: "Clubs & Events" },
  { to: "/student/support", label: "Support" },
  { to: "/student/accessibility", label: "Accessibility Settings" },
  { to: "/student/credit-transfer", label: "Credit Transfer" },
  { to: "/student/tutor-sessions", label: "Tutor Session History" },
];

type Entry = { id: string; title: string; content: string; sourceType: string; createdAt: string };

export default function StudentNotebook() {
  const userName = useCurrentUserName();
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<{ id: string; title: string; content: string } | null>(
    null,
  );

  function load() {
    apiFetch<Entry[]>(`/me/notebook${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`)
      .then(setEntries)
      .catch(() => setEntries([]));
  }
  useEffect(load, [q]);

  async function saveEdit() {
    if (!editing) return;
    try {
      await apiFetch(`/me/notebook/${editing.id}`, {
        method: "PATCH",
        body: JSON.stringify({ title: editing.title, content: editing.content }),
      });
      setEditing(null);
      setError(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that change.");
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    try {
      await apiFetch("/me/notebook", { method: "POST", body: JSON.stringify({ title, content }) });
      setTitle("");
      setContent("");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that note.");
    }
  }

  async function remove(id: string) {
    if (!(await confirmAction("Delete this note? This cannot be undone."))) return;
    await apiFetch(`/me/notebook/${id}`, { method: "DELETE" }).catch(() => undefined);
    load();
  }

  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Knowledge notebook</h1>
      <p className="mt-2 max-w-prose text-sm text-ink/60">
        Your own notes, plus anything you've saved from the AI tutor. Only you can see this — it
        isn't part of any academic record.
      </p>

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <PortalSection title="Add a note">
          <form onSubmit={add} className="space-y-3">
            <input
              aria-label="Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title"
              className="input"
            />
            <textarea
              aria-label="Note content…"
              rows={5}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Note content…"
              className="input"
            />
            <button type="submit" className="btn-primary">
              Save note
            </button>
          </form>
          {error && <p className="mt-2 text-xs text-navy-dark">{error}</p>}
        </PortalSection>

        <PortalSection title="Your notes">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search your notes"
            aria-label="Search your notes"
            className="input mb-3"
          />
          {entries && entries.length === 0 && (
            <p className="text-sm text-ink/50">
              {q.trim() ? "No notes match that search." : "No notes yet."}
            </p>
          )}
          <ul className="divide-y divide-line">
            {entries?.map((n) => (
              <li key={n.id} className="py-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="font-medium text-sm">{n.title}</p>
                  <div className="flex items-center gap-2">
                    {n.sourceType === "ai_tutor" && <Badge tone="neutral">AI tutor</Badge>}
                    <button
                      onClick={() => setEditing({ id: n.id, title: n.title, content: n.content })}
                      className="text-xs text-navy-dark underline decoration-dotted"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => remove(n.id)}
                      className="text-xs text-navy-dark underline decoration-dotted"
                    >
                      Delete
                    </button>
                  </div>
                </div>
                {editing?.id === n.id ? (
                  <div className="mt-2 space-y-2">
                    <input
                      value={editing.title}
                      onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                      className="input"
                      aria-label="Title"
                    />
                    <textarea
                      rows={5}
                      value={editing.content}
                      onChange={(e) => setEditing({ ...editing, content: e.target.value })}
                      className="input"
                      aria-label="Content"
                    />
                    <div className="flex gap-2">
                      <button onClick={saveEdit} className="btn-primary px-3 py-1 text-xs">
                        Save
                      </button>
                      <button onClick={() => setEditing(null)} className="text-xs underline">
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="mt-1 whitespace-pre-line text-sm text-ink/65">{n.content}</p>
                )}
                <p className="mt-1 text-xs text-ink/40">
                  {new Date(n.createdAt).toLocaleDateString()}
                </p>
              </li>
            ))}
          </ul>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
