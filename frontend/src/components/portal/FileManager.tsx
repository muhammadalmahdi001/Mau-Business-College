// A58 FIL — "my files": find a file, see what is in each folder, open one file to describe it, see its older versions, archive it or ask for it to be deleted, bring back deleted files,
// check how much space I use against my limit, and see who has opened my files. One component for the student, trainer and admin portals.
// Real routes (under /registry-fil): GET /search, GET /categories, GET /tags, GET|POST /folders, PUT /folders/:id, DELETE /folders/:id, GET /folders/:id/contents, POST /file/:id/folder,
// GET|PUT /meta/:id, POST /category/:id, POST /category-bulk, GET /versions/:id, POST /versions/:id/restore, POST /archive/:id|/unarchive/:id, GET /archived,
// POST /deletion/request/:id, GET /deletion/mine, POST /deletion/:id/cancel, GET /bin, POST /recover/:id, GET /usage/mine, GET /quota/user/status, GET /access-log/mine, GET /access-log/file/:id,
// GET /scan/:id/history, GET /duplicates/:id.
// Replaces generated forms for FIL004–FIL040 (the personal side).
import { useState } from "react";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet, when } from "./ui51";
import {
  BarList,
  Card,
  Field,
  Figure,
  FigureRow,
  Meter,
  SearchBox,
  SubHead,
  TwoStep,
  plural,
} from "./ui56";
import {
  Banner,
  Cols,
  DataTable,
  Empty,
  Fold,
  Hint,
  KeyValue,
  TagInput,
  ToneBadge,
  asArr,
  first,
  label,
  num,
  rec,
  str,
  usePersisted,
  useDebounced,
  type Rec,
} from "./ui57";
import { ChipGroup, Choose, Dot, Explain, Timeline } from "./ui58";

const B = "/registry-fil";
const TABS = [
  { id: "find", label: "Find files" },
  { id: "folders", label: "Folders" },
  { id: "space", label: "My space" },
  { id: "bin", label: "Deleted and archived" },
  { id: "activity", label: "Who opened my files" },
];
const SENSITIVITY = [
  { id: "normal", label: "Normal" },
  { id: "internal", label: "College only" },
  { id: "confidential", label: "Confidential" },
];
const CATEGORIES = [
  "lecture",
  "assignment",
  "reading",
  "media",
  "assessment",
  "admin",
  "other",
].map((c) => ({ id: c, label: label(c) }));

export const bytes = (n: number) =>
  n >= 1073741824
    ? `${(n / 1073741824).toFixed(1)} GB`
    : n >= 1048576
      ? `${(n / 1048576).toFixed(1)} MB`
      : n >= 1024
        ? `${Math.round(n / 1024)} KB`
        : `${n} B`;
const fileName = (r: Rec) => str(first(r.originalName, r.name, r.title, "Untitled file"));
const fileId = (r: Rec) => str(first(r.id, r.assetId));

/* ---------- one file ---------- */
function FileDetail({ id, onChange }: { id: string; onChange: () => void }) {
  const meta = useGet<Rec>(`${B}/meta/${encodeURIComponent(id)}`, [id]);
  const ver = useGet<Rec>(`${B}/versions/${encodeURIComponent(id)}`, [id]);
  const scan = useGet<unknown>(`${B}/scan/${encodeURIComponent(id)}/history`, [id]);
  const dup = useGet<unknown>(`${B}/duplicates/${encodeURIComponent(id)}`, [id]);
  const trail = useGet<unknown>(`${B}/access-log/file/${encodeURIComponent(id)}`, [id]);
  const act = useAction(() => {
    meta.reload();
    ver.reload();
    onChange();
  });
  const [title, setTitle] = useState<string | null>(null);
  const [desc, setDesc] = useState<string | null>(null);
  const [tags, setTags] = useState<string[] | null>(null);
  const [sens, setSens] = useState<string | null>(null);
  const [cat, setCat] = useState("");
  const [why, setWhy] = useState("");
  const m = rec(meta.data);
  const v = rec(ver.data);
  const live = rec(v.live);
  const versions = asArr<Rec>(v, "versions");
  const scans = asArr<Rec>(scan.data);
  const dups = asArr<Rec>(dup.data, "duplicates", "items");
  const events = asArr<Rec>(trail.data);
  const dirty = title !== null || desc !== null || tags !== null || sens !== null;
  const scanStatus = str(first(m.scanStatus, rec(m.meta).scanStatus, "unknown"));
  return (
    <div className="space-y-4 border-t border-line pt-4">
      <Loaded q={meta}>
        {() => (
          <>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <Dot
                tone={
                  scanStatus === "clean"
                    ? "ok"
                    : scanStatus === "infected" || scanStatus === "suspicious"
                      ? "danger"
                      : "warn"
                }
                text={
                  scanStatus === "clean"
                    ? "Scanned: clean"
                    : scanStatus === "infected"
                      ? "Scan found a virus"
                      : scanStatus === "suspicious"
                        ? "Scan found something suspicious"
                        : "Not scanned yet"
                }
              />
              {m.archivedAt ? <ToneBadge text="archived" /> : null}
              {m.examRestricted ? <ToneBadge text="exam file" /> : null}
            </div>
            <form
              className="space-y-3"
              onSubmit={async (ev) => {
                ev.preventDefault();
                if (
                  await act.run(
                    `${B}/meta/${encodeURIComponent(id)}`,
                    "PUT",
                    {
                      title: title ?? undefined,
                      description: desc ?? undefined,
                      tags: tags ?? undefined,
                      sensitivity: sens ?? undefined,
                    },
                    "Saved.",
                  )
                ) {
                  setTitle(null);
                  setDesc(null);
                  setTags(null);
                  setSens(null);
                }
              }}
            >
              <Field label="Title" value={title ?? str(m.title)} onChange={setTitle} max={150} />
              <Field
                label="Description"
                area
                rows={2}
                value={desc ?? str(m.description)}
                onChange={setDesc}
                max={500}
              />
              <TagInput
                label="Tags"
                tags={tags ?? asArr<string>(m.tags)}
                onChange={setTags}
                hint="Short words that help you find it later."
              />
              <Choose
                labelText="Who may see it"
                value={sens ?? str(m.sensitivity, "normal")}
                onChange={setSens}
                options={SENSITIVITY}
              />
              <button className="btn-primary disabled:opacity-50" disabled={act.busy || !dirty}>
                Save details
              </button>
            </form>
            <div className="flex flex-wrap items-end gap-3">
              <Choose
                labelText="Category"
                value={cat || str(m.category)}
                onChange={setCat}
                options={CATEGORIES}
                none="None"
              />
              <button
                className="btn-secondary disabled:opacity-50"
                disabled={act.busy || !cat}
                onClick={() =>
                  act.run(
                    `${B}/category/${encodeURIComponent(id)}`,
                    "POST",
                    { category: cat },
                    "Category set.",
                  )
                }
              >
                Set category
              </button>
            </div>
          </>
        )}
      </Loaded>
      <Notice msg={act.msg} err={act.err} />
      <Fold title={`Versions (${versions.length + 1})`}>
        <Loaded q={ver}>
          {() => (
            <ul className="divide-y divide-line text-sm">
              <li className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  Version {num(live.versionNo)}: {str(live.name)} ({bytes(num(live.sizeBytes))})
                </span>
                <Dot tone="ok" text="In use" />
              </li>
              {versions.map((r) => (
                <li
                  key={num(r.versionNo)}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <span>
                    Version {num(r.versionNo)}: {str(r.name)} ({bytes(num(r.sizeBytes))}) ·{" "}
                    {when(str(r.createdAt))}
                  </span>
                  <TwoStep
                    label="Go back to this version"
                    sure="Yes, restore"
                    disabled={act.busy}
                    onYes={() =>
                      act.run(
                        `${B}/versions/${encodeURIComponent(id)}/restore`,
                        "POST",
                        { versionNo: num(r.versionNo) },
                        "Restored. The newer version is kept in the history.",
                      )
                    }
                  />
                </li>
              ))}
            </ul>
          )}
        </Loaded>
      </Fold>
      <Fold title="Virus scans">
        <Loaded q={scan}>
          {() =>
            scans.length === 0 ? (
              <Empty>No scans recorded.</Empty>
            ) : (
              <Timeline
                items={scans
                  .slice(0, 8)
                  .map((s, i) => ({
                    id: str(s.id, String(i)),
                    at: str(first(s.scannedAt, s.createdAt)),
                    title: label(str(first(s.status, s.result))),
                    tone:
                      str(first(s.status, s.result)) === "clean"
                        ? ("ok" as const)
                        : ("danger" as const),
                    note: str(first(s.engine, s.detail)),
                  }))}
              />
            )
          }
        </Loaded>
      </Fold>
      <Fold title={`Copies of this file (${dups.length})`}>
        <Loaded q={dup}>
          {() =>
            dups.length === 0 ? (
              <Empty>No identical copies found.</Empty>
            ) : (
              <ul className="list-disc pl-5 text-sm">
                {dups.map((d, i) => (
                  <li key={i}>
                    {fileName(d)} · {bytes(num(d.sizeBytes))}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Fold>
      <Fold title="Who opened it">
        <Loaded q={trail}>
          {() =>
            events.length === 0 ? (
              <Empty>No one has opened it.</Empty>
            ) : (
              <Timeline
                items={events
                  .slice(0, 12)
                  .map((e, i) => ({
                    id: str(e.id, String(i)),
                    at: str(first(e.createdAt, e.at)),
                    title: label(str(e.action)),
                    tone: e.allowed === false ? ("danger" as const) : ("neutral" as const),
                    note: e.allowed === false ? "Blocked" : str(first(e.email, e.userId)),
                  }))}
              />
            )
          }
        </Loaded>
      </Fold>
      <Card title="Archive or delete">
        <div className="space-y-3">
          <div className="flex flex-wrap gap-4">
            {m.archivedAt ? (
              <TwoStep
                label="Bring it back from the archive"
                sure="Yes, unarchive"
                disabled={act.busy}
                onYes={() =>
                  act.run(
                    `${B}/unarchive/${encodeURIComponent(id)}`,
                    "POST",
                    undefined,
                    "It is back.",
                  )
                }
              />
            ) : (
              <TwoStep
                label="Archive it"
                sure="Yes, archive"
                disabled={act.busy}
                onYes={() =>
                  act.run(
                    `${B}/archive/${encodeURIComponent(id)}`,
                    "POST",
                    { reason: why || undefined },
                    "Archived. It no longer shows in lists.",
                  )
                }
              />
            )}
          </div>
          <Field
            label="Why delete it?"
            value={why}
            onChange={setWhy}
            max={200}
            hint="Deleting needs someone's approval when the file is used in a course."
          />
          <TwoStep
            danger
            label="Ask for it to be deleted"
            sure="Yes, ask"
            disabled={act.busy || why.trim().length < 3}
            onYes={() =>
              act.run(
                `${B}/deletion/request/${encodeURIComponent(id)}`,
                "POST",
                { reason: why },
                "Request sent. You will be told the outcome.",
              )
            }
          />
        </div>
      </Card>
    </div>
  );
}

/* ---------- find ---------- */
function FindTab() {
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 400);
  const [cat, setCat] = useState("");
  const [archived, setArchived] = useState(false);
  const [page, setPage] = useState(1);
  const search = useGet<unknown>(
    `${B}/search?q=${encodeURIComponent(`${dq}${cat ? ` category:${cat}` : ""}`.trim())}&includeArchived=${archived}&page=${page}`,
    [dq, cat, archived, page],
  );
  const cats = useGet<unknown>(`${B}/categories`);
  const tags = useGet<unknown>(`${B}/tags`);
  const [open, setOpen] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const bulk = useAction(() => {
    search.reload();
    cats.reload();
    setPicked([]);
  });
  const [bulkCat, setBulkCat] = useState("");
  const rows = asArr<Rec>(search.data, "items", "files", "results");
  const total = num(first(rec(search.data).total, rows.length));
  const cc = asArr<Rec>(cats.data);
  const tc = asArr<Rec>(tags.data);
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <SearchBox
          label="Search by name, tag or words in the description"
          value={q}
          onChange={(v) => {
            setQ(v);
            setPage(1);
          }}
        />
        <Choose
          labelText="Category"
          value={cat}
          onChange={(v) => {
            setCat(v);
            setPage(1);
          }}
          options={CATEGORIES}
          none="Any"
        />
      </div>
      <label className="flex min-h-[40px] items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={archived}
          onChange={(e) => {
            setArchived(e.target.checked);
            setPage(1);
          }}
        />{" "}
        Include archived files
      </label>
      {cc.length > 0 && (
        <BarList items={cc.map((c) => ({ label: label(str(c.category)), value: num(c.files) }))} />
      )}
      {tc.length > 0 && (
        <div>
          <p className="text-sm font-medium">Popular tags</p>
          <div className="mt-1 flex flex-wrap gap-2">
            {tc.slice(0, 15).map((t) => (
              <button
                key={str(t.tag)}
                type="button"
                className="border border-line bg-white px-2 py-1 text-xs hover:bg-cream"
                onClick={() => {
                  setQ(str(t.tag));
                  setPage(1);
                }}
              >
                {str(t.tag)} <span className="text-ink/50">{num(t.count)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <Notice msg={bulk.msg} err={bulk.err} />
      {picked.length > 0 && (
        <div className="flex flex-wrap items-end gap-3 border border-line bg-cream/60 p-3">
          <p className="text-sm">{plural(picked.length, "file")} chosen.</p>
          <Choose
            labelText="Set category"
            value={bulkCat}
            onChange={setBulkCat}
            options={CATEGORIES}
            none="Choose…"
          />
          <button
            className="btn-primary disabled:opacity-50"
            disabled={bulk.busy || !bulkCat}
            onClick={() =>
              bulk.run(
                `${B}/category-bulk`,
                "POST",
                { assetIds: picked.slice(0, 100), category: bulkCat },
                "Categories set.",
              )
            }
          >
            Apply
          </button>
          <button type="button" className="text-sm underline" onClick={() => setPicked([])}>
            Clear
          </button>
        </div>
      )}
      <Loaded q={search}>
        {() =>
          rows.length === 0 ? (
            <Empty>No files match.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => {
                const id = fileId(r);
                return (
                  <li key={id} className="border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center gap-3">
                      <input
                        type="checkbox"
                        aria-label={`Choose ${fileName(r)}`}
                        checked={picked.includes(id)}
                        onChange={(e) =>
                          setPicked((p) =>
                            e.target.checked ? [...p, id] : p.filter((x) => x !== id),
                          )
                        }
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{fileName(r)}</p>
                        <p className="text-xs text-ink/60">
                          {bytes(num(r.sizeBytes))} ·{" "}
                          {label(str(first(r.category, r.kind, "file")))} ·{" "}
                          {when(str(first(r.createdAt, r.updatedAt)))}
                          {asArr<string>(r.tags).length > 0 &&
                            ` · ${asArr<string>(r.tags).join(", ")}`}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="text-sm underline"
                        aria-expanded={open === id}
                        onClick={() => setOpen(open === id ? "" : id)}
                      >
                        {open === id ? "Close" : "Open"}
                      </button>
                    </div>
                    {open === id && <FileDetail id={id} onChange={search.reload} />}
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
      <div className="flex items-center justify-between text-sm">
        <button
          className="btn-secondary disabled:opacity-50"
          disabled={page <= 1}
          onClick={() => setPage((p) => p - 1)}
        >
          Previous
        </button>
        <span>
          Page {page} · {plural(total, "file")}
        </span>
        <button
          className="btn-secondary disabled:opacity-50"
          disabled={rows.length === 0 || rows.length < 20}
          onClick={() => setPage((p) => p + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}

/* ---------- folders ---------- */
function FoldersTab() {
  const tree = useGet<unknown>(`${B}/folders`);
  const [cur, setCur] = useState("");
  const contents = useGet<Rec>(cur ? `${B}/folders/${encodeURIComponent(cur)}/contents` : null, [
    cur,
  ]);
  const act = useAction(() => {
    tree.reload();
    if (cur) contents.reload();
  });
  const [name, setName] = useState("");
  const [parent, setParent] = useState("");
  const [rename, setRename] = useState("");
  const [fileTo, setFileTo] = useState<Record<string, string>>({});
  const nodes = asArr<Rec>(tree.data);
  const here = nodes.find((n) => str(n.id) === cur);
  const c = rec(contents.data);
  const subs = asArr<Rec>(c, "folders");
  const files = asArr<Rec>(c, "files");
  const options = nodes.map((n) => ({ id: str(n.id), label: str(first(n.path, n.name)) }));
  return (
    <div className="space-y-4">
      <Cols>
        <Card title="Make a folder">
          <form
            className="space-y-3"
            onSubmit={async (ev) => {
              ev.preventDefault();
              if (
                await act.run(
                  `${B}/folders`,
                  "POST",
                  { name: name.trim(), parentId: parent || null },
                  "Folder made.",
                )
              )
                setName("");
            }}
          >
            <Field label="Name" value={name} onChange={setName} max={80} required />
            <Choose
              labelText="Inside"
              value={parent}
              onChange={setParent}
              options={options}
              none="At the top"
            />
            <button className="btn-primary disabled:opacity-50" disabled={act.busy || !name.trim()}>
              Make folder
            </button>
          </form>
        </Card>
        <Card title="All folders">
          <Loaded q={tree}>
            {() =>
              nodes.length === 0 ? (
                <Empty>You have no folders yet.</Empty>
              ) : (
                <ul className="max-h-64 divide-y divide-line overflow-auto text-sm">
                  {nodes.map((n) => (
                    <li key={str(n.id)}>
                      <button
                        type="button"
                        aria-current={cur === str(n.id)}
                        className={`block min-h-[40px] w-full px-2 py-2 text-left hover:bg-cream ${cur === str(n.id) ? "bg-cream font-medium" : ""}`}
                        onClick={() => {
                          setCur(str(n.id));
                          setRename(str(n.name));
                        }}
                      >
                        {str(first(n.path, n.name))}
                      </button>
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </Card>
      </Cols>
      <Notice msg={act.msg} err={act.err} />
      {cur && here && (
        <Card title={str(first(here.path, here.name))}>
          <div className="space-y-3">
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Rename" value={rename} onChange={setRename} max={80} />
              <button
                className="btn-secondary disabled:opacity-50"
                disabled={act.busy || !rename.trim() || rename === str(here.name)}
                onClick={() =>
                  act.run(
                    `${B}/folders/${encodeURIComponent(cur)}`,
                    "PUT",
                    { name: rename.trim() },
                    "Renamed.",
                  )
                }
              >
                Rename
              </button>
              <Choose
                labelText="Move inside"
                value=""
                onChange={(p) =>
                  act.run(
                    `${B}/folders/${encodeURIComponent(cur)}/move`,
                    "POST",
                    { parentId: p || null },
                    "Moved.",
                  )
                }
                options={options.filter((o) => o.id !== cur)}
                none="Choose a folder…"
              />
              <TwoStep
                danger
                label="Delete the folder"
                sure="Yes, delete it"
                disabled={act.busy}
                onYes={async () => {
                  if (
                    await act.run(
                      `${B}/folders/${encodeURIComponent(cur)}`,
                      "DELETE",
                      undefined,
                      "Folder deleted.",
                    )
                  )
                    setCur("");
                }}
              />
            </div>
            <Hint>
              A folder can only be deleted when it is empty. Files are never deleted with it.
            </Hint>
            <Loaded q={contents}>
              {() => (
                <>
                  {subs.length > 0 && (
                    <ul className="flex flex-wrap gap-2 text-sm">
                      {subs.map((s) => (
                        <li key={str(s.id)}>
                          <button
                            className="border border-line px-2 py-1"
                            onClick={() => {
                              setCur(str(s.id));
                              setRename(str(s.name));
                            }}
                          >
                            {str(s.name)}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {files.length === 0 && subs.length === 0 ? (
                    <Empty>This folder is empty.</Empty>
                  ) : (
                    <ul className="divide-y divide-line text-sm">
                      {files.map((f) => (
                        <li
                          key={fileId(f)}
                          className="flex flex-wrap items-center justify-between gap-2 py-2"
                        >
                          <span>
                            {fileName(f)}{" "}
                            <span className="text-xs text-ink/60">{bytes(num(f.sizeBytes))}</span>
                          </span>
                          <span className="flex items-end gap-2">
                            <Choose
                              labelText="Move to"
                              value={fileTo[fileId(f)] ?? ""}
                              onChange={(v) => setFileTo((x) => ({ ...x, [fileId(f)]: v }))}
                              options={options}
                              none="Top level"
                            />
                            <button
                              className="btn-secondary"
                              disabled={act.busy}
                              onClick={() =>
                                act.run(
                                  `${B}/file/${encodeURIComponent(fileId(f))}/folder`,
                                  "POST",
                                  { folderId: fileTo[fileId(f)] || null },
                                  "Moved.",
                                )
                              }
                            >
                              Move
                            </button>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </Loaded>
          </div>
        </Card>
      )}
    </div>
  );
}

/* ---------- my space ---------- */
function SpaceTab() {
  const use = useGet<Rec>(`${B}/usage/mine`);
  const quota = useGet<Rec>(`${B}/quota/user/status`);
  const u = rec(use.data);
  const qz = rec(quota.data);
  const used = num(first(qz.usedMb, qz.used));
  const max = qz.maxMb === null || qz.maxMb === undefined ? null : num(first(qz.maxMb, qz.limitMb));
  const pct = max ? Math.min(100, Math.round((used / max) * 100)) : 0;
  const byKind = asArr<Rec>(u, "byKind", "byCategory", "kinds");
  const biggest = asArr<Rec>(u, "largest", "biggest", "top");
  return (
    <div className="space-y-4">
      <Loaded q={quota}>
        {() => (
          <>
            <FigureRow>
              <Figure label="Space used" value={`${used.toFixed(1)} MB`} />
              <Figure label="My limit" value={max === null ? "No limit" : `${max} MB`} />
              <Figure
                label="Left"
                value={max === null ? "—" : `${Math.max(0, max - used).toFixed(1)} MB`}
                tone={max !== null && pct >= 90 ? "danger" : undefined}
              />
              <Figure label="Files" value={num(first(u.files, u.count, u.total))} />
            </FigureRow>
            {max !== null && (
              <Meter
                value={pct}
                label="Space used"
                tone={pct >= 90 ? "danger" : pct >= 75 ? "warn" : "ok"}
              />
            )}
            {max !== null && pct >= 90 && (
              <Banner tone="warn" title="You are almost out of space">
                Delete files you no longer need, or ask the ICT office for more.
              </Banner>
            )}
          </>
        )}
      </Loaded>
      <Loaded q={use}>
        {() => (
          <>
            {byKind.length > 0 && (
              <Card title="What takes the space">
                <BarList
                  items={byKind.map((k) => ({
                    label: label(str(first(k.kind, k.category))),
                    value: num(first(k.sizeMb, k.mb, k.bytes ? num(k.bytes) / 1048576 : 0)),
                  }))}
                />
              </Card>
            )}
            {biggest.length > 0 && (
              <Card title="Your biggest files">
                <DataTable
                  caption="Biggest files"
                  rows={biggest}
                  rowKey={(r) => fileId(r)}
                  columns={[
                    { key: "n", head: "File", cell: fileName },
                    {
                      key: "s",
                      head: "Size",
                      align: "right",
                      cell: (r) => bytes(num(r.sizeBytes)),
                      sort: (r) => num(r.sizeBytes),
                    },
                  ]}
                />
              </Card>
            )}
            {byKind.length === 0 && biggest.length === 0 && (
              <KeyValue
                items={Object.entries(u)
                  .filter(([, v]) => typeof v !== "object")
                  .map(([k, v]) => ({ k: label(k), v: String(v) }))}
              />
            )}
          </>
        )}
      </Loaded>
    </div>
  );
}

/* ---------- bin and archive ---------- */
function BinTab() {
  const bin = useGet<unknown>(`${B}/bin`);
  const arch = useGet<unknown>(`${B}/archived`);
  const reqs = useGet<unknown>(`${B}/deletion/mine`);
  const act = useAction(() => {
    bin.reload();
    arch.reload();
    reqs.reload();
  });
  const b = asArr<Rec>(bin.data);
  const a = asArr<Rec>(arch.data);
  const r = asArr<Rec>(reqs.data);
  return (
    <div className="space-y-4">
      <Explain title="Deleted files wait in the bin">
        A deleted file stays in the bin for a while. You can bring it back until its days run out;
        then it is gone for good.
      </Explain>
      <Notice msg={act.msg} err={act.err} />
      <SubHead title={`Deleted files (${b.length})`} />
      <Loaded q={bin}>
        {() =>
          b.length === 0 ? (
            <Empty>The bin is empty.</Empty>
          ) : (
            <ul className="divide-y divide-line border border-line bg-white text-sm">
              {b.map((f) => (
                <li
                  key={fileId(f)}
                  className="flex flex-wrap items-center justify-between gap-2 p-3"
                >
                  <div>
                    <p className="font-medium">{fileName(f)}</p>
                    <p className="text-xs text-ink/60">
                      {bytes(num(f.sizeBytes))} · deleted {when(str(f.deletedAt))}
                    </p>
                  </div>
                  <span className="flex items-center gap-3">
                    <Dot
                      tone={num(f.daysLeft) <= 3 ? "danger" : "warn"}
                      text={`${plural(num(f.daysLeft), "day")} left`}
                    />
                    <TwoStep
                      label="Bring it back"
                      sure="Yes, restore"
                      disabled={act.busy}
                      onYes={() =>
                        act.run(
                          `${B}/recover/${encodeURIComponent(fileId(f))}`,
                          "POST",
                          undefined,
                          "Restored.",
                        )
                      }
                    />
                  </span>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <SubHead title={`Archived files (${a.length})`} />
      <Loaded q={arch}>
        {() =>
          a.length === 0 ? (
            <Empty>Nothing is archived.</Empty>
          ) : (
            <ul className="divide-y divide-line border border-line bg-white text-sm">
              {a.map((f) => (
                <li
                  key={fileId(f)}
                  className="flex flex-wrap items-center justify-between gap-2 p-3"
                >
                  <span>{fileName(f)}</span>
                  <TwoStep
                    label="Unarchive"
                    sure="Yes, unarchive"
                    disabled={act.busy}
                    onYes={() =>
                      act.run(
                        `${B}/unarchive/${encodeURIComponent(fileId(f))}`,
                        "POST",
                        undefined,
                        "Unarchived.",
                      )
                    }
                  />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <SubHead title="My deletion requests" />
      <Loaded q={reqs}>
        {() =>
          r.length === 0 ? (
            <Empty>You have not asked for any file to be deleted.</Empty>
          ) : (
            <DataTable
              caption="My deletion requests"
              rows={r}
              rowKey={(x) => str(x.id)}
              columns={[
                {
                  key: "f",
                  head: "File",
                  cell: (x) => str(first(x.fileName, x.assetId)).slice(0, 40),
                },
                { key: "w", head: "Why", cell: (x) => str(x.reason) },
                { key: "s", head: "Outcome", cell: (x) => <ToneBadge text={str(x.status)} /> },
                { key: "n", head: "Note", cell: (x) => str(x.decisionNote) || "—" },
                {
                  key: "c",
                  head: "",
                  cell: (x) =>
                    str(x.status) === "pending" ? (
                      <TwoStep
                        label="Cancel"
                        sure="Yes, cancel"
                        disabled={act.busy}
                        onYes={() =>
                          act.run(
                            `${B}/deletion/${encodeURIComponent(str(x.id))}/cancel`,
                            "POST",
                            undefined,
                            "Cancelled.",
                          )
                        }
                      />
                    ) : null,
                },
              ]}
            />
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- activity ---------- */
function ActivityTab() {
  const q = useGet<unknown>(`${B}/access-log/mine`);
  const rows = asArr<Rec>(q.data);
  const [kind, setKind] = useState<string[]>([]);
  const kinds = [...new Set(rows.map((r) => str(r.action)))].map((k) => ({
    id: k,
    label: label(k),
  }));
  const shown = kind.length ? rows.filter((r) => kind.includes(str(r.action))) : rows;
  const blocked = rows.filter((r) => r.allowed === false).length;
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Recent events" value={rows.length} />
        <Figure label="Blocked attempts" value={blocked} tone={blocked ? "warn" : "ok"} />
      </FigureRow>
      {kinds.length > 1 && (
        <ChipGroup labelText="Show only" options={kinds} value={kind} onChange={setKind} />
      )}
      <Loaded q={q}>
        {() =>
          shown.length === 0 ? (
            <Empty>No activity.</Empty>
          ) : (
            <DataTable
              caption="Activity on my files"
              rows={shown}
              rowKey={(r, i) => str(r.id, String(i))}
              pageSize={12}
              initialSort={{ key: "at", dir: -1 }}
              columns={[
                {
                  key: "at",
                  head: "When",
                  cell: (r) => when(str(first(r.createdAt, r.at))),
                  sort: (r) => str(first(r.createdAt, r.at)),
                },
                { key: "a", head: "What", cell: (r) => label(str(r.action)) },
                {
                  key: "f",
                  head: "File",
                  cell: (r) => str(first(r.fileName, r.assetId)).slice(0, 40),
                },
                {
                  key: "r",
                  head: "Allowed",
                  cell: (r) => (
                    <Dot
                      tone={r.allowed === false ? "danger" : "ok"}
                      text={r.allowed === false ? "Blocked" : "Yes"}
                    />
                  ),
                },
              ]}
            />
          )
        }
      </Loaded>
    </div>
  );
}

export default function FileManager() {
  const [tab, setTab] = usePersisted("a58.files.tab", "find");
  return (
    <div>
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="My files sections" />
      <TabPanel id={tab}>
        {tab === "find" && <FindTab />}
        {tab === "folders" && <FoldersTab />}
        {tab === "space" && <SpaceTab />}
        {tab === "bin" && <BinTab />}
        {tab === "activity" && <ActivityTab />}
      </TabPanel>
    </div>
  );
}
