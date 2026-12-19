// A42 ACC012 — text spacing, line length, font and alignment, within WCAG 1.4.12 limits, saved to the account and applied straight away.
import { useEffect, useState } from "react";
import { apiFetch } from "../lib/api";
import { applyTextPresentation, type TextPresentation } from "../lib/textPresentation";

type Resp = {
  settings: TextPresentation;
  cssVars: Record<string, string>;
  customised: boolean;
  meetsWcagTextSpacing: boolean;
};
const FONTS = [
  ["default", "Standard"],
  ["readable", "Atkinson Hyperlegible"],
  ["dyslexia", "OpenDyslexic"],
  ["serif", "Serif"],
  ["mono", "Monospace"],
] as const;
const PRESETS = [
  ["wcag-spacing", "WCAG spacing"],
  ["easy-reading", "Easy reading"],
  ["dyslexia", "Dyslexia-friendly"],
] as const;

export default function TextPresentationPanel() {
  const [s, setS] = useState<TextPresentation | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    apiFetch<Resp>("/registry-acc42/text-presentation")
      .then((r) => {
        setS(r.settings);
        applyTextPresentation(r);
      })
      .catch(() => setErr("Could not load your text settings."));
  }, []);
  if (!s)
    return (
      <p role="status" className="text-sm text-ink/70">
        {err || "Loading text settings…"}
      </p>
    );
  const set = <K extends keyof TextPresentation>(k: K, v: TextPresentation[K]) =>
    setS({ ...s, [k]: v });
  async function save(body: Partial<TextPresentation>) {
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      const r = await apiFetch<Resp>("/registry-acc42/text-presentation", {
        method: "PUT",
        body: JSON.stringify(body),
      });
      setS(r.settings);
      applyTextPresentation(r);
      setMsg(
        r.meetsWcagTextSpacing
          ? "Saved. Your spacing meets the WCAG text-spacing level."
          : "Saved.",
      );
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function preset(name: string) {
    setBusy(true);
    setErr("");
    try {
      const p = await apiFetch<Partial<TextPresentation>>(
        `/registry-acc42/text-presentation/preset/${name}`,
      );
      await save(p);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }
  async function reset() {
    setBusy(true);
    try {
      const r = await apiFetch<Resp>("/registry-acc42/text-presentation", { method: "DELETE" });
      setS(r.settings);
      applyTextPresentation(r);
      setMsg("Back to the standard text.");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const num = (
    label: string,
    k: keyof TextPresentation,
    min: number,
    max: number,
    step: number,
    unit: string,
  ) => (
    <label className="block text-sm">
      <span className="font-medium">
        {label}: {String(s[k])}
        {unit}
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={Number(s[k])}
        onChange={(e) => set(k, Number(e.target.value) as never)}
        className="mt-1 w-full"
      />
    </label>
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Presets">
        {PRESETS.map(([k, l]) => (
          <button
            key={k}
            type="button"
            disabled={busy}
            onClick={() => preset(k)}
            className="rounded-full border border-line px-3 py-1.5 text-sm hover:bg-cream"
          >
            {l}
          </button>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {num("Letter spacing", "letterSpacing", 0, 0.3, 0.01, " em")}
        {num("Word spacing", "wordSpacing", 0, 0.6, 0.02, " em")}
        {num("Paragraph spacing", "paragraphSpacing", 1, 3, 0.1, " em")}
        {num("Line height", "lineHeight", 1.2, 2.5, 0.1, "")}
        <label className="block text-sm">
          <span className="font-medium">
            Line length: {s.maxLineChars ? `${s.maxLineChars} characters` : "no limit"}
          </span>
          <input
            type="range"
            min={0}
            max={120}
            step={10}
            value={s.maxLineChars}
            onChange={(e) => {
              const v = Number(e.target.value);
              set("maxLineChars", v > 0 && v < 40 ? 40 : v);
            }}
            className="mt-1 w-full"
          />
        </label>
        <label className="block text-sm">
          <span className="font-medium">Font</span>
          <select
            value={s.fontFamily}
            onChange={(e) => set("fontFamily", e.target.value)}
            className="input mt-1"
          >
            {FONTS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          <span className="font-medium">Alignment</span>
          <select
            value={s.textAlign}
            onChange={(e) => set("textAlign", e.target.value)}
            className="input mt-1"
          >
            <option value="start">Start of line</option>
            <option value="left">Left</option>
          </select>
        </label>
      </div>
      <p
        className="rounded-sm border border-line p-3 text-sm"
        style={{
          letterSpacing: `${s.letterSpacing}em`,
          wordSpacing: `${s.wordSpacing}em`,
          lineHeight: s.lineHeight,
        }}
      >
        Preview: the quick brown fox jumps over the lazy dog. Reading should feel comfortable at
        your chosen spacing.
      </p>
      <div className="flex gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => save(s)}
          className="btn-primary disabled:opacity-50"
        >
          Save text settings
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={reset}
          className="rounded-full border border-line px-4 py-2 text-sm hover:bg-cream"
        >
          Reset
        </button>
      </div>
      <p role="status" aria-live="polite" className="text-sm text-forest">
        {msg}
      </p>
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
    </div>
  );
}
