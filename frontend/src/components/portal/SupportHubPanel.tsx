// A41 WEL002/003/004/005/015 — a learner can tell staff privately where learning is hard, follow short self-help guides and open study resources. Reports go to the people the learner's confidentiality choice allows, never to classmates.
import { useEffect, useState } from "react";
import { apiFetch } from "../../lib/api";
type Guide = { id: string; title: string; summary: string; steps: number };
type Report = { id: string; category: string; status: string; createdAt: string };
export default function SupportHubPanel({ courseId }: { courseId?: string }) {
  const [cats, setCats] = useState<string[]>([]),
    [guides, setGuides] = useState<Guide[]>([]),
    [mine, setMine] = useState<Report[]>([]),
    [f, setF] = useState({ category: "comprehension", severity: "medium", description: "" }),
    [msg, setMsg] = useState(""),
    [open, setOpen] = useState<{
      id: string;
      title: string;
      steps: { n: number; text: string; done: boolean }[];
    } | null>(null);
  const load = () => {
    apiFetch<string[]>("/registry-wel41/difficulty/categories")
      .then(setCats)
      .catch(() => undefined);
    apiFetch<Guide[]>("/registry-wel41/guides")
      .then(setGuides)
      .catch(() => undefined);
    apiFetch<Report[]>("/registry-wel41/difficulty/mine")
      .then(setMine)
      .catch(() => undefined);
  };
  useEffect(load, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    try {
      await apiFetch("/registry-wel41/difficulty", {
        method: "POST",
        body: JSON.stringify({ ...f, courseId }),
      });
      setF({ ...f, description: "" });
      setMsg("Sent. Someone will reply to you here.");
      load();
    } catch (er) {
      setMsg(er instanceof Error ? er.message : "Could not send.");
    }
  }
  async function show(id: string) {
    try {
      setOpen(await apiFetch(`/registry-wel41/guides/${id}`));
    } catch (er) {
      setMsg(er instanceof Error ? er.message : "Could not open the guide.");
    }
  }
  return (
    <section
      aria-label="Support and study help"
      className="rounded-sm border border-line p-4 space-y-3"
    >
      <h2 className="font-semibold">Support and study help</h2>
      <form onSubmit={submit} className="space-y-2">
        <h3 className="font-medium">Finding something hard?</h3>
        <div className="flex gap-2">
          <label className="text-sm">
            What kind{" "}
            <select
              value={f.category}
              onChange={(e) => setF({ ...f, category: e.target.value })}
              className="rounded-sm border border-line"
            >
              {cats.map((c) => (
                <option key={c} value={c}>
                  {c.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            How much{" "}
            <select
              value={f.severity}
              onChange={(e) => setF({ ...f, severity: e.target.value })}
              className="rounded-sm border border-line"
            >
              <option value="low">A little</option>
              <option value="medium">Quite a lot</option>
              <option value="high">I am struggling</option>
            </select>
          </label>
        </div>
        <label className="block text-sm">
          Tell us what is happening
          <textarea
            required
            minLength={10}
            value={f.description}
            onChange={(e) => setF({ ...f, description: e.target.value })}
            className="mt-1 w-full rounded-sm border border-line p-2"
            rows={3}
          />
        </label>
        <button className="rounded-sm bg-slate-900 px-3 py-1 text-white">Send privately</button>
      </form>
      {msg && (
        <p role="status" className="text-sm">
          {msg}
        </p>
      )}
      {mine.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm">My reports ({mine.length})</summary>
          <ul className="text-sm">
            {mine.map((r) => (
              <li key={r.id}>
                {r.category.replace(/_/g, " ")} — {r.status}
              </li>
            ))}
          </ul>
        </details>
      )}
      {guides.length > 0 && (
        <div>
          <h3 className="font-medium">Self-help guides</h3>
          <ul className="text-sm">
            {guides.map((g) => (
              <li key={g.id}>
                <button className="underline" onClick={() => show(g.id)}>
                  {g.title}
                </button>{" "}
                — {g.summary} ({g.steps} steps)
              </li>
            ))}
          </ul>
        </div>
      )}
      {open && (
        <div className="rounded border border-line p-2">
          <h4 className="font-medium">{open.title}</h4>
          <ol className="list-decimal pl-5 text-sm">
            {open.steps.map((s) => (
              <li key={s.n}>
                <label>
                  <input
                    type="checkbox"
                    checked={s.done}
                    onChange={() =>
                      apiFetch(`/registry-wel41/guides/${open.id}/step`, {
                        method: "POST",
                        body: JSON.stringify({ n: s.n, done: !s.done }),
                      })
                        .then(() => show(open.id))
                        .catch(() => undefined)
                    }
                  />{" "}
                  {s.text}
                </label>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
