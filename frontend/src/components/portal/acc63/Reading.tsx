// A63 ACC — documents that everyone can read, and how a person likes their own text to look.
// Real routes (under /registry-acc42): GET /documents/guide, POST /documents/check, GET /documents/history,
// GET|PUT|DELETE /text-presentation, GET /text-presentation/preset/:id, GET /motion.
import { useEffect, useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Field, Meter, TwoStep } from "../ui56";
import { Banner, Segmented, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, Select } from "../ui60";
import { FactList, YesNoList, type Item } from "../ui61";
import { NumBox, Section, Stat, Stats, real, useResult, whole } from "../ui62";
import { A } from "./accRoutes";

/* ---------- document checker (staff) ---------- */

type Check = { key: string; label: string; weight: number; help?: string };

export function DocumentsPanel() {
  const guide = useGet<unknown>(A.docGuide);
  const [n, setN] = useState(0);
  const hist = useGet<unknown>(A.docHistory, [n]);
  const [title, setTitle] = useState("");
  const [lessonId, setLessonId] = useState("");
  const [answers, setAnswers] = useState<Record<string, boolean | undefined>>({});
  const [na, setNa] = useState<Record<string, boolean>>({});
  const r = useResult<unknown>();
  const checks = asArr<Rec>(rec(guide.data).checklist).map<Check>((c) => ({
    key: str(c.key),
    label: str(c.label),
    weight: num(c.weight, 1),
    help: str(c.help ?? c.tip),
  }));
  const items: Item[] = checks.map((c) => ({
    id: c.key,
    label: c.label,
    hint: c.help || (c.weight >= 3 ? "A blocker if missing." : undefined),
  }));
  const left = checks.filter((c) => !na[c.key] && answers[c.key] === undefined).length;
  const problem =
    title.trim().length < 3
      ? "Name the document (at least 3 letters)."
      : left > 0
        ? `${left} question${left === 1 ? " is" : "s are"} still to answer.`
        : "";
  const send = async () => {
    const out: Record<string, boolean | "na"> = {};
    for (const c of checks) out[c.key] = na[c.key] ? "na" : (answers[c.key] as boolean);
    const body: Rec = { title: title.trim(), answers: out };
    if (lessonId.trim()) body.lessonId = lessonId.trim();
    const d = await r.run(A.docCheck, "POST", body);
    if (d) setN((x) => x + 1);
  };
  const o = rec(r.data);
  const score = num(o.score);
  const checked = asArr<Rec>(rec(hist.data).checks ?? hist.data);
  return (
    <div className="space-y-4">
      <Banner>
        Before you share a Word, PDF or slide file, answer these questions about it. You get a
        score, the fixes in order of importance and a verdict that QA can see.
      </Banner>
      <Loaded q={guide}>
        {(g) => (
          <>
            {asArr<unknown>(rec(g).guidance).length > 0 && (
              <Section title="The guide in short">
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {asArr<unknown>(rec(g).guidance).map((x, i) => (
                    <li key={i}>
                      {typeof x === "string" ? x : str(rec(x).text ?? rec(x).title ?? rec(x).label)}
                    </li>
                  ))}
                </ul>
              </Section>
            )}
            <Section title="Check a document">
              <Field
                label="Name of the document"
                value={title}
                onChange={setTitle}
                max={200}
                required
                placeholder="Term 2 notes, Unit 4"
              />
              <Field
                label="Lesson it belongs to (optional)"
                value={lessonId}
                onChange={setLessonId}
                max={40}
                hint="Lets QA see which lessons still have unchecked files. Leave empty if it is not tied to one."
              />
              <YesNoList
                legend="Does the document pass each point?"
                items={items}
                value={answers}
                onChange={setAnswers}
                hint="Choose “not applicable” for points that do not apply to this file."
              />
              <details className="text-sm">
                <summary className="min-h-[44px] cursor-pointer py-2 underline">
                  Points that do not apply to this file
                </summary>
                <ul className="space-y-1">
                  {checks.map((c) => (
                    <li key={c.key}>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={!!na[c.key]}
                          onChange={(e) => setNa({ ...na, [c.key]: e.target.checked })}
                        />{" "}
                        {c.label}
                      </label>
                    </li>
                  ))}
                </ul>
              </details>
              {problem && <p className="text-xs text-ink/60">Send is off because: {problem}</p>}
              <Go busy={r.busy} disabled={!!problem} onClick={() => void send()}>
                Get the verdict
              </Go>
              {r.err && (
                <p role="alert" className="text-sm text-red-700">
                  {r.err}
                </p>
              )}
            </Section>
          </>
        )}
      </Loaded>
      {r.data !== null && (
        <Section
          title="Verdict"
          tone={
            str(o.verdict) === "accessible"
              ? "ok"
              : str(o.verdict) === "blocked"
                ? "danger"
                : "warn"
          }
        >
          <Stats>
            <Stat label="Score" value={`${score}%`} />
            <Stat
              label="Verdict"
              value={words(str(o.verdict))}
              tone={
                str(o.verdict) === "accessible"
                  ? "ok"
                  : str(o.verdict) === "blocked"
                    ? "danger"
                    : "warn"
              }
            />
            <Stat label="Fixes needed" value={asArr<Rec>(o.issues).length} />
          </Stats>
          <Meter
            value={score}
            label="Accessibility score"
            tone={score < 60 ? "danger" : score < 85 ? "warn" : "ok"}
          />
          {asArr<Rec>(o.issues).length > 0 && (
            <ol className="list-decimal space-y-1 pl-5 text-sm">
              {asArr<Rec>(o.issues).map((i) => (
                <li key={str(i.key)}>
                  {str(i.label)}{" "}
                  {num(i.weight) >= 3 && <strong className="text-red-700">(fix first)</strong>}
                </li>
              ))}
            </ol>
          )}
        </Section>
      )}
      <Section title="Documents checked so far">
        <Loaded q={hist}>
          {() => (
            <ItemList
              rows={checked}
              empty="Nothing has been checked yet."
              title={(c) => str(c.title)}
              status={(c) => str(c.verdict)}
              meta={(c) => [
                { k: "Score", v: c.score !== undefined ? `${num(c.score)}%` : "" },
                {
                  k: "Checked",
                  v: str(c.createdAt ?? c.checkedAt) ? when(str(c.createdAt ?? c.checkedAt)) : "",
                },
                { k: "By", v: str(c.checkedByName ?? c.by) },
              ]}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- how I like text to look (everyone) ---------- */

const FONTS = [
  { id: "default", label: "The site's usual font" },
  { id: "readable", label: "Extra clear letters" },
  { id: "dyslexia", label: "Dyslexia-friendly" },
  { id: "serif", label: "With small feet (serif)" },
  { id: "mono", label: "Every letter the same width" },
];
const PRESETS = [
  { id: "wcag-spacing", label: "Roomier spacing (accessibility standard)" },
  { id: "easy-reading", label: "Easy reading" },
  { id: "dyslexia", label: "Dyslexia-friendly" },
];
const FALLBACK = {
  letterSpacing: "0",
  wordSpacing: "0",
  paragraphSpacing: "1",
  lineHeight: "1.5",
  maxLineChars: "0",
  fontFamily: "default",
  textAlign: "start",
};
type Look = typeof FALLBACK;

const FONT_STACK: Record<string, string> = {
  default: "inherit",
  readable: '"Atkinson Hyperlegible", Verdana, sans-serif',
  dyslexia: '"OpenDyslexic", "Atkinson Hyperlegible", "Comic Sans MS", sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: '"Courier New", monospace',
};

const SAMPLE =
  "Reading is easier when the letters have room to breathe. Short lines, clear spacing and a font that suits you can make a long lesson feel much lighter.";

function toLook(d: unknown): Look {
  const o = rec(rec(d).settings ?? rec(d).presentation ?? d);
  const pick = (k: keyof Look) =>
    o[k] !== undefined && o[k] !== null ? String(o[k]) : FALLBACK[k];
  return {
    letterSpacing: pick("letterSpacing"),
    wordSpacing: pick("wordSpacing"),
    paragraphSpacing: pick("paragraphSpacing"),
    lineHeight: pick("lineHeight"),
    maxLineChars: pick("maxLineChars"),
    fontFamily: pick("fontFamily"),
    textAlign: pick("textAlign"),
  };
}

export function TextLookPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(A.text, [n]);
  const [look, setLook] = useState<Look>(FALLBACK);
  const act = useAction(() => setN((x) => x + 1));
  const preset = useResult<unknown>();
  const motion = useGet<unknown>(A.motion);
  useEffect(() => {
    if (q.data) setLook(toLook(q.data));
  }, [q.data]);
  const set = (k: keyof Look) => (v: string) => setLook((l) => ({ ...l, [k]: v }));
  const nums = {
    letterSpacing: real(look.letterSpacing),
    wordSpacing: real(look.wordSpacing),
    paragraphSpacing: real(look.paragraphSpacing),
    lineHeight: real(look.lineHeight),
    maxLineChars: whole(look.maxLineChars),
  };
  const problem = Object.values(nums).some((v) => v === null)
    ? "Fill every number."
    : nums.lineHeight! < 1 || nums.lineHeight! > 3
      ? "Line height is between 1 and 3."
      : nums.maxLineChars! !== 0 && (nums.maxLineChars! < 40 || nums.maxLineChars! > 120)
        ? "Line length is 0 (no limit) or 40 to 120 letters."
        : "";
  const applyPreset = async (id: string) => {
    const d = await preset.run(A.preset(id));
    if (d) setLook((l) => ({ ...l, ...toLook(d) }));
  };
  const m = rec(motion.data);
  return (
    <div className="space-y-4">
      <Section
        title="Preview"
        note="Your choices show here straight away. Nothing is saved until you press Save."
      >
        <div
          className="border border-line bg-white p-3"
          style={{
            fontFamily: FONT_STACK[look.fontFamily] ?? "inherit",
            letterSpacing: `${nums.letterSpacing ?? 0}em`,
            wordSpacing: `${nums.wordSpacing ?? 0}em`,
            lineHeight: nums.lineHeight ?? 1.5,
            textAlign: look.textAlign === "left" ? "left" : "start",
            maxWidth: nums.maxLineChars ? `${nums.maxLineChars}ch` : undefined,
          }}
        >
          {[SAMPLE, SAMPLE.split(". ").reverse().join(". ")].map((t, i) => (
            <p key={i} style={{ marginBottom: `${nums.paragraphSpacing ?? 1}em` }}>
              {t}
            </p>
          ))}
        </div>
      </Section>
      <Section title="Start from a ready-made look">
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <Go key={p.id} quiet busy={preset.busy} onClick={() => void applyPreset(p.id)}>
              {p.label}
            </Go>
          ))}
        </div>
        {preset.err && (
          <p role="alert" className="text-sm text-red-700">
            {preset.err}
          </p>
        )}
      </Section>
      <Loaded q={q}>
        {() => (
          <FormCard
            title="My text settings"
            note="These follow you to every device you sign in on."
            submit="Save my settings"
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            disabled={!!problem}
            onSubmit={async () => {
              await act.run(
                A.saveText,
                "PUT",
                {
                  letterSpacing: nums.letterSpacing,
                  wordSpacing: nums.wordSpacing,
                  paragraphSpacing: nums.paragraphSpacing,
                  lineHeight: nums.lineHeight,
                  maxLineChars: nums.maxLineChars,
                  fontFamily: look.fontFamily,
                  textAlign: look.textAlign,
                },
                "Settings saved.",
              );
            }}
          >
            {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
            <Select
              label="Font"
              value={look.fontFamily}
              onChange={set("fontFamily")}
              options={FONTS}
            />
            <Segmented
              name="Alignment"
              value={look.textAlign}
              onChange={set("textAlign")}
              options={[
                { id: "start", label: "Normal" },
                { id: "left", label: "Always left" },
              ]}
            />
            <div className="flex flex-wrap gap-3">
              <NumBox
                label="Space between letters"
                value={look.letterSpacing}
                onChange={set("letterSpacing")}
                step={0.01}
                min={0}
                max={0.5}
                suffix="em"
              />
              <NumBox
                label="Space between words"
                value={look.wordSpacing}
                onChange={set("wordSpacing")}
                step={0.01}
                min={0}
                max={1}
                suffix="em"
              />
              <NumBox
                label="Space between paragraphs"
                value={look.paragraphSpacing}
                onChange={set("paragraphSpacing")}
                step={0.1}
                min={0}
                max={4}
                suffix="em"
              />
              <NumBox
                label="Space between lines"
                value={look.lineHeight}
                onChange={set("lineHeight")}
                step={0.1}
                min={1}
                max={3}
              />
              <NumBox
                label="Longest line"
                value={look.maxLineChars}
                onChange={set("maxLineChars")}
                min={0}
                max={120}
                suffix="letters (0 = no limit)"
                hint="40 to 120, or 0 for no limit."
              />
            </div>
            <div className="text-sm">
              <TwoStep
                label="Put everything back to the usual look"
                sure="Yes, reset"
                onYes={async () => {
                  if (await act.run(A.resetText, "DELETE", undefined, "Back to the usual look."))
                    setLook(FALLBACK);
                }}
              />
            </div>
          </FormCard>
        )}
      </Loaded>
      <Section
        title="Movement and animation"
        note="The site follows your device's “reduce motion” setting. This is what it decided for you."
      >
        <Loaded q={motion}>{() => <FactList data={m} />}</Loaded>
      </Section>
    </div>
  );
}
