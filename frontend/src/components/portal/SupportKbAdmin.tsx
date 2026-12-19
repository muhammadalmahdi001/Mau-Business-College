import { useEffect, useState } from "react";
import { apiFetch } from "../../lib/api";
import FormField from "./FormField"; // A30 UX004
import { splitServerError } from "../../lib/field-errors";
import ConfirmDialog from "./ConfirmDialog";

type Art = {
  id: string;
  title: string;
  body: string;
  category: string;
  tags: string[];
  published: boolean;
  helpful: number;
  notHelpful: number;
  views: number;
};

// A30 SUP022 — staff editor for support help articles; also lists articles students rate unhelpful.
export default function SupportKbAdmin() {
  const [data, setData] = useState<{ articles: Art[]; weak: Art[] } | null>(null);
  const [form, setForm] = useState({
    id: "",
    title: "",
    body: "",
    category: "general",
    tags: "",
    published: true,
  });
  const [error, setError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<Art | null>(null);
  const [bridge, setBridge] = useState<{
    configured: boolean;
    inbound: boolean;
    outbound: boolean;
    url: string | null;
  } | null>(null);
  useEffect(() => {
    apiFetch<typeof bridge>("/support-kb/bridge/status")
      .then(setBridge)
      .catch(() => setBridge(null));
  }, []);

  function load() {
    apiFetch<{ articles: Art[]; weak: Art[] }>("/support-kb/manage")
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load articles."));
  }
  useEffect(load, []);

  async function save() {
    setError(null);
    try {
      await apiFetch("/support-kb/manage", {
        method: "POST",
        body: JSON.stringify({
          id: form.id || undefined,
          title: form.title,
          body: form.body,
          category: form.category,
          tags: form.tags.split(","),
          published: form.published,
        }),
      });
      setForm({ id: "", title: "", body: "", category: "general", tags: "", published: true });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    }
  }
  async function remove() {
    if (!toDelete) return;
    try {
      await apiFetch(`/support-kb/manage/${toDelete.id}`, { method: "DELETE" });
      setToDelete(null);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete.");
      setToDelete(null);
    }
  }

  return (
    <div>
      {bridge && (
        <p className="mb-4 text-xs text-ink/60">
          Shared support service:{" "}
          {bridge.configured
            ? `receiving enabled${bridge.outbound ? `, sending to ${bridge.url}` : ", sending off (no SUPPORT_BRIDGE_URL)"}`
            : "not configured (set SUPPORT_BRIDGE_SECRET to turn it on)"}
          .
        </p>
      )}
      <div className="grid gap-2">
        {(() => {
          const where = splitServerError(error, {
            "kb-title": ["title"],
            "kb-body": ["article", "help"],
          });
          return (
            <>
              <FormField
                id="kb-title"
                label="Title"
                required
                error={where.field === "kb-title" ? (error ?? undefined) : undefined}
              >
                {(f) => (
                  <input
                    {...f}
                    className="rounded border border-line px-2 py-1 text-sm"
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                  />
                )}
              </FormField>
              <FormField
                id="kb-body"
                label="Help text"
                required
                error={where.field === "kb-body" ? (error ?? undefined) : undefined}
              >
                {(f) => (
                  <textarea
                    {...f}
                    className="rounded border border-line px-2 py-1 text-sm"
                    rows={4}
                    value={form.body}
                    onChange={(e) => setForm({ ...form, body: e.target.value })}
                  />
                )}
              </FormField>
              {where.form && (
                <p role="alert" className="text-sm text-red-700">
                  {where.form}
                </p>
              )}
            </>
          );
        })()}
        <div className="flex gap-2">
          <select
            aria-label="Category"
            className="rounded border border-line px-2 py-1 text-sm"
            value={form.category}
            onChange={(e) => setForm({ ...form, category: e.target.value })}
          >
            {["general", "technical", "academic", "finance", "exams"].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <input
            aria-label="Tags"
            className="flex-1 rounded border border-line px-2 py-1 text-sm"
            placeholder="tags, comma separated"
            value={form.tags}
            onChange={(e) => setForm({ ...form, tags: e.target.value })}
          />
          <label className="text-xs">
            <input
              type="checkbox"
              checked={form.published}
              onChange={(e) => setForm({ ...form, published: e.target.checked })}
            />{" "}
            Published
          </label>
        </div>
        <button
          onClick={save}
          className="justify-self-start rounded bg-navy px-3 py-1 text-sm text-white"
        >
          {form.id ? "Update article" : "Add article"}
        </button>
      </div>
      {data && data.weak.length > 0 && (
        <p className="mt-4 text-xs text-gold-dark">
          Needs rewriting (rated unhelpful more than helpful):{" "}
          {data.weak.map((w) => w.title).join("; ")}
        </p>
      )}
      <ul className="mt-4 divide-y divide-line">
        {data?.articles.map((a) => (
          <li key={a.id} className="flex items-center justify-between py-2 text-sm">
            <span>
              {a.title}{" "}
              <span className="text-xs text-ink/45">
                {a.published ? "published" : "draft"} · {a.helpful}↑ {a.notHelpful}↓ · {a.views}{" "}
                views
              </span>
            </span>
            <span className="flex gap-3 text-xs">
              <button
                className="text-navy hover:underline"
                onClick={() =>
                  setForm({
                    id: a.id,
                    title: a.title,
                    body: a.body,
                    category: a.category,
                    tags: a.tags.join(", "),
                    published: a.published,
                  })
                }
              >
                Edit
              </button>
              <button className="text-red-700 hover:underline" onClick={() => setToDelete(a)}>
                Delete
              </button>
            </span>
          </li>
        ))}
      </ul>
      {toDelete && (
        <ConfirmDialog
          open
          danger
          title="Delete article?"
          confirmLabel="Delete"
          onConfirm={remove}
          onCancel={() => setToDelete(null)}
        >
          “{toDelete.title}” will be removed for everyone.
        </ConfirmDialog>
      )}
    </div>
  );
}
