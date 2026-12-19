// A42 ACC019 — any signed-in user can report a barrier; the report is triaged and tracked until fixed, and the reporter is told when it is.
import { useEffect, useState } from "react";
import { apiFetch } from "../lib/api";

type Mine = {
  id: string;
  page: string;
  category: string;
  severity: string;
  status: string;
  resolutionNote: string | null;
  createdAt: string;
};
const CATS: [string, string][] = [
  ["keyboard", "Cannot use with a keyboard"],
  ["screen_reader", "Screen reader problem"],
  ["contrast", "Hard to read (colour or contrast)"],
  ["captions", "Missing captions or transcript"],
  ["text_size", "Text size or spacing"],
  ["motion", "Too much movement"],
  ["forms", "A form is hard to complete"],
  ["document", "A document is not accessible"],
  ["other", "Something else"],
];

export default function ReportAccessibilityIssue({ defaultPage = "" }: { defaultPage?: string }) {
  const [page, setPage] = useState(
    defaultPage ||
      (typeof window !== "undefined"
        ? (new URLSearchParams(window.location.search).get("report") ?? "")
        : ""),
  );
  const [category, setCategory] = useState("keyboard");
  const [description, setDescription] = useState("");
  const [tech, setTech] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState<Mine[]>([]);
  const load = () =>
    apiFetch<Mine[]>("/registry-acc42/issues/mine")
      .then(setMine)
      .catch(() => undefined);
  useEffect(() => {
    void load();
  }, []);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      const r = await apiFetch<{ severity: string }>("/registry-acc42/issues", {
        method: "POST",
        body: JSON.stringify({ page, category, description, assistiveTech: tech || undefined }),
      });
      setMsg(
        `Thank you. Your report was received and rated ${r.severity}. We will tell you when it is fixed.`,
      );
      setDescription("");
      void load();
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <form onSubmit={send} className="grid gap-3">
        <label className="block text-sm font-medium">
          Page or lesson
          <input
            required
            value={page}
            onChange={(e) => setPage(e.target.value)}
            className="input mt-1"
          />
        </label>
        <label className="block text-sm font-medium">
          What kind of problem?
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="input mt-1"
          >
            {CATS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium">
          What happened?
          <textarea
            required
            minLength={10}
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="input mt-1"
          />
        </label>
        <label className="block text-sm font-medium">
          Assistive technology you use (optional)
          <input value={tech} onChange={(e) => setTech(e.target.value)} className="input mt-1" />
        </label>
        <div>
          <button disabled={busy} className="btn-primary disabled:opacity-50">
            {busy ? "Sending…" : "Send report"}
          </button>
        </div>
        <p role="status" aria-live="polite" className="text-sm text-forest">
          {msg}
        </p>
        {err && (
          <p role="alert" className="text-sm text-red-700">
            {err}
          </p>
        )}
      </form>
      {mine.length > 0 && (
        <div>
          <h3 className="font-semibold">Your reports</h3>
          <ul className="mt-2 divide-y divide-line border border-line text-sm">
            {mine.map((m) => (
              <li key={m.id} className="p-3">
                <strong>{m.page}</strong> · {m.category.replace("_", " ")} ·{" "}
                <span>Status: {m.status.replace("_", " ")}</span>
                {m.resolutionNote && <div className="text-ink/70">{m.resolutionNote}</div>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
