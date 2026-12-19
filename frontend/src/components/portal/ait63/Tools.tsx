// A63 AIT — check an AI answer against its sources before anyone relies on it.
// Real routes (under /registry-aitrust45): POST /ai-confidence/score, POST /ai-citations/render.
import { useState } from "react";
import { Field, Meter } from "../ui56";
import { Banner, asArr, label as words, num, rec, str } from "../ui57";
import { Go } from "../ui59";
import { RowGrid } from "../ui60";
import { FactList } from "../ui61";
import { ResultView, Section, Stat, Stats, useResult } from "../ui62";
import { T } from "./aiRoutes";

type Src = { n: string; title: string; url: string; text: string };
const blank: Src = { n: "", title: "", url: "", text: "" };

const levelText: Record<string, string> = {
  high: "High: it follows the course material closely",
  moderate: "Moderate: mostly supported, check the sources",
  low: "Low: confirm it with the sources or a trainer",
  very_low: "Very low: do not rely on it",
};

function SourceList({ rows, onChange }: { rows: Src[]; onChange: (r: Src[]) => void }) {
  return (
    <RowGrid
      label="Sources the answer should rest on"
      rows={rows as unknown as Record<string, string>[]}
      onChange={(v) => onChange(v as unknown as Src[])}
      columns={[
        { key: "n", head: "No.", type: "number", placeholder: "1" },
        { key: "title", head: "Title", placeholder: "Unit 3 notes" },
        { key: "url", head: "Address", placeholder: "/course/…" },
        { key: "text", head: "The source's words", placeholder: "Paste the relevant text" },
      ]}
      blank={blank as unknown as Record<string, string>}
      addLabel="Add a source"
      max={20}
    />
  );
}

export function ScorePanel() {
  const [answer, setAnswer] = useState("");
  const [sources, setSources] = useState<Src[]>([{ ...blank, n: "1" }]);
  const r = useResult<unknown>();
  const used = sources.filter((s) => s.n.trim() && s.text.trim());
  const problem = answer.trim().length < 10 ? "Paste the answer (at least 10 letters)." : "";
  const o = rec(r.data);
  const level = str(o.level);
  const score =
    typeof o.score === "number" ? Math.round((o.score as number) * (o.score <= 1 ? 100 : 1)) : null;
  return (
    <div className="space-y-4">
      <Banner>
        See how well an answer is backed by the sources it was meant to use. It looks for claims
        with no support, numbers that do not match and sources never used.
      </Banner>
      <Section title="Check an answer">
        <Field
          label="The answer"
          value={answer}
          onChange={setAnswer}
          area
          rows={6}
          max={40000}
          required
        />
        <SourceList rows={sources} onChange={setSources} />
        {problem && <p className="text-xs text-ink/60">The button is off because: {problem}</p>}
        <Go
          busy={r.busy}
          disabled={!!problem}
          onClick={() =>
            void r.run(T.score, "POST", {
              answer,
              sources: used.map((s) => ({
                id: `s${s.n.trim()}`,
                title: s.title.trim() || undefined,
                text: s.text,
              })),
            })
          }
        >
          Score it
        </Go>
        {r.err && (
          <p role="alert" className="text-sm text-red-700">
            {r.err}
          </p>
        )}
        {r.data !== null && (
          <div className="space-y-2">
            <Stats>
              <Stat
                label="Confidence"
                value={words(level) || "—"}
                tone={level === "high" ? "ok" : level === "moderate" ? "warn" : "danger"}
              />
              {score !== null && <Stat label="Support" value={`${score}%`} />}
              <Stat
                label="Unsupported claims"
                value={asArr<unknown>(o.unsupported ?? o.unsupportedClaims).length}
              />
            </Stats>
            {score !== null && (
              <Meter
                value={score}
                label={`Support ${score}%`}
                tone={score < 40 ? "danger" : score < 70 ? "warn" : "ok"}
              />
            )}
            {levelText[level] && <p className="text-sm">{levelText[level]}</p>}
            <ResultView data={o} skip={["level", "score"]} />
          </div>
        )}
      </Section>
    </div>
  );
}

export function CitationPanel() {
  const [answer, setAnswer] = useState("");
  const [sources, setSources] = useState<Src[]>([{ ...blank, n: "1" }]);
  const r = useResult<unknown>();
  const used = sources.filter((s) => s.n.trim() && s.title.trim());
  const bad = sources.some((s) => s.url.trim() && !/^(https?:\/\/|\/)/.test(s.url.trim()));
  const problem =
    answer.trim().length < 10
      ? "Paste the answer first."
      : bad
        ? "A source address must start with / or https://."
        : "";
  const o = rec(r.data);
  return (
    <div className="space-y-4">
      <Section
        title="Show an answer with its sources"
        note="Turns [1], [2] in an answer into links to the sources, as learners would see them."
      >
        <Field
          label="The answer"
          value={answer}
          onChange={setAnswer}
          area
          rows={6}
          max={40000}
          hint="Mark sources like [1] and [2] in the text."
        />
        <SourceList rows={sources} onChange={setSources} />
        {problem && <p className="text-xs text-ink/60">The button is off because: {problem}</p>}
        <Go
          busy={r.busy}
          disabled={!!problem}
          onClick={() =>
            void r.run(T.cite, "POST", {
              answer,
              sources: used.map((s) => ({
                n: num(s.n),
                title: s.title.trim(),
                url: s.url.trim() || "/",
                text: s.text || undefined,
              })),
            })
          }
        >
          Show it
        </Go>
        {r.err && (
          <p role="alert" className="text-sm text-red-700">
            {r.err}
          </p>
        )}
        {r.data !== null && (
          <div className="space-y-2">
            <div className="whitespace-pre-line border border-line bg-white p-3 text-sm">
              {str(o.text ?? o.html ?? o.rendered)}
            </div>
            <FactList data={o} skip={["text", "html", "rendered"]} />
          </div>
        )}
      </Section>
    </div>
  );
}
