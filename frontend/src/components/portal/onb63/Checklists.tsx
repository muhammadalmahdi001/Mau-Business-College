// A63 ONB — "getting started" checklists for learners, trainers and administrators, and the template that defines them.
// Real routes (under /registry-onb39): GET /student-onboarding, POST /student-onboarding/{start,tick,template}; GET|POST the same for /trainer-onboarding and /administrator-onboarding;
// GET /onboarding-tracking/stalled.
import { useEffect, useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field, Meter, TwoStep } from "../ui56";
import { Banner, Segmented, asArr, label as words, rec, str, type Rec } from "../ui57";
import { Go } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable } from "../ui61";
import { Section, Stat, Stats } from "../ui62";
import { CHECKLISTS, O, type Checklist } from "./onbRoutes";

type Item = { key: string; title: string; detail: string; required: boolean; helpSlug: string };

const toItems = (d: unknown): Item[] =>
  asArr<Rec>(rec(d).items).map((i) => ({
    key: str(i.key),
    title: str(i.title),
    detail: str(i.detail),
    required: i.required !== false,
    helpSlug: str(i.helpSlug),
  }));

export function ChecklistPanel({ list }: { list: Checklist }) {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(list.open, [n, list.id]);
  const act = useAction(() => setN((x) => x + 1));
  return (
    <Loaded q={q}>
      {(d) => {
        const o = rec(d);
        const items = toItems(d);
        if (!d || !items.length) {
          return (
            <Section title={list.title} note="You have not started this checklist yet.">
              <Go
                busy={act.busy}
                onClick={() => void act.run(list.start, "POST", undefined, "Checklist started.")}
              >
                Start my checklist
              </Go>
              {act.err && (
                <p role="alert" className="text-sm text-red-700">
                  {act.err}
                </p>
              )}
            </Section>
          );
        }
        const done = items.filter(
          (i) => asArr<Rec>(o.items).find((x) => str(x.key) === i.key)?.done === true,
        );
        const required = items.filter((i) => i.required);
        const requiredLeft = required.filter((i) => !done.some((x) => x.key === i.key)).length;
        const pct = items.length ? Math.round((done.length / items.length) * 100) : 0;
        return (
          <div className="space-y-4">
            <Section title={list.title}>
              <Stats>
                <Stat label="Done" value={`${done.length} of ${items.length}`} />
                <Stat
                  label="Must-do left"
                  value={requiredLeft}
                  tone={requiredLeft ? "warn" : "ok"}
                />
                <Stat label="Started" value={o.startedAt ? when(str(o.startedAt)) : "—"} />
                <Stat
                  label="Finished"
                  value={o.completedAt ? when(str(o.completedAt)) : "Not yet"}
                  tone={o.completedAt ? "ok" : "neutral"}
                />
              </Stats>
              <Meter value={pct} label={`${pct}% done`} tone={pct >= 100 ? "ok" : "warn"} />
              {o.completedAt ? (
                <Banner tone="ok">You have finished everything on this list.</Banner>
              ) : null}
              <ul className="space-y-2">
                {items.map((it) => {
                  const isDone = done.some((x) => x.key === it.key);
                  return (
                    <li key={it.key} className="border border-line bg-white p-3 text-sm">
                      <label className="flex min-h-[44px] items-start gap-3">
                        <input
                          type="checkbox"
                          className="mt-1 h-5 w-5"
                          checked={isDone}
                          disabled={act.busy}
                          onChange={(e) =>
                            void act.run(list.tick, "POST", { key: it.key, done: e.target.checked })
                          }
                        />
                        <span className="min-w-0">
                          <span
                            className={`block font-medium ${isDone ? "text-ink/60 line-through" : ""}`}
                          >
                            {it.title}{" "}
                            {!it.required && (
                              <span className="text-xs font-normal text-ink/60">(optional)</span>
                            )}
                          </span>
                          {it.detail && <span className="block text-ink/70">{it.detail}</span>}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
              {act.err && (
                <p role="alert" className="text-sm text-red-700">
                  {act.err}
                </p>
              )}
            </Section>
          </div>
        );
      }}
    </Loaded>
  );
}

/* ---------- editing the checklist everyone gets ---------- */

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

export function TemplateEditor({ list }: { list: Checklist }) {
  const q = useGet<unknown>(list.open, [list.id]);
  const [items, setItems] = useState<Item[]>([]);
  const [loaded, setLoaded] = useState(false);
  const act = useAction();
  useEffect(() => {
    if (q.data && !loaded) {
      setItems(toItems(q.data));
      setLoaded(true);
    }
  }, [q.data, loaded]);
  const set = (i: number, patch: Partial<Item>) =>
    setItems((a) => a.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const move = (i: number, d: number) =>
    setItems((a) => {
      const b = a.slice();
      const j = i + d;
      if (j < 0 || j >= b.length) return a;
      [b[i], b[j]] = [b[j], b[i]];
      return b;
    });
  const keys = items.map((i) => i.key);
  const dup = keys.find((k, i) => k && keys.indexOf(k) !== i);
  const problem = !items.length
    ? "Add at least one item."
    : items.some((i) => !i.title.trim() || !i.detail.trim())
      ? "Every item needs a title and a line of detail."
      : items.some((i) => !i.key.trim())
        ? "Every item needs a key."
        : dup
          ? `The key “${dup}” is used twice.`
          : "";
  return (
    <FormCard
      title={`Change the list: ${list.title}`}
      note="Saving makes a new version. People who already started keep their ticks for items whose key is unchanged."
      submit="Publish this version"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={async () => {
        await act.run(
          list.template,
          "POST",
          {
            items: items.map((i) => ({
              key: i.key.trim(),
              title: i.title.trim(),
              detail: i.detail.trim(),
              required: i.required,
              ...(i.helpSlug.trim() ? { helpSlug: i.helpSlug.trim() } : {}),
            })),
          },
          "New version published.",
        );
      }}
    >
      {problem && <p className="text-xs text-ink/60">Publish is off because: {problem}</p>}
      <ol className="space-y-3">
        {items.map((it, i) => (
          <li key={i} className="space-y-2 border border-line bg-white p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">Item {i + 1}</p>
              <div className="flex gap-1">
                <Go quiet onClick={() => move(i, -1)} disabled={i === 0}>
                  Up
                </Go>
                <Go quiet onClick={() => move(i, 1)} disabled={i === items.length - 1}>
                  Down
                </Go>
                <TwoStep
                  danger
                  label="Remove"
                  sure="Yes, remove"
                  onYes={() => setItems((a) => a.filter((_, k) => k !== i))}
                />
              </div>
            </div>
            <Field
              label="Title"
              value={it.title}
              onChange={(v) =>
                set(i, { title: v, key: !it.key || it.key === slug(it.title) ? slug(v) : it.key })
              }
              max={120}
            />
            <Field
              label="What to do"
              value={it.detail}
              onChange={(v) => set(i, { detail: v })}
              area
              rows={2}
              max={400}
            />
            <div className="flex flex-wrap gap-3">
              <Field
                label="Key"
                value={it.key}
                onChange={(v) => set(i, { key: slug(v) })}
                max={40}
                hint="Short name that stays the same between versions."
              />
              <Field
                label="Help page (optional)"
                value={it.helpSlug}
                onChange={(v) => set(i, { helpSlug: v })}
                max={80}
                hint="The address name of a help article."
              />
            </div>
            <Check
              label="Everyone must do this one"
              checked={it.required}
              onChange={(v) => set(i, { required: v })}
            />
          </li>
        ))}
      </ol>
      <Go
        quiet
        onClick={() =>
          setItems((a) => [...a, { key: "", title: "", detail: "", required: true, helpSlug: "" }])
        }
      >
        Add an item
      </Go>
    </FormCard>
  );
}

/* ---------- who is stuck ---------- */

export function StalledPanel() {
  const [aud, setAud] = useState("student");
  const q = useGet<unknown>(`${O.stalled}?audience=${aud}`, [aud]);
  const rows = asArr<Rec>(rec(q.data).stalled ?? rec(q.data).people ?? q.data);
  return (
    <Section
      title="Who has stalled"
      note="People who started their checklist but have not made progress for a while."
    >
      <Segmented
        name="Group"
        value={aud}
        onChange={setAud}
        options={["student", "trainer", "administrator"].map((a) => ({
          id: a,
          label: words(a) + "s",
        }))}
      />
      <Loaded q={q}>
        {() =>
          rows.length ? (
            <AutoTable rows={rows} caption="Stalled checklists" max={20} />
          ) : (
            <p className="text-sm text-ink/60">Nobody is stuck.</p>
          )
        }
      </Loaded>
    </Section>
  );
}

export function ChecklistLibrary({
  audiences,
  edit,
}: {
  audiences: Checklist["id"][];
  edit: boolean;
}) {
  const lists = CHECKLISTS.filter((c) => audiences.includes(c.id));
  const [pick, setPick] = useState<string>(lists[0]?.id ?? "student");
  const list = lists.find((c) => c.id === pick) ?? lists[0];
  const [mode, setMode] = useState("mine");
  return (
    <div className="space-y-4">
      {lists.length > 1 && (
        <Select
          label="Checklist"
          value={pick}
          onChange={setPick}
          options={lists.map((l) => ({ id: l.id, label: l.title }))}
        />
      )}
      {edit && (
        <Segmented
          name="Show"
          value={mode}
          onChange={setMode}
          options={[
            { id: "mine", label: "My progress" },
            { id: "edit", label: "Change the list" },
          ]}
        />
      )}
      {list && (mode === "mine" || !edit) && <ChecklistPanel key={list.id} list={list} />}
      {list && edit && mode === "edit" && <TemplateEditor key={list.id} list={list} />}
    </div>
  );
}
