// A65 FIL — File management: batches, replacement, retention, access log and course usage. Real routes (under /registry-fil): POST /bulk/check, POST /bulk/finish, POST /bulk/download,
// POST /replace/:id, GET /replacements/:id, POST /retention/apply/:id, GET /usage/course/:id, GET /access-log, GET /search (file finder).
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable, Choose1, FactList, nice, useCourseList } from "../ui61";
import { Section } from "../ui62";
import { PersonPicker, useDirectory } from "../ui58";
import { F5 } from "./filRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const Status = ({ act }: { act: { msg: string; err: string } }) => (
  <>
    {act.msg && (
      <p role="status" className="text-sm text-green-800">
        {act.msg}
      </p>
    )}
    {act.err && (
      <p role="alert" className="text-sm text-red-700">
        {act.err}
      </p>
    )}
  </>
);
const human = (b: number) =>
  b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;

/** Search the file store by name and pick files. */
export function FileFinder({
  picked,
  onChange,
  single = false,
  label = "Find files by name",
}: {
  picked: Rec[];
  onChange: (f: Rec[]) => void;
  single?: boolean;
  label?: string;
}) {
  const [term, setTerm] = useState("");
  const q = useGet<unknown>(
    term.trim().length >= 2 ? `${F5.getSearch}?q=${encodeURIComponent(term.trim())}` : null,
    [term],
  );
  const rows = rowsOf(q.data, "items", "files", "results");
  const has = (r: Rec) => picked.some((p) => str(p.id) === str(r.id));
  const toggle = (r: Rec) =>
    onChange(
      has(r) ? picked.filter((p) => str(p.id) !== str(r.id)) : single ? [r] : [...picked, r],
    );
  return (
    <div className="space-y-2">
      <Field label={label} value={term} onChange={setTerm} hint="Type at least two letters." />
      {term.trim().length >= 2 && (
        <Loaded q={q}>
          {() =>
            rows.length === 0 ? (
              <p className="text-sm text-ink/60">No file matches.</p>
            ) : (
              <ul className="space-y-1">
                {rows.slice(0, 30).map((r) => (
                  <li key={str(r.id)}>
                    <button
                      type="button"
                      aria-pressed={has(r)}
                      className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded border px-3 text-left text-sm ${has(r) ? "border-forest bg-cream" : "border-line bg-white"}`}
                      onClick={() => toggle(r)}
                    >
                      <span>{str(r.originalName ?? r.name)}</span>
                      <span className="text-xs text-ink/60">{human(num(r.sizeBytes))}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      )}
      {picked.length > 0 && (
        <p className="text-xs">
          Chosen: {picked.map((p) => str(p.originalName ?? p.name)).join(", ")}{" "}
          <button type="button" className="min-h-[44px] underline" onClick={() => onChange([])}>
            Clear
          </button>
        </p>
      )}
    </div>
  );
}

export function BatchCheckPanel() {
  const courses = useCourseList();
  const act = useAction();
  const [course, setCourse] = useState("");
  const [items, setItems] = useState<{ name: string; mimeType: string; sizeBytes: number }[]>([]);
  const [res, setRes] = useState<unknown>(null);
  const out = rec(res);
  const results = rowsOf(out.items ?? out.results ?? out.files);
  return (
    <div className="space-y-4">
      <Banner>
        Check a set of files before you upload them. Nothing is uploaded here: the system only looks
        at the names, types and sizes and tells you which would be refused.
      </Banner>
      <Status act={act} />
      <Choose1
        label="For which course (optional)"
        value={course}
        onChange={setCourse}
        options={courses.options}
        none="Not for one course"
        wide
      />
      <div>
        <label htmlFor="fil-pick" className="block text-sm font-medium">
          Choose the files on your computer
        </label>
        <input
          id="fil-pick"
          type="file"
          multiple
          className="mt-1 block w-full text-sm"
          onChange={(e) => {
            setItems(
              Array.from(e.target.files ?? [])
                .slice(0, 200)
                .map((f) => ({
                  name: f.name,
                  mimeType: f.type || "application/octet-stream",
                  sizeBytes: f.size,
                })),
            );
            setRes(null);
          }}
        />
      </div>
      {items.length > 0 && (
        <p className="text-xs text-ink/70">
          {items.length} file{items.length === 1 ? "" : "s"},{" "}
          {human(items.reduce((s, i) => s + i.sizeBytes, 0))} in total.
        </p>
      )}
      {items.length === 0 && (
        <p className="text-xs text-ink/60">Checking is off until you choose at least one file.</p>
      )}
      <Go
        busy={act.busy}
        disabled={items.length === 0}
        onClick={async () => {
          const r = await act.run(
            F5.postBulkCheck,
            "POST",
            { courseId: course || null, items },
            "Check finished.",
          );
          if (r) setRes(r);
        }}
      >
        Check these files
      </Go>
      {res != null &&
        (results.length > 0 ? (
          <AutoTable rows={results} caption="What would happen to each file" />
        ) : (
          <FactList data={res} title="Result of the check" />
        ))}
    </div>
  );
}

export function BulkFilingPanel() {
  const folders = useGet<unknown>("/registry-fil/folders");
  const cats = useGet<unknown>("/registry-fil/categories");
  const act = useAction();
  const [files, setFiles] = useState<Rec[]>([]);
  const [folder, setFolder] = useState("");
  const [cat, setCat] = useState("");
  const [tags, setTags] = useState("");
  const [dl, setDl] = useState<Rec | null>(null);
  const tagList = tags
    .split(/[,;\n]/)
    .map((t) => t.trim())
    .filter(Boolean);
  const problem =
    files.length === 0
      ? "Choose at least one file."
      : files.length > 50
        ? "File at most 50 at a time."
        : !folder && !cat && tagList.length === 0
          ? "Choose a folder, a category or tags to apply."
          : "";
  const links = rowsOf(dl?.files),
    refused = rowsOf(dl?.refused);
  return (
    <div className="space-y-4">
      <Status act={act} />
      <FileFinder
        picked={files}
        onChange={(f) => {
          setFiles(f);
          setDl(null);
        }}
      />
      <FormCard
        title="File the chosen files together"
        submit="Apply to all"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          await act.run(
            F5.postBulkFinish,
            "POST",
            {
              assetIds: files.map((f) => str(f.id)),
              folderId: folder || undefined,
              category: cat || undefined,
              tags: tagList.length ? tagList : undefined,
            },
            "Files organised.",
          );
        }}
      >
        {problem && <p className="text-xs text-ink/60">Applying is off because: {problem}</p>}
        <Loaded q={folders}>
          {() => (
            <Choose1
              label="Move to folder"
              value={folder}
              onChange={setFolder}
              options={rowsOf(folders.data, "items", "folders").map((f) => ({
                id: str(f.id),
                label: str(f.name),
              }))}
              none="Leave in place"
              wide
            />
          )}
        </Loaded>
        <Loaded q={cats}>
          {() => (
            <Select
              label="Category"
              value={cat}
              onChange={setCat}
              options={(Array.isArray(cats.data)
                ? (cats.data as unknown[])
                : asArr<unknown>(rec(cats.data).categories)
              ).map((c) =>
                typeof c === "string"
                  ? { id: c, label: nice(c) }
                  : { id: str(rec(c).key ?? rec(c).id), label: str(rec(c).label ?? rec(c).key) },
              )}
              none="Leave as is"
            />
          )}
        </Loaded>
        <Field label="Tags (separate with commas)" value={tags} onChange={setTags} />
      </FormCard>
      <Section title="Download the chosen files">
        <Go
          busy={act.busy}
          disabled={files.length === 0}
          onClick={async () => {
            const r = await act.run(
              F5.postBulkDownload,
              "POST",
              { ids: files.map((f) => str(f.id)) },
              "Links are ready.",
            );
            if (r && typeof r === "object") setDl(r as unknown as Rec);
          }}
        >
          Get download links
        </Go>
        {dl && (
          <div className="space-y-2">
            <Tally
              items={[
                { k: "Ready", v: links.length },
                { k: "Refused", v: refused.length, tone: refused.length ? "warn" : "ok" },
                { k: "Total", v: str(dl.totalHuman) },
              ]}
            />
            <ul className="space-y-1 text-sm">
              {links.map((l) => (
                <li key={str(l.id)}>
                  <a className="text-brand underline" href={str(l.url)} download={str(l.entry)}>
                    {str(l.entry)}
                  </a>{" "}
                  <span className="text-xs text-ink/60">{human(num(l.sizeBytes))}</span>
                </li>
              ))}
            </ul>
            {refused.length > 0 && (
              <ul className="list-disc pl-5 text-xs text-red-700">
                {refused.map((r) => (
                  <li key={str(r.id)}>{str(r.reason)}</li>
                ))}
              </ul>
            )}
            <p className="text-xs text-ink/60">
              Links work for {str(dl.linksValidFor) || "a short time"}.
            </p>
          </div>
        )}
      </Section>
    </div>
  );
}

export function ReplaceRetainPanel() {
  const [old, setOld] = useState<Rec[]>([]);
  const [neu, setNeu] = useState<Rec[]>([]);
  const [why, setWhy] = useState("");
  const [n, setN] = useState(0);
  const act = useAction(() => setN((x) => x + 1));
  const oid = str(old[0]?.id);
  const hist = useGet<unknown>(oid ? F5.getReplacements(oid) : null, [oid, n]);
  const rows = rowsOf(hist.data, "items", "history", "replacements");
  const problem = !oid
    ? "Choose the file to be replaced."
    : !neu[0]
      ? "Choose the file that replaces it."
      : str(neu[0].id) === oid
        ? "A file cannot replace itself."
        : why.trim().length < 3
          ? "Give a reason (3+ letters)."
          : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Banner>
        Replacing points everything that used the old file to the new one. The old file is kept in
        the history.
      </Banner>
      <FileFinder picked={old} onChange={setOld} single label="The file to replace" />
      <FileFinder picked={neu} onChange={setNeu} single label="The file that takes its place" />
      <Field label="Reason" value={why} onChange={setWhy} max={300} />
      {problem && <p className="text-xs text-ink/60">Replacing is off because: {problem}</p>}
      <TwoStep
        label="Replace the file"
        sure="Yes, replace it everywhere"
        disabled={!!problem}
        onYes={async () => {
          if (
            await act.run(
              F5.postReplace(oid),
              "POST",
              { withAssetId: str(neu[0].id), reason: why.trim() },
              "File replaced.",
            )
          ) {
            setWhy("");
            setNeu([]);
          }
        }}
      />
      {oid && (
        <Section title="History of this file">
          <Loaded q={hist}>
            {() =>
              rows.length === 0 ? (
                <Empty>This file has never been replaced.</Empty>
              ) : (
                <AutoTable rows={rows} caption="Replacements" skip={["id"]} />
              )
            }
          </Loaded>
        </Section>
      )}
      <Section title="Apply the retention policy to a file">
        <p className="text-xs text-ink/70">
          Checks the category of the old file against the active retention rules and acts on it now,
          instead of waiting for the nightly run.
        </p>
        <TwoStep
          label="Apply retention now"
          sure="Yes, apply the policy to this file"
          disabled={!oid}
          onYes={() => void act.run(F5.postRetentionApply(oid), "POST", {}, "Retention checked.")}
        />
        {!oid && <p className="text-xs text-ink/60">Off until you choose a file above.</p>}
      </Section>
    </div>
  );
}

const ACTIONS = [
  { id: "", label: "Any action" },
  { id: "view", label: "Viewed" },
  { id: "download", label: "Downloaded" },
  { id: "upload", label: "Uploaded" },
  { id: "delete", label: "Deleted" },
  { id: "share", label: "Shared" },
];
export function AccessLogPanel() {
  const dir = useDirectory();
  const [user, setUser] = useState("");
  const [action, setAction] = useState("");
  const [allowed, setAllowed] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const bad = from && to && to < from ? "The end date is before the start date." : "";
  const qs = [
    user && `userId=${user}`,
    action && `action=${action}`,
    allowed && `allowed=${allowed}`,
    from && `from=${from}`,
    to && `to=${to}`,
  ]
    .filter(Boolean)
    .join("&");
  const q = useGet<unknown>(bad ? null : `${F5.getAccessLog}${qs ? `?${qs}` : ""}`, [qs, bad]);
  const rows = rowsOf(q.data, "items", "entries", "log");
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <PersonPicker
          labelText="Person (optional)"
          value={user}
          onChange={setUser}
          people={dir.people}
          ok={dir.ok}
        />
        <Select
          label="What they did"
          value={action}
          onChange={setAction}
          options={ACTIONS.slice(1)}
          none="Any action"
        />
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <Select
          label="Outcome"
          value={allowed}
          onChange={setAllowed}
          options={[
            { id: "true", label: "Allowed" },
            { id: "false", label: "Refused" },
          ]}
          none="Any"
        />
        <Field label="From" type="date" value={from} onChange={setFrom} />
        <Field label="To" type="date" value={to} onChange={setTo} />
      </div>
      {bad && (
        <p role="alert" className="text-xs text-red-700">
          {bad}
        </p>
      )}
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No access matches.</Empty>
          ) : (
            <ul className="space-y-1 text-sm">
              {rows.slice(0, 200).map((r, i) => (
                <li
                  key={str(r.id, String(i))}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2"
                >
                  <span>
                    {stamp(str(r.createdAt))} · {str(r.userName ?? r.userEmail ?? r.userId)} ·{" "}
                    {nice(str(r.action))} · {str(r.fileName ?? r.assetName ?? r.assetId)}
                  </span>
                  <StatusPill status={bool(r.allowed) ? "Allowed" : "Refused"} />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

export function CourseUsagePanel() {
  const courses = useCourseList();
  const [c, setC] = useState("");
  const q = useGet<unknown>(c ? F5.getUsageCourse(c) : null, [c]);
  const d = rec(q.data);
  const tbl = rowsOf(d.byCategory ?? d.byType ?? d.largest ?? d.files);
  return (
    <div className="space-y-3">
      <Choose1
        label="Course"
        value={c}
        onChange={setC}
        options={courses.options}
        none="Choose a course…"
        wide
      />
      {c && (
        <Loaded q={q}>
          {() => (
            <div className="space-y-3">
              <FactList data={q.data} title="Space used by this course" />
              {tbl.length > 0 && <AutoTable rows={tbl} caption="Biggest users of space" />}
            </div>
          )}
        </Loaded>
      )}
    </div>
  );
}
