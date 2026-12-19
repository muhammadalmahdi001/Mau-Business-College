import { confirmAction } from "../lib/confirmAction"; // A30 UX003
import { FormEvent, useEffect, useState } from "react";
import { apiFetch } from "../lib/api";

type Post = {
  id: string;
  body: string;
  authorName: string;
  authorIsStaff: boolean;
  mine: boolean;
  createdAt: string;
  parentId?: string | null;
  depth?: number;
};
type ForumData = {
  id: string;
  title: string;
  canModerate: boolean;
  subscribed?: boolean;
  posts: Post[];
};

export default function CourseForum({
  defaultCourseId = "",
  hideCourseInput = false,
}: {
  defaultCourseId?: string;
  hideCourseInput?: boolean;
}) {
  const [courseId, setCourseId] = useState(defaultCourseId);
  const [forums, setForums] = useState<ForumData[] | null>(null);
  const [newForumTitle, setNewForumTitle] = useState("");
  const [postDrafts, setPostDrafts] = useState<Record<string, string>>({});
  const [replyTo, setReplyTo] = useState<Record<string, Post | null>>({}); // COL005 — the post a reply answers, per topic
  const [error, setError] = useState<string | null>(null);

  function load() {
    if (!courseId) return;
    apiFetch<ForumData[]>(`/forums/course/${courseId}`)
      .then(setForums)
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load forums."));
  }
  useEffect(load, [courseId]);

  async function createForum(e: FormEvent) {
    e.preventDefault();
    if (!courseId || !newForumTitle.trim()) return;
    try {
      await apiFetch("/forums", {
        method: "POST",
        body: JSON.stringify({ courseId, title: newForumTitle }),
      });
      setNewForumTitle("");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create forum.");
    }
  }

  async function removePost(id: string) {
    if (!(await confirmAction("Remove this post?"))) return;
    try {
      await apiFetch(`/forums/posts/${id}`, { method: "DELETE" });
      setError(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove the post.");
    }
  }

  // COL007 — follow a topic: you are notified when someone posts in it.
  async function toggleSubscribe(f: ForumData) {
    try {
      await apiFetch(`/lms/forums/${f.id}/subscribe`, {
        method: "POST",
        body: JSON.stringify({ subscribe: !f.subscribed }),
      });
      setError(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update your subscription.");
    }
  }

  async function postReply(forumId: string, e: FormEvent) {
    e.preventDefault();
    const body = postDrafts[forumId];
    if (!body?.trim()) return;
    try {
      await apiFetch("/forums/posts", {
        method: "POST",
        body: JSON.stringify({
          forumId,
          body,
          ...(replyTo[forumId] ? { parentId: replyTo[forumId]!.id } : {}),
        }),
      });
      setPostDrafts((d) => ({ ...d, [forumId]: "" }));
      setReplyTo((r) => ({ ...r, [forumId]: null }));
      setError(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not post.");
    }
  }

  return (
    <div>
      {!hideCourseInput && (
        <div className="flex items-center gap-3">
          <input
            aria-label="Course ID"
            value={courseId}
            onChange={(e) => setCourseId(e.target.value)}
            placeholder="Course ID"
            className="input w-64"
          />
        </div>
      )}

      {error && (
        <p role="alert" className="mt-4 text-sm text-navy-dark">
          {error}
        </p>
      )}

      {courseId && (
        <>
          <form onSubmit={createForum} className="mt-6 flex gap-3">
            <input
              aria-label="New discussion topic title…"
              value={newForumTitle}
              onChange={(e) => setNewForumTitle(e.target.value)}
              placeholder="New discussion topic title…"
              className="input flex-1"
            />
            <button type="submit" className="btn-secondary shrink-0">
              Start topic
            </button>
          </form>

          <div className="mt-8 space-y-6">
            {forums?.map((f) => (
              <div key={f.id} className="border border-line bg-white p-5">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="font-display text-lg">{f.title}</h3>
                  <button
                    type="button"
                    onClick={() => void toggleSubscribe(f)}
                    className="shrink-0 text-xs text-navy underline decoration-dotted"
                    aria-pressed={!!f.subscribed}
                  >
                    {f.subscribed ? "Following — stop" : "Follow this topic"}
                  </button>
                </div>
                <ul className="mt-4 space-y-3">
                  {f.posts.map((p) => (
                    <li
                      key={p.id}
                      className="border-l-2 border-line pl-3 text-sm text-ink/70"
                      style={{ marginLeft: `${(p.depth ?? 0) * 16}px` }}
                    >
                      <p className="whitespace-pre-wrap">{p.body}</p>
                      <p className="mt-1 flex items-center gap-2 text-xs text-ink/40">
                        <span>
                          {p.mine ? "You" : p.authorName}
                          {p.authorIsStaff ? " · trainer" : ""}
                        </span>
                        <span>{new Date(p.createdAt).toLocaleString()}</span>
                        <button
                          type="button"
                          className="underline"
                          onClick={() => setReplyTo((r) => ({ ...r, [f.id]: p }))}
                        >
                          Reply
                        </button>
                        {(p.mine || f.canModerate) && (
                          <button
                            type="button"
                            className="underline"
                            onClick={() => removePost(p.id)}
                          >
                            Remove
                          </button>
                        )}
                      </p>
                    </li>
                  ))}
                  {f.posts.length === 0 && <p className="text-sm text-ink/40">No replies yet.</p>}
                </ul>
                {replyTo[f.id] && (
                  <p className="mt-4 text-xs text-ink/55">
                    Replying to {replyTo[f.id]!.mine ? "your post" : replyTo[f.id]!.authorName}: “
                    {replyTo[f.id]!.body.slice(0, 60)}
                    {replyTo[f.id]!.body.length > 60 ? "…" : ""}”{" "}
                    <button
                      type="button"
                      className="underline"
                      onClick={() => setReplyTo((r) => ({ ...r, [f.id]: null }))}
                    >
                      Cancel
                    </button>
                  </p>
                )}
                <form onSubmit={(e) => postReply(f.id, e)} className="mt-2 flex gap-2">
                  <input
                    maxLength={5000}
                    value={postDrafts[f.id] ?? ""}
                    onChange={(e) => setPostDrafts((d) => ({ ...d, [f.id]: e.target.value }))}
                    placeholder={replyTo[f.id] ? "Write your reply…" : "Add to the discussion…"}
                    className="input flex-1"
                  />
                  <button type="submit" className="btn-secondary shrink-0">
                    Post
                  </button>
                </form>
              </div>
            ))}
            {forums && forums.length === 0 && (
              <p className="text-sm text-ink/50">No discussion topics for this course yet.</p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
