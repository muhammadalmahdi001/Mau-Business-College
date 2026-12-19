import { confirmAction } from "../../lib/confirmAction"; // A30 UX003
import RelatedTools from "../../components/portal/RelatedTools";
import { FormEvent, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import {
  apiFetch,
  openPortfolioFile,
  uploadPortfolioFile,
  useCurrentUserName,
} from "../../lib/api";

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

type Item = {
  id: string;
  title: string;
  description: string | null;
  category: string;
  linkUrl: string | null;
  addedAt: string;
  reviewStatus?: string;
  reviewNote?: string | null;
  competencyId?: string | null;
  verification?: string;
  files?: { assetId: string; name: string }[];
  fileAssetIds?: string[];
};
const categories = [
  "project",
  "competency",
  "badge",
  "research",
  "attachment",
  "reflection",
  "other",
] as const;
const STATUS_LABEL: Record<string, string> = {
  draft: "Not sent for review",
  submitted: "Waiting for review",
  approved: "Approved",
  changes_requested: "Changes requested",
};
const VERIFY_LABEL: Record<string, string> = {
  unverified: "Evidence not verified",
  verified: "Evidence verified",
  unverifiable: "Evidence could not be verified",
  rejected: "Evidence rejected",
};

export default function StudentPortfolio() {
  const userName = useCurrentUserName();
  const [items, setItems] = useState<Item[] | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<(typeof categories)[number]>("project");
  const [linkUrl, setLinkUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [comps, setComps] = useState<{ id: string; name: string }[]>([]);
  const [competencyId, setCompetencyId] = useState("");
  useEffect(() => {
    apiFetch<{ competencyId: string; competency: { name: string } }[]>("/competency/passport/mine")
      .then((r) => setComps(r.map((x) => ({ id: x.competencyId, name: x.competency.name }))))
      .catch(() => setComps([]));
  }, []);
  const [fileIds, setFileIds] = useState<{ id: string; name: string }[]>([]);
  const [uploading, setUploading] = useState(false);

  async function attach(file: File | undefined) {
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const up = await uploadPortfolioFile(file);
      setFileIds((f) => [...f, { id: up.id, name: up.name }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The upload failed. Please try again.");
    } finally {
      setUploading(false);
    }
  }

  async function sendForReview(id: string) {
    setError(null);
    try {
      await apiFetch(`/portfolio-review/items/${id}/submit`, { method: "POST" });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send that item for review.");
    }
  }

  function load() {
    apiFetch<Item[]>("/me/portfolio")
      .then(setItems)
      .catch(() => setItems([]));
  }
  useEffect(load, []);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setError(null);
    try {
      await apiFetch("/me/portfolio", {
        method: "POST",
        body: JSON.stringify({
          title,
          description: description || undefined,
          category,
          linkUrl: linkUrl || undefined,
          fileAssetIds: fileIds.length ? fileIds.map((f) => f.id) : undefined,
          competencyId: competencyId || undefined,
        }),
      });
      setTitle("");
      setDescription("");
      setLinkUrl("");
      setFileIds([]);
      setCompetencyId("");
      load();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not add that item — check the link is a valid URL.",
      );
    }
  }

  const [editing, setEditing] = useState<{
    id: string;
    title: string;
    description: string;
    linkUrl: string;
  } | null>(null);
  async function saveEdit() {
    if (!editing) return;
    setError(null);
    try {
      await apiFetch(`/me/portfolio/${editing.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: editing.title,
          description: editing.description || null,
          linkUrl: editing.linkUrl || null,
        }),
      });
      setEditing(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that change.");
    }
  }

  async function remove(id: string) {
    if (!(await confirmAction("Remove this item from your portfolio? This cannot be undone.")))
      return;
    await apiFetch(`/me/portfolio/${id}`, { method: "DELETE" }).catch(() => undefined);
    load();
  }

  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Digital portfolio</h1>
      <p className="mt-2 max-w-prose text-sm text-ink/60">
        Curate your own showcase of work — projects, research, badges, attachment outcomes — to
        share with employers or keep for yourself. This is display only; it doesn't create or change
        any academic record.
      </p>

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <PortalSection title="Add an item">
          <form onSubmit={add} className="space-y-3">
            <input
              aria-label="Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title"
              className="input"
            />
            <select
              aria-label="Category"
              value={category}
              onChange={(e) => setCategory(e.target.value as typeof category)}
              className="input"
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <textarea
              aria-label="Description (optional)"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Description (optional)"
              className="input"
            />
            <input
              aria-label="Link (optional)"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="Link (optional)"
              className="input"
            />
            {comps.length > 0 && (
              <select
                value={competencyId}
                onChange={(e) => setCompetencyId(e.target.value)}
                className="input"
                aria-label="Competency section"
              >
                <option value="">No competency section</option>
                {comps.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            <label className="block text-xs text-ink/60">
              Evidence file (optional, up to 5)
              <input
                type="file"
                disabled={uploading || fileIds.length >= 5}
                onChange={(e) => {
                  attach(e.target.files?.[0]);
                  e.target.value = "";
                }}
                className="mt-1 block w-full text-xs"
              />
            </label>
            {fileIds.length > 0 && (
              <p className="text-xs text-ink/70">
                Attached: {fileIds.map((f) => f.name).join(", ")}
              </p>
            )}
            {uploading && (
              <p className="text-xs text-ink/60" role="status">
                Uploading…
              </p>
            )}
            <button type="submit" className="btn-primary">
              Add to portfolio
            </button>
          </form>
          {error && <p className="mt-2 text-xs text-navy-dark">{error}</p>}
        </PortalSection>

        <PortalSection title="Your portfolio">
          {items && items.length === 0 && <p className="text-sm text-ink/50">Nothing added yet.</p>}
          <ul className="divide-y divide-line">
            {items?.map((it) => (
              <li key={it.id} className="py-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="font-medium text-sm">{it.title}</p>
                  <div className="flex items-center gap-2">
                    <Badge tone="neutral">{it.category}</Badge>
                    {it.competencyId && comps.find((c) => c.id === it.competencyId) && (
                      <Badge tone="neutral">
                        {comps.find((c) => c.id === it.competencyId)!.name}
                      </Badge>
                    )}
                    <button
                      onClick={() =>
                        setEditing({
                          id: it.id,
                          title: it.title,
                          description: it.description ?? "",
                          linkUrl: it.linkUrl ?? "",
                        })
                      }
                      className="text-xs text-navy-dark underline decoration-dotted"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => remove(it.id)}
                      className="text-xs text-navy-dark underline decoration-dotted"
                    >
                      Remove
                    </button>
                  </div>
                </div>
                {editing?.id === it.id && (
                  <div className="mt-2 space-y-2">
                    <input
                      value={editing.title}
                      onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                      className="input"
                      aria-label="Title"
                    />
                    <textarea
                      rows={3}
                      value={editing.description}
                      onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                      className="input"
                      aria-label="Description"
                    />
                    <input
                      value={editing.linkUrl}
                      onChange={(e) => setEditing({ ...editing, linkUrl: e.target.value })}
                      className="input"
                      aria-label="Link"
                      placeholder="https://…"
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
                )}
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                  <Badge tone="neutral">
                    {STATUS_LABEL[it.reviewStatus ?? "draft"] ?? it.reviewStatus}
                  </Badge>
                  {(it.linkUrl || (it.files?.length ?? 0) > 0) && (
                    <Badge tone="neutral">
                      {VERIFY_LABEL[it.verification ?? "unverified"] ?? it.verification}
                    </Badge>
                  )}
                  {(it.reviewStatus === "draft" ||
                    it.reviewStatus === "changes_requested" ||
                    !it.reviewStatus) && (
                    <button
                      type="button"
                      onClick={() => sendForReview(it.id)}
                      className="text-navy-dark underline decoration-dotted"
                    >
                      Send for review
                    </button>
                  )}
                </div>
                {it.reviewStatus === "changes_requested" && it.reviewNote && (
                  <p className="mt-1 text-xs text-navy-dark">Reviewer: {it.reviewNote}</p>
                )}
                {(it.files?.length ?? 0) > 0 && (
                  <p className="mt-1 flex flex-wrap gap-3 text-xs">
                    {it.files!.map((f) => (
                      <button
                        key={f.assetId}
                        type="button"
                        className="text-navy underline"
                        onClick={() =>
                          openPortfolioFile(f.assetId).catch((e) =>
                            setError(e instanceof Error ? e.message : "Could not open the file."),
                          )
                        }
                      >
                        {f.name}
                      </button>
                    ))}
                  </p>
                )}
                {editing?.id !== it.id && it.description && (
                  <p className="mt-1 whitespace-pre-line text-sm text-ink/65">{it.description}</p>
                )}
                {it.linkUrl && /^https?:\/\//i.test(it.linkUrl) && (
                  <a
                    href={it.linkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 block text-xs text-navy underline"
                  >
                    {it.linkUrl}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </PortalSection>
      </div>
      <RelatedTools area="portfolio" />
    </PortalShell>
  );
}
