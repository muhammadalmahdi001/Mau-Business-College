// A55 — one study or project group's shared space: a task board, group chat, shared documents, a brainstorm wall with votes, and the people in it.
// Replaces generated forms for COL018 group spaces, COL019 study groups, COL022 shared documents, COL026 contributions and COL034 brainstorming.
// Real routes (all under /registry-col44): /groups/:id/{board,items,posts,documents,ideas,roster,leave}, /items/:id/status, /ideas/:id/vote.
import { useState } from "react";
import { Badge, PortalSection } from "./Primitives";
import { EmptyState } from "./StateViews";
import { Loaded, Notice, Row, TabPanel, Tabs, useAction, useGet } from "./ui51";
import { asRows, type Rec } from "./ui52";
import { confirmAction } from "../../lib/confirmAction";

const B = "/registry-col44";
type Item = {
  id: string;
  title: string;
  assignee: string | null;
  dueAt: string | null;
  overdue: boolean;
};
type Board = {
  progress: { tasks: number; done: number; percent: number; blocked: number };
  columns: Record<"todo" | "doing" | "blocked" | "done", Item[]>;
  notes: { id: string; kind: string; title: string; body: string | null }[];
  links: { id: string; title: string; url: string }[];
};
const COLS: { key: keyof Board["columns"]; label: string }[] = [
  { key: "todo", label: "To do" },
  { key: "doing", label: "Doing" },
  { key: "blocked", label: "Stuck" },
  { key: "done", label: "Done" },
];
const safeUrl = (u: string) => /^https?:\/\//i.test(u);
const TABS = [
  { id: "board", label: "Task board" },
  { id: "chat", label: "Group chat" },
  { id: "docs", label: "Documents" },
  { id: "ideas", label: "Ideas" },
  { id: "people", label: "People" },
];

function BoardView({ groupId }: { groupId: string }) {
  const q = useGet<Board>(`${B}/groups/${groupId}/board`, [groupId]);
  const act = useAction(() => q.reload());
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  return (
    <div className="space-y-4">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!title.trim()) return;
          if (
            await act.run(
              `${B}/groups/${groupId}/items`,
              "POST",
              {
                kind: "task",
                title: title.trim(),
                ...(due ? { dueAt: new Date(due).toISOString() } : {}),
              },
              "Task added.",
            )
          ) {
            setTitle("");
            setDue("");
          }
        }}
      >
        <Row label="New task">
          {(id) => (
            <input
              id={id}
              className="input w-64"
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          )}
        </Row>
        <Row label="Due" hint="Optional">
          {(id) => (
            <input
              id={id}
              type="date"
              className="input"
              value={due}
              onChange={(e) => setDue(e.target.value)}
            />
          )}
        </Row>
        <button className="btn-primary disabled:opacity-50" disabled={act.busy || !title.trim()}>
          Add task
        </button>
      </form>
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q}>
        {(b) => (
          <div className="space-y-3">
            <div className="flex items-center gap-3 text-sm">
              <div
                className="h-2 w-48 bg-ink/10"
                role="img"
                aria-label={`${b.progress.percent}% of tasks done`}
              >
                <div className="h-2 bg-forest" style={{ width: `${b.progress.percent}%` }} />
              </div>
              <span>
                {b.progress.done} of {b.progress.tasks} done
                {b.progress.blocked ? ` · ${b.progress.blocked} stuck` : ""}
              </span>
            </div>
            <div className="grid gap-3 md:grid-cols-4">
              {COLS.map((c) => (
                <section key={c.key} aria-label={c.label} className="border border-line p-2">
                  <h3 className="mb-2 text-sm font-medium">
                    {c.label} ({b.columns[c.key].length})
                  </h3>
                  <ul className="space-y-2">
                    {b.columns[c.key].map((i) => (
                      <li key={i.id} className="border border-line bg-white p-2 text-sm">
                        <p className="font-medium">{i.title}</p>
                        <p className="text-xs text-ink/60">
                          {i.assignee ?? "Unassigned"}
                          {i.dueAt ? ` · due ${new Date(i.dueAt).toLocaleDateString()}` : ""}
                          {i.overdue ? " · overdue" : ""}
                        </p>
                        <label className="mt-1 block text-xs">
                          <span className="sr-only">Move {i.title}</span>
                          <select
                            className="input w-full text-xs"
                            value={c.key}
                            disabled={act.busy}
                            onChange={(e) =>
                              act.run(
                                `${B}/items/${i.id}/status`,
                                "PUT",
                                { to: e.target.value },
                                "Moved.",
                              )
                            }
                          >
                            {COLS.map((x) => (
                              <option key={x.key} value={x.key}>
                                {x.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </li>
                    ))}
                    {!b.columns[c.key].length && (
                      <li className="text-xs text-ink/50">Nothing here</li>
                    )}
                  </ul>
                </section>
              ))}
            </div>
            {b.links.length > 0 && (
              <p className="text-sm">
                Links:{" "}
                {b.links
                  .filter((l) => safeUrl(l.url))
                  .map((l) => (
                    <a
                      key={l.id}
                      className="mr-3 underline"
                      href={l.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {l.title}
                    </a>
                  ))}
              </p>
            )}
          </div>
        )}
      </Loaded>
    </div>
  );
}

function Chat({ groupId }: { groupId: string }) {
  const q = useGet<Rec[]>(`${B}/groups/${groupId}/posts`, [groupId]);
  const act = useAction(() => q.reload());
  const [body, setBody] = useState("");
  return (
    <div className="space-y-3">
      <Loaded q={q}>
        {(d) => {
          const rows = asRows(d);
          return rows.length ? (
            <ul
              className="max-h-96 space-y-2 overflow-y-auto border border-line p-2"
              aria-live="polite"
            >
              {rows.map((r) => (
                <li
                  key={String(r.id)}
                  className={`max-w-[85%] border p-2 text-sm ${r.mine ? "ml-auto border-navy/40" : "border-line"}`}
                >
                  <p className="text-xs text-ink/60">
                    {r.mine ? "You" : String(r.author)} ·{" "}
                    {new Date(String(r.postedAt)).toLocaleString()}
                  </p>
                  <p className="whitespace-pre-wrap">{String(r.body)}</p>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              title="No messages yet"
              hint="Say hello, or share what you plan to do first."
            />
          );
        }}
      </Loaded>
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!body.trim()) return;
          if (await act.run(`${B}/groups/${groupId}/posts`, "POST", { body: body.trim() }))
            setBody("");
        }}
      >
        <input
          aria-label="Message"
          className="input flex-1"
          maxLength={4000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Write a message"
        />
        <button className="btn-primary disabled:opacity-50" disabled={act.busy || !body.trim()}>
          Send
        </button>
        <button type="button" className="text-sm text-navy underline" onClick={q.reload}>
          Refresh
        </button>
      </form>
      <Notice err={act.err} />
    </div>
  );
}

function Docs({ groupId }: { groupId: string }) {
  const q = useGet<Rec[]>(`${B}/groups/${groupId}/documents`, [groupId]);
  const act = useAction(() => q.reload());
  const [t, setT] = useState("");
  const [u, setU] = useState("");
  return (
    <div className="space-y-3">
      <form
        className="grid max-w-xl gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await act.run(
              `${B}/groups/${groupId}/documents`,
              "POST",
              { title: t.trim(), url: u.trim() },
              "Document added.",
            )
          ) {
            setT("");
            setU("");
          }
        }}
      >
        <Row label="Title">
          {(id) => (
            <input
              id={id}
              className="input w-full"
              maxLength={160}
              value={t}
              onChange={(e) => setT(e.target.value)}
            />
          )}
        </Row>
        <Row label="Link" hint="Docs, Sheets, Slides, OneDrive…">
          {(id) => (
            <input
              id={id}
              type="url"
              className="input w-full"
              placeholder="https://"
              value={u}
              onChange={(e) => setU(e.target.value)}
            />
          )}
        </Row>
        <button
          className="btn-primary disabled:opacity-50"
          disabled={act.busy || !t.trim() || !safeUrl(u.trim())}
        >
          Add
        </button>
      </form>
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q}>
        {(d) => {
          const rows = asRows(d);
          return rows.length ? (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li
                  key={String(r.id)}
                  className="flex flex-wrap items-center justify-between gap-2 border border-line p-3 text-sm"
                >
                  <span>
                    <span className="font-medium">{String(r.title)}</span>{" "}
                    <span className="text-ink/60">
                      added {new Date(String(r.addedAt)).toLocaleDateString()}
                    </span>
                  </span>
                  <span className="flex gap-3">
                    {safeUrl(String(r.url)) && (
                      <a
                        className="text-navy underline"
                        href={String(r.url)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Open
                      </a>
                    )}
                    <button
                      type="button"
                      className="text-navy underline"
                      onClick={() =>
                        act.run(
                          `${B}/documents/${String(r.id)}/edited`,
                          "POST",
                          {},
                          "Marked as edited — your group can see it changed.",
                        )
                      }
                    >
                      I edited this
                    </button>
                    <button
                      type="button"
                      className="text-red-800 underline"
                      onClick={async () => {
                        if (await confirmAction("Remove this document from the group?"))
                          await act.run(
                            `${B}/documents/${String(r.id)}`,
                            "DELETE",
                            undefined,
                            "Removed.",
                          );
                      }}
                    >
                      Remove
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              title="No shared documents"
              hint="Paste a link to the document your group is working on."
            />
          );
        }}
      </Loaded>
    </div>
  );
}

function Ideas({ groupId }: { groupId: string }) {
  const [grouped, setGrouped] = useState(false);
  const q = useGet<{ ideas?: Rec[]; clusters?: { label: string; ideas: Rec[] }[] }>(
    `${B}/groups/${groupId}/ideas${grouped ? "?grouped=1" : ""}`,
    [groupId, grouped],
  );
  const act = useAction(() => q.reload());
  const [text, setText] = useState("");
  const card = (r: Rec) => (
    <li
      key={String(r.id)}
      className="flex items-start justify-between gap-3 border border-line p-2 text-sm"
    >
      <span>
        <span>{String(r.text)}</span>{" "}
        <span className="block text-xs text-ink/60">{String(r.author)}</span>
      </span>
      <button
        type="button"
        aria-pressed={!!r.votedByMe}
        className={`shrink-0 border px-2 py-1 ${r.votedByMe ? "border-navy bg-navy text-white" : "border-line"}`}
        disabled={act.busy}
        onClick={() => act.run(`${B}/ideas/${String(r.id)}/vote`, "POST", undefined)}
      >
        ▲ {String(r.votes)}
      </button>
    </li>
  );
  return (
    <div className="space-y-3">
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await act.run(`${B}/groups/${groupId}/ideas`, "POST", { text: text.trim() }))
            setText("");
        }}
      >
        <input
          aria-label="Your idea"
          className="input flex-1"
          maxLength={500}
          placeholder="Add an idea"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button className="btn-primary disabled:opacity-50" disabled={act.busy || !text.trim()}>
          Add
        </button>
      </form>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} />
        Group similar ideas together
      </label>
      <Notice err={act.err} />
      <Loaded q={q}>
        {(d) =>
          d.clusters ? (
            d.clusters.length ? (
              <div className="space-y-3">
                {d.clusters.map((c) => (
                  <section key={c.label}>
                    <h3 className="text-sm font-medium">{c.label}</h3>
                    <ul className="mt-1 space-y-2">{c.ideas.map(card)}</ul>
                  </section>
                ))}
              </div>
            ) : (
              <EmptyState title="No ideas yet" />
            )
          ) : (d.ideas ?? []).length ? (
            <ul className="space-y-2">{(d.ideas ?? []).map(card)}</ul>
          ) : (
            <EmptyState
              title="No ideas yet"
              hint="Add the first one. Vote for the ones your group likes best."
            />
          )
        }
      </Loaded>
    </div>
  );
}

function People({ groupId, onLeft }: { groupId: string; onLeft: () => void }) {
  const q = useGet<{
    group: { name: string; maxMembers: number; status: string };
    members: { userId: string; name: string; role: string }[];
  }>(`${B}/groups/${groupId}/roster`, [groupId]);
  const act = useAction(onLeft);
  const contrib = useGet<{
    members: { userId: string; name: string; units?: number; share?: number }[];
    mine: { units?: number; share?: number } | null;
  }>(`${B}/groups/${groupId}/contributions`, [groupId]);
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {(r) => (
          <div className="space-y-2">
            <p className="text-sm text-ink/70">
              {r.members.length} of {r.group.maxMembers} places filled.
            </p>
            <ul className="grid gap-2 sm:grid-cols-2">
              {r.members.map((m) => (
                <li key={m.userId} className="flex justify-between border border-line p-2 text-sm">
                  <span>{m.name}</span>
                  <Badge tone="neutral">{m.role}</Badge>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Loaded>
      <PortalSection title="Who has done what">
        <Loaded q={contrib}>
          {(c) =>
            c.members.length ? (
              <ul className="space-y-1 text-sm">
                {c.members.map((m) => (
                  <li key={m.userId} className="flex justify-between">
                    <span>{m.name}</span>
                    <span className="text-ink/70">
                      {m.units ?? 0} unit(s)
                      {typeof m.share === "number" ? ` · ${Math.round(m.share * 100)}%` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink/70">Contributions are recorded as the group works.</p>
            )
          }
        </Loaded>
      </PortalSection>
      <Notice err={act.err} />
      <button
        type="button"
        className="text-sm text-red-800 underline disabled:opacity-50"
        disabled={act.busy}
        onClick={async () => {
          if (
            await confirmAction("Leave this group? You can rejoin later if there is space.", {
              confirmLabel: "Leave group",
              danger: true,
            })
          )
            await act.run(`${B}/groups/${groupId}/leave`, "POST", undefined, "You left the group.");
        }}
      >
        Leave this group
      </button>
    </div>
  );
}

export default function GroupWorkspace({
  groupId,
  onLeft,
}: {
  groupId: string;
  onLeft: () => void;
}) {
  const [tab, setTab] = useState("board");
  return (
    <div className="space-y-4">
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Group tools" />
      <TabPanel id={tab}>
        {tab === "board" && <BoardView groupId={groupId} />}
        {tab === "chat" && <Chat groupId={groupId} />}
        {tab === "docs" && <Docs groupId={groupId} />}
        {tab === "ideas" && <Ideas groupId={groupId} />}
        {tab === "people" && <People groupId={groupId} onLeft={onLeft} />}
      </TabPanel>
    </div>
  );
}
