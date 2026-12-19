// A62 CNT — activities inside a lesson: matching, ordering, hotspots, flows, and quick self-check questions.
// Real routes (under /registry-cnt43): POST|GET /lessons/:id/activities, POST /activities/:id/attempt, GET /activities/:id/results,
// POST|GET /lessons/:id/self-checks, POST /self-checks/:id/answer, GET /lessons/:id/self-check-stats.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Check, Field } from "../ui56";
import { Banner, Segmented, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, LineList, RowGrid, Select } from "../ui60";
import { Section, Stat, Stats, useResult, type LessonPick } from "../ui62";

const B = "/registry-cnt43";
type Kind = "match" | "order" | "hotspot" | "flow";
const KIND_HELP: Record<Kind, string> = {
  match: "Learners pair each item on the left with its partner on the right.",
  order:
    "Learners put the items in the right order. Write them in the correct order here; they are shuffled for learners.",
  hotspot:
    "Learners tap the right place on a picture. Each spot has a position (as a percentage across and down) and a size.",
  flow: "Learners walk through a diagram of steps. Each step says which steps can come next.",
};

function BuildActivity({ p, onDone }: { p: LessonPick; onDone: () => void }) {
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<Kind>("match");
  const [pairs, setPairs] = useState<Record<string, string>[]>([
    { left: "", right: "" },
    { left: "", right: "" },
  ]);
  const [items, setItems] = useState<string[]>(["", ""]);
  const [spots, setSpots] = useState<Record<string, string>[]>([
    { label: "", x: "50", y: "50", r: "10" },
  ]);
  const [nodes, setNodes] = useState<Record<string, string>[]>([
    { label: "", next: "" },
    { label: "", next: "" },
  ]);
  const act = useAction(onDone);
  const goodPairs = pairs.filter((x) => x.left.trim() && x.right.trim());
  const goodItems = items.map((x) => x.trim()).filter(Boolean);
  const goodSpots = spots.filter((s) => s.label.trim());
  const goodNodes = nodes.filter((n) => n.label.trim());
  const spec =
    kind === "match"
      ? { kind, pairs: goodPairs.map((x) => ({ left: x.left.trim(), right: x.right.trim() })) }
      : kind === "order"
        ? { kind, items: goodItems }
        : kind === "hotspot"
          ? {
              kind,
              spots: goodSpots.map((s, i) => ({
                id: `s${i + 1}`,
                label: s.label.trim(),
                x: Number(s.x),
                y: Number(s.y),
                r: Number(s.r),
              })),
            }
          : {
              kind,
              nodes: goodNodes.map((n, i) => ({
                id: `n${i + 1}`,
                label: n.label.trim(),
                next: n.next
                  .split(",")
                  .map((x) => x.trim())
                  .filter(Boolean)
                  .map((x) => (/^\d+$/.test(x) ? `n${x}` : x)),
              })),
            };
  const problem = !title.trim()
    ? "Give the activity a title."
    : kind === "match" && goodPairs.length < 2
      ? "Add at least two complete pairs."
      : kind === "order" && goodItems.length < 3
        ? "Add at least three items to put in order."
        : kind === "hotspot" && !goodSpots.length
          ? "Add at least one spot."
          : kind === "hotspot" &&
              goodSpots.some((s) =>
                [s.x, s.y, s.r].some(
                  (v) =>
                    !Number.isFinite(Number(v)) ||
                    v.trim() === "" ||
                    Number(v) < 0 ||
                    Number(v) > 100,
                ),
              )
            ? "Spot position and size must be numbers from 0 to 100."
            : kind === "flow" && goodNodes.length < 2
              ? "Add at least two steps."
              : kind === "flow" &&
                  goodNodes.some((n) =>
                    n.next
                      .split(",")
                      .map((x) => x.trim())
                      .filter(Boolean)
                      .some(
                        (x) => !/^\d+$/.test(x) || Number(x) < 1 || Number(x) > goodNodes.length,
                      ),
                  )
                ? "“Leads to” must be step numbers from the list, separated by commas."
                : "";
  return (
    <FormCard
      title="Build an activity"
      note={KIND_HELP[kind]}
      submit="Add to the lesson"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={async () => {
        if (
          await act.run(
            `${B}/lessons/${p.lessonId}/activities`,
            "POST",
            { title: title.trim(), spec },
            "Activity added.",
          )
        )
          setTitle("");
      }}
    >
      <Field label="Title" value={title} onChange={setTitle} max={150} />
      <Segmented
        name="Kind of activity"
        value={kind}
        onChange={setKind}
        options={[
          { id: "match", label: "Match" },
          { id: "order", label: "Put in order" },
          { id: "hotspot", label: "Hotspots" },
          { id: "flow", label: "Flow" },
        ]}
      />
      {kind === "match" && (
        <RowGrid
          label="Pairs"
          columns={[
            { key: "left", head: "Item" },
            { key: "right", head: "Matches" },
          ]}
          rows={pairs}
          onChange={setPairs}
          blank={{ left: "", right: "" }}
          max={30}
          addLabel="Add a pair"
        />
      )}
      {kind === "order" && (
        <LineList
          label="Items in the correct order"
          items={items}
          onChange={setItems}
          max={30}
          addLabel="Add an item"
          placeholder="First step, second step…"
        />
      )}
      {kind === "hotspot" && (
        <RowGrid
          label="Spots"
          columns={[
            { key: "label", head: "Label" },
            { key: "x", head: "Across %", type: "number" },
            { key: "y", head: "Down %", type: "number" },
            { key: "r", head: "Size %", type: "number" },
          ]}
          rows={spots}
          onChange={setSpots}
          blank={{ label: "", x: "50", y: "50", r: "10" }}
          max={30}
          addLabel="Add a spot"
        />
      )}
      {kind === "flow" && (
        <RowGrid
          label="Steps (numbered from 1 in this order)"
          columns={[
            { key: "label", head: "Step" },
            { key: "next", head: "Leads to (step numbers)", placeholder: "2, 3" },
          ]}
          rows={nodes}
          onChange={setNodes}
          blank={{ label: "", next: "" }}
          max={40}
          addLabel="Add a step"
        />
      )}
      {problem && <p className="text-xs text-ink/60">{problem}</p>}
    </FormCard>
  );
}

function TryActivity({ a }: { a: Rec }) {
  const spec = rec(a.spec);
  const kind = str(spec.kind) as Kind;
  const [order, setOrder] = useState<string[]>(() =>
    asArr<string>(spec.items)
      .map((x) => str(x))
      .reverse(),
  );
  const [pick, setPick] = useState<Record<string, string>>({});
  const [spot, setSpot] = useState("");
  const r = useResult<unknown>();
  const res = rec(r.data);
  const rights = asArr<Rec>(spec.pairs).map((x) => str(x.right));
  const send = (response: Record<string, unknown>) =>
    void r.run(`${B}/activities/${str(a.id)}/attempt`, "POST", { response });
  return (
    <div className="mt-2 space-y-2 border-t border-line pt-2 text-sm">
      <p className="text-xs text-ink/60">
        Try it as a learner would. Your attempt is counted in the results.
      </p>
      {kind === "match" &&
        asArr<Rec>(spec.pairs).map((x, i) => (
          <Select
            key={i}
            label={str(x.left)}
            value={pick[str(x.left)] ?? ""}
            onChange={(v) => setPick({ ...pick, [str(x.left)]: v })}
            options={[...new Set(rights)].map((v) => ({ id: v, label: v }))}
            none="Choose…"
          />
        ))}
      {kind === "order" && (
        <ol className="space-y-1">
          {order.map((it, i) => (
            <li key={it + i} className="flex items-center gap-2">
              <span className="w-6 text-ink/50">{i + 1}.</span>
              <span className="flex-1">{it}</span>
              <button
                type="button"
                className="min-h-[44px] px-2"
                aria-label={`Move ${it} up`}
                disabled={i === 0}
                onClick={() => {
                  const n = [...order];
                  [n[i - 1], n[i]] = [n[i], n[i - 1]];
                  setOrder(n);
                }}
              >
                ↑
              </button>
              <button
                type="button"
                className="min-h-[44px] px-2"
                aria-label={`Move ${it} down`}
                disabled={i === order.length - 1}
                onClick={() => {
                  const n = [...order];
                  [n[i + 1], n[i]] = [n[i], n[i + 1]];
                  setOrder(n);
                }}
              >
                ↓
              </button>
            </li>
          ))}
        </ol>
      )}
      {kind === "hotspot" && (
        <Select
          label="Which spot is it?"
          value={spot}
          onChange={setSpot}
          options={asArr<Rec>(spec.spots).map((s) => ({ id: str(s.id), label: str(s.label) }))}
          none="Choose a spot"
        />
      )}
      {kind === "flow" && (
        <p className="text-ink/70">
          A flow is walked step by step by learners; there is nothing to try here.
        </p>
      )}
      {kind !== "flow" && (
        <Go
          busy={r.busy}
          onClick={() =>
            send(kind === "match" ? { pairs: pick } : kind === "order" ? { order } : { spot })
          }
        >
          Check my answer
        </Go>
      )}
      {r.err && (
        <p role="alert" className="text-red-700">
          {r.err}
        </p>
      )}
      {r.data !== null && (
        <Banner
          tone={res.correct === true || num(res.score) >= 1 ? "ok" : "warn"}
          title={res.correct === true || num(res.score) >= 1 ? "Correct" : "Not quite"}
        >
          {str(res.feedback ?? res.message)}
        </Banner>
      )}
    </div>
  );
}

function Results({ id }: { id: string }) {
  const q = useGet<unknown>(`${B}/activities/${id}/results`, [id]);
  return (
    <Loaded q={q}>
      {(d) => {
        const o = rec(d);
        return (
          <Stats>
            <Stat label="Attempts" value={num(o.attempts ?? o.total)} />
            <Stat label="Learners" value={num(o.learners ?? o.people)} />
            <Stat label="Got it right" value={num(o.correct ?? o.passed)} tone="ok" />
            <Stat
              label="Average"
              value={o.average !== undefined ? `${Math.round(num(o.average) * 100)}%` : "—"}
            />
          </Stats>
        );
      }}
    </Loaded>
  );
}

function Activities({ p }: { p: LessonPick }) {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(`${B}/lessons/${p.lessonId}/activities`, [p.lessonId, n]);
  const [open, setOpen] = useState("");
  const rows = asArr<Rec>(q.data);
  return (
    <div className="space-y-4">
      <BuildActivity p={p} onDone={() => setN((x) => x + 1)} />
      <Section title="Activities in this lesson">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No activities yet."
              title={(r) => str(r.title)}
              meta={(r) => [{ k: "Kind", v: words(str(rec(r.spec).kind)) }]}
              body={(r) =>
                open === str(r.id) ? (
                  <>
                    <TryActivity a={r} />
                    <div className="mt-2">
                      <p className="mb-1 text-xs font-medium uppercase text-ink/55">Results</p>
                      <Results id={str(r.id)} />
                    </div>
                  </>
                ) : null
              }
              actions={(r) => (
                <button
                  type="button"
                  className="min-h-[44px] text-sm text-navy underline"
                  aria-expanded={open === str(r.id)}
                  onClick={() => setOpen(open === str(r.id) ? "" : str(r.id))}
                >
                  {open === str(r.id) ? "Close" : "Try it and see results"}
                </button>
              )}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- self-checks ---------- */

type SKind = "single" | "multi" | "truefalse" | "short";
function BuildCheck({ p, onDone }: { p: LessonPick; onDone: () => void }) {
  const [kind, setKind] = useState<SKind>("single");
  const [prompt, setPrompt] = useState("");
  const [opts, setOpts] = useState<string[]>(["", ""]);
  const [right, setRight] = useState<string[]>([]);
  const [tf, setTf] = useState(true);
  const [short, setShort] = useState("");
  const [why, setWhy] = useState("");
  const [hint, setHint] = useState("");
  const [ref, setRef] = useState("");
  const act = useAction(onDone);
  const list = opts.map((o) => o.trim()).filter(Boolean);
  const needsOpts = kind === "single" || kind === "multi";
  const answer =
    kind === "single"
      ? (right[0] ?? "")
      : kind === "multi"
        ? right.filter((x) => list.includes(x))
        : kind === "truefalse"
          ? tf
          : short.trim();
  const problem = !prompt.trim()
    ? "Write the question."
    : needsOpts && list.length < 2
      ? "Give at least two choices."
      : kind === "single" && !list.includes(String(answer))
        ? "Mark the correct choice."
        : kind === "multi" && (answer as string[]).length < 1
          ? "Mark every correct choice."
          : kind === "short" && !short.trim()
            ? "Write the expected answer."
            : "";
  return (
    <FormCard
      title="Add a quick question"
      note="Learners get instant feedback and can try again. These are not graded."
      submit="Add the question"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={async () => {
        if (
          await act.run(
            `${B}/lessons/${p.lessonId}/self-checks`,
            "POST",
            {
              kind,
              prompt: prompt.trim(),
              ...(needsOpts ? { options: list } : {}),
              answer,
              ...(why.trim() ? { explanation: why.trim() } : {}),
              ...(hint.trim() ? { hint: hint.trim() } : {}),
              ...(ref.trim() ? { blockRef: ref.trim() } : {}),
            },
            "Question added.",
          )
        ) {
          setPrompt("");
          setOpts(["", ""]);
          setRight([]);
          setShort("");
          setWhy("");
          setHint("");
        }
      }}
    >
      <Segmented
        name="Question type"
        value={kind}
        onChange={(k) => {
          setKind(k);
          setRight([]);
        }}
        options={[
          { id: "single", label: "One answer" },
          { id: "multi", label: "Several answers" },
          { id: "truefalse", label: "True or false" },
          { id: "short", label: "Short answer" },
        ]}
      />
      <Field label="Question" area rows={2} value={prompt} onChange={setPrompt} max={1000} />
      {needsOpts && (
        <>
          <LineList
            label="Choices"
            items={opts}
            onChange={(v) => {
              setOpts(v);
              setRight(right.filter((r) => v.includes(r)));
            }}
            max={10}
            addLabel="Add a choice"
          />
          <fieldset>
            <legend className="text-sm font-medium">
              {kind === "single" ? "The correct choice" : "The correct choices"}
            </legend>
            <ul className="mt-1 space-y-1">
              {list.map((o) => (
                <li key={o}>
                  <label className="flex min-h-[44px] items-center gap-2 text-sm">
                    <input
                      type={kind === "single" ? "radio" : "checkbox"}
                      name="correct"
                      checked={right.includes(o)}
                      onChange={(e) =>
                        setRight(
                          kind === "single"
                            ? [o]
                            : e.target.checked
                              ? [...right, o]
                              : right.filter((x) => x !== o),
                        )
                      }
                    />
                    {o}
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        </>
      )}
      {kind === "truefalse" && (
        <Check label="The statement is true" checked={tf} onChange={setTf} />
      )}
      {kind === "short" && (
        <Field
          label="Expected answer"
          value={short}
          onChange={setShort}
          max={300}
          hint="Case and spacing are ignored when checking."
        />
      )}
      <Field
        label="Why that is the answer (optional)"
        area
        rows={2}
        value={why}
        onChange={setWhy}
        max={1000}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Hint (optional)" value={hint} onChange={setHint} max={300} />
        <Field
          label="Place it after… (optional)"
          value={ref}
          onChange={setRef}
          max={80}
          hint="A heading in the lesson."
        />
      </div>
      {problem && <p className="text-xs text-ink/60">{problem}</p>}
    </FormCard>
  );
}

function TryCheck({ c }: { c: Rec }) {
  const kind = str(c.kind) as SKind;
  const [one, setOne] = useState("");
  const [many, setMany] = useState<string[]>([]);
  const [text, setText] = useState("");
  const r = useResult<unknown>();
  const res = rec(r.data);
  const opts = asArr<string>(c.options).map((x) => str(x));
  const response =
    kind === "single"
      ? one
      : kind === "multi"
        ? many
        : kind === "truefalse"
          ? one === "true"
          : text;
  const ready =
    kind === "multi" ? many.length > 0 : kind === "short" ? text.trim() !== "" : one !== "";
  return (
    <div className="mt-2 space-y-2 border-t border-line pt-2 text-sm">
      {(kind === "single" || kind === "multi") &&
        opts.map((o) => (
          <label key={o} className="flex min-h-[44px] items-center gap-2">
            <input
              type={kind === "single" ? "radio" : "checkbox"}
              name={`c-${str(c.id)}`}
              checked={kind === "single" ? one === o : many.includes(o)}
              onChange={(e) =>
                kind === "single"
                  ? setOne(o)
                  : setMany(e.target.checked ? [...many, o] : many.filter((x) => x !== o))
              }
            />
            {o}
          </label>
        ))}
      {kind === "truefalse" &&
        ["true", "false"].map((v) => (
          <label key={v} className="flex min-h-[44px] items-center gap-2">
            <input
              type="radio"
              name={`c-${str(c.id)}`}
              checked={one === v}
              onChange={() => setOne(v)}
            />
            {v === "true" ? "True" : "False"}
          </label>
        ))}
      {kind === "short" && <Field label="Your answer" value={text} onChange={setText} max={300} />}
      {str(c.hint) && <p className="text-xs text-ink/60">Hint: {str(c.hint)}</p>}
      <Go
        busy={r.busy}
        disabled={!ready}
        onClick={() => void r.run(`${B}/self-checks/${str(c.id)}/answer`, "POST", { response })}
      >
        Check
      </Go>
      {r.err && (
        <p role="alert" className="text-red-700">
          {r.err}
        </p>
      )}
      {r.data !== null && (
        <Banner
          tone={res.correct === true ? "ok" : "warn"}
          title={res.correct === true ? "Correct" : "Not quite"}
        >
          {str(res.explanation ?? res.feedback)}
        </Banner>
      )}
    </div>
  );
}

function Checks({ p }: { p: LessonPick }) {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(`${B}/lessons/${p.lessonId}/self-checks`, [p.lessonId, n]);
  const stats = useGet<unknown>(`${B}/lessons/${p.lessonId}/self-check-stats`, [p.lessonId, n]);
  const [open, setOpen] = useState("");
  const rows = asArr<Rec>(q.data);
  const s = asArr<Rec>(rec(stats.data).questions ?? rec(stats.data).stats ?? stats.data);
  return (
    <div className="space-y-4">
      <BuildCheck p={p} onDone={() => setN((x) => x + 1)} />
      <Section title="Questions in this lesson">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No questions yet."
              title={(r) => str(r.prompt)}
              meta={(r) => [{ k: "Type", v: words(str(r.kind)) }]}
              body={(r) => (open === str(r.id) ? <TryCheck c={r} /> : null)}
              actions={(r) => (
                <button
                  type="button"
                  className="min-h-[44px] text-sm text-navy underline"
                  aria-expanded={open === str(r.id)}
                  onClick={() => setOpen(open === str(r.id) ? "" : str(r.id))}
                >
                  {open === str(r.id) ? "Close" : "Try it"}
                </button>
              )}
            />
          )}
        </Loaded>
      </Section>
      <Section
        title="How learners are doing"
        note="Questions most often answered wrongly may need a clearer lesson."
      >
        <Loaded q={stats}>
          {() =>
            s.length ? (
              <ItemList
                rows={s}
                title={(r) => str(r.prompt ?? r.question ?? r.id)}
                meta={(r) => [
                  { k: "Answers", v: String(num(r.answers ?? r.attempts)) },
                  {
                    k: "Correct",
                    v:
                      r.correctRate !== undefined
                        ? `${Math.round(num(r.correctRate) * 100)}%`
                        : String(num(r.correct)),
                  },
                ]}
                tone={(r) => (num(r.correctRate, 1) < 0.5 ? "warn" : undefined)}
              />
            ) : (
              <p className="text-sm text-ink/60">No learner has answered yet.</p>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

export function ActivityPanel({ p }: { p: LessonPick }) {
  const [t, setT] = useState<"checks" | "activities">("checks");
  return (
    <div className="space-y-3">
      <Segmented
        name="Learner practice"
        value={t}
        onChange={setT}
        options={[
          { id: "checks", label: "Quick questions" },
          { id: "activities", label: "Activities" },
        ]}
      />
      {t === "checks" ? <Checks p={p} /> : <Activities p={p} />}
    </div>
  );
}
