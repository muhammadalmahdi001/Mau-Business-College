import { useEffect, useState } from "react";
import { apiFetch } from "../../lib/api";

// A6b (CNT026/CNT027) — a trainer chooses whether learners must take this course's lessons in order.
// When on, a learner can only open and complete a lesson once every earlier lesson is complete.

export default function LessonSequencingPanel({ courseId }: { courseId: string }) {
  const [sequential, setSequential] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setSequential(null);
    setMsg(null);
    apiFetch<{ sequential: boolean }>(`/content/courses/${courseId}/sequencing`)
      .then((r) => setSequential(r.sequential))
      .catch((e) =>
        setMsg({
          ok: false,
          text: e instanceof Error ? e.message : "Could not load the lesson order setting.",
        }),
      );
  }, [courseId]);

  async function change(next: boolean) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await apiFetch<{ sequential: boolean }>(`/content/courses/${courseId}/sequencing`, {
        method: "PUT",
        body: JSON.stringify({ sequential: next }),
      });
      setSequential(r.sequential);
      setMsg({
        ok: true,
        text: r.sequential
          ? "Learners must now complete lessons in order."
          : "Learners can open lessons in any order.",
      });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Could not save." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="mt-3 max-w-md border border-line bg-white p-3 text-sm"
      aria-label="Lesson order"
    >
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          className="mt-1"
          checked={!!sequential}
          disabled={sequential === null || busy}
          onChange={(e) => void change(e.target.checked)}
        />
        <span>
          <span className="font-medium text-ink/80">Learners must take lessons in order</span>
          <span className="block text-xs text-ink/60">
            Later lessons stay locked until the ones before them are marked complete. The order is
            the one shown below; drag lessons to change it.
          </span>
        </span>
      </label>
      {msg && (
        <p className={`mt-2 text-xs ${msg.ok ? "text-forest" : "text-navy-dark"}`} role="status">
          {msg.text}
        </p>
      )}
    </section>
  );
}
