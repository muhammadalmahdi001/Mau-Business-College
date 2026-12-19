// A63 SRCH — finding things: a search that forgives typing mistakes, narrows by kind of thing, and searches courses, work, discussions and the glossary on their own.
// Real routes (under /registry-srch41): GET /filters, GET /facets, GET /sort-options, GET /sorted, GET /typo/correct, GET /typo/search, GET /synonyms/expand,
// GET /courses, GET /assignments, GET /discussions, GET /glossary, POST /glossary.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field } from "../ui56";
import { Banner, Segmented, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go } from "../ui59";
import { FormCard, LineList, Select } from "../ui60";
import { Choose1, useCourseList } from "../ui61";
import { Section, useResult } from "../ui62";
import { Q } from "./srchRoutes";

const href = (r: Rec) => {
  const u = str(r.url ?? r.href ?? r.path);
  return u.startsWith("/") ? u : "";
};

export function Hit({ r }: { r: Rec }) {
  const link = href(r);
  const title = str(r.title ?? r.name ?? r.term) || "Untitled";
  return (
    <li className="border border-line bg-white p-3 text-sm">
      <p className="text-xs uppercase tracking-wide text-ink/55">
        {words(str(r.kind ?? r.type))}
        {r.courseTitle ? ` · ${str(r.courseTitle)}` : ""}
      </p>
      {link ? (
        <a href={link} className="block min-h-[44px] py-2 font-medium underline">
          {title}
        </a>
      ) : (
        <p className="font-medium">{title}</p>
      )}
      {str(r.snippet ?? r.excerpt ?? r.definition ?? r.summary) && (
        <p className="text-ink/75">{str(r.snippet ?? r.excerpt ?? r.definition ?? r.summary)}</p>
      )}
      {!!(r.dueAt || r.createdAt || r.updatedAt) && (
        <p className="text-xs text-ink/60">{when(str(r.dueAt ?? r.updatedAt ?? r.createdAt))}</p>
      )}
    </li>
  );
}

const resultsOf = (d: unknown): Rec[] => {
  const o = rec(d);
  return asArr<Rec>(
    o.results ??
      o.hits ??
      o.items ??
      o.rows ??
      o.courses ??
      o.assignments ??
      o.discussions ??
      o.entries ??
      d,
  );
};

/* ---------- search that forgives ---------- */

export function ForgivingSearch() {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("relevance");
  const sorts = useGet<unknown>(Q.sortOptions);
  const found = useResult<unknown>();
  const fix = useResult<unknown>();
  const expand = useResult<unknown>();
  const [mode, setMode] = useState("sorted");
  const options = asArr<unknown>(rec(sorts.data).options ?? sorts.data).map((o) => ({
    id: typeof o === "string" ? o : str(rec(o).id),
    label: typeof o === "string" ? words(o) : str(rec(o).label) || words(str(rec(o).id)),
  }));
  const rows = resultsOf(found.data);
  const sugg = str(rec(fix.data).suggestion ?? rec(fix.data).corrected ?? rec(fix.data).correction);
  const terms = asArr<string>(rec(expand.data).terms ?? rec(expand.data).expanded ?? expand.data);
  const go = async () => {
    const t = q.trim();
    if (!t) return;
    void fix.run(`${Q.typoCorrect}?q=${encodeURIComponent(t)}`);
    void expand.run(`${Q.expand}?q=${encodeURIComponent(t)}`);
    await found.run(
      mode === "typo"
        ? `${Q.typoSearch}?q=${encodeURIComponent(t)}`
        : `${Q.sorted}?q=${encodeURIComponent(t)}&sort=${sort}&page=1`,
    );
  };
  return (
    <div className="space-y-4">
      <Section title="Search">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[14rem] flex-1">
            <Field
              label="What are you looking for?"
              value={q}
              onChange={setQ}
              max={200}
              placeholder="photosynthesis, fee structure, exam timetable…"
            />
          </div>
          <Go busy={found.busy} disabled={!q.trim()} onClick={() => void go()}>
            Search
          </Go>
        </div>
        {!q.trim() && <p className="text-xs text-ink/60">Type something to search for.</p>}
        <Segmented
          name="How to search"
          value={mode}
          onChange={setMode}
          options={[
            { id: "sorted", label: "Sorted" },
            { id: "typo", label: "Forgive my spelling" },
          ]}
        />
        {mode === "sorted" && options.length > 0 && (
          <Select label="Order by" value={sort} onChange={setSort} options={options} />
        )}
        {sugg && sugg.toLowerCase() !== q.trim().toLowerCase() && (
          <p className="text-sm">
            Did you mean{" "}
            <button
              type="button"
              className="min-h-[44px] underline"
              onClick={() => {
                setQ(sugg);
                void found.run(`${Q.typoSearch}?q=${encodeURIComponent(sugg)}`);
              }}
            >
              {sugg}
            </button>
            ?
          </p>
        )}
        {terms.length > 1 && (
          <p className="text-xs text-ink/60">
            Also searched for:{" "}
            {terms.filter((t) => t.toLowerCase() !== q.trim().toLowerCase()).join(", ")}
          </p>
        )}
        {found.err && (
          <p role="alert" className="text-sm text-red-700">
            {found.err}
          </p>
        )}
        {found.data !== null &&
          (rows.length ? (
            <ul className="space-y-2">
              {rows.map((r, i) => (
                <Hit key={str(r.id) || i} r={r} />
              ))}
            </ul>
          ) : (
            <Banner>Nothing found. Try fewer or different words.</Banner>
          ))}
      </Section>
    </div>
  );
}

/* ---------- narrowing down ---------- */

export function FilterSearch() {
  const filters = useGet<unknown>(Q.filters);
  const courses = useCourseList();
  const [q, setQ] = useState("");
  const [kinds, setKinds] = useState<string[]>([]);
  const [courseId, setCourseId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const r = useResult<unknown>();
  const kindOptions = asArr<unknown>(rec(filters.data).kinds ?? rec(filters.data).types).map((k) =>
    typeof k === "string" ? k : str(rec(k).id),
  );
  const params = () => {
    const p = [`q=${encodeURIComponent(q.trim())}`];
    if (kinds.length) p.push(`kinds=${kinds.join(",")}`);
    if (courseId) p.push(`courseId=${courseId}`);
    if (from) p.push(`from=${from}`);
    if (to) p.push(`to=${to}`);
    return p.join("&");
  };
  const f = useResult<unknown>();
  const facets = asArr<Rec>(rec(f.data).facets ?? rec(f.data).kinds ?? f.data);
  const bad = from && to && from > to ? "The start date must be before the end date." : "";
  const toggle = (k: string) =>
    setKinds((a) => (a.includes(k) ? a.filter((x) => x !== k) : [...a, k]));
  return (
    <Section
      title="Narrow it down"
      note="Choose what kind of thing to look for, in which course and in which dates, and see how many of each there are."
    >
      <Field label="Words" value={q} onChange={setQ} max={200} />
      <Loaded q={filters}>
        {() => (
          <fieldset className="space-y-1">
            <legend className="text-sm font-medium">Kinds of thing</legend>
            <div className="flex flex-wrap gap-3">
              {kindOptions.map((k) => (
                <Check
                  key={k}
                  label={words(k)}
                  checked={kinds.includes(k)}
                  onChange={() => toggle(k)}
                />
              ))}
            </div>
          </fieldset>
        )}
      </Loaded>
      <Choose1
        label="Course"
        value={courseId}
        onChange={setCourseId}
        options={courses.options}
        none="Any course"
      />
      <div className="flex flex-wrap gap-3">
        <label className="block text-sm font-medium">
          From
          <input
            type="date"
            className="input mt-1 block"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label className="block text-sm font-medium">
          To
          <input
            type="date"
            className="input mt-1 block"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
      </div>
      {bad && <p className="text-xs text-ink/60">The buttons are off because: {bad}</p>}
      <div className="flex flex-wrap gap-2">
        <Go
          busy={f.busy}
          disabled={!q.trim() || !!bad}
          onClick={() => void f.run(`${Q.facets}?${params()}`)}
        >
          How many of each?
        </Go>
        <Go
          quiet
          busy={r.busy}
          disabled={!q.trim() || !!bad}
          onClick={() =>
            void r.run(`${Q.sorted}?q=${encodeURIComponent(q.trim())}&sort=relevance&page=1`)
          }
        >
          Show results
        </Go>
      </div>
      {f.err && (
        <p role="alert" className="text-sm text-red-700">
          {f.err}
        </p>
      )}
      {facets.length > 0 && (
        <ul className="grid gap-1 text-sm sm:grid-cols-2">
          {facets.map((x, i) => (
            <li
              key={str(x.kind ?? x.id) || i}
              className="flex justify-between border border-line bg-white px-2 py-1"
            >
              <span>{words(str(x.kind ?? x.id ?? x.name))}</span>
              <span className="tabular-nums">{num(x.count)}</span>
            </li>
          ))}
        </ul>
      )}
      {r.data !== null && (
        <ul className="space-y-2">
          {resultsOf(r.data).map((x, i) => (
            <Hit key={str(x.id) || i} r={x} />
          ))}
        </ul>
      )}
    </Section>
  );
}

/* ---------- one kind at a time ---------- */

export function KindSearch() {
  const courses = useCourseList();
  const [kind, setKind] = useState("courses");
  const [q, setQ] = useState("");
  const [courseId, setCourseId] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [replies, setReplies] = useState(false);
  const r = useResult<unknown>();
  const run = () => {
    const t = encodeURIComponent(q.trim());
    if (kind === "courses") return r.run(`${Q.courses}?q=${t}`);
    if (kind === "assignments")
      return r.run(
        `${Q.assignments}?q=${t}${courseId ? `&courseId=${courseId}` : ""}${submitted ? `&submitted=${submitted}` : ""}`,
      );
    if (kind === "discussions")
      return r.run(
        `${Q.discussions}?q=${t}${courseId ? `&courseId=${courseId}` : ""}${replies ? "&repliesOnly=true" : ""}`,
      );
    return r.run(`${Q.glossary}?q=${t}${courseId ? `&courseId=${courseId}` : ""}`);
  };
  return (
    <Section
      title="Look in one place"
      note="Search only courses, only your assignments, only discussions or only the glossary."
    >
      <Segmented
        name="Where"
        value={kind}
        onChange={(v) => {
          setKind(v);
        }}
        options={[
          { id: "courses", label: "Courses" },
          { id: "assignments", label: "Assignments" },
          { id: "discussions", label: "Discussions" },
          { id: "glossary", label: "Glossary" },
        ]}
      />
      <Field label="Words" value={q} onChange={setQ} max={200} />
      {kind !== "courses" && (
        <Choose1
          label="Course"
          value={courseId}
          onChange={setCourseId}
          options={courses.options}
          none="Any course"
        />
      )}
      {kind === "assignments" && (
        <Select
          label="Handed in?"
          value={submitted}
          onChange={setSubmitted}
          none="Either"
          options={[
            { id: "true", label: "Handed in" },
            { id: "false", label: "Not yet" },
          ]}
        />
      )}
      {kind === "discussions" && (
        <Check label="Only posts that have replies" checked={replies} onChange={setReplies} />
      )}
      <Go busy={r.busy} onClick={() => void run()}>
        Search
      </Go>
      {r.err && (
        <p role="alert" className="text-sm text-red-700">
          {r.err}
        </p>
      )}
      {r.data !== null && (
        <ul className="space-y-2">
          {resultsOf(r.data).length === 0 && (
            <li className="text-sm text-ink/60">Nothing found.</li>
          )}
          {resultsOf(r.data).map((x, i) => (
            <Hit key={str(x.id) || i} r={x} />
          ))}
        </ul>
      )}
    </Section>
  );
}

/* ---------- adding to the glossary ---------- */

export function GlossaryForm() {
  const courses = useCourseList();
  const [courseId, setCourseId] = useState("");
  const [term, setTerm] = useState("");
  const [def, setDef] = useState("");
  const [aliases, setAliases] = useState<string[]>([]);
  const act = useAction();
  const problem =
    term.trim().length < 2
      ? "Write the term."
      : def.trim().length < 10
        ? "Write the meaning in at least 10 letters."
        : "";
  return (
    <FormCard
      title="Add a word to the glossary"
      note="Words added here are found in search and explained wherever they appear."
      submit="Add the word"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={async () => {
        if (
          await act.run(
            Q.addGlossary,
            "POST",
            {
              courseId: courseId || null,
              term: term.trim(),
              definition: def.trim(),
              aliases: aliases.map((a) => a.trim()).filter(Boolean),
            },
            "Added.",
          )
        ) {
          setTerm("");
          setDef("");
          setAliases([]);
        }
      }}
    >
      {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
      <Choose1
        label="For which course"
        value={courseId}
        onChange={setCourseId}
        options={courses.options}
        none="All courses"
      />
      <Field label="Word or phrase" value={term} onChange={setTerm} max={100} required />
      <Field
        label="What it means"
        value={def}
        onChange={setDef}
        area
        rows={4}
        max={1500}
        required
      />
      <LineList
        label="Other ways of saying it"
        items={aliases}
        onChange={setAliases}
        max={10}
        placeholder="Short form, plural, other name"
        addLabel="Add another name"
      />
    </FormCard>
  );
}
