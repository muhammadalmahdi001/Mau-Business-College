// A63 SUP — the answers people find before they ask: FAQs, step-by-step guides, and what people say about the help they got.
// Real routes (under /registry-sup37): GET /faq/manage, GET /faq/candidates, POST /faq, DELETE /faq/:id, GET /guides/manage, POST /guides, GET /guides/stats,
// GET /feedback/mine, GET /feedback/follow-ups, POST /feedback/:id/followed-up, GET /feedback/summary.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field, Meter, TwoStep } from "../ui56";
import { Banner, Segmented, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable, FactList } from "../ui61";
import { NumBox, Section, Stat, Stats, whole } from "../ui62";
import { S } from "./supRoutes";
import { CATEGORIES } from "./Queue";

/* ---------- FAQs ---------- */

function FaqForm({
  edit,
  onDone,
  onClear,
  seed,
}: {
  edit: Rec | null;
  onDone: () => void;
  onClear: () => void;
  seed?: string;
}) {
  const [question, setQuestion] = useState(str(edit?.question) || seed || "");
  const [answer, setAnswer] = useState(str(edit?.answer));
  const [category, setCategory] = useState(str(edit?.category, "academic"));
  const [pinned, setPinned] = useState(edit?.pinned === true);
  const [published, setPublished] = useState(edit ? edit.published !== false : true);
  const [order, setOrder] = useState(edit ? String(num(edit.sortOrder)) : "0");
  const act = useAction(onDone);
  const o = whole(order);
  const problem =
    question.trim().length < 5
      ? "Write the question (at least 5 letters)."
      : answer.trim().length < 10
        ? "Write the answer (at least 10 letters)."
        : o === null
          ? "Order must be a whole number."
          : "";
  return (
    <FormCard
      title={edit ? "Change this question" : "Add a question and answer"}
      submit={edit ? "Save changes" : "Add it"}
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={async () => {
        const body: Rec = {
          question: question.trim(),
          answer: answer.trim(),
          category,
          pinned,
          published,
          sortOrder: o,
        };
        if (edit) body.id = str(edit.id);
        if (await act.run(S.saveFaq, "POST", body, "Saved.")) {
          setQuestion("");
          setAnswer("");
          onClear();
        }
      }}
    >
      {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
      <Field label="Question" value={question} onChange={setQuestion} max={300} required />
      <Field label="Answer" value={answer} onChange={setAnswer} area rows={5} max={4000} required />
      <Select label="Topic" value={category} onChange={setCategory} options={CATEGORIES} />
      <NumBox label="Order in the list" value={order} onChange={setOrder} min={0} max={1000} />
      <Check label="Show at the top" checked={pinned} onChange={setPinned} />
      <Check label="Visible to learners" checked={published} onChange={setPublished} />
      {edit && (
        <button type="button" className="min-h-[44px] text-sm underline" onClick={onClear}>
          Stop editing
        </button>
      )}
    </FormCard>
  );
}

export function FaqPanel() {
  const [n, setN] = useState(0);
  const all = useGet<unknown>(S.faqManage, [n]);
  const cand = useGet<unknown>(S.faqCandidates, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [edit, setEdit] = useState<Rec | null>(null);
  const [seed, setSeed] = useState("");
  const rows = asArr<Rec>(rec(all.data).faqs ?? rec(all.data).items ?? all.data);
  const cands = asArr<Rec>(rec(cand.data).candidates ?? cand.data);
  return (
    <div className="space-y-4">
      <Section
        title="Questions people keep asking"
        note="Requests that came up again and again with no matching FAQ. Turn the common ones into answers."
      >
        <Loaded q={cand}>
          {() => (
            <ItemList
              rows={cands}
              empty="No repeated questions need an answer."
              title={(c) => str(c.subject ?? c.question ?? c.text)}
              meta={(c) => [
                { k: "Asked", v: c.count ? `${num(c.count)} times` : "" },
                { k: "Topic", v: words(str(c.category)) },
              ]}
              actions={(c) => (
                <Go
                  onClick={() => {
                    setEdit(null);
                    setSeed(str(c.subject ?? c.question ?? c.text));
                  }}
                >
                  Write an answer
                </Go>
              )}
            />
          )}
        </Loaded>
      </Section>
      <Section title="All questions and answers">
        <Loaded q={all}>
          {() => (
            <ItemList
              rows={rows}
              empty="No questions yet."
              title={(r) => str(r.question)}
              status={(r) => (r.published === false ? "hidden" : r.pinned ? "top" : "shown")}
              meta={(r) => [
                { k: "Topic", v: words(str(r.category)) },
                { k: "Found helpful", v: r.helpful !== undefined ? String(num(r.helpful)) : "" },
                {
                  k: "Not helpful",
                  v: r.notHelpful !== undefined ? String(num(r.notHelpful)) : "",
                },
              ]}
              body={(r) => <p className="line-clamp-3 whitespace-pre-line">{str(r.answer)}</p>}
              actions={(r) => (
                <>
                  <Go
                    quiet
                    onClick={() => {
                      setSeed("");
                      setEdit(r);
                    }}
                  >
                    Change
                  </Go>
                  <TwoStep
                    danger
                    label="Delete"
                    sure="Yes, delete it"
                    onYes={() =>
                      void act.run(S.removeFaq(str(r.id)), "DELETE", undefined, "Deleted.")
                    }
                  />
                </>
              )}
            />
          )}
        </Loaded>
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
      </Section>
      <FaqForm
        key={`${edit ? str(edit.id) : "new"}-${seed}`}
        edit={edit}
        seed={seed}
        onDone={() => setN((x) => x + 1)}
        onClear={() => {
          setEdit(null);
          setSeed("");
        }}
      />
    </div>
  );
}

/* ---------- guided problem solving ---------- */

type Option = { label: string; next: string };
type Node = {
  id: string;
  type: "question" | "answer" | "escalate";
  text: string;
  options: Option[];
};

const NODE_TYPES = [
  { id: "question", label: "A question with choices" },
  { id: "answer", label: "An answer, the end" },
  { id: "escalate", label: "Hand over to a person" },
];

const toNodes = (d: unknown): Node[] =>
  asArr<Rec>(d).map((n) => ({
    id: str(n.id),
    type: (str(n.type) as Node["type"]) || "question",
    text: str(n.text),
    options: asArr<Rec>(n.options).map((o) => ({ label: str(o.label), next: str(o.next) })),
  }));

export function checkFlow(nodes: Node[], startId: string): string {
  if (!nodes.length) return "Add at least one step.";
  const ids = nodes.map((n) => n.id.trim());
  if (ids.some((i) => !i)) return "Every step needs a short name.";
  const dup = ids.find((i, k) => ids.indexOf(i) !== k);
  if (dup) return `The name “${dup}” is used twice.`;
  if (!ids.includes(startId)) return "Choose which step comes first.";
  for (const n of nodes) {
    if (!n.text.trim()) return `Step “${n.id}” has no text.`;
    if (n.type === "question") {
      if (n.options.length < 2) return `Question “${n.id}” needs at least two choices.`;
      for (const o of n.options) {
        if (!o.label.trim()) return `A choice in “${n.id}” has no words.`;
        if (!ids.includes(o.next))
          return `A choice in “${n.id}” leads to a step that does not exist.`;
      }
    }
  }
  return "";
}

function FlowEditor({
  edit,
  onDone,
  onClear,
}: {
  edit: Rec | null;
  onDone: () => void;
  onClear: () => void;
}) {
  const [slug, setSlug] = useState(str(edit?.slug));
  const [title, setTitle] = useState(str(edit?.title));
  const [category, setCategory] = useState(str(edit?.category, "technical"));
  const [start, setStart] = useState(str(edit?.startId));
  const [published, setPublished] = useState(edit ? edit.published !== false : false);
  const [nodes, setNodes] = useState<Node[]>(
    edit
      ? toNodes(edit.nodes)
      : [
          {
            id: "start",
            type: "question",
            text: "",
            options: [
              { label: "", next: "" },
              { label: "", next: "" },
            ],
          },
        ],
  );
  const act = useAction(onDone);
  const setNode = (i: number, patch: Partial<Node>) =>
    setNodes((a) => a.map((n, k) => (k === i ? { ...n, ...patch } : n)));
  const setOpt = (i: number, j: number, patch: Partial<Option>) =>
    setNodes((a) =>
      a.map((n, k) =>
        k === i
          ? { ...n, options: n.options.map((o, m) => (m === j ? { ...o, ...patch } : o)) }
          : n,
      ),
    );
  const flow = checkFlow(nodes, start);
  const problem = !/^[a-z0-9-]{3,40}$/.test(slug)
    ? "The address name is 3 to 40 lower-case letters, numbers or dashes."
    : title.trim().length < 5
      ? "Give the guide a title."
      : flow;
  return (
    <FormCard
      title={edit ? `Change the guide “${str(edit.title)}”` : "Make a guided fix"}
      note="A guide asks the learner questions and leads them to an answer or to a person. Each step has a short name; choices point at other steps by name."
      submit={published ? "Save and show to learners" : "Save as a draft"}
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={async () => {
        await act.run(
          S.saveGuide,
          "POST",
          {
            slug,
            title: title.trim(),
            category,
            startId: start,
            published,
            nodes: nodes.map((n) => ({
              id: n.id.trim(),
              type: n.type,
              text: n.text.trim(),
              ...(n.type === "question"
                ? { options: n.options.map((o) => ({ label: o.label.trim(), next: o.next })) }
                : {}),
            })),
          },
          "Guide saved.",
        );
        onClear();
      }}
    >
      {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
      <Field
        label="Address name"
        value={slug}
        onChange={(v) => setSlug(v.toLowerCase().replace(/[^a-z0-9-]/g, "-"))}
        max={40}
        hint="Lower-case letters, numbers and dashes. Example: cannot-sign-in."
      />
      <Field label="Title" value={title} onChange={setTitle} max={120} required />
      <Select label="Topic" value={category} onChange={setCategory} options={CATEGORIES} />
      <Select
        label="First step"
        value={start}
        onChange={setStart}
        none="Choose…"
        options={nodes
          .filter((n) => n.id.trim())
          .map((n) => ({ id: n.id.trim(), label: n.id.trim() }))}
      />
      <ol className="space-y-3">
        {nodes.map((n, i) => (
          <li key={i} className="space-y-2 border border-line bg-white p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">Step {i + 1}</p>
              <TwoStep
                danger
                label="Remove step"
                sure="Yes, remove"
                onYes={() => setNodes((a) => a.filter((_, k) => k !== i))}
              />
            </div>
            <div className="flex flex-wrap gap-3">
              <Field
                label="Short name"
                value={n.id}
                onChange={(v) => setNode(i, { id: v.toLowerCase().replace(/[^a-z0-9_-]/g, "-") })}
                max={30}
              />
              <Select
                label="Kind of step"
                value={n.type}
                onChange={(v) => setNode(i, { type: v as Node["type"] })}
                options={NODE_TYPES}
              />
            </div>
            <Field
              label={
                n.type === "question"
                  ? "The question"
                  : n.type === "answer"
                    ? "The answer"
                    : "What to tell them before handing over"
              }
              value={n.text}
              onChange={(v) => setNode(i, { text: v })}
              area
              rows={3}
              max={1000}
            />
            {n.type === "question" && (
              <div className="space-y-2">
                {n.options.map((o, j) => (
                  <div key={j} className="flex flex-wrap items-end gap-2">
                    <Field
                      label={`Choice ${j + 1}`}
                      value={o.label}
                      onChange={(v) => setOpt(i, j, { label: v })}
                      max={100}
                    />
                    <Select
                      label="Leads to"
                      value={o.next}
                      onChange={(v) => setOpt(i, j, { next: v })}
                      none="Choose…"
                      options={nodes
                        .filter((x) => x.id.trim() && x.id !== n.id)
                        .map((x) => ({ id: x.id.trim(), label: x.id.trim() }))}
                    />
                    {n.options.length > 2 && (
                      <Go
                        quiet
                        onClick={() => setNode(i, { options: n.options.filter((_, m) => m !== j) })}
                      >
                        Remove choice
                      </Go>
                    )}
                  </div>
                ))}
                {n.options.length < 6 && (
                  <Go
                    quiet
                    onClick={() => setNode(i, { options: [...n.options, { label: "", next: "" }] })}
                  >
                    Add a choice
                  </Go>
                )}
              </div>
            )}
          </li>
        ))}
      </ol>
      <Go
        quiet
        onClick={() =>
          setNodes((a) => [
            ...a,
            { id: `step-${a.length + 1}`, type: "answer", text: "", options: [] },
          ])
        }
      >
        Add a step
      </Go>
      <Check label="Show this guide to learners" checked={published} onChange={setPublished} />
      {edit && (
        <button type="button" className="min-h-[44px] text-sm underline" onClick={onClear}>
          Stop editing
        </button>
      )}
    </FormCard>
  );
}

export function GuidesPanel() {
  const [n, setN] = useState(0);
  const all = useGet<unknown>(S.guidesManage, [n]);
  const stats = useGet<unknown>(S.guideStats, [n]);
  const [edit, setEdit] = useState<Rec | null>(null);
  const [fresh, setFresh] = useState(false);
  const rows = asArr<Rec>(rec(all.data).flows ?? rec(all.data).guides ?? all.data);
  const st = asArr<Rec>(rec(stats.data).guides ?? rec(stats.data).flows ?? stats.data);
  return (
    <div className="space-y-4">
      <Section
        title="How the guides are doing"
        note="Started, solved and handed to a person. A guide that often hands over needs better steps."
      >
        <Loaded q={stats}>
          {() =>
            st.length ? (
              <AutoTable rows={st} caption="Guide results" max={12} />
            ) : (
              <p className="text-sm text-ink/60">No guide has been used yet.</p>
            )
          }
        </Loaded>
      </Section>
      <Section
        title="Guides"
        action={
          <Go
            onClick={() => {
              setEdit(null);
              setFresh(true);
            }}
          >
            Make a new guide
          </Go>
        }
      >
        <Loaded q={all}>
          {() => (
            <ItemList
              rows={rows}
              empty="No guides yet."
              title={(r) => str(r.title)}
              status={(r) => (r.published ? "shown" : "draft")}
              meta={(r) => [
                { k: "Topic", v: words(str(r.category)) },
                { k: "Steps", v: String(asArr<unknown>(r.nodes).length) },
                { k: "Address", v: str(r.slug) },
              ]}
              actions={(r) => (
                <Go
                  quiet
                  onClick={() => {
                    setFresh(false);
                    setEdit(r);
                  }}
                >
                  Change
                </Go>
              )}
            />
          )}
        </Loaded>
      </Section>
      {(edit || fresh) && (
        <FlowEditor
          key={edit ? str(edit.id) : "new"}
          edit={edit}
          onDone={() => setN((x) => x + 1)}
          onClear={() => {
            setEdit(null);
            setFresh(false);
          }}
        />
      )}
    </div>
  );
}

/* ---------- what people said ---------- */

export function FeedbackPanel() {
  const [days, setDays] = useState("90");
  const [n, setN] = useState(0);
  const [view, setView] = useState("summary");
  const sum = useGet<unknown>(`${S.feedbackSummary}?days=${whole(days) ?? 90}`, [days, n]);
  const fu = useGet<unknown>(S.followUps, [n]);
  const mine = useGet<unknown>(view === "mine" ? S.myFeedback : null, [view]);
  const act = useAction(() => setN((x) => x + 1));
  const s = rec(sum.data);
  const channels = asArr<Rec>(s.byChannel ?? s.channels);
  const follow = asArr<Rec>(rec(fu.data).feedback ?? rec(fu.data).items ?? fu.data);
  const my = asArr<Rec>(rec(mine.data).feedback ?? mine.data);
  return (
    <div className="space-y-4">
      <Segmented
        name="Show"
        value={view}
        onChange={setView}
        options={[
          { id: "summary", label: "Summary" },
          { id: "follow", label: "Unhappy, to follow up" },
          { id: "mine", label: "What I said" },
        ]}
      />
      {view === "summary" && (
        <Section title="How people rate the help they got">
          <NumBox
            label="Look back"
            value={days}
            onChange={setDays}
            min={1}
            max={730}
            suffix="days"
          />
          <Loaded q={sum}>
            {() => (
              <div className="space-y-3">
                <Stats>
                  <Stat label="Ratings" value={num(s.count ?? s.total)} />
                  <Stat
                    label="Average (1 to 5)"
                    value={
                      s.average !== undefined ? String(Math.round(num(s.average) * 10) / 10) : "—"
                    }
                    tone={num(s.average) && num(s.average) < 3.5 ? "warn" : "ok"}
                  />
                  <Stat
                    label="Unhappy"
                    value={num(s.unhappy ?? s.low)}
                    tone={num(s.unhappy ?? s.low) ? "warn" : "ok"}
                  />
                  <Stat
                    label="Waiting for a follow-up"
                    value={num(s.needFollowUp ?? follow.length)}
                  />
                </Stats>
                {num(s.average) > 0 && (
                  <Meter
                    value={Math.round((num(s.average) / 5) * 100)}
                    label="Average rating"
                    tone={num(s.average) < 3 ? "danger" : num(s.average) < 4 ? "warn" : "ok"}
                  />
                )}
                {channels.length > 0 && (
                  <AutoTable rows={channels} caption="Ratings by channel" max={8} />
                )}
                <FactList
                  data={s}
                  skip={[
                    "byChannel",
                    "channels",
                    "count",
                    "total",
                    "average",
                    "unhappy",
                    "low",
                    "needFollowUp",
                  ]}
                />
              </div>
            )}
          </Loaded>
        </Section>
      )}
      {view === "follow" && (
        <Section
          title="People who were unhappy"
          note="Contact them, then mark it done so the list stays honest."
        >
          <Loaded q={fu}>
            {() => (
              <ItemList
                rows={follow}
                empty="Nobody is waiting for a follow-up."
                title={(r) => `${num(r.score)} out of 5, ${words(str(r.channel))}`}
                tone={(r) => (num(r.score) <= 2 ? "danger" : "warn")}
                meta={(r) => [
                  { k: "From", v: str(r.studentName ?? r.student) },
                  { k: "When", v: str(r.createdAt) ? when(str(r.createdAt)) : "" },
                ]}
                body={(r) =>
                  r.comment ? <p className="whitespace-pre-line">{str(r.comment)}</p> : null
                }
                actions={(r) => (
                  <Go
                    onClick={() =>
                      void act.run(
                        S.followedUp(str(r.id)),
                        "POST",
                        undefined,
                        "Marked as followed up.",
                      )
                    }
                  >
                    I have followed up
                  </Go>
                )}
              />
            )}
          </Loaded>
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
        </Section>
      )}
      {view === "mine" && (
        <Section title="Ratings I have given">
          <Loaded q={mine}>
            {() => (
              <ItemList
                rows={my}
                empty="You have not rated anything."
                title={(r) => `${num(r.score)} out of 5`}
                meta={(r) => [
                  { k: "About", v: words(str(r.channel)) },
                  { k: "When", v: str(r.createdAt) ? when(str(r.createdAt)) : "" },
                  { k: "Said", v: str(r.comment) },
                ]}
              />
            )}
          </Loaded>
        </Section>
      )}
      {view !== "mine" && (
        <Banner>
          Ratings are collected after a request is closed, a chat ends or a guide is used.
        </Banner>
      )}
    </div>
  );
}
