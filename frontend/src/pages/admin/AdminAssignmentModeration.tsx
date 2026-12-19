import { useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge, Table } from "../../components/portal/Primitives";
import { apiFetch, openStoredFile, useCurrentUserName } from "../../lib/api";
import { LoadingState } from "../../components/portal/StateViews"; // A25 (UX005)

// A7 ASN046 — QA, examination and department staff can find assignments that need a second mark and moderate the sampled scripts.
const links = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/qa-governance", label: "QA Governance" },
  { to: "/admin/results-approval", label: "Results Approval" },
  { to: "/admin/assignment-moderation", label: "Assignment Moderation" },
];
type Q = {
  id: string;
  title: string;
  course: string;
  gradedWork: number;
  sampleSize: number;
  moderated: number;
  pending: number;
  gradesReleased: boolean;
};
type Mod = {
  sampleSize: number;
  moderated: number;
  sample: {
    submissionId: string;
    firstMark: number | null;
    moderated: boolean;
    moderatorScore: number | null;
  }[];
};
type Sub = {
  id: string;
  textAnswer: string | null;
  files: { id: string; originalName: string }[];
  score: number | null;
};

export default function AdminAssignmentModeration() {
  const userName = useCurrentUserName();
  const [queue, setQueue] = useState<Q[] | null>(null);
  const [open, setOpen] = useState<{ q: Q; mod: Mod } | null>(null);
  const [sub, setSub] = useState<Sub | null>(null);
  const [score, setScore] = useState("");
  const [feedback, setFeedback] = useState("");
  const [adopt, setAdopt] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fail = (e: unknown) =>
    setMsg({ ok: false, text: e instanceof Error ? e.message : "Something went wrong." });
  const loadQueue = () => apiFetch<Q[]>("/assignments/moderation/queue").then(setQueue).catch(fail);
  useEffect(() => {
    void loadQueue();
  }, []);

  async function openAssignment(q: Q) {
    try {
      setSub(null);
      setOpen({ q, mod: await apiFetch<Mod>(`/assignments/${q.id}/moderation`) });
    } catch (e) {
      fail(e);
    }
  }
  async function openScript(id: string) {
    try {
      setSub(await apiFetch<Sub>(`/assignments/submissions/${id}`));
      setScore("");
      setFeedback("");
      setAdopt(false);
      setMsg(null);
    } catch (e) {
      fail(e);
    }
  }
  async function submit() {
    if (!sub || !open) return;
    try {
      await apiFetch(`/assignments/submissions/${sub.id}/moderate`, {
        method: "POST",
        body: JSON.stringify({ score: Number(score), feedback: feedback || undefined, adopt }),
      });
      setMsg({
        ok: true,
        text: adopt
          ? "Moderation recorded and the moderator mark is now final."
          : "Moderation recorded.",
      });
      setSub(null);
      await openAssignment(open.q);
      void loadQueue();
    } catch (e) {
      fail(e);
    }
  }

  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <div className="space-y-6">
        <PortalSection title="Assignments awaiting moderation">
          {msg && (
            <p
              role="status"
              className={`mb-3 text-sm ${msg.ok ? "text-green-800" : "text-red-700"}`}
            >
              {msg.text}
            </p>
          )}
          {!queue ? (
            <LoadingState label="Loading…" />
          ) : queue.length === 0 ? (
            <p className="text-sm text-ink/60">No assignment requires moderation.</p>
          ) : (
            <Table
              columns={["Assignment", "Course", "Sample", "Status", ""]}
              rows={queue.map((q) => [
                q.title,
                q.course,
                `${q.moderated}/${q.sampleSize} of ${q.gradedWork} marked`,
                q.sampleSize === 0 ? (
                  <Badge key="s" tone="neutral">
                    Nothing marked
                  </Badge>
                ) : q.pending === 0 ? (
                  <Badge key="s" tone="ok">
                    Complete
                  </Badge>
                ) : (
                  <Badge key="s" tone="warn">
                    {q.pending} to moderate
                  </Badge>
                ),
                <button key="o" className="text-xs underline" onClick={() => openAssignment(q)}>
                  Open
                </button>,
              ])}
            />
          )}
        </PortalSection>
        {open && (
          <PortalSection title={`Sample — ${open.q.title}`}>
            {open.mod.sample.length === 0 ? (
              <p className="text-sm text-ink/60">No scripts have been marked yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {open.mod.sample.map((m, i) => (
                  <li
                    key={m.submissionId}
                    className="flex items-center justify-between border border-line p-2"
                  >
                    <span>
                      Script {i + 1} — first mark {m.firstMark ?? "—"}
                      {m.moderated ? `, moderator ${m.moderatorScore}` : ""}
                    </span>
                    {m.moderated ? (
                      <Badge tone="ok">Done</Badge>
                    ) : (
                      <button
                        className="btn-secondary !py-1"
                        onClick={() => openScript(m.submissionId)}
                      >
                        Moderate
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {sub && (
              <div className="mt-4 space-y-3 border border-line p-4 text-sm">
                {sub.textAnswer && (
                  <p className="max-h-48 overflow-auto whitespace-pre-wrap bg-ink/5 p-2 text-xs">
                    {sub.textAnswer}
                  </p>
                )}
                <ul>
                  {sub.files.map((f) => (
                    <li key={f.id}>
                      <button className="underline" onClick={() => openStoredFile(f.id)}>
                        {f.originalName}
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    type="number"
                    className="input !w-32"
                    placeholder="Moderator mark"
                    aria-label="Moderator mark"
                    value={score}
                    onChange={(e) => setScore(e.target.value)}
                  />
                  <label className="text-xs">
                    <input
                      type="checkbox"
                      checked={adopt}
                      onChange={(e) => setAdopt(e.target.checked)}
                    />{" "}
                    Use as final mark
                  </label>
                </div>
                <textarea
                  aria-label="Moderator comment (optional)"
                  className="input"
                  placeholder="Moderator comment (optional)"
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                />
                <button className="btn-primary" disabled={score === ""} onClick={submit}>
                  Record moderation
                </button>
              </div>
            )}
          </PortalSection>
        )}
      </div>
    </PortalShell>
  );
}
