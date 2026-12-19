// A31 LIVE004/011/012/018/019/025/039 — trainer controls for one session: co-hosts, raised hands, removal, recording publication, changes, lesson links.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../../lib/api";
import { confirmAction } from "../../lib/confirmAction";

type Props = { sessionId: string; status: string; hasRecording: boolean };
type Hand = { userId: string; name: string; position: number };
type Policy = {
  access: string;
  publishedAt: string | null;
  unpublishedAt: string | null;
  expiresAt: string | null;
} | null;
type Change = { id: string; fromAt: string; toAt: string; reason: string | null };

export default function LiveSessionOpsPanel({ sessionId, status, hasRecording }: Props) {
  const [co, setCo] = useState<{ id: string; email: string }[]>([]);
  const [hands, setHands] = useState<Hand[]>([]);
  const [policy, setPolicy] = useState<Policy>(null);
  const [changes, setChanges] = useState<Change[]>([]);
  const [f, setF] = useState({ cohost: "", remove: "", reason: "", lesson: "", access: "course" });
  const [err, setErr] = useState<string | null>(null);
  const base = `/live-ops/${sessionId}`;
  const load = useCallback(async () => {
    try {
      const [c, h, p, ch] = await Promise.all([
        apiFetch<typeof co>(`${base}/cohosts`),
        apiFetch<{ queue?: Hand[] }>(`${base}/hands`),
        apiFetch<Policy>(`${base}/recording/policy`),
        apiFetch<Change[]>(`${base}/changes`),
      ]);
      setCo(c);
      setHands(h.queue ?? []);
      setPolicy(p);
      setChanges(ch);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load.");
    }
  }, [base]);
  useEffect(() => {
    void load();
    if (status !== "LIVE") return;
    const t = setInterval(() => void load(), 15000);
    return () => clearInterval(t);
  }, [load, status]);
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "That did not work.");
    }
  };
  const send = (path: string, method: string, body?: unknown) =>
    apiFetch(`${base}/${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
  const published = !!policy?.publishedAt && !policy.unpublishedAt;
  return (
    <details className="mt-2 text-xs">
      <summary className="cursor-pointer text-navy">
        Session controls
        {hands.length ? ` · ${hands.length} hand${hands.length === 1 ? "" : "s"} up` : ""}
      </summary>
      {err && (
        <p role="alert" className="text-red-700">
          {err}
        </p>
      )}
      <div className="mt-1 grid gap-2">
        <section aria-label="Raised hands">
          <strong>Raised hands</strong>
          <ol className="list-decimal pl-4">
            {hands.map((h) => (
              <li key={h.userId}>
                {h.name}{" "}
                <button
                  className="underline"
                  onClick={() => void act(() => send(`hands/${h.userId}`, "DELETE"))}
                >
                  Lower
                </button>
              </li>
            ))}
            {hands.length === 0 && <li className="list-none text-ink/50">None.</li>}
          </ol>
        </section>
        <section aria-label="Co-hosts">
          <strong>Co-hosts</strong>
          <ul>
            {co.map((c) => (
              <li key={c.id}>
                {c.email}{" "}
                <button
                  className="underline"
                  onClick={() => void act(() => send(`cohosts/${c.id}`, "DELETE"))}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <div className="flex gap-1">
            <input
              className="input py-1"
              aria-label="Co-host user ID"
              placeholder="User ID"
              value={f.cohost}
              onChange={(e) => setF({ ...f, cohost: e.target.value })}
            />
            <button
              className="btn-secondary"
              onClick={() =>
                void act(() =>
                  send("cohosts", "POST", { userId: f.cohost.trim() }).then(() =>
                    setF({ ...f, cohost: "" }),
                  ),
                )
              }
            >
              Add
            </button>
          </div>
        </section>
        <section aria-label="Remove a participant">
          <strong>Remove a participant</strong>
          <div className="flex flex-wrap gap-1">
            <input
              className="input py-1"
              aria-label="Participant user ID"
              placeholder="User ID"
              value={f.remove}
              onChange={(e) => setF({ ...f, remove: e.target.value })}
            />
            <input
              className="input py-1"
              aria-label="Reason"
              placeholder="Reason"
              value={f.reason}
              onChange={(e) => setF({ ...f, reason: e.target.value })}
            />
            <button
              className="btn-secondary"
              onClick={async () => {
                if (
                  await confirmAction(
                    "Remove this person from the session? They will not be able to rejoin.",
                  )
                )
                  await act(() =>
                    send("remove", "POST", { userId: f.remove.trim(), reason: f.reason }).then(() =>
                      setF({ ...f, remove: "", reason: "" }),
                    ),
                  );
              }}
            >
              Remove
            </button>
          </div>
        </section>
        {status === "ENDED" && (
          <section aria-label="Recording">
            <strong>Recording</strong>
            {!hasRecording ? (
              <p className="text-ink/50">Add the recording first.</p>
            ) : (
              <div className="flex flex-wrap items-center gap-1">
                <span>
                  {published
                    ? `Published (${policy?.access === "course" ? "course" : "staff only"})`
                    : "Not published"}
                </span>
                <select
                  className="input py-1"
                  aria-label="Who can watch"
                  value={f.access}
                  onChange={(e) => setF({ ...f, access: e.target.value })}
                >
                  <option value="course">Enrolled students</option>
                  <option value="staff_only">Staff only</option>
                </select>
                <button
                  className="btn-secondary"
                  onClick={() =>
                    void act(() => send("recording/publish", "POST", { access: f.access }))
                  }
                >
                  {published ? "Update" : "Publish"}
                </button>
                {published && (
                  <button
                    className="underline"
                    onClick={() => void act(() => send("recording/unpublish", "POST"))}
                  >
                    Unpublish
                  </button>
                )}
              </div>
            )}
          </section>
        )}
        <section aria-label="Linked lesson">
          <strong>Link to a lesson</strong>
          <div className="flex gap-1">
            <input
              className="input py-1"
              aria-label="Lesson ID"
              placeholder="Lesson ID"
              value={f.lesson}
              onChange={(e) => setF({ ...f, lesson: e.target.value })}
            />
            <button
              className="btn-secondary"
              onClick={() =>
                void act(() =>
                  send("lessons", "POST", { lessonId: f.lesson.trim() }).then(() =>
                    setF({ ...f, lesson: "" }),
                  ),
                )
              }
            >
              Link
            </button>
          </div>
        </section>
        {changes.length > 0 && (
          <section aria-label="Schedule changes">
            <strong>Schedule changes</strong>
            <ul>
              {changes.map((c) => (
                <li key={c.id}>
                  {new Date(c.fromAt).toLocaleString()} → {new Date(c.toAt).toLocaleString()}
                  {c.reason ? ` · ${c.reason}` : ""}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </details>
  );
}
