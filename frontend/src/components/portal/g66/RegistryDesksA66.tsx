// A66 — Registry desks A. Real routes called here:
//   registry-cnt43 (mount /api/registry-cnt43)
//     POST   /registry-cnt43/embeds/:kind/check         test a link before embedding (documents, presentations, interactives)
//     GET    /registry-cnt43/lessons/:id/:kind          embeds already on a lesson
//     POST   /registry-cnt43/lessons/:id/:kind          add one
//     DELETE /registry-cnt43/:kind/:id                  remove one
//   registry-prv38 (mount /api/registry-prv38)
//     GET  /registry-prv38/ai                           published AI uses and their data promises
//     POST /registry-prv38/ai/:id/opt-out | opt-in      a person's choice per AI use
//     GET  /registry-prv38/feature-reviews/pending      feature reviews waiting
//     POST /registry-prv38/feature-reviews/:id/reopen   reopen a closed review
//     GET  /registry-prv38/incidents                    data incident register
//   registry-sup37 (mount /api/registry-sup37)
//     GET  /registry-sup37/faq                          answers grouped by topic, or searched
//     GET  /registry-sup37/guides                       guided help flows
//     POST /registry-sup37/guides/runs/:id/abandon      give up a guided run
//   registry-lms38 (mount /api/registry-lms38)
//     GET  /registry-lms38/list-views                   saved list views of the signed-in person
//   registry-iam37 (mount /api/registry-iam37)
//     GET  /registry-iam37/lifecycle/:id/onboarding     onboarding tasks of a person
//     GET  /registry-iam37/lifecycle/:id/offboarding    offboarding tasks of a person
//   plus /me/courses, /trainer-self/course-options, /content/course/:id/outline for pickers
import { useMemo, useState } from "react";
import { Loaded, Tabs, TabPanel, useAction, useGet, when } from "../ui51";
import { Field, Meter, TwoStep } from "../ui56";
import { Banner, PageHeader, bool, clip, label, num, str, type Rec } from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { Go, ItemList, useTeachingCourses } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Strip, nameFrom, newestFirst, rowsFrom } from "./kit66";

const CNT = "/registry-cnt43";
const PRV = "/registry-prv38";
const SUP = "/registry-sup37";
const LMS = "/registry-lms38";
const IAM = "/registry-iam37";
const OUT = "/content";

const rec0 = (d: unknown): Rec =>
  d && typeof d === "object" && !Array.isArray(d) ? (d as Rec) : {};

/* ------------------------------------------------------------- embeds */

const KINDS = [
  {
    id: "documents",
    label: "Documents",
    hint: "A PDF or shared document opened inside the lesson.",
  },
  { id: "presentations", label: "Presentations", hint: "Slides opened inside the lesson." },
  {
    id: "interactives",
    label: "Interactive activities",
    hint: "A web activity opened inside the lesson.",
  },
];

function useLessons(courseId: string) {
  const outline = useGet<unknown>(courseId ? `${OUT}/course/${courseId}/outline` : null);
  const lessons = useMemo(() => {
    const out: { id: string; label: string }[] = [];
    const root = rec0(outline.data);
    for (const m of rowsFrom(root.modules ?? outline.data, "modules")) {
      for (const l of rowsFrom(m.lessons)) {
        if (str(l.id))
          out.push({
            id: str(l.id),
            label: `${nameFrom(m, "title") || "Module"} · ${nameFrom(l, "title") || "Lesson"}`,
          });
      }
    }
    return out;
  }, [outline.data]);
  return { lessons, busy: outline.busy, err: outline.err };
}

function EmbedList({ lessonId, kind }: { lessonId: string; kind: string }) {
  const q = useGet<unknown>(`${CNT}/lessons/${lessonId}/${kind}`);
  const [title, setTitle] = useState("");
  const [link, setLink] = useState("");
  const [verdict, setVerdict] = useState<{ ok: boolean; text: string } | null>(null);
  const done = () => {
    setTitle("");
    setLink("");
    setVerdict(null);
    q.reload();
  };
  const act = useAction(done);
  const test = useAction();
  const rows = useMemo(() => rowsFrom(q.data, "items", kind), [q.data, kind]);
  const bad = link.trim() && !/^https:\/\//i.test(link.trim());
  const why = !title.trim()
    ? "Give it a title."
    : !link.trim()
      ? "Paste its link."
      : bad
        ? "Use a secure link that starts with https://."
        : "";
  const check = async () => {
    setVerdict(null);
    const ok = await test.run(
      `${CNT}/embeds/${kind}/check`,
      "POST",
      { url: link.trim() },
      "Link checked.",
    );
    if (ok) setVerdict({ ok: true, text: "The link can be embedded." });
  };
  return (
    <div className="space-y-3">
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="Nothing is embedded on this lesson yet."
            title={(r) => nameFrom(r, "title") || "Embedded item"}
            meta={(r) => [
              { k: "Link", v: clip(nameFrom(r, "url"), 70) },
              { k: "Added", v: when(str(r.createdAt)) },
            ]}
            actions={(r) => (
              <TwoStep
                label="Remove"
                sure="Yes, remove it"
                danger
                onYes={() =>
                  void act.run(`${CNT}/${kind}/${str(r.id)}`, "DELETE", undefined, "Removed.")
                }
              />
            )}
          />
        )}
      </Loaded>
      <FormCard
        title="Embed something"
        submit="Add to lesson"
        onSubmit={() =>
          act.run(
            `${CNT}/lessons/${lessonId}/${kind}`,
            "POST",
            { title: title.trim(), url: link.trim() },
            "Added to the lesson.",
          )
        }
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!why}
      >
        <Field label="Title" value={title} onChange={setTitle} max={150} required />
        <Field
          label="Link"
          value={link}
          onChange={(v) => {
            setLink(v);
            setVerdict(null);
          }}
          type="url"
          required
          hint="Check the link first so learners never meet a blocked page."
        />
        <div className="flex flex-wrap items-center gap-3">
          <Go quiet busy={test.busy} disabled={!link.trim() || !!bad} onClick={() => void check()}>
            Check this link
          </Go>
          {verdict && (
            <span role="status" className="text-sm text-green-800">
              {verdict.text}
            </span>
          )}
          {test.err && (
            <span role="alert" className="text-sm text-red-700">
              {test.err}
            </span>
          )}
        </div>
        {why && <p className="text-xs text-ink/60">Add is off: {why}</p>}
      </FormCard>
    </div>
  );
}

export function EmbedsDesk66() {
  const t = useTeachingCourses();
  const [courseId, setCourseId] = useState("");
  const [lessonId, setLessonId] = useState("");
  const [kind, setKind] = useState("documents");
  const ls = useLessons(courseId);
  const current = KINDS.find((k) => k.id === kind);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Embedded documents, slides and activities"
        intro="Put outside material inside a lesson. Check each link first."
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label="Course"
          value={courseId}
          onChange={(v) => {
            setCourseId(v);
            setLessonId("");
          }}
          none="Choose a course…"
          options={t.options}
        />
        <Select
          label="Lesson"
          value={lessonId}
          onChange={setLessonId}
          none={
            courseId ? (ls.busy ? "Loading lessons…" : "Choose a lesson…") : "Choose a course first"
          }
          options={ls.lessons}
        />
      </div>
      {ls.err && (
        <Banner tone="warn" title="Lessons could not be loaded">
          {ls.err}
        </Banner>
      )}
      <Tabs
        label="Kinds of embed"
        value={kind}
        onChange={setKind}
        tabs={KINDS.map((k) => ({ id: k.id, label: k.label }))}
      />
      <TabPanel id={kind}>
        {current && <p className="text-sm text-ink/70">{current.hint}</p>}
        {lessonId ? (
          <EmbedList key={`${lessonId}-${kind}`} lessonId={lessonId} kind={kind} />
        ) : (
          <p className="text-sm text-ink/60">Choose a course and a lesson to begin.</p>
        )}
      </TabPanel>
    </div>
  );
}

/* ------------------------------------------------------------- privacy */

function AiUsesPanel() {
  const q = useGet<unknown>(`${PRV}/ai`);
  const act = useAction(q.reload);
  const rows = useMemo(() => rowsFrom(q.data, "features", "items", "uses"), [q.data]);
  const out = rows.filter((r) => bool(r.optedOut)).length;
  return (
    <Loaded q={q}>
      {() => (
        <div className="space-y-3">
          <Strip
            items={[
              { k: "AI uses", v: rows.length },
              { k: "You have opted out of", v: out, tone: out ? "warn" : "neutral" },
            ]}
          />
          {act.err && (
            <p role="alert" className="text-sm text-red-700">
              {act.err}
            </p>
          )}
          {act.msg && (
            <p role="status" className="text-sm text-green-800">
              {act.msg}
            </p>
          )}
          <ItemList
            rows={rows}
            empty="No AI uses have been published."
            title={(r) => label(nameFrom(r, "feature", "name")) || "AI feature"}
            status={(r) => (bool(r.optedOut) ? "opted_out" : "on")}
            meta={(r) => [
              { k: "Provider", v: nameFrom(r, "provider") },
              {
                k: "Data sent",
                v: Array.isArray(r.dataSent)
                  ? (r.dataSent as unknown[]).map(String).join(", ")
                  : nameFrom(r, "dataSent"),
              },
              { k: "Kept for", v: nameFrom(r, "retention") },
            ]}
            actions={(r) =>
              bool(r.optOutAllowed) ? (
                bool(r.optedOut) ? (
                  <Go
                    quiet
                    busy={act.busy}
                    onClick={() =>
                      void act.run(
                        `${PRV}/ai/${str(r.id)}/opt-in`,
                        "POST",
                        undefined,
                        "You are opted in again.",
                      )
                    }
                  >
                    Turn it back on
                  </Go>
                ) : (
                  <TwoStep
                    label="Opt out"
                    sure="Yes, opt me out"
                    danger
                    onYes={() =>
                      void act.run(
                        `${PRV}/ai/${str(r.id)}/opt-out`,
                        "POST",
                        undefined,
                        "You are opted out.",
                      )
                    }
                  />
                )
              ) : (
                <span className="text-xs text-ink/60">This use cannot be switched off.</span>
              )
            }
          />
        </div>
      )}
    </Loaded>
  );
}

function ReviewsPanel() {
  const q = useGet<unknown>(`${PRV}/feature-reviews/pending`);
  const act = useAction(q.reload);
  const rows = useMemo(
    () => newestFirst(rowsFrom(q.data, "reviews", "items", "pending"), "requestedAt", "createdAt"),
    [q.data],
  );
  return (
    <Loaded q={q}>
      {() => (
        <div className="space-y-3">
          {act.err && (
            <p role="alert" className="text-sm text-red-700">
              {act.err}
            </p>
          )}
          {act.msg && (
            <p role="status" className="text-sm text-green-800">
              {act.msg}
            </p>
          )}
          <ItemList
            rows={rows}
            empty="No privacy reviews are waiting."
            title={(r) => label(nameFrom(r, "feature", "name", "title")) || "Feature review"}
            status={(r) => str(r.status)}
            meta={(r) => [
              { k: "Asked", v: when(str(r.requestedAt) || str(r.createdAt)) },
              { k: "Owner", v: nameFrom(r, "ownerName", "owner") },
            ]}
            actions={(r) =>
              /closed|approved|rejected|done/i.test(str(r.status)) ? (
                <TwoStep
                  label="Reopen this review"
                  sure="Yes, reopen"
                  onYes={() =>
                    void act.run(
                      `${PRV}/feature-reviews/${str(r.id)}/reopen`,
                      "POST",
                      undefined,
                      "Review reopened.",
                    )
                  }
                />
              ) : null
            }
          />
        </div>
      )}
    </Loaded>
  );
}

function IncidentsPanel() {
  const [status, setStatus] = useState("");
  const listPath = `${PRV}/incidents`;
  const q = useGet<unknown>(
    status ? `${listPath}?status=${encodeURIComponent(status)}` : listPath,
    [status],
  );
  const rows = useMemo(
    () => newestFirst(rowsFrom(q.data, "incidents", "items"), "discoveredAt", "createdAt"),
    [q.data],
  );
  const serious = rows.filter(
    (r) => /high|critical|severe/i.test(str(r.severity)) && !/closed|resolved/i.test(str(r.status)),
  ).length;
  return (
    <div className="space-y-3">
      <Select
        label="Status"
        value={status}
        onChange={setStatus}
        none="All incidents"
        options={[
          { id: "open", label: "Open" },
          { id: "investigating", label: "Investigating" },
          { id: "contained", label: "Contained" },
          { id: "closed", label: "Closed" },
        ]}
      />
      <Loaded q={q}>
        {() => (
          <>
            <Strip
              items={[
                { k: "Incidents", v: rows.length },
                { k: "Serious and still open", v: serious, tone: serious ? "danger" : "ok" },
                { k: "People affected", v: rows.reduce((n, r) => n + num(r.affectedCount), 0) },
              ]}
            />
            <ItemList
              rows={rows}
              empty="No data incidents are on the register."
              title={(r) => nameFrom(r, "title") || "Incident"}
              status={(r) => str(r.status)}
              tone={(r) => (/critical|high|severe/i.test(str(r.severity)) ? "danger" : undefined)}
              meta={(r) => [
                { k: "Severity", v: label(str(r.severity)) },
                { k: "Found", v: when(str(r.discoveredAt)) },
                {
                  k: "Affected",
                  v: r.affectedCount === undefined ? "" : String(num(r.affectedCount)),
                },
                { k: "What happened", v: clip(nameFrom(r, "description"), 140) },
              ]}
            />
          </>
        )}
      </Loaded>
    </div>
  );
}

export function PrivacyRegisterDesk66() {
  const [tab, setTab] = useState("ai");
  return (
    <div className="space-y-4">
      <PageHeader
        title="AI choices, privacy reviews and incidents"
        intro="See how AI uses your data, reopen a review and follow data incidents."
      />
      <Tabs
        label="Privacy sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "ai", label: "AI uses" },
          { id: "rev", label: "Feature reviews" },
          { id: "inc", label: "Incident register" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "ai" ? <AiUsesPanel /> : tab === "rev" ? <ReviewsPanel /> : <IncidentsPanel />}
      </TabPanel>
    </div>
  );
}

/* ------------------------------------------------------- help and views */

function FaqPanel() {
  const [text, setText] = useState("");
  const faqPath = `${SUP}/faq`;
  const q = useGet<unknown>(
    text.trim().length >= 2 ? `${faqPath}?q=${encodeURIComponent(text.trim())}` : faqPath,
    [text],
  );
  const d = q.data;
  const groups = useMemo(() => {
    const root = rec0(d);
    const raw = root.groups ?? root.categories ?? d;
    if (Array.isArray(raw)) {
      const flat = raw.map((x) => rec0(x));
      if (flat.some((x) => Array.isArray(x.items) || Array.isArray(x.entries)))
        return flat.map((g) => ({
          name: nameFrom(g, "category", "name", "title") || "General",
          items: rowsFrom(g.items ?? g.entries),
        }));
      return [{ name: text.trim() ? "Matches" : "Answers", items: flat }];
    }
    return Object.entries(rec0(raw))
      .filter(([, v]) => Array.isArray(v))
      .map(([k, v]) => ({ name: k, items: (v as unknown[]).map((x) => rec0(x)) }));
  }, [d, text]);
  return (
    <div className="space-y-3">
      <Field
        label="Search answers"
        value={text}
        onChange={setText}
        placeholder="For example: reset password"
      />
      <Loaded q={q}>
        {() =>
          groups.every((g) => g.items.length === 0) ? (
            <p className="text-sm text-ink/60">
              No answer matches. Try fewer words, or ask support.
            </p>
          ) : (
            <div className="space-y-4">
              {groups.map((g) => (
                <section key={g.name} aria-label={g.name}>
                  <h3 className="mb-1 font-display text-lg">{label(g.name)}</h3>
                  <ul className="space-y-1">
                    {g.items.map((f, i) => (
                      <li key={str(f.id) || String(i)} className="border border-line bg-white">
                        <details>
                          <summary className="min-h-[44px] cursor-pointer px-3 py-2 text-sm font-medium">
                            {nameFrom(f, "question", "title")}
                          </summary>
                          <p className="whitespace-pre-wrap px-3 pb-3 text-sm text-ink/80">
                            {nameFrom(f, "answer", "body")}
                          </p>
                        </details>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )
        }
      </Loaded>
    </div>
  );
}

function GuidesPanel() {
  const q = useGet<unknown>(`${SUP}/guides`);
  const act = useAction(q.reload);
  const rows = useMemo(() => rowsFrom(q.data, "guides", "flows", "items"), [q.data]);
  return (
    <Loaded q={q}>
      {() => (
        <div className="space-y-2">
          {act.err && (
            <p role="alert" className="text-sm text-red-700">
              {act.err}
            </p>
          )}
          {act.msg && (
            <p role="status" className="text-sm text-green-800">
              {act.msg}
            </p>
          )}
          <ItemList
            rows={rows}
            empty="No guided help is set up."
            title={(r) => nameFrom(r, "title", "name") || "Guide"}
            status={(r) => (str(r.runId) ? "in_progress" : "")}
            meta={(r) => [
              { k: "About", v: nameFrom(r, "description", "summary") },
              { k: "Steps", v: String(rowsFrom(r.steps).length || num(r.stepCount) || "") },
            ]}
            actions={(r) =>
              str(r.runId) ? (
                <TwoStep
                  label="Give up this guide"
                  sure="Yes, stop it"
                  danger
                  onYes={() =>
                    void act.run(
                      `${SUP}/guides/runs/${str(r.runId)}/abandon`,
                      "POST",
                      undefined,
                      "Guide stopped.",
                    )
                  }
                />
              ) : null
            }
          />
        </div>
      )}
    </Loaded>
  );
}

function ViewsPanel() {
  const q = useGet<unknown>(`${LMS}/list-views`);
  const rows = useMemo(() => rowsFrom(q.data, "views", "items"), [q.data]);
  return (
    <Loaded q={q}>
      {() => (
        <ItemList
          rows={rows}
          empty="You have not saved any list views."
          title={(r) => nameFrom(r, "name") || "Saved view"}
          meta={(r) => [
            { k: "Used on", v: label(str(r.scope)) },
            { k: "Filters", v: Object.keys(rec0(r.query)).join(", ") },
            { k: "Saved", v: when(str(r.createdAt)) },
          ]}
        />
      )}
    </Loaded>
  );
}

export function HelpAnswersDesk66() {
  const [tab, setTab] = useState("faq");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Answers, guides and saved views"
        intro="Find an answer yourself, follow a guided fix and see the list views you saved."
      />
      <Tabs
        label="Help sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "faq", label: "Answers" },
          { id: "guides", label: "Guided help" },
          { id: "views", label: "Saved list views" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "faq" ? <FaqPanel /> : tab === "guides" ? <GuidesPanel /> : <ViewsPanel />}
      </TabPanel>
    </div>
  );
}

/* ------------------------------------------------------------ lifecycle */

function TaskBoard({ userId, kind }: { userId: string; kind: "onboarding" | "offboarding" }) {
  const q = useGet<unknown>(
    kind === "onboarding"
      ? `${IAM}/lifecycle/${userId}/onboarding`
      : `${IAM}/lifecycle/${userId}/offboarding`,
  );
  return (
    <Loaded
      q={q}
      empty={<p className="text-sm text-ink/60">No tasks have been started for this person.</p>}
    >
      {(d) => {
        const tasks = rowsFrom(rec0(d).tasks ?? d, "tasks", "items");
        const done = tasks.filter(
          (t) => bool(t.done) || bool(t.completed) || /done|complete|skipped/i.test(str(t.status)),
        ).length;
        return (
          <div className="space-y-3">
            <Meter
              label={`${done} of ${tasks.length} tasks done`}
              value={done}
              max={Math.max(tasks.length, 1)}
            />
            <ItemList
              rows={tasks}
              empty="No tasks."
              title={(t) => label(nameFrom(t, "title", "label", "key")) || "Task"}
              status={(t) => (bool(t.done) || bool(t.completed) ? "done" : str(t.status))}
              meta={(t) => [
                { k: "Done by", v: nameFrom(t, "completedByName", "byName") },
                { k: "When", v: when(str(t.completedAt)) },
              ]}
            />
          </div>
        );
      }}
    </Loaded>
  );
}

export function LifecycleDesk66() {
  const dir = useDirectory();
  const [userId, setUserId] = useState("");
  const [tab, setTab] = useState("onboarding");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Joining and leaving checklists"
        intro="Follow the tasks for a new starter or someone who is leaving."
      />
      <PersonPicker
        labelText="Person"
        value={userId}
        onChange={setUserId}
        people={dir.people}
        ok={dir.ok}
      />
      {userId ? (
        <>
          <Tabs
            label="Checklist"
            value={tab}
            onChange={setTab}
            tabs={[
              { id: "onboarding", label: "Joining" },
              { id: "offboarding", label: "Leaving" },
            ]}
          />
          <TabPanel id={tab}>
            <TaskBoard
              key={`${userId}-${tab}`}
              userId={userId}
              kind={tab === "onboarding" ? "onboarding" : "offboarding"}
            />
          </TabPanel>
        </>
      ) : (
        <p className="text-sm text-ink/60">Choose a person to see their checklist.</p>
      )}
    </div>
  );
}
