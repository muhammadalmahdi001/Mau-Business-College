// A62 COL — reading and writing in a discussion topic.
// Real routes (under /registry-col44): GET /topics/:id, POST /topics/:id/posts, POST|GET /posts/:id/attachments, DELETE /attachments/:id, PUT /posts/:id, GET /posts/:id/history,
// POST /posts/:id/report, PUT /topics/:id/subscription, GET /subscriptions, GET /courses/:id/search, GET /topics/:id/alias, GET /topics/:id/access.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field, TwoStep } from "../ui56";
import { Banner, Segmented, asArr, clip, label as words, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable, nice } from "../ui61";
import { NumBox, Section, whole } from "../ui62";

const B = "/registry-col44";
const REPORT = [
  "spam",
  "off_topic",
  "abuse",
  "harassment",
  "hate",
  "threat",
  "privacy",
  "cheating",
  "other",
];

function Attachments({ postId, mine }: { postId: string; mine: boolean }) {
  const q = useGet<unknown>(`${B}/posts/${postId}/attachments`, [postId]);
  const [f, setF] = useState({ fileName: "", mimeType: "", bytes: "", url: "" });
  const act = useAction(q.reload);
  const rows = asArr<Rec>(q.data);
  const bad = f.url.trim() !== "" && !/^https?:\/\/\S+$/.test(f.url.trim());
  return (
    <div className="mt-2 space-y-2 border-t border-line pt-2">
      <p className="text-xs font-medium uppercase tracking-wide text-ink/55">Attachments</p>
      <Loaded q={q}>
        {() =>
          rows.length ? (
            <ul className="space-y-1 text-sm">
              {rows.map((a) => (
                <li key={str(a.id)} className="flex flex-wrap items-center justify-between gap-2">
                  <a
                    className="text-navy underline"
                    href={str(a.url)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {str(a.fileName)}
                  </a>
                  <span className="text-xs text-ink/60">
                    {str(a.mimeType)} · {Math.round(num(a.bytes) / 1024)} KB
                  </span>
                  {mine && (
                    <TwoStep
                      label="Remove"
                      danger
                      sure="Yes, remove"
                      onYes={() =>
                        void act.run(
                          `${B}/attachments/${str(a.id)}`,
                          "DELETE",
                          undefined,
                          "Attachment removed.",
                        )
                      }
                    />
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-ink/60">No files attached.</p>
          )
        }
      </Loaded>
      {mine && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void act
              .run(
                `${B}/posts/${postId}/attachments`,
                "POST",
                {
                  fileName: f.fileName.trim(),
                  mimeType: f.mimeType.trim() || "application/octet-stream",
                  bytes: whole(f.bytes) ?? 0,
                  url: f.url.trim(),
                },
                "File attached.",
              )
              .then(() => setF({ fileName: "", mimeType: "", bytes: "", url: "" }));
          }}
        >
          <div className="grid gap-2 sm:grid-cols-2">
            <Field
              label="File name"
              value={f.fileName}
              onChange={(v) => setF({ ...f, fileName: v })}
              max={200}
            />
            <Field
              label="Link to the file"
              value={f.url}
              onChange={(v) => setF({ ...f, url: v })}
              max={800}
              hint="Upload the file in your course files first, then paste its link."
            />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Field
              label="Type (for example application/pdf)"
              value={f.mimeType}
              onChange={(v) => setF({ ...f, mimeType: v })}
              max={120}
            />
            <NumBox
              label="Size in bytes"
              value={f.bytes}
              onChange={(v) => setF({ ...f, bytes: v })}
              min={0}
            />
          </div>
          {bad && (
            <p className="text-xs text-red-700">The link must start with http:// or https://.</p>
          )}
          <Go
            type="submit"
            busy={act.busy}
            disabled={!f.fileName.trim() || !f.url.trim() || bad || whole(f.bytes) === null}
          >
            Attach
          </Go>
          {act.msg && (
            <span role="status" className="ml-3 text-xs text-forest">
              {act.msg}
            </span>
          )}
          {act.err && (
            <span role="alert" className="ml-3 text-xs text-red-700">
              {act.err}
            </span>
          )}
        </form>
      )}
    </div>
  );
}

function History({ postId }: { postId: string }) {
  const q = useGet<unknown>(`${B}/posts/${postId}/history`, [postId]);
  return (
    <Loaded q={q}>
      {() => (
        <ol className="mt-2 space-y-2 border-t border-line pt-2 text-sm">
          {asArr<Rec>(q.data).map((h, i) => (
            <li key={i} className="border border-line p-2">
              <p className="text-xs text-ink/60">
                {when(str(h.createdAt ?? h.editedAt))}
                {h.reason ? ` · ${str(h.reason)}` : ""}
              </p>
              <p className="whitespace-pre-wrap">{str(h.body ?? h.previousBody)}</p>
            </li>
          ))}
        </ol>
      )}
    </Loaded>
  );
}

function ReportBox({ postId, onDone }: { postId: string; onDone: () => void }) {
  const [cat, setCat] = useState("");
  const [detail, setDetail] = useState("");
  const [anon, setAnon] = useState(false);
  const act = useAction(onDone);
  return (
    <FormCard
      title="Report this post"
      note="A moderator will look at it. Choose the closest reason."
      submit="Send the report"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!cat || detail.trim().length < 10}
      onSubmit={() =>
        act.run(
          `${B}/posts/${postId}/report`,
          "POST",
          { category: cat, detail: detail.trim(), anonymous: anon },
          "Report sent. Thank you.",
        )
      }
    >
      <Select
        label="What is wrong"
        value={cat}
        onChange={setCat}
        options={REPORT.map((r) => ({ id: r, label: nice(r) }))}
        none="Choose a reason"
      />
      <Field
        label="What happened"
        area
        rows={3}
        value={detail}
        onChange={setDetail}
        max={4000}
        hint="At least 10 characters."
      />
      <Check label="Do not show my name to the post's author" checked={anon} onChange={setAnon} />
    </FormCard>
  );
}

function PostCard({
  p,
  topicId,
  reply,
  depth,
  onChanged,
  anyReply,
}: {
  p: Rec;
  topicId: string;
  reply: (id: string) => void;
  depth: number;
  onChanged: () => void;
  anyReply: Rec[];
}) {
  const [view, setView] = useState<"" | "edit" | "history" | "files" | "report">("");
  const [text, setText] = useState(str(p.body));
  const [why, setWhy] = useState("");
  const act = useAction(() => {
    setView("");
    onChanged();
  });
  const kids = anyReply.filter((x) => str(x.parentId) === str(p.id));
  void topicId;
  return (
    <li style={{ marginLeft: `${Math.min(depth, 4) * 16}px` }} className="space-y-2">
      <article
        className={`border p-3 text-sm ${p.hidden === true ? "border-gold/60 bg-gold/5" : "border-line bg-white"}`}
        aria-label={`Post by ${str(p.author)}`}
      >
        <header className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink/60">
          <span className="font-medium text-ink">
            {str(p.author)}
            {p.mine === true ? " (you)" : ""}
          </span>
          <span>
            {when(str(p.createdAt))}
            {p.edited === true ? " · edited" : ""}
            {p.hidden === true ? " · hidden" : ""}
          </span>
        </header>
        {view === "edit" ? (
          <div className="mt-2 space-y-2">
            <Field label="Your post" area rows={4} value={text} onChange={setText} max={10000} />
            <Field label="Why you edited (optional)" value={why} onChange={setWhy} max={200} />
            <div className="flex gap-3">
              <Go
                busy={act.busy}
                disabled={!text.trim() || text === str(p.body)}
                onClick={() =>
                  void act.run(
                    `${B}/posts/${str(p.id)}`,
                    "PUT",
                    { body: text, ...(why.trim() ? { reason: why.trim() } : {}) },
                    "Post updated.",
                  )
                }
              >
                Save
              </Go>
              <Go quiet onClick={() => setView("")}>
                Cancel
              </Go>
            </div>
            {act.err && (
              <p role="alert" className="text-xs text-red-700">
                {act.err}
              </p>
            )}
          </div>
        ) : (
          <p className="mt-2 whitespace-pre-wrap">{str(p.body)}</p>
        )}
        <footer className="mt-2 flex flex-wrap gap-1 text-sm">
          <button
            type="button"
            className="min-h-[44px] px-2 text-navy underline"
            onClick={() => reply(str(p.id))}
          >
            Reply
          </button>
          {p.mine === true && (
            <button
              type="button"
              className="min-h-[44px] px-2 text-navy underline"
              onClick={() => setView(view === "edit" ? "" : "edit")}
            >
              Edit
            </button>
          )}
          {p.edited === true && (
            <button
              type="button"
              className="min-h-[44px] px-2 text-navy underline"
              onClick={() => setView(view === "history" ? "" : "history")}
            >
              Edit history
            </button>
          )}
          <button
            type="button"
            className="min-h-[44px] px-2 text-navy underline"
            onClick={() => setView(view === "files" ? "" : "files")}
          >
            Files
          </button>
          {p.mine !== true && (
            <button
              type="button"
              className="min-h-[44px] px-2 text-navy underline"
              onClick={() => setView(view === "report" ? "" : "report")}
            >
              Report
            </button>
          )}
        </footer>
        {view === "history" && <History postId={str(p.id)} />}
        {view === "files" && <Attachments postId={str(p.id)} mine={p.mine === true} />}
        {view === "report" && <ReportBox postId={str(p.id)} onDone={() => setView("")} />}
      </article>
      {kids.length > 0 && (
        <ul className="space-y-2">
          {kids.map((k) => (
            <PostCard
              key={str(k.id)}
              p={k}
              topicId={topicId}
              reply={reply}
              depth={depth + 1}
              onChanged={onChanged}
              anyReply={anyReply}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

export function ThreadPanel({ topicId, locked }: { topicId: string; locked: boolean }) {
  const [page, setPage] = useState(1);
  const q = useGet<unknown>(`${B}/topics/${topicId}`, [topicId, page]);
  const alias = useGet<unknown>(`${B}/topics/${topicId}/alias`, [topicId]);
  const [body, setBody] = useState("");
  const [parent, setParent] = useState("");
  const [anon, setAnon] = useState(false);
  const act = useAction(q.reload);
  const d = rec(q.data);
  const posts = asArr<Rec>(d.posts);
  const roots = posts.filter(
    (p) => !str(p.parentId) || !posts.some((x) => str(x.id) === str(p.parentId)),
  );
  const parentPost = posts.find((p) => str(p.id) === parent);
  const pages = Math.max(1, num(d.pages ?? d.totalPages, 1));
  const al = rec(alias.data);
  const mode = str(d.anonymity ?? rec(d.topic).anonymity ?? al.mode);
  return (
    <div className="space-y-4">
      {mode === "required" && (
        <Banner tone="neutral" title="This topic is anonymous">
          Your posts show the name “{str(al.alias, "an alias")}”. Staff can only unmask a post for a
          serious reason, and it is logged.
        </Banner>
      )}
      <Section
        title={str(rec(d.topic).title, "Discussion")}
        note={str(rec(d.topic).prompt ?? rec(d.topic).description)}
      >
        <Loaded q={q}>
          {() =>
            posts.length ? (
              <ul className="space-y-2" aria-label="Posts">
                {roots.map((p) => (
                  <PostCard
                    key={str(p.id)}
                    p={p}
                    topicId={topicId}
                    reply={(id) => setParent(id)}
                    depth={0}
                    onChanged={q.reload}
                    anyReply={posts}
                  />
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink/60">Nobody has posted yet. Be the first.</p>
            )
          }
        </Loaded>
        {pages > 1 && (
          <div className="flex items-center gap-3 text-sm">
            <Go quiet disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Earlier posts
            </Go>
            <span>
              Page {page} of {pages}
            </span>
            <Go quiet disabled={page >= pages} onClick={() => setPage(page + 1)}>
              Later posts
            </Go>
          </div>
        )}
      </Section>
      {locked ? (
        <Banner tone="warn" title="This topic is locked">
          New posts are closed.
        </Banner>
      ) : (
        <FormCard
          title={parentPost ? `Reply to ${str(parentPost.author)}` : "Add to the discussion"}
          note={
            parentPost
              ? clip(str(parentPost.body), 120)
              : "Say something that moves the discussion forward."
          }
          submit={parentPost ? "Post reply" : "Post"}
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          disabled={!body.trim()}
          onSubmit={async () => {
            if (
              await act.run(
                `${B}/topics/${topicId}/posts`,
                "POST",
                {
                  body: body.trim(),
                  ...(parent ? { parentId: parent } : {}),
                  ...(mode === "optional" ? { anonymous: anon } : {}),
                },
                "Posted.",
              )
            ) {
              setBody("");
              setParent("");
            }
          }}
        >
          <Field
            label="Your post"
            area
            rows={5}
            value={body}
            onChange={setBody}
            max={10000}
            hint={`${body.length}/10000 characters`}
          />
          {mode === "optional" && (
            <Check label="Post anonymously" checked={anon} onChange={setAnon} />
          )}
          {parent && (
            <Go quiet onClick={() => setParent("")}>
              Cancel reply
            </Go>
          )}
        </FormCard>
      )}
    </div>
  );
}

export function SubscriptionsPanel({ topicId }: { topicId: string }) {
  const q = useGet<unknown>(`${B}/subscriptions`);
  const [mode, setMode] = useState<"all" | "digest" | "mentions" | "off">("digest");
  const act = useAction(q.reload);
  const rows = asArr<Rec>(q.data);
  return (
    <div className="space-y-4">
      <FormCard
        title="Get told about this topic"
        note="Choose how you hear about new posts."
        submit="Save"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        onSubmit={() => act.run(`${B}/topics/${topicId}/subscription`, "PUT", { mode }, "Saved.")}
      >
        <Segmented
          name="Notify me"
          value={mode}
          onChange={setMode}
          options={[
            { id: "all", label: "Every post" },
            { id: "digest", label: "A daily summary" },
            { id: "mentions", label: "Only when I am mentioned" },
            { id: "off", label: "Not at all" },
          ]}
        />
      </FormCard>
      <Section title="All my subscriptions">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="You are not following any topic."
              title={(r) => str(r.title ?? r.topicTitle ?? r.topicId)}
              meta={(r) => [
                { k: "Notify", v: words(str(r.mode)) },
                { k: "Course", v: str(r.courseTitle) },
              ]}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

export function SearchPanel({ courseId }: { courseId: string }) {
  const [text, setText] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [go, setGo] = useState("");
  const q = useGet<unknown>(go || null, [go]);
  const rows = asArr<Rec>(rec(q.data).results ?? rec(q.data).posts ?? q.data);
  const bad = from && to && from > to;
  return (
    <div className="space-y-4">
      <FormCard
        title="Search this course's discussions"
        submit="Search"
        disabled={text.trim().length < 2 || !!bad}
        onSubmit={() =>
          setGo(
            `${B}/courses/${courseId}/search?q=${encodeURIComponent(text.trim())}${from ? `&from=${from}` : ""}${to ? `&to=${to}` : ""}&limit=50`,
          )
        }
      >
        <Field
          label="Words to find"
          value={text}
          onChange={setText}
          max={120}
          hint="At least 2 characters."
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="From (optional)" type="date" value={from} onChange={setFrom} />
          <Field label="To (optional)" type="date" value={to} onChange={setTo} />
        </div>
        {bad && <p className="text-xs text-red-700">The start date must be before the end date.</p>}
      </FormCard>
      {go && (
        <Section title="Results">
          <Loaded q={q}>
            {() =>
              rows.length ? (
                <ItemList
                  rows={rows}
                  title={(r) => clip(str(r.body ?? r.snippet), 140)}
                  meta={(r) => [
                    { k: "Topic", v: str(r.topicTitle ?? r.topic) },
                    { k: "By", v: str(r.author) },
                    { k: "When", v: when(str(r.createdAt)) },
                  ]}
                />
              ) : (
                <p className="text-sm text-ink/60">Nothing matched.</p>
              )
            }
          </Loaded>
        </Section>
      )}
      <AutoTable rows={[]} caption="" empty="" />
    </div>
  );
}
