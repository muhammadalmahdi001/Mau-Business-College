// A59 ONB013, ONB019–ONB025 — the help office for the people who write and look after help: author and publish guides, tutorials and policy pages,
// see every version and restore an old one, keep a review schedule, add videos with transcripts and downloads, watch who is stuck in onboarding,
// and read what people searched for and could not find.
// Real routes under /registry-onb39: GET /home, GET /articles/open, POST /articles, POST /articles/publish|audience|seed, GET /revisions, GET /revisions/compare, POST /revisions/restore,
// GET /reviews, POST /reviews/schedule|done|remind, GET|POST /videos, POST /videos/publish, GET /videos/missing-transcripts, GET|POST /downloads, POST /downloads/publish, GET /downloads/usage,
// GET /onboarding-tracking, GET /onboarding-tracking/stalled, POST /onboarding-tracking/nudge, GET /guidance/:x/coverage, GET /tutorials/:x/stats,
// GET /escalation/report, GET /search/gaps, GET /faq/unanswered, GET /troubleshooting/weak-spots. The server limits writing to the help authors.
import { useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  BarList,
  Check,
  Field,
  Figure,
  FigureRow,
  TwoStep,
  useCall,
  plural,
} from "../../components/portal/ui56";
import { Pick } from "../../components/portal/ui52";
import {
  Banner,
  DataTable,
  PageHeader,
  Segmented,
  ToneBadge,
  asArr,
  bool,
  label,
  num,
  rec,
  str,
  usePersisted,
  type Rec,
} from "../../components/portal/ui57";
import { Explain } from "../../components/portal/ui58";
import {
  Go,
  ItemList,
  Options,
  Panel,
  Tally,
  daysUntil,
  dayOf,
  num0,
  pick,
  stampOf,
  toLines,
} from "../../components/portal/ui59";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

const B = "/registry-onb39";
const TABS = [
  { id: "write", label: "Write and publish" },
  { id: "history", label: "Versions" },
  { id: "review", label: "Review schedule" },
  { id: "media", label: "Videos and downloads" },
  { id: "track", label: "Onboarding progress" },
  { id: "gaps", label: "What people could not find" },
];
const KINDS = [
  { id: "tutorial", label: "Tutorial — steps people tick off" },
  { id: "guide", label: "Guide — reading with optional steps" },
  { id: "policy_page", label: "Policy page — people confirm they have read it" },
  { id: "troubleshooting", label: "Troubleshooting fix — steps, with “did this help”" },
];
const AUDIENCES = [
  { id: "STUDENT", label: "Learners" },
  { id: "TRAINER", label: "Trainers" },
  { id: "ADMIN", label: "Administrators" },
  { id: "ALL", label: "Everyone" },
];
const FORMATS = ["pdf", "docx", "xlsx", "pptx", "txt", "md"].map((f) => ({
  id: f,
  label: f.toUpperCase(),
}));
const AUDIENCE_WORDS: Record<string, string> = {
  STUDENT: "Learners",
  TRAINER: "Trainers",
  ADMIN: "Administrators",
  ALL: "Everyone",
};
const slugOf = (t: string) =>
  t
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

const toggle = (xs: string[], x: string) =>
  xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x];
function AudienceBoxes({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <fieldset>
      <legend className="text-sm font-medium">Who can see it</legend>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        {AUDIENCES.map((a) => (
          <Check
            key={a.id}
            label={a.label}
            checked={value.includes(a.id)}
            onChange={() => onChange(toggle(value, a.id))}
          />
        ))}
      </div>
      <p className="mt-1 text-xs text-ink/60">Leave all unticked to show it to everyone.</p>
    </fieldset>
  );
}

/* ---------- write and publish ---------- */
function WriteTab() {
  const home = useGet<unknown>(`${B}/home`);
  const act = useAction(home.reload);
  const [find, setFind] = useState("");
  const [editing, setEditing] = useState("");
  const [isNew, setIsNew] = useState(true);
  const [kind, setKind] = useState("guide");
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [summary, setSummary] = useState("");
  const [body, setBody] = useState("");
  const [steps, setSteps] = useState("");
  const [aud, setAud] = useState<string[]>([]);
  const [every, setEvery] = useState("180");
  const [note, setNote] = useState("");
  const open = useCall<unknown>();
  const save = useAction(() => {
    home.reload();
    if (isNew) reset();
  });
  const all = asArr<Rec>(home.data, "all");
  const shown = all.filter(
    (a) =>
      !find.trim() ||
      `${pick(a, "title")} ${pick(a, "slug")}`.toLowerCase().includes(find.trim().toLowerCase()),
  );
  function reset() {
    setEditing("");
    setIsNew(true);
    setTitle("");
    setSlug("");
    setSummary("");
    setBody("");
    setSteps("");
    setAud([]);
    setNote("");
  }
  async function edit(s: string) {
    const out = await open.call(`${B}/articles/open?slug=${encodeURIComponent(s)}`);
    if (!out) return;
    const d = rec(out);
    setEditing(s);
    setIsNew(false);
    setKind(str(d.kind, "guide"));
    setTitle(str(d.title));
    setSlug(s);
    setSummary(str(d.summary));
    setBody(str(d.body));
    setSteps(asArr<string>(d.steps).join("\n"));
    setAud(asArr<string>(d.audience));
    setNote("");
    document.getElementById("article-editor")?.scrollIntoView({ block: "start" });
  }
  const stepLines = toLines(steps);
  const needSteps = kind === "tutorial" || kind === "troubleshooting";
  const problem =
    title.trim().length < 5
      ? "Give the article a title of at least 5 characters."
      : !/^[a-z0-9][a-z0-9-]{2,59}$/.test(slug)
        ? "The address needs 3 to 60 lowercase letters, digits and hyphens."
        : needSteps && stepLines.length < 3
          ? "A tutorial or fix needs at least three steps, one per line."
          : stepLines.some((s) => s.length < 5)
            ? "Each step needs a sentence."
            : !isNew && note.trim().length < 10
              ? "Say what you changed (at least 10 characters). It is kept in the version history."
              : "";
  return (
    <div className="space-y-4">
      <Explain title="How publishing works">
        Saving makes a new numbered version and keeps it as a draft. People see an article only
        after you publish it. Editing a published article keeps it published, so check your wording
        before you save.
      </Explain>
      <Panel
        title="Articles"
        action={
          <Go
            quiet
            busy={act.busy}
            onClick={() =>
              void act.run(
                `${B}/articles/seed`,
                "POST",
                undefined,
                "Starter articles added without changing yours.",
              )
            }
          >
            Add the starter articles
          </Go>
        }
      >
        <Field label="Find an article" value={find} onChange={setFind} />
        <Loaded q={home}>
          {() => (
            <ItemList
              rows={shown}
              empty="No articles match. Write one below or add the starter articles."
              title={(r) => pick(r, "title")}
              status={(r) => str(r.status, "published")}
              meta={(r) => [
                { k: "Kind", v: label(str(r.kind)) },
                { k: "Address", v: str(r.slug) },
                {
                  k: "For",
                  v: asArr<string>(r.audience)
                    .map((a) => AUDIENCE_WORDS[a] ?? a)
                    .join(", "),
                },
              ]}
              actions={(r) => {
                const live = str(r.status, "published") === "published";
                return (
                  <>
                    <Go quiet onClick={() => void edit(str(r.slug))}>
                      Edit
                    </Go>
                    {live ? (
                      <TwoStep
                        label="Unpublish"
                        sure="Yes, unpublish"
                        onYes={() =>
                          void act.run(
                            `${B}/articles/publish`,
                            "POST",
                            { slug: str(r.slug), publish: false },
                            "Unpublished. It is a draft again.",
                          )
                        }
                      />
                    ) : (
                      <Go
                        onClick={() =>
                          void act.run(
                            `${B}/articles/publish`,
                            "POST",
                            { slug: str(r.slug), publish: true },
                            "Published.",
                          )
                        }
                      >
                        Publish
                      </Go>
                    )}
                  </>
                );
              }}
            />
          )}
        </Loaded>
        <Notice msg={act.msg} err={act.err} />
      </Panel>
      <div id="article-editor">
        <Panel
          title={isNew ? "Write a new article" : `Editing “${editing}”`}
          action={
            !isNew ? (
              <Go quiet onClick={reset}>
                Start a new one instead
              </Go>
            ) : undefined
          }
        >
          {isNew && (
            <Options
              labelText="What kind of article"
              value={kind as "guide"}
              onChange={setKind}
              options={KINDS as { id: "guide"; label: string }[]}
            />
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Title"
              value={title}
              onChange={(v) => {
                setTitle(v);
                if (isNew) setSlug(slugOf(v));
              }}
              max={120}
              required
            />
            <Field
              label="Address (cannot change later)"
              value={slug}
              onChange={setSlug}
              disabled={!isNew}
              hint="Lowercase words joined by hyphens."
            />
          </div>
          <Field
            label="One-line summary"
            value={summary}
            onChange={setSummary}
            max={240}
            required
          />
          <Field
            label="The article"
            value={body}
            onChange={setBody}
            area
            rows={10}
            max={20000}
            hint="Leave a blank line between paragraphs."
            required
          />
          {(needSteps || kind === "guide" || kind === "policy_page") && (
            <Field
              label={
                needSteps ? "Steps (one per line, at least 3)" : "Steps (optional, one per line)"
              }
              value={steps}
              onChange={setSteps}
              area
              rows={6}
            />
          )}
          <AudienceBoxes value={aud} onChange={setAud} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Review every (days)"
              type="number"
              value={every}
              onChange={setEvery}
              hint="The owner is reminded when it is due."
            />
            {!isNew && (
              <Field
                label="What did you change?"
                value={note}
                onChange={setNote}
                max={200}
                required
              />
            )}
          </div>
          {problem && (title || body) && <p className="text-xs text-ink/60">{problem}</p>}
          <Go
            busy={save.busy}
            disabled={!!problem || !summary.trim() || !body.trim()}
            onClick={() =>
              void save.run(
                `${B}/articles`,
                "POST",
                {
                  slug,
                  kind,
                  title: title.trim(),
                  summary: summary.trim(),
                  body,
                  steps: stepLines,
                  audience: aud,
                  note: note.trim(),
                  reviewEveryDays: num0(every, 180),
                },
                isNew ? "Saved as a draft. Publish it from the list above." : "New version saved.",
              )
            }
          >
            {isNew ? "Save draft" : "Save new version"}
          </Go>
          <Notice msg={save.msg} err={save.err} />
        </Panel>
      </div>
    </div>
  );
}

/* ---------- versions ---------- */
function HistoryTab() {
  const home = useGet<unknown>(`${B}/home`);
  const all = asArr<Rec>(home.data, "all");
  const [slug, setSlug] = useState("");
  const hist = useGet<unknown>(slug ? `${B}/revisions?slug=${encodeURIComponent(slug)}` : null, [
    slug,
  ]);
  const rows = asArr<Rec>(hist.data, "rows", "versions", "revisions");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const diff = useCall<unknown>();
  const restore = useAction(hist.reload);
  const [note, setNote] = useState("");
  const [pickV, setPickV] = useState("");
  const d = rec(diff.data);
  const changes = asArr<Rec>(d, "changes", "diff", "lines");
  return (
    <div className="space-y-4">
      <Panel title="Choose an article">
        <Pick
          label="Article"
          value={slug}
          onChange={(v) => {
            setSlug(v);
            setFrom("");
            setTo("");
            setPickV("");
            diff.setData(null);
          }}
          options={all.map((a) => ({ id: str(a.slug), label: pick(a, "title") }))}
          none="Choose…"
        />
      </Panel>
      {slug && (
        <>
          <Panel title="Every version">
            <Loaded q={hist}>
              {() => (
                <ItemList
                  rows={rows}
                  empty="This article has only one version."
                  title={(r) => `Version ${num(r.version)} — ${pick(r, "title")}`}
                  status={(r) => (bool(r.current) ? "current" : "")}
                  meta={(r) => [
                    { k: "Saved", v: stampOf(r.at ?? r.createdAt) },
                    { k: "By", v: pick(r, "changedByName", "changedBy") },
                    { k: "Change", v: pick(r, "note") },
                  ]}
                />
              )}
            </Loaded>
          </Panel>
          {rows.length > 1 && (
            <Panel title="Compare two versions">
              <div className="grid gap-3 sm:grid-cols-2">
                <Pick
                  label="Older version"
                  value={from}
                  onChange={setFrom}
                  options={rows.map((r) => ({
                    id: str(r.version),
                    label: `Version ${num(r.version)}`,
                  }))}
                  none="Choose…"
                />
                <Pick
                  label="Newer version"
                  value={to}
                  onChange={setTo}
                  options={rows.map((r) => ({
                    id: str(r.version),
                    label: `Version ${num(r.version)}`,
                  }))}
                  none="Choose…"
                />
              </div>
              <Go
                busy={diff.busy}
                disabled={!from || !to || from === to}
                onClick={() =>
                  void diff.call(
                    `${B}/revisions/compare?slug=${encodeURIComponent(slug)}&from=${from}&to=${to}`,
                  )
                }
              >
                Show the difference
              </Go>
              {diff.err && (
                <p role="alert" className="text-sm text-red-700">
                  {diff.err}
                </p>
              )}
              {diff.data !== null && (
                <div className="space-y-2 text-sm">
                  {changes.length === 0 && !str(d.before) && !str(d.after) ? (
                    <p className="text-ink/60">No difference in the text.</p>
                  ) : changes.length > 0 ? (
                    <ul className="space-y-1">
                      {changes.map((c, i) => (
                        <li
                          key={i}
                          className={`border-l-4 p-2 ${str(c.type) === "added" || str(c.op) === "add" ? "border-forest bg-green-50" : str(c.type) === "removed" || str(c.op) === "remove" ? "border-red-600 bg-red-50" : "border-line bg-white"}`}
                        >
                          {pick(c, "text", "line", "value")}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <div className="border border-line bg-white p-2">
                        <p className="text-xs font-medium">Version {from}</p>
                        <p className="whitespace-pre-wrap">{str(d.before)}</p>
                      </div>
                      <div className="border border-line bg-white p-2">
                        <p className="text-xs font-medium">Version {to}</p>
                        <p className="whitespace-pre-wrap">{str(d.after)}</p>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </Panel>
          )}
          {rows.length > 1 && (
            <Panel
              title="Bring back an older version"
              note="This makes a new version with the old wording, so nothing is lost."
            >
              <Pick
                label="Version to bring back"
                value={pickV}
                onChange={setPickV}
                options={rows
                  .filter((r) => !bool(r.current))
                  .map((r) => ({
                    id: str(r.version),
                    label: `Version ${num(r.version)} — ${stampOf(r.at ?? r.createdAt)}`,
                  }))}
                none="Choose…"
              />
              <Field label="Why?" value={note} onChange={setNote} max={200} />
              <Go
                busy={restore.busy}
                disabled={!pickV || note.trim().length < 10}
                onClick={() =>
                  void restore.run(
                    `${B}/revisions/restore`,
                    "POST",
                    { slug, version: Number(pickV), note: note.trim() },
                    "Restored as a new version.",
                  )
                }
              >
                Restore
              </Go>
              <Notice msg={restore.msg} err={restore.err} />
            </Panel>
          )}
        </>
      )}
    </div>
  );
}

/* ---------- review schedule ---------- */
function ReviewTab() {
  const board = useGet<unknown>(`${B}/reviews`);
  const home = useGet<unknown>(`${B}/home`);
  const act = useAction(board.reload);
  const [slug, setSlug] = useState("");
  const [every, setEvery] = useState("180");
  const rows = asArr<Rec>(board.data, "rows", "board", "items");
  const overdue = rows.filter((r) => (daysUntil(r.nextReviewAt ?? r.dueAt) ?? 1) < 0);
  const soon = rows.filter((r) => {
    const d = daysUntil(r.nextReviewAt ?? r.dueAt);
    return d !== null && d >= 0 && d <= 14;
  });
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Scheduled" value={rows.length} />
        <Figure label="Overdue" value={overdue.length} tone={overdue.length ? "danger" : "ok"} />
        <Figure label="Due in 14 days" value={soon.length} tone={soon.length ? "warn" : "ok"} />
      </FigureRow>
      <Panel
        title="Review board"
        action={
          <Go
            quiet
            busy={act.busy}
            onClick={() =>
              void act.run(
                `${B}/reviews/remind`,
                "POST",
                undefined,
                "Owners of overdue articles have been reminded.",
              )
            }
          >
            Remind owners of overdue articles
          </Go>
        }
      >
        <Loaded q={board}>
          {() => (
            <ItemList
              rows={[...rows].sort(
                (a, b) =>
                  (daysUntil(a.nextReviewAt ?? a.dueAt) ?? 9999) -
                  (daysUntil(b.nextReviewAt ?? b.dueAt) ?? 9999),
              )}
              empty="No reviews are scheduled."
              tone={(r) => ((daysUntil(r.nextReviewAt ?? r.dueAt) ?? 1) < 0 ? "danger" : undefined)}
              title={(r) => pick(r, "title", "slug")}
              status={(r) =>
                (daysUntil(r.nextReviewAt ?? r.dueAt) ?? 1) < 0 ? "overdue" : "scheduled"
              }
              meta={(r) => [
                { k: "Next review", v: dayOf(r.nextReviewAt ?? r.dueAt) },
                {
                  k: "Every",
                  v: num(r.everyDays ?? r.reviewEveryDays)
                    ? `${num(r.everyDays ?? r.reviewEveryDays)} days`
                    : "",
                },
                { k: "Owner", v: pick(r, "ownerName", "owner") },
                { k: "Last reviewed", v: r.lastReviewedAt ? dayOf(r.lastReviewedAt) : "" },
              ]}
              actions={(r) => (
                <Go
                  quiet
                  onClick={() =>
                    void act.run(
                      `${B}/reviews/done`,
                      "POST",
                      { slug: str(r.slug) },
                      "Marked as reviewed. The next date is set.",
                    )
                  }
                >
                  I have reviewed this
                </Go>
              )}
            />
          )}
        </Loaded>
        <Notice msg={act.msg} err={act.err} />
      </Panel>
      <Panel
        title="Put an article on the schedule"
        note="You become its owner and are reminded when a review is due."
      >
        <Pick
          label="Article"
          value={slug}
          onChange={setSlug}
          options={asArr<Rec>(home.data, "all").map((a) => ({
            id: str(a.slug),
            label: pick(a, "title"),
          }))}
          none="Choose…"
        />
        <Field label="Review every (days)" type="number" value={every} onChange={setEvery} />
        <Go
          busy={act.busy}
          disabled={!slug || num0(every, 0) < 7}
          onClick={() =>
            void act.run(
              `${B}/reviews/schedule`,
              "POST",
              { slug, everyDays: num0(every, 180) },
              "Added to the review schedule.",
            )
          }
        >
          Schedule reviews
        </Go>
        {num0(every, 0) < 7 && every !== "" && (
          <p className="text-xs text-red-700">Reviews should be at least a week apart.</p>
        )}
      </Panel>
    </div>
  );
}

/* ---------- videos and downloads ---------- */
function MediaTab() {
  const vids = useGet<unknown>(`${B}/videos`);
  const miss = useGet<unknown>(`${B}/videos/missing-transcripts`);
  const dls = useGet<unknown>(`${B}/downloads`);
  const use = useGet<unknown>(`${B}/downloads/usage`);
  const reload = () => {
    vids.reload();
    miss.reload();
    dls.reload();
  };
  const act = useAction(reload);
  const [vt, setVt] = useState("");
  const [vs, setVs] = useState("");
  const [vu, setVu] = useState("");
  const [vsec, setVsec] = useState("");
  const [vtr, setVtr] = useState("");
  const [vaud, setVaud] = useState<string[]>([]);
  const addVideo = useAction(() => {
    reload();
    setVt("");
    setVs("");
    setVu("");
    setVsec("");
    setVtr("");
  });
  const [dt, setDt] = useState("");
  const [ds, setDs] = useState("");
  const [du, setDu] = useState("");
  const [dfmt, setDfmt] = useState("pdf");
  const [daud, setDaud] = useState<string[]>([]);
  const addDl = useAction(() => {
    reload();
    setDt("");
    setDs("");
    setDu("");
  });
  const videos = asArr<Rec>(vids.data, "videos", "items", "rows");
  const missing = asArr<Rec>(miss.data, "videos", "items", "rows");
  const files = asArr<Rec>(dls.data, "downloads", "items", "rows");
  const usage = asArr<Rec>(use.data, "rows", "usage", "downloads");
  const urlOk = (u: string) => /^https?:\/\/|^\/api\/media\//.test(u.trim());
  const sec = num0(vsec, 0);
  return (
    <div className="space-y-4">
      {missing.length > 0 && (
        <Banner tone="warn" title={`${plural(missing.length, "video")} without a transcript`}>
          A video needs a written transcript of at least 50 characters so it is usable without
          sound.
        </Banner>
      )}
      <Panel title="Videos">
        <Loaded q={vids}>
          {() => (
            <ItemList
              rows={videos}
              empty="No videos yet."
              title={(r) => pick(r, "title")}
              status={(r) => str(r.status, "published")}
              meta={(r) => [
                {
                  k: "Length",
                  v: num(r.durationSec)
                    ? `${Math.round((num(r.durationSec) / 60) * 10) / 10} min`
                    : "",
                },
                { k: "Transcript", v: pick(r, "transcript") ? "yes" : "missing" },
                {
                  k: "Watched by",
                  v: r.watchedBy === undefined ? "" : plural(num(r.watchedBy), "person", "people"),
                },
              ]}
              actions={(r) =>
                str(r.status, "published") === "published" ? (
                  <TwoStep
                    label="Unpublish"
                    sure="Yes, unpublish"
                    onYes={() =>
                      void act.run(
                        `${B}/videos/publish`,
                        "POST",
                        { slug: str(r.slug), publish: false },
                        "Video unpublished.",
                      )
                    }
                  />
                ) : (
                  <Go
                    onClick={() =>
                      void act.run(
                        `${B}/videos/publish`,
                        "POST",
                        { slug: str(r.slug), publish: true },
                        "Video published.",
                      )
                    }
                  >
                    Publish
                  </Go>
                )
              }
            />
          )}
        </Loaded>
      </Panel>
      <Panel
        title="Add a video"
        note="Host the file where your college keeps media, then paste its address."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Title" value={vt} onChange={setVt} max={120} required />
          <Field
            label="Length in seconds"
            type="number"
            value={vsec}
            onChange={setVsec}
            hint="1 to 3600."
            required
          />
        </div>
        <Field label="One-line summary" value={vs} onChange={setVs} max={240} required />
        <Field
          label="Video address"
          value={vu}
          onChange={setVu}
          type="url"
          placeholder="https://…"
          hint="Must start with https:// or /api/media/."
          required
        />
        <Field
          label="Transcript"
          value={vtr}
          onChange={setVtr}
          area
          rows={6}
          hint="At least 50 characters."
          required
        />
        <AudienceBoxes value={vaud} onChange={setVaud} />
        <Go
          busy={addVideo.busy}
          disabled={
            vt.trim().length < 5 ||
            !vs.trim() ||
            !urlOk(vu) ||
            sec < 1 ||
            sec > 3600 ||
            vtr.trim().length < 50
          }
          onClick={() =>
            void addVideo.run(
              `${B}/videos`,
              "POST",
              {
                slug: slugOf(vt),
                title: vt.trim(),
                summary: vs.trim(),
                transcript: vtr.trim(),
                durationSec: sec,
                mediaUrl: vu.trim(),
                audience: vaud,
              },
              "Video saved as a draft. Publish it from the list.",
            )
          }
        >
          Save video
        </Go>
        <Notice msg={addVideo.msg} err={addVideo.err} />
      </Panel>
      <Panel title="Downloads">
        <Loaded q={dls}>
          {() => (
            <ItemList
              rows={files}
              empty="No downloads yet."
              title={(r) => pick(r, "title")}
              status={(r) => str(r.status, "published")}
              meta={(r) => [
                { k: "Format", v: str(r.format).toUpperCase() },
                {
                  k: "For",
                  v: asArr<string>(r.audience)
                    .map((a) => AUDIENCE_WORDS[a] ?? a)
                    .join(", "),
                },
              ]}
              actions={(r) =>
                str(r.status, "published") !== "published" && (
                  <Go
                    onClick={() =>
                      void act.run(
                        `${B}/downloads/publish`,
                        "POST",
                        { slug: str(r.slug) },
                        "Download published.",
                      )
                    }
                  >
                    Publish
                  </Go>
                )
              }
            />
          )}
        </Loaded>
        {usage.length > 0 && (
          <div>
            <h4 className="mb-1 text-sm font-semibold">Most downloaded</h4>
            <BarList
              items={usage
                .slice(0, 8)
                .map((u) => ({
                  label: pick(u, "title", "slug"),
                  value: num(u.count, num(u.downloads)),
                }))}
              total={Math.max(1, ...usage.map((u) => num(u.count, num(u.downloads))))}
            />
          </div>
        )}
      </Panel>
      <Panel title="Add a download">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Title" value={dt} onChange={setDt} max={120} required />
          <Pick label="File type" value={dfmt} onChange={setDfmt} options={FORMATS} />
        </div>
        <Field label="One-line summary" value={ds} onChange={setDs} max={240} required />
        <Field
          label="File address"
          value={du}
          onChange={setDu}
          type="url"
          placeholder="https://…"
          hint="Must start with https:// or /api/media/."
          required
        />
        <AudienceBoxes value={daud} onChange={setDaud} />
        <Go
          busy={addDl.busy}
          disabled={dt.trim().length < 5 || !ds.trim() || !urlOk(du)}
          onClick={() =>
            void addDl.run(
              `${B}/downloads`,
              "POST",
              {
                slug: slugOf(dt),
                title: dt.trim(),
                summary: ds.trim(),
                format: dfmt,
                mediaUrl: du.trim(),
                audience: daud,
              },
              "Download saved as a draft. Publish it from the list.",
            )
          }
        >
          Save download
        </Go>
        <Notice msg={addDl.msg} err={addDl.err} />
      </Panel>
    </div>
  );
}

/* ---------- onboarding progress ---------- */
const COVERAGE = [
  { id: "academic-integrity", label: "Academic integrity page" },
  { id: "accessibility", label: "Accessibility page" },
];
function TrackTab() {
  const sum = useGet<unknown>(`${B}/onboarding-tracking`);
  const [aud, setAud] = useState("student");
  const stalled = useGet<unknown>(`${B}/onboarding-tracking/stalled?audience=${aud}`, [aud]);
  const nudge = useCall<Rec>();
  const [cov, setCov] = useState("academic-integrity");
  const cv = useGet<unknown>(`${B}/guidance/${cov}/coverage`, [cov]);
  const s = rec(sum.data);
  const groups = asArr<Rec>(s, "audiences", "groups", "rows");
  const stuck = asArr<Rec>(stalled.data, "rows", "people", "stalled");
  const c = rec(cv.data);
  const cNums = Object.entries(c).filter(([, v]) => typeof v === "number") as [string, number][];
  return (
    <div className="space-y-4">
      <Panel title="How far people have got">
        <Loaded q={sum}>
          {() =>
            groups.length === 0 ? (
              <Tally
                items={(
                  Object.entries(s).filter(([, v]) => typeof v === "number") as [string, number][]
                ).map(([k, v]) => ({ k: label(k), v }))}
              />
            ) : (
              <DataTable
                caption="Onboarding progress by audience"
                rows={groups}
                rowKey={(r, i) => str(r.audience) || String(i)}
                columns={[
                  {
                    key: "a",
                    head: "Group",
                    cell: (r) =>
                      AUDIENCE_WORDS[str(r.audience).toUpperCase()] ?? label(str(r.audience)),
                  },
                  { key: "s", head: "Started", align: "right", cell: (r) => num(r.started) },
                  {
                    key: "c",
                    head: "Finished",
                    align: "right",
                    cell: (r) => num(r.completed, num(r.finished)),
                  },
                  {
                    key: "p",
                    head: "Average done",
                    align: "right",
                    cell: (r) => `${num(r.averagePct, num(r.pct))}%`,
                  },
                  {
                    key: "st",
                    head: "Stalled",
                    align: "right",
                    cell: (r) =>
                      num(r.stalled) ? (
                        <ToneBadge text={String(num(r.stalled))} tone="warn" />
                      ) : (
                        "0"
                      ),
                  },
                ]}
              />
            )
          }
        </Loaded>
      </Panel>
      <Panel
        title="People who have stalled"
        note="Stalled means they started and have not moved for a while."
      >
        <Segmented
          name="Group"
          value={aud}
          onChange={setAud}
          options={[
            { id: "student", label: "Learners" },
            { id: "trainer", label: "Trainers" },
            { id: "administrator", label: "Administrators" },
          ]}
        />
        <Loaded q={stalled}>
          {() => (
            <ItemList
              rows={stuck}
              empty="Nobody has stalled."
              title={(r) => pick(r, "fullName", "name", "email") || "Person"}
              status={() => "stalled"}
              meta={(r) => [
                { k: "Done", v: r.pct === undefined ? "" : `${num(r.pct)}%` },
                { k: "Last step", v: r.lastAt ? stampOf(r.lastAt) : "" },
                { k: "Stuck on", v: pick(r, "nextStep", "next") },
              ]}
            />
          )}
        </Loaded>
        <div className="flex flex-wrap items-center gap-2">
          <Go
            busy={nudge.busy}
            disabled={stuck.length === 0}
            onClick={async () => {
              const out = await nudge.call(`${B}/onboarding-tracking/nudge`, "POST");
              if (out) stalled.reload();
            }}
          >
            Send everyone a reminder
          </Go>
          {nudge.data && (
            <span className="text-sm text-forest">
              {plural(num(nudge.data.nudged, num(nudge.data.sent)), "reminder")} sent.
            </span>
          )}
          {nudge.err && (
            <span role="alert" className="text-sm text-red-700">
              {nudge.err}
            </span>
          )}
        </div>
      </Panel>
      <Panel title="Who has read the policy pages">
        <Segmented
          name="Page"
          value={cov}
          onChange={setCov}
          options={COVERAGE.map((x) => ({ id: x.id, label: x.label }))}
        />
        <Loaded q={cv}>
          {() => (
            <Tally
              items={cNums
                .slice(0, 8)
                .map(([k, v]) => ({ k: label(k), v: /pct|percent|rate/i.test(k) ? `${v}%` : v }))}
            />
          )}
        </Loaded>
      </Panel>
    </div>
  );
}

/* ---------- what people could not find ---------- */
function GapsTab() {
  const gaps = useGet<unknown>(`${B}/search/gaps`);
  const open = useGet<unknown>(`${B}/faq/unanswered`);
  const weak = useGet<unknown>(`${B}/troubleshooting/weak-spots`);
  const rep = useGet<unknown>(`${B}/escalation/report`);
  const r = rec(rep.data);
  const byRoute = asArr<Rec>(r, "byRoute", "routes");
  const byArticle = asArr<Rec>(r, "byArticle", "articles", "top");
  const nums = Object.entries(r).filter(([, v]) => typeof v === "number") as [string, number][];
  return (
    <div className="space-y-4">
      <Panel
        title="Searches that found nothing"
        note="Write an article, or add a question, for the words people use most."
      >
        <Loaded q={gaps}>
          {() => {
            const rows = asArr<Rec>(gaps.data, "rows", "gaps", "terms");
            return rows.length ? (
              <BarList
                items={rows
                  .slice(0, 12)
                  .map((g) => ({
                    label: pick(g, "term", "query", "q"),
                    value: num(g.count, num(g.times, 1)),
                  }))}
                total={Math.max(1, ...rows.map((g) => num(g.count, num(g.times, 1))))}
              />
            ) : (
              <p className="text-sm text-ink/60">Every search has found something.</p>
            );
          }}
        </Loaded>
      </Panel>
      <Panel title="Questions waiting for an answer">
        <Loaded q={open}>
          {() => (
            <ItemList
              rows={asArr<Rec>(open.data, "rows", "questions", "items")}
              empty="No questions are waiting."
              title={(x) => pick(x, "question")}
              status={() => "open"}
              meta={(x) => [
                { k: "Asked", v: stampOf(x.createdAt) },
                { k: "Times asked", v: num(x.count) > 1 ? String(num(x.count)) : "" },
                { k: "Area", v: label(pick(x, "category")) },
              ]}
            />
          )}
        </Loaded>
        <p className="text-xs text-ink/60">
          To answer one, write a guide on the first tab and mention the question in its summary.
        </p>
      </Panel>
      <Panel title="Fixes people say did not help">
        <Loaded q={weak}>
          {() => (
            <ItemList
              rows={asArr<Rec>(weak.data, "rows", "guides", "items")}
              empty="No fix has been marked unhelpful."
              title={(x) => pick(x, "title", "slug")}
              status={() => "needs work"}
              meta={(x) => [
                { k: "Said no", v: String(num(x.notHelpful, num(x.no))) },
                { k: "Said yes", v: String(num(x.helpful, num(x.yes))) },
              ]}
              body={(x) =>
                asArr<unknown>(x.comments).length > 0 && (
                  <ul className="list-disc pl-5 text-xs text-ink/75">
                    {asArr<unknown>(x.comments)
                      .slice(0, 4)
                      .map((c, i) => (
                        <li key={i}>{str(c)}</li>
                      ))}
                  </ul>
                )
              }
            />
          )}
        </Loaded>
      </Panel>
      <Panel
        title="When people needed a person"
        note="Which routes people take after help articles do not work."
      >
        <Loaded q={rep}>
          {() => (
            <>
              <Tally items={nums.slice(0, 6).map(([k, v]) => ({ k: label(k), v }))} />
              {byRoute.length > 0 && (
                <BarList
                  items={byRoute.map((x) => ({
                    label: label(pick(x, "route", "key", "label")),
                    value: num(x.count),
                  }))}
                  total={Math.max(1, ...byRoute.map((x) => num(x.count)))}
                />
              )}
              {byArticle.length > 0 && (
                <div>
                  <h4 className="mb-1 text-sm font-semibold">Articles people gave up on</h4>
                  <ItemList
                    rows={byArticle}
                    title={(x) => pick(x, "title", "slug")}
                    meta={(x) => [{ k: "Contacts afterwards", v: String(num(x.count)) }]}
                  />
                </div>
              )}
            </>
          )}
        </Loaded>
      </Panel>
    </div>
  );
}

/* ---------- page ---------- */
export default function AdminHelpOffice() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a59.help-office.tab", "write");
  const rev = useGet<unknown>(`${B}/reviews`);
  const overdue = asArr<Rec>(rev.data, "rows", "board", "items").filter(
    (r) => (daysUntil(r.nextReviewAt ?? r.dueAt) ?? 1) < 0,
  ).length;
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <PageHeader
        title="Help office"
        intro="Write and publish help for learners, trainers and administrators, keep it reviewed, and see where people get stuck."
      />
      {overdue > 0 && (
        <div className="mt-3">
          <Banner tone="warn">{plural(overdue, "article")} overdue for review.</Banner>
        </div>
      )}
      <div className="mt-4">
        <PortalSection title="Help office">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Help office sections" />
          <TabPanel id={tab}>
            {tab === "write" && <WriteTab />}
            {tab === "history" && <HistoryTab />}
            {tab === "review" && <ReviewTab />}
            {tab === "media" && <MediaTab />}
            {tab === "track" && <TrackTab />}
            {tab === "gaps" && <GapsTab />}
          </TabPanel>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
