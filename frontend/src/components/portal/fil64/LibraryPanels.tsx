// A64 FIL — the library side: study-skills guides with progress, referencing tools, a plain-words explanation of similarity scores, and an open-licence collection.
// Real routes (under /registry-fil38): GET /guides, GET /guides/completion, GET /guides/:id, POST /guides, POST /guides/:id/steps, POST /cite, POST /bibliography,
// GET /similarity, GET /awareness, GET /public-domain, GET /public-domain/facets, POST /public-domain, DELETE /public-domain/:id.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Check, Field, Meter, TwoStep } from "../ui56";
import { Banner, Empty, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, RowGrid, Select, State } from "../ui60";
import { FactList } from "../ui61";
import { NumBox, ResultView, Section, useResult, whole } from "../ui62";
import { F } from "./filRoutes";
import { rowsOf } from "./filShared";

const KINDS = [
  { id: "skills", label: "Study skills" },
  { id: "referencing", label: "Referencing" },
  { id: "public_domain", label: "Open-licence materials" },
];

export function GuidesPanel({ staff }: { staff: boolean }) {
  const [kind, setKind] = useState("");
  const [open, setOpen] = useState("");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(`${F.getGuides}${kind ? `?kind=${kind}` : ""}`, [kind, n]);
  const done = useGet<unknown>(F.getGuidesCompletion, [n]);
  const detail = useGet<unknown>(open ? F.getGuidesById(open) : null, [open, n]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = rowsOf(list.data, "items", "guides");
  const d = rec(detail.data);
  const steps = asArr<unknown>(d.steps).map(String);
  const finished = new Set(
    asArr<unknown>(d.done ?? d.doneSteps ?? d.completed).map((x) => Number(x)),
  );
  const comp = rec(done.data);
  return (
    <div className="space-y-4">
      <Banner>
        Short guides on studying well, referencing properly and finding material you may reuse. Tick
        each step as you do it and your progress is remembered.
      </Banner>
      <Loaded q={done}>
        {() => (
          <Tally
            items={Object.entries(comp)
              .filter(([, v]) => typeof v === "number" || typeof v === "object")
              .slice(0, 4)
              .map(([k, v]) => ({
                k: k.replace(/_/g, " "),
                v: typeof v === "number" ? `${v}%` : `${num(rec(v).percent ?? rec(v).done)}%`,
              }))}
          />
        )}
      </Loaded>
      <Select label="Topic" value={kind} onChange={setKind} none="All topics" options={KINDS} />
      <Loaded q={list}>
        {() =>
          rows.length === 0 ? (
            <Empty>No guides have been published yet.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((g) => (
                <li key={str(g.id)}>
                  <button
                    type="button"
                    onClick={() => setOpen(open === str(g.id) ? "" : str(g.id))}
                    aria-expanded={open === str(g.id)}
                    className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded border border-line bg-white px-3 text-left text-sm"
                  >
                    <span>
                      <span className="font-medium">{str(g.title)}</span>
                      <span className="ml-2 text-xs text-ink/60">
                        {KINDS.find((k) => k.id === str(g.kind))?.label}
                      </span>
                    </span>
                    {g.progress !== undefined && (
                      <span className="text-xs">{num(g.progress)}%</span>
                    )}
                  </button>
                  {open === str(g.id) && (
                    <div className="mt-2 rounded border border-line bg-white p-3">
                      <Loaded q={detail}>
                        {() => (
                          <div className="space-y-3">
                            <p className="whitespace-pre-wrap text-sm">{str(d.body)}</p>
                            {steps.length > 0 && (
                              <>
                                <Meter
                                  value={finished.size}
                                  max={steps.length}
                                  label={`${finished.size} of ${steps.length} steps done`}
                                />
                                <ul className="space-y-1">
                                  {steps.map((s, i) => (
                                    <li key={i}>
                                      <label className="flex min-h-[44px] items-center gap-2 text-sm">
                                        <input
                                          type="checkbox"
                                          checked={finished.has(i)}
                                          disabled={act.busy}
                                          onChange={(e) =>
                                            void act.run(F.postGuidesSteps(open), "POST", {
                                              index: i,
                                              done: e.target.checked,
                                            })
                                          }
                                        />
                                        {s}
                                      </label>
                                    </li>
                                  ))}
                                </ul>
                              </>
                            )}
                            {str(d.url) && (
                              <a
                                className="inline-flex min-h-[44px] items-center underline"
                                href={str(d.url)}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                Read more
                              </a>
                            )}
                          </div>
                        )}
                      </Loaded>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      {act.err && <State tone="danger">{act.err}</State>}
      {staff && <GuideAuthor onSaved={() => setN((x) => x + 1)} />}
    </div>
  );
}

function GuideAuthor({ onSaved }: { onSaved: () => void }) {
  const [kind, setKind] = useState("skills");
  const [slug, setSlug] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [steps, setSteps] = useState<Record<string, string>[]>([]);
  const [url, setUrl] = useState("");
  const [pub, setPub] = useState(true);
  const act = useAction(onSaved);
  const list = steps.map((s) => (s.text ?? "").trim()).filter(Boolean);
  const problem = !/^[a-z0-9-]{3,60}$/.test(slug)
    ? "The short name uses lowercase letters, digits and dashes (3 to 60)."
    : title.trim().length < 3
      ? "Give the guide a title."
      : body.trim().length < 20
        ? "Write at least a couple of sentences."
        : list.length > 20
          ? "At most 20 steps."
          : list.some((s) => s.length > 300)
            ? "Keep each step under 300 letters."
            : url && !/^https:\/\/\S+\.\S+/.test(url)
              ? "The link must start with https://."
              : "";
  return (
    <FormCard
      title="Write or update a guide"
      submit="Save the guide"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={async () => {
        const ok = await act.run(
          F.postGuides,
          "POST",
          {
            kind,
            slug,
            title: title.trim(),
            body: body.trim(),
            steps: list,
            ...(url ? { url } : {}),
            published: pub,
          },
          "Guide saved.",
        );
        if (ok) {
          setSlug("");
          setTitle("");
          setBody("");
          setSteps([]);
          setUrl("");
        }
      }}
    >
      {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
      <Select label="Topic" value={kind} onChange={setKind} options={KINDS} />
      <Field
        label="Short name for the web address"
        value={slug}
        onChange={(v) => setSlug(v.toLowerCase())}
        hint="Using an existing short name updates that guide."
      />
      <Field label="Title" value={title} onChange={setTitle} max={120} />
      <Field label="Guide text" value={body} onChange={setBody} area rows={6} />
      <RowGrid
        label="Steps to tick off"
        columns={[{ key: "text", head: "Step" }]}
        rows={steps}
        onChange={setSteps}
        blank={{ text: "" }}
        max={20}
        addLabel="Add a step"
      />
      <Field
        label="Link for more reading (optional)"
        value={url}
        onChange={setUrl}
        placeholder="https://"
      />
      <Check label="Publish it so learners can see it" checked={pub} onChange={setPub} />
    </FormCard>
  );
}

const STYLE = [
  { id: "apa", label: "APA" },
  { id: "harvard", label: "Harvard" },
  { id: "ieee", label: "IEEE" },
];
const SRC_KINDS = [
  { id: "book", label: "A book" },
  { id: "journal", label: "A journal article" },
  { id: "web", label: "A web page" },
];

type Src = Record<string, string>;
const blankSrc = (): Src => ({
  kind: "book",
  authors: "",
  year: "",
  title: "",
  publisher: "",
  journal: "",
  volume: "",
  pages: "",
  url: "",
  accessed: "",
  city: "",
  edition: "",
});

function srcProblem(s: Src): string {
  const authors = s.authors
    .split(";")
    .map((a) => a.trim())
    .filter(Boolean);
  const y = whole(s.year);
  if (authors.length === 0) return "Add at least one author (Surname, Initials; next author).";
  if (authors.length > 30) return "At most 30 authors.";
  if (y === null || y < 1400 || y > new Date().getFullYear() + 1)
    return "Type the year as four digits.";
  if (s.title.trim().length < 2) return "Add the title.";
  if (s.kind === "journal" && !s.journal.trim()) return "A journal article needs the journal name.";
  if (s.kind === "web" && !/^https?:\/\//.test(s.url)) return "A web page needs its address.";
  return "";
}

const toSource = (s: Src) => ({
  kind: s.kind,
  authors: s.authors
    .split(";")
    .map((a) => a.trim())
    .filter(Boolean),
  year: Number(s.year),
  title: s.title.trim(),
  ...(s.publisher.trim() ? { publisher: s.publisher.trim() } : {}),
  ...(s.journal.trim() ? { journal: s.journal.trim() } : {}),
  ...(s.volume.trim() ? { volume: s.volume.trim() } : {}),
  ...(s.pages.trim() ? { pages: s.pages.trim() } : {}),
  ...(s.url.trim() ? { url: s.url.trim() } : {}),
  ...(s.accessed.trim() ? { accessed: s.accessed.trim() } : {}),
  ...(s.city.trim() ? { city: s.city.trim() } : {}),
  ...(s.edition.trim() ? { edition: s.edition.trim() } : {}),
});

function SourceFields({ s, set }: { s: Src; set: (v: Src) => void }) {
  const f = (k: string, label: string, hint?: string) => (
    <Field
      key={k}
      label={label}
      value={s[k] ?? ""}
      onChange={(v) => set({ ...s, [k]: v })}
      hint={hint}
    />
  );
  return (
    <div className="space-y-2">
      <Select
        label="What kind of source?"
        value={s.kind}
        onChange={(v) => set({ ...s, kind: v })}
        options={SRC_KINDS}
      />
      {f("authors", "Authors", "Surname, Initials; separate several authors with a semicolon.")}
      {f("year", "Year")}
      {f("title", "Title")}
      {s.kind === "journal" ? (
        <>
          {f("journal", "Journal name")}
          {f("volume", "Volume")}
          {f("pages", "Pages")}
        </>
      ) : s.kind === "book" ? (
        <>
          {f("publisher", "Publisher")}
          {f("city", "City")}
          {f("edition", "Edition (optional)")}
        </>
      ) : (
        <>
          {f("url", "Web address")}
          {f("accessed", "Date you looked at it")}
        </>
      )}
    </div>
  );
}

export function CitePanel() {
  const [style, setStyle] = useState("apa");
  const [src, setSrc] = useState<Src>(blankSrc);
  const [number, setNumber] = useState("1");
  const one = useResult<Rec>();
  const problem = srcProblem(src);
  const nn = whole(number);
  return (
    <div className="space-y-4">
      <Banner>
        Fill in the details of a book, article or web page and get the in-text citation and the
        reference-list entry, correctly formatted.
      </Banner>
      <FormCard
        title="Cite one source"
        submit="Make the citation"
        busy={one.busy}
        err={one.err}
        disabled={!!problem}
        onSubmit={() =>
          one.run(F.postCite, "POST", {
            style,
            source: toSource(src),
            ...(style === "ieee" && nn ? { n: nn } : {}),
          })
        }
      >
        {problem && <p className="text-xs text-ink/60">Making is off because: {problem}</p>}
        <Select label="Style" value={style} onChange={setStyle} options={STYLE} />
        <SourceFields s={src} set={setSrc} />
        {style === "ieee" && (
          <NumBox
            label="Number in your reference list"
            value={number}
            onChange={setNumber}
            min={1}
            max={500}
          />
        )}
      </FormCard>
      {one.data && (
        <Panel title="Your citation">
          {Object.entries(one.data).map(([k, v]) => (
            <div key={k} className="space-y-1">
              <p className="text-xs font-medium text-ink/70">
                {k === "inText" ? "In your text" : k === "reference" ? "In your reference list" : k}
              </p>
              <p className="rounded bg-sand p-2 text-sm">
                {typeof v === "string" ? v : JSON.stringify(v)}
              </p>
              {typeof v === "string" && (
                <Go quiet onClick={() => void navigator.clipboard?.writeText(v)}>
                  Copy
                </Go>
              )}
            </div>
          ))}
        </Panel>
      )}
    </div>
  );
}

export function BibliographyPanel() {
  const [style, setStyle] = useState("apa");
  const [items, setItems] = useState<Src[]>([blankSrc()]);
  const res = useResult<Rec>();
  const problems = items.map(srcProblem);
  const bad = problems.findIndex(Boolean);
  const out = res.data;
  const lines = asArr<unknown>(rec(out).entries ?? rec(out).items ?? rec(out).references).map(
    (x) => (typeof x === "string" ? x : str(rec(x).reference ?? rec(x).text)),
  );
  return (
    <div className="space-y-4">
      <Banner>Add all your sources and get one reference list in alphabetical order.</Banner>
      <Select label="Style" value={style} onChange={setStyle} options={STYLE} />
      {items.map((s, i) => (
        <Panel key={i} title={`Source ${i + 1}`}>
          <SourceFields s={s} set={(v) => setItems(items.map((x, j) => (j === i ? v : x)))} />
          {problems[i] && <p className="text-xs text-ink/60">{problems[i]}</p>}
          {items.length > 1 && (
            <TwoStep
              label="Remove this source"
              sure="Yes, remove"
              danger
              onYes={() => setItems(items.filter((_, j) => j !== i))}
            />
          )}
        </Panel>
      ))}
      <div className="flex flex-wrap gap-2">
        <Go quiet disabled={items.length >= 100} onClick={() => setItems([...items, blankSrc()])}>
          Add another source
        </Go>
        <Go
          busy={res.busy}
          disabled={bad >= 0}
          onClick={() =>
            void res.run(F.postBibliography, "POST", { style, sources: items.map(toSource) })
          }
        >
          Make the reference list
        </Go>
      </div>
      {bad >= 0 && (
        <p className="text-xs text-ink/60">
          Source {bad + 1}: {problems[bad]}
        </p>
      )}
      {res.err && <State tone="danger">{res.err}</State>}
      {out &&
        (lines.length ? (
          <Panel title="Reference list">
            <ol className="list-decimal space-y-2 pl-5 text-sm">
              {lines.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ol>
            <Go quiet onClick={() => void navigator.clipboard?.writeText(lines.join("\n"))}>
              Copy all
            </Go>
          </Panel>
        ) : (
          <ResultView data={out} caption="Reference list" />
        ))}
    </div>
  );
}

export function SimilarityPanel() {
  const [pct, setPct] = useState("20");
  const p = whole(pct);
  const ok = p !== null && p >= 0 && p <= 100;
  const q = useGet<unknown>(ok ? `${F.getSimilarity}?percent=${p}` : null, [pct]);
  const awareness = useGet<unknown>(F.getAwareness);
  const r = rec(q.data);
  return (
    <div className="space-y-4">
      <Banner>
        A similarity score shows how much of your writing matches other sources. It is not a verdict
        on cheating. Type a score to learn what it usually means.
      </Banner>
      <NumBox label="Similarity score" value={pct} onChange={setPct} min={0} max={100} suffix="%" />
      {!ok && <p className="text-xs text-ink/60">Type a whole number from 0 to 100.</p>}
      {ok && (
        <Loaded q={q}>
          {() => (
            <State tone={str(r.band) === "low" ? "ok" : "warn"}>
              <strong>{str(r.band)}</strong> — {str(r.advice)}
            </State>
          )}
        </Loaded>
      )}
      <Section title="Doing your own work honestly">
        <Loaded q={awareness}>{() => <AwarenessView data={awareness.data} />}</Loaded>
      </Section>
    </div>
  );
}

function AwarenessView({ data }: { data: unknown }) {
  const d = rec(data);
  const lists = Object.entries(d).filter(([, v]) => Array.isArray(v));
  if (lists.length === 0) return <FactList data={data} />;
  return (
    <div className="space-y-3">
      {str(d.summary ?? d.intro) && <p className="text-sm">{str(d.summary ?? d.intro)}</p>}
      {lists.map(([k, v]) => (
        <Panel key={k} title={k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase())}>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {(v as unknown[]).map((x, i) => (
              <li key={i}>{typeof x === "string" ? x : str(rec(x).text ?? rec(x).title)}</li>
            ))}
          </ul>
        </Panel>
      ))}
    </div>
  );
}

export function OpenCollectionPanel({ staff }: { staff: boolean }) {
  const [q, setQ] = useState("");
  const [subject, setSubject] = useState("");
  const [licence, setLicence] = useState("");
  const [page, setPage] = useState(1);
  const [n, setN] = useState(0);
  const facets = useGet<unknown>(F.getPublicDomainFacets, [n]);
  const qs = new URLSearchParams({ page: String(page) });
  if (q.trim()) qs.set("q", q.trim());
  if (subject) qs.set("subject", subject);
  if (licence) qs.set("licence", licence);
  const list = useGet<unknown>(`${F.getPublicDomain}?${qs.toString()}`, [
    q,
    subject,
    licence,
    page,
    n,
  ]);
  const act = useAction(() => setN((x) => x + 1));
  const f = rec(facets.data);
  const subjects = asArr<unknown>(f.subjects).map((s) => str(rec(s).value ?? rec(s).name ?? s));
  const licences = asArr<unknown>(f.licences).map((s) => str(rec(s).value ?? rec(s).name ?? s));
  const rows = rowsOf(list.data, "items", "results");
  const total = num(rec(list.data).total, rows.length);
  return (
    <div className="space-y-4">
      <Banner>
        Books, papers, images and data that you are allowed to reuse. Each entry shows its licence.
        Some licences ask you to credit the creator.
      </Banner>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field
          label="Search"
          value={q}
          onChange={(v) => {
            setQ(v);
            setPage(1);
          }}
        />
        <Select
          label="Subject"
          value={subject}
          onChange={(v) => {
            setSubject(v);
            setPage(1);
          }}
          none="Any"
          options={subjects.map((s) => ({ id: s, label: s }))}
        />
        <Select
          label="Licence"
          value={licence}
          onChange={(v) => {
            setLicence(v);
            setPage(1);
          }}
          none="Any"
          options={(licences.length
            ? licences
            : ["public-domain", "cc0", "cc-by", "cc-by-sa", "cc-by-nc", "open-government"]
          ).map((s) => ({ id: s, label: s }))}
        />
      </div>
      <Loaded q={list}>
        {() =>
          rows.length === 0 ? (
            <Empty>Nothing matches.</Empty>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-ink/60">{total} found</p>
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-medium">{str(r.title)}</p>
                        <p className="text-xs text-ink/60">
                          {str(r.creator)}
                          {r.year ? `, ${num(r.year)}` : ""} · {str(r.subject)} · {str(r.licence)}
                        </p>
                        {bool(r.attribution ?? r.needsAttribution) && (
                          <p className="text-xs text-amber-800">
                            Credit the creator when you reuse it.
                          </p>
                        )}
                      </div>
                      {staff && (
                        <TwoStep
                          label="Remove"
                          sure="Yes, remove"
                          danger
                          onYes={() =>
                            void act.run(
                              F.deletePublicDomain(str(r.id)),
                              "DELETE",
                              undefined,
                              "Removed.",
                            )
                          }
                        />
                      )}
                    </div>
                    <a
                      className="inline-flex min-h-[44px] items-center underline"
                      href={str(r.sourceUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open the source
                    </a>
                  </li>
                ))}
              </ul>
              <div className="flex gap-2">
                <Go quiet disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  Previous
                </Go>
                <Go
                  quiet
                  disabled={rows.length < 20 && page * 20 >= total}
                  onClick={() => setPage(page + 1)}
                >
                  Next
                </Go>
                <span className="self-center text-xs text-ink/60">Page {page}</span>
              </div>
            </div>
          )
        }
      </Loaded>
      {act.err && <State tone="danger">{act.err}</State>}
      {staff && <AddOpenItem onSaved={() => setN((x) => x + 1)} subjects={subjects} />}
    </div>
  );
}

function AddOpenItem({ onSaved, subjects }: { onSaved: () => void; subjects: string[] }) {
  const [title, setTitle] = useState("");
  const [creator, setCreator] = useState("");
  const [licence, setLicence] = useState("cc-by");
  const [url, setUrl] = useState("");
  const [subject, setSubject] = useState("");
  const [year, setYear] = useState("");
  const act = useAction(onSaved);
  const y = year ? whole(year) : null;
  const problem =
    title.trim().length < 3
      ? "Give the title."
      : !creator.trim()
        ? "Who made it?"
        : !/^https:\/\/[^\s]+\.[^\s]+$/.test(url)
          ? "Give the https source address."
          : !subject.trim()
            ? "Add a subject."
            : year && (y === null || y < 1000 || y > new Date().getFullYear())
              ? "The year is four digits."
              : "";
  return (
    <FormCard
      title="Add something to the collection"
      submit="Add it"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={async () => {
        const ok = await act.run(
          F.postPublicDomain,
          "POST",
          {
            title: title.trim(),
            creator: creator.trim(),
            licence,
            sourceUrl: url.trim(),
            subject: subject.trim(),
            ...(y ? { year: y } : {}),
          },
          "Added.",
        );
        if (ok) {
          setTitle("");
          setCreator("");
          setUrl("");
          setYear("");
        }
      }}
    >
      {problem && <p className="text-xs text-ink/60">Adding is off because: {problem}</p>}
      <Field label="Title" value={title} onChange={setTitle} />
      <Field label="Creator" value={creator} onChange={setCreator} />
      <Select
        label="Licence"
        value={licence}
        onChange={setLicence}
        options={["public-domain", "cc0", "cc-by", "cc-by-sa", "cc-by-nc", "open-government"].map(
          (s) => ({ id: s, label: s }),
        )}
      />
      <Field
        label="Where it is published (https)"
        value={url}
        onChange={setUrl}
        placeholder="https://"
      />
      <Field
        label="Subject"
        value={subject}
        onChange={setSubject}
        hint={subjects.length ? `Used so far: ${subjects.slice(0, 6).join(", ")}` : undefined}
      />
      <Field
        label="Year (optional)"
        value={year}
        onChange={(v) => setYear(v.replace(/[^0-9]/g, ""))}
      />
    </FormCard>
  );
}
