// A62 COL — a trainer's tools for running a discussion: prompts, who can enter, anonymity, retention, conduct guidelines and activity export.
// Real routes (under /registry-col44): POST|GET /courses/:id/prompts, GET /prompts/templates, POST /topics/:id/repost, PUT /topics/:id/restrictions, GET /topics/:id/restrictions/preview,
// GET /topics/:id/access, PUT /topics/:id/anonymity, POST /posts/:id/unmask, GET /topics/:id/unmask-log, PUT /topics/:id/retention, GET /courses/:id/retention/preview,
// POST /retention/sweep, POST /platform-guidelines, GET /courses/:id/guidelines, GET /courses/:id/guidelines/history, GET /courses/:id/export/:scope.
import { useState } from "react";
import { apiFetchBlob, openOrDownloadBlob } from "../../../lib/api";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field, TwoStep } from "../ui56";
import {
  Banner,
  DateTimeField,
  Segmented,
  asArr,
  label as words,
  num,
  rec,
  str,
  type Rec,
} from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, LineList, Select } from "../ui60";
import { AutoTable, iso } from "../ui61";
import { NumBox, ResultView, Section, useResult, whole } from "../ui62";
import { useCourseList } from "../ui61";

const B = "/registry-col44";

/* ---------- prompts ---------- */

export function PromptsPanel({ courseId }: { courseId: string }) {
  const tpl = useGet<unknown>(`${B}/prompts/templates`);
  const [n, setN] = useState(0);
  const mine = useGet<unknown>(`${B}/courses/${courseId}/prompts`, [courseId, n]);
  const courses = useCourseList();
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [due, setDue] = useState("");
  const [graded, setGraded] = useState(false);
  const [max, setMax] = useState("10");
  const [weak, setWeak] = useState(false);
  const [target, setTarget] = useState("");
  const [rdue, setRdue] = useState("");
  const [open, setOpen] = useState("");
  const act = useAction(() => setN((x) => x + 1));
  const templates = asArr<Rec>(tpl.data);
  const gm = whole(max);
  const problem =
    title.trim().length < 3
      ? "Give the prompt a title."
      : prompt.trim().length < 30
        ? "Write the prompt (at least 30 characters) so learners know what to do."
        : graded && (gm === null || gm <= 0)
          ? "Grading needs a total mark above zero."
          : "";
  return (
    <div className="space-y-4">
      <FormCard
        title="Start a discussion"
        note="A good prompt says what to write, roughly how much, and who to reply to."
        submit="Publish the prompt"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/courses/${courseId}/prompts`,
              "POST",
              {
                title: title.trim(),
                prompt: prompt.trim(),
                dueAt: due ? iso(due) : null,
                graded,
                ...(graded ? { gradeMax: gm } : {}),
                allowWeak: weak,
              },
              "Prompt published.",
            )
          ) {
            setTitle("");
            setPrompt("");
            setDue("");
            setGraded(false);
          }
        }}
      >
        <Loaded q={tpl}>
          {() =>
            templates.length ? (
              <div className="flex flex-wrap gap-2" role="group" aria-label="Starting points">
                {templates.map((t) => (
                  <button
                    key={str(t.key)}
                    type="button"
                    className="min-h-[44px] border border-line px-3 text-sm hover:border-navy"
                    onClick={() => {
                      setTitle(str(t.title));
                      setPrompt(str(t.prompt));
                    }}
                  >
                    Use “{str(t.title)}”
                  </button>
                ))}
              </div>
            ) : null
          }
        </Loaded>
        <Field label="Title" value={title} onChange={setTitle} max={140} />
        <Field label="Prompt" area rows={6} value={prompt} onChange={setPrompt} max={8000} />
        <DateTimeField label="Due (optional)" value={due} onChange={setDue} />
        <Check label="Mark this discussion" checked={graded} onChange={setGraded} />
        {graded && <NumBox label="Total marks" value={max} onChange={setMax} min={1} />}
        <Check
          label="Publish even if the prompt looks weak"
          checked={weak}
          onChange={setWeak}
          hint="The server warns when a prompt has no length, no deadline or no reply instruction."
        />
        {problem && <p className="text-xs text-ink/60">{problem}</p>}
      </FormCard>
      <Section title="Prompts in this course">
        <Loaded q={mine}>
          {() => (
            <ItemList
              rows={asArr<Rec>(mine.data)}
              empty="No prompts yet."
              title={(r) => str(r.title)}
              status={(r) => (r.graded === true ? "graded" : "")}
              meta={(r) => [
                { k: "Due", v: r.dueAt ? when(str(r.dueAt)) : "" },
                { k: "Posts", v: r.posts !== undefined ? String(num(r.posts)) : "" },
              ]}
              body={(r) =>
                open === str(r.id) ? (
                  <div className="mt-2 space-y-2 border-t border-line pt-2">
                    <Select
                      label="Use it again in"
                      value={target}
                      onChange={setTarget}
                      options={courses.options.filter((o) => o.id !== courseId)}
                      none="Choose another course"
                    />
                    <DateTimeField
                      label="New due date (optional)"
                      value={rdue}
                      onChange={setRdue}
                    />
                    <Go
                      busy={act.busy}
                      disabled={!target}
                      onClick={() =>
                        void act.run(
                          `${B}/topics/${str(r.id)}/repost`,
                          "POST",
                          { courseId: target, dueAt: rdue ? iso(rdue) : null },
                          "Prompt copied to the other course.",
                        )
                      }
                    >
                      Copy it there
                    </Go>
                  </div>
                ) : null
              }
              actions={(r) => (
                <button
                  type="button"
                  className="min-h-[44px] text-sm text-navy underline"
                  onClick={() => setOpen(open === str(r.id) ? "" : str(r.id))}
                >
                  {open === str(r.id) ? "Close" : "Reuse in another course"}
                </button>
              )}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- who can enter ---------- */

export function AccessPanel({ topicId }: { topicId: string }) {
  const cur = useGet<unknown>(`${B}/topics/${topicId}/access`, [topicId]);
  const prev = useGet<unknown>(`${B}/topics/${topicId}/restrictions/preview`, [topicId]);
  const [entries, setEntries] = useState<string[]>([]);
  const act = useAction(() => {
    cur.reload();
    prev.reload();
  });
  const a = rec(cur.data);
  const p = rec(prev.data);
  return (
    <div className="space-y-4">
      <Section title="Who can enter now">
        <Loaded q={cur}>
          {() => (
            <Banner
              tone={a.allowed === false ? "warn" : "ok"}
              title={a.allowed === false ? "You are outside the restriction" : "You can enter"}
            >
              {str(a.reason ?? a.message)}
            </Banner>
          )}
        </Loaded>
      </Section>
      <FormCard
        title="Limit the topic to some people"
        note="Write a group name, a role, or a person's e-mail on each line. With nothing listed, everyone enrolled can enter."
        submit="Save the limits"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        onSubmit={() =>
          act.run(
            `${B}/topics/${topicId}/restrictions`,
            "PUT",
            { entries: entries.map((x) => x.trim()).filter(Boolean) },
            "Limits saved.",
          )
        }
      >
        <LineList
          label="Allowed"
          items={entries}
          onChange={setEntries}
          max={50}
          addLabel="Add a line"
          placeholder="Group, role or e-mail"
        />
      </FormCard>
      <Section title="Who would be let in" note="Read from what is saved, not from the box above.">
        <Loaded q={prev}>
          {() => (
            <>
              <p className="text-sm">
                {num(p.count ?? p.allowed)} of {num(p.enrolled ?? p.total)} enrolled people can
                enter.
              </p>
              <ResultView data={p} skip={["count", "allowed", "enrolled", "total"]} />
            </>
          )}
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- anonymity ---------- */

export function AnonymityPanel({ topicId }: { topicId: string }) {
  const log = useGet<unknown>(`${B}/topics/${topicId}/unmask-log`, [topicId]);
  const [mode, setMode] = useState<"off" | "optional" | "required">("off");
  const [post, setPost] = useState("");
  const [why, setWhy] = useState("");
  const act = useAction(log.reload);
  const posts = useGet<unknown>(`${B}/topics/${topicId}`, [topicId]);
  const anon = asArr<Rec>(rec(posts.data).posts).filter(
    (p) =>
      /anonym|alias/i.test(str(p.author)) ||
      /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(str(p.author)) === false,
  );
  return (
    <div className="space-y-4">
      <FormCard
        title="Anonymity"
        note="Choose whether learners can hide their name. This does not change posts already made."
        submit="Save"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        onSubmit={() =>
          act.run(`${B}/topics/${topicId}/anonymity`, "PUT", { mode }, "Anonymity saved.")
        }
      >
        <Segmented
          name="Anonymity"
          value={mode}
          onChange={setMode}
          options={[
            { id: "off", label: "Names always shown" },
            { id: "optional", label: "Learner chooses" },
            { id: "required", label: "Always anonymous" },
          ]}
        />
      </FormCard>
      <FormCard
        title="Reveal who wrote an anonymous post"
        note="Only for a serious reason such as abuse or a threat. The reason is recorded and the author can be told."
        submit="Reveal the author"
        danger
        busy={act.busy}
        disabled={!post || why.trim().length < 10}
        onSubmit={() =>
          act.run(
            `${B}/posts/${post}/unmask`,
            "POST",
            { reason: why.trim() },
            "The author was revealed and this was logged.",
          )
        }
      >
        <Select
          label="Post"
          value={post}
          onChange={setPost}
          options={anon.map((p) => ({
            id: str(p.id),
            label: `${str(p.author)}: ${str(p.body).slice(0, 60)}`,
          }))}
          none="Choose a post"
        />
        <Field
          label="Reason"
          area
          rows={2}
          value={why}
          onChange={setWhy}
          max={500}
          hint="At least 10 characters."
        />
      </FormCard>
      <Section title="Every time someone was revealed">
        <Loaded q={log}>
          {() => (
            <AutoTable
              caption="Reveals"
              rows={asArr<Rec>(log.data).map((r) => ({ ...r, when: when(str(r.createdAt)) }))}
              only={["when", "by", "post", "reason"]}
              empty="Nobody has been revealed in this topic."
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- retention ---------- */

export function RetentionPanel({ topicId, courseId }: { topicId: string; courseId: string }) {
  const prev = useGet<unknown>(`${B}/courses/${courseId}/retention/preview`, [courseId]);
  const [on, setOn] = useState(false);
  const [days, setDays] = useState("365");
  const [action, setAction] = useState<"archive" | "anonymise" | "delete">("archive");
  const act = useAction(prev.reload);
  const sweep = useAction();
  const d = whole(days);
  const bad = on && (d === null || d < 30 || d > 3650);
  return (
    <div className="space-y-4">
      <FormCard
        title="How long posts are kept"
        note="After this long with no new posts, the topic is archived, made anonymous or deleted."
        submit="Save"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!bad}
        onSubmit={() =>
          act.run(
            `${B}/topics/${topicId}/retention`,
            "PUT",
            { days: on ? d : null, action },
            "Retention saved.",
          )
        }
      >
        <Check label="Clean this topic up automatically" checked={on} onChange={setOn} />
        {on && (
          <>
            <NumBox
              label="Keep for"
              value={days}
              onChange={setDays}
              min={30}
              max={3650}
              suffix="days"
            />
            {bad && <p className="text-xs text-red-700">Between 30 and 3650 days.</p>}
            <Segmented
              name="Then"
              value={action}
              onChange={setAction}
              options={[
                { id: "archive", label: "Archive it" },
                { id: "anonymise", label: "Remove names" },
                { id: "delete", label: "Delete it" },
              ]}
            />
            {action === "delete" && (
              <Banner tone="danger" title="Deleted posts cannot be brought back">
                Choose archive if you may need them for appeals or audits.
              </Banner>
            )}
          </>
        )}
      </FormCard>
      <Section
        title="Topics in this course due for clean-up"
        note="What would happen the next time the clean-up runs."
      >
        <Loaded q={prev}>
          {() => (
            <AutoTable
              caption="Clean-up preview"
              rows={asArr<Rec>(prev.data)}
              only={["title", "action", "due", "daysIdle", "retentionDays"]}
              empty="No topic in this course has a clean-up rule."
            />
          )}
        </Loaded>
      </Section>
      <Section
        title="Run the clean-up now"
        note="Administrators only. It also runs on its own each night."
      >
        <div className="flex flex-wrap items-center gap-3">
          <TwoStep
            label="Run clean-up for every course"
            danger
            sure="Yes, run it"
            onYes={() =>
              void sweep.run(`${B}/retention/sweep`, "POST", undefined, "Clean-up finished.")
            }
          />
          {sweep.msg && (
            <span role="status" className="text-xs text-forest">
              {sweep.msg}
            </span>
          )}
          {sweep.err && (
            <span role="alert" className="text-xs text-red-700">
              {sweep.err}
            </span>
          )}
        </div>
      </Section>
    </div>
  );
}

/* ---------- conduct guidelines ---------- */

export function GuidelinesPanel({ courseId, admin }: { courseId: string; admin: boolean }) {
  const cur = useGet<unknown>(`${B}/courses/${courseId}/guidelines`, [courseId]);
  const hist = useGet<unknown>(`${B}/courses/${courseId}/guidelines/history`, [courseId]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [def, setDef] = useState(true);
  const act = useAction(() => {
    cur.reload();
    hist.reload();
  });
  const g = rec(cur.data);
  return (
    <div className="space-y-4">
      <Section title="Rules for taking part" note="What learners agree to before they post.">
        <Loaded q={cur}>
          {() => (
            <div className="space-y-1 text-sm">
              <p className="font-medium">{str(g.title)}</p>
              <div className="max-h-72 overflow-auto whitespace-pre-wrap border border-line bg-white p-3">
                {str(g.body)}
              </div>
              {!!str(g.source) && (
                <p className="text-xs text-ink/60">From: {words(str(g.source))}</p>
              )}
            </div>
          )}
        </Loaded>
      </Section>
      {admin && (
        <FormCard
          title="Publish college-wide guidelines"
          note="These apply to every course that has not written its own."
          submit="Publish"
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          disabled={!def && (title.trim().length < 3 || body.trim().length < 50)}
          onSubmit={() =>
            act.run(
              `${B}/platform-guidelines`,
              "POST",
              def ? { useDefault: true } : { title: title.trim(), body: body.trim() },
              "Guidelines published.",
            )
          }
        >
          <Check label="Use the college's standard text" checked={def} onChange={setDef} />
          {!def && (
            <>
              <Field label="Title" value={title} onChange={setTitle} max={120} />
              <Field
                label="Text"
                area
                rows={10}
                value={body}
                onChange={setBody}
                max={20000}
                hint="At least 50 characters."
              />
            </>
          )}
        </FormCard>
      )}
      <Section title="Earlier versions">
        <Loaded q={hist}>
          {() => (
            <AutoTable
              caption="Guideline versions"
              rows={asArr<Rec>(hist.data).map((r) => ({
                ...r,
                when: when(str(r.createdAt ?? r.publishedAt)),
              }))}
              only={["version", "title", "when", "by"]}
              empty="No earlier versions."
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- export ---------- */

const SCOPES = [
  { id: "forum", label: "All forum posts" },
  { id: "contributions", label: "Who contributed what to group work" },
  { id: "membership", label: "Who belongs to which group" },
];
export function ExportPanel({ courseId }: { courseId: string }) {
  const [scope, setScope] = useState("forum");
  const [fmt, setFmt] = useState<"csv" | "json">("csv");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const run = async () => {
    setBusy(true);
    setErr("");
    setOk("");
    try {
      const f = await apiFetchBlob(`${B}/courses/${courseId}/export/${scope}?format=${fmt}`);
      openOrDownloadBlob(f.blob, f.filename ?? `${scope}.${fmt}`);
      setOk("Downloaded.");
    } catch (e) {
      setErr((e as Error).message || "That did not work.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section
      title="Download discussion data"
      note="A table you can open in a spreadsheet. It contains people's names and words, so keep it private."
    >
      <Select label="What to download" value={scope} onChange={setScope} options={SCOPES} />
      <Segmented
        name="File type"
        value={fmt}
        onChange={setFmt}
        options={[
          { id: "csv", label: "Spreadsheet (CSV)" },
          { id: "json", label: "Data (JSON)" },
        ]}
      />
      <Go busy={busy} onClick={() => void run()}>
        Download
      </Go>
      {ok && (
        <p role="status" className="text-sm text-forest">
          {ok}
        </p>
      )}
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
    </Section>
  );
}
export { useResult, ResultView };
