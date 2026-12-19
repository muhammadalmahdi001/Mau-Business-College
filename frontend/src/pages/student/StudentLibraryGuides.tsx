// A38 LIB032/033/042 — research skills guides with saved progress, a citation builder (APA, Harvard, IEEE), plagiarism-awareness help and the public-domain collection.
import { useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";

const links = [
  { to: "/student/dashboard", label: "Dashboard" },
  { to: "/student/library", label: "Digital Library" },
  { to: "/student/library-guides", label: "Library Guides" },
  { to: "/student/research", label: "Research Workspace" },
];
type G = { id: string; kind: string; slug: string; title: string };
type Open = {
  title: string;
  body: string;
  steps: string[];
  progress: { done: number[]; percent: number };
};
type PD = {
  id: string;
  title: string;
  creator: string;
  licence: string;
  sourceUrl: string;
  subject: string;
  credit: string | null;
};
const blank = {
  kind: "book",
  authors: "",
  year: String(new Date().getFullYear()),
  title: "",
  publisher: "",
  journal: "",
  volume: "",
  pages: "",
  url: "",
  city: "",
};
export default function StudentLibraryGuides() {
  const userName = useCurrentUserName();
  const base = "/registry-fil38";
  const [guides, setGuides] = useState<G[]>([]);
  const [open, setOpen] = useState<(Open & { slug: string }) | null>(null);
  const [style, setStyle] = useState("apa");
  const [src, setSrc] = useState(blank);
  const [cite, setCite] = useState<{ reference: string; inText: string } | null>(null);
  const [pct, setPct] = useState("");
  const [sim, setSim] = useState<{ band: string; advice: string; reminder: string } | null>(null);
  const [q, setQ] = useState("");
  const [pd, setPd] = useState<PD[]>([]);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    apiFetch<G[]>(`${base}/guides`)
      .then(setGuides)
      .catch(() => undefined);
    searchPd("");
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const searchPd = (text: string) =>
    apiFetch<PD[]>(`${base}/public-domain${text ? `?q=${encodeURIComponent(text)}` : ""}`)
      .then(setPd)
      .catch(() => setPd([]));
  const openGuide = (slug: string) =>
    apiFetch<Open>(`${base}/guides/${slug}`)
      .then((g) => setOpen({ ...g, slug }))
      .catch((e) => setErr(e.message));
  const step = async (i: number, done: boolean) => {
    if (!open) return;
    try {
      const p = await apiFetch<{ done: number[]; percent: number }>(
        `${base}/guides/${open.slug}/steps`,
        { method: "POST", body: JSON.stringify({ index: i, done }) },
      );
      setOpen({ ...open, progress: p });
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  async function build() {
    setErr(null);
    try {
      const s = {
        kind: src.kind,
        authors: src.authors
          .split(";")
          .map((a) => a.trim())
          .filter(Boolean),
        year: Number(src.year),
        title: src.title,
        ...(src.publisher && { publisher: src.publisher }),
        ...(src.journal && { journal: src.journal }),
        ...(src.volume && { volume: src.volume }),
        ...(src.pages && { pages: src.pages }),
        ...(src.url && { url: src.url }),
        ...(src.city && { city: src.city }),
      };
      setCite(
        await apiFetch(`${base}/cite`, {
          method: "POST",
          body: JSON.stringify({ style, source: s }),
        }),
      );
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  const f = (k: keyof typeof blank, label: string) => (
    <label className="text-sm">
      {label}
      <input
        className="input w-full"
        value={src[k]}
        onChange={(e) => setSrc({ ...src, [k]: e.target.value })}
      />
    </label>
  );
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="text-2xl font-semibold">Library guides</h1>
      {err && (
        <p role="alert" className="my-2 text-sm text-red-700">
          {err}
        </p>
      )}
      <PortalSection title="Research skills">
        <ul className="text-sm">
          {guides
            .filter((g) => g.kind !== "public_domain")
            .map((g) => (
              <li key={g.id}>
                <button type="button" className="underline" onClick={() => openGuide(g.slug)}>
                  {g.title}
                </button>{" "}
                <span className="text-ink/60">({g.kind})</span>
              </li>
            ))}
          {guides.length === 0 && (
            <li className="text-ink/60">The library has not published guides yet.</li>
          )}
        </ul>
        {open && (
          <div className="mt-3 rounded-sm bg-white p-3 text-sm">
            <h3 className="font-medium">
              {open.title} — {open.progress.percent}% done
            </h3>
            <p className="mt-1 whitespace-pre-wrap">{open.body}</p>
            <ol className="mt-2 space-y-1">
              {open.steps.map((s, i) => (
                <li key={i}>
                  <label>
                    <input
                      type="checkbox"
                      checked={open.progress.done.includes(i)}
                      onChange={(e) => step(i, e.target.checked)}
                    />{" "}
                    {s}
                  </label>
                </li>
              ))}
            </ol>
          </div>
        )}
      </PortalSection>
      <PortalSection title="Citation builder">
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-sm">
            Style
            <select
              className="input w-full"
              value={style}
              onChange={(e) => setStyle(e.target.value)}
            >
              <option value="apa">APA 7</option>
              <option value="harvard">Harvard</option>
              <option value="ieee">IEEE</option>
            </select>
          </label>
          <label className="text-sm">
            Kind
            <select
              className="input w-full"
              value={src.kind}
              onChange={(e) => setSrc({ ...src, kind: e.target.value })}
            >
              <option value="book">Book</option>
              <option value="journal">Journal article</option>
              <option value="web">Web page</option>
            </select>
          </label>
          {f("authors", "Authors (separate with ;)")}
          {f("year", "Year")}
          {f("title", "Title")}
          {f("publisher", "Publisher")}
          {f("journal", "Journal")}
          {f("volume", "Volume")}
          {f("pages", "Pages")}
          {f("url", "Web address")}
          {f("city", "City")}
        </div>
        <button
          type="button"
          className="mt-2 rounded-sm bg-navy px-3 py-1.5 text-sm text-paper"
          onClick={build}
        >
          Build reference
        </button>
        {cite && (
          <div className="mt-2 rounded-sm bg-white p-2 text-sm">
            <p>
              <span className="font-medium">Reference list:</span> {cite.reference}
            </p>
            <p>
              <span className="font-medium">In the text:</span> {cite.inText}
            </p>
          </div>
        )}
      </PortalSection>
      <PortalSection title="What does my similarity score mean?">
        <input
          aria-label="e.g. 22"
          className="input w-32"
          inputMode="numeric"
          placeholder="e.g. 22"
          value={pct}
          onChange={(e) => setPct(e.target.value)}
        />{" "}
        <button
          type="button"
          className="rounded-sm border border-navy/30 px-2 py-1 text-sm"
          onClick={() =>
            apiFetch<typeof sim>(`${base}/similarity?percent=${encodeURIComponent(pct)}`)
              .then(setSim)
              .catch((e) => setErr(e.message))
          }
        >
          Explain
        </button>
        {sim && (
          <p className="mt-2 text-sm">
            <span className="font-medium">{sim.band}.</span> {sim.advice} {sim.reminder}
          </p>
        )}
      </PortalSection>
      <PortalSection title="Free to use: public-domain collection">
        <input
          aria-label="Search title or creator"
          className="input w-64"
          placeholder="Search title or creator"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && searchPd(q)}
        />{" "}
        <button
          type="button"
          className="rounded-sm border border-navy/30 px-2 py-1 text-sm"
          onClick={() => searchPd(q)}
        >
          Search
        </button>
        <ul className="mt-2 space-y-1 text-sm">
          {pd.map((p) => (
            <li key={p.id}>
              <a className="underline" href={p.sourceUrl} target="_blank" rel="noopener noreferrer">
                {p.title}
              </a>{" "}
              — {p.creator} ({p.licence.toUpperCase()}, {p.subject})
              {p.credit && <span className="block text-xs text-ink/60">Credit: {p.credit}</span>}
            </li>
          ))}
        </ul>
      </PortalSection>
    </PortalShell>
  );
}
