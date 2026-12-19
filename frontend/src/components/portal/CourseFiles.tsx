// A58 FIL — files shared into a course: learners browse them by folder; the trainer shares one of their own files into a folder (for learners or for staff only), and removes it again.
// Real routes (under /registry-fil38): GET /courses/:id/shared-files?folder=, POST /courses/:id/shared-files, DELETE /shared-files/:id; the file picker reads GET /registry-fil/search.
// The server decides who may share (only the trainer of the course, and only files they uploaded) and what a learner may see.
import { useEffect, useState } from "react";
import { Loaded, Notice, useAction, useGet } from "./ui51";
import { Card, Field, Figure, FigureRow, SearchBox, SubHead, TwoStep, plural } from "./ui56";
import {
  Empty,
  Fold,
  Hint,
  ToneBadge,
  asArr,
  first,
  label,
  num,
  str,
  useDebounced,
  type Rec,
} from "./ui57";
import { Choose, Explain } from "./ui58";
import { bytes } from "./FileManager";
import { apiFetch } from "../../lib/api";

const B = "/registry-fil38";
const VISIBILITY = [
  { id: "students", label: "Learners and staff" },
  { id: "staff", label: "Staff only" },
];
type Course = { id: string; label: string };

function useCourseChoices(): { courses: Course[]; ready: boolean } {
  const [courses, setCourses] = useState<Course[]>([]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    const read = (d: unknown): Course[] =>
      asArr<Rec>(d, "courses", "items")
        .map((c) => ({ id: str(c.id), label: str(first(c.title, c.name)) }))
        .filter((c) => c.id);
    apiFetch<unknown>("/trainer-self/course-options")
      .then((d) => (read(d).length ? read(d) : apiFetch<unknown>("/courses").then(read)))
      .catch(() =>
        apiFetch<unknown>("/courses")
          .then(read)
          .catch(() => [] as Course[]),
      )
      .then((r) => {
        if (live) {
          setCourses(r);
          setReady(true);
        }
      });
    return () => {
      live = false;
    };
  }, []);
  return { courses, ready };
}

/* ---------- pick one of my files ---------- */
function FilePicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (id: string, name: string) => void;
}) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 350);
  const res = useGet<unknown>(`/registry-fil/search?q=${encodeURIComponent(dq)}`, [dq]);
  const rows = asArr<Rec>(res.data, "items", "files", "results").slice(0, 8);
  return (
    <div className="space-y-2">
      <SearchBox label="Find one of your files" value={q} onChange={setQ} />
      <Loaded q={res}>
        {() =>
          rows.length === 0 ? (
            <Hint>No files match. Upload it first under My files.</Hint>
          ) : (
            <ul className="divide-y divide-line border border-line bg-white text-sm">
              {rows.map((r) => {
                const id = str(first(r.id, r.assetId));
                const name = str(first(r.originalName, r.name, r.title, "file"));
                return (
                  <li key={id}>
                    <button
                      type="button"
                      aria-pressed={value === id}
                      className={`flex min-h-[44px] w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-cream ${value === id ? "bg-cream font-medium" : ""}`}
                      onClick={() => onChange(id, name)}
                    >
                      <span className="truncate">{name}</span>
                      <span className="shrink-0 text-xs text-ink/60">
                        {bytes(num(r.sizeBytes))}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- share ---------- */
function ShareBox({
  courseId,
  folders,
  onDone,
}: {
  courseId: string;
  folders: string[];
  onDone: () => void;
}) {
  const act = useAction(onDone);
  const [asset, setAsset] = useState("");
  const [title, setTitle] = useState("");
  const [folder, setFolder] = useState("");
  const [fresh, setFresh] = useState("");
  const [vis, setVis] = useState("students");
  const target = fresh.trim() || folder;
  return (
    <Card title="Share one of my files in this course">
      <form
        className="space-y-3"
        onSubmit={async (ev) => {
          ev.preventDefault();
          if (
            await act.run(
              `${B}/courses/${encodeURIComponent(courseId)}/shared-files`,
              "POST",
              { assetId: asset, folder: target, title: title.trim(), visibility: vis },
              "Shared.",
            )
          ) {
            setAsset("");
            setTitle("");
            setFresh("");
          }
        }}
      >
        <FilePicker
          value={asset}
          onChange={(id, name) => {
            setAsset(id);
            if (!title) setTitle(name.replace(/\.[^.]+$/, ""));
          }}
        />
        <Field label="Title learners see" value={title} onChange={setTitle} max={120} required />
        <div className="grid gap-3 sm:grid-cols-2">
          <Choose
            labelText="Folder"
            value={folder}
            onChange={setFolder}
            options={folders.map((f) => ({ id: f, label: f }))}
            none={folders.length ? "Choose a folder…" : "No folders yet"}
          />
          <Field
            label="Or a new folder"
            value={fresh}
            onChange={setFresh}
            max={60}
            hint="Typing here wins over the list."
          />
        </div>
        <Choose labelText="Who sees it" value={vis} onChange={setVis} options={VISIBILITY} />
        <button
          className="btn-primary disabled:opacity-50"
          disabled={act.busy || !asset || !target || !title.trim()}
        >
          Share
        </button>
        <Notice msg={act.msg} err={act.err} />
      </form>
    </Card>
  );
}

/* ---------- browse ---------- */
export default function CourseFiles({ canShare = false }: { canShare?: boolean }) {
  const { courses, ready } = useCourseChoices();
  const [course, setCourse] = useState("");
  const [manual, setManual] = useState("");
  const id = course || manual.trim();
  const q = useGet<unknown>(id ? `${B}/courses/${encodeURIComponent(id)}/shared-files` : null, [
    id,
  ]);
  const rm = useAction(() => q.reload());
  const [search, setSearch] = useState("");
  const groups = asArr<Rec>(q.data);
  const folders = groups.map((g) => str(g.folder));
  const all = groups.flatMap((g) => asArr<Rec>(g, "files"));
  const needle = search.trim().toLowerCase();
  const shown = groups
    .map((g) => ({
      folder: str(g.folder),
      files: asArr<Rec>(g, "files").filter(
        (f) => !needle || `${str(f.title)} ${str(f.originalName)}`.toLowerCase().includes(needle),
      ),
    }))
    .filter((g) => g.files.length > 0);
  const staffOnly = all.filter((f) => str(f.visibility) === "staff").length;
  return (
    <div className="space-y-4">
      <Explain title="Course files">
        {canShare
          ? "Files you share here appear in the course for your learners. Share only files you uploaded yourself."
          : "Your trainer shares notes, slides and readings here. Open a folder to see what is in it."}
      </Explain>
      <div className="grid gap-3 sm:grid-cols-2">
        {ready && courses.length > 0 ? (
          <Choose
            labelText="Course"
            value={course}
            onChange={setCourse}
            options={courses}
            none="Choose a course…"
          />
        ) : (
          <Field
            label="Course id"
            value={manual}
            onChange={setManual}
            hint={
              ready
                ? "Your course list could not be loaded. Paste the course id."
                : "Loading your courses…"
            }
          />
        )}
      </div>
      {!id && <Empty>Choose a course to see its files.</Empty>}
      {id && (
        <>
          <Notice msg={rm.msg} err={rm.err} />
          <Loaded q={q}>
            {() => (
              <>
                <FigureRow>
                  <Figure label="Folders" value={groups.length} />
                  <Figure label="Files" value={all.length} />
                  {canShare && <Figure label="Staff only" value={staffOnly} />}
                </FigureRow>
                {all.length > 0 && (
                  <SearchBox
                    label="Find a file in this course"
                    value={search}
                    onChange={setSearch}
                  />
                )}
                {all.length === 0 ? (
                  <Empty>No files have been shared in this course yet.</Empty>
                ) : shown.length === 0 ? (
                  <Empty>No file matches.</Empty>
                ) : (
                  <div className="space-y-2">
                    {shown.map((g, i) => (
                      <Fold
                        key={g.folder}
                        title={`${g.folder} (${plural(g.files.length, "file")})`}
                        open={i === 0 || !!needle}
                      >
                        <ul className="divide-y divide-line text-sm">
                          {g.files.map((f) => (
                            <li
                              key={str(f.id)}
                              className="flex flex-wrap items-center justify-between gap-2 py-2"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-medium">{str(f.title)}</p>
                                <p className="text-xs text-ink/60">
                                  {str(f.originalName)}{" "}
                                  {num(f.sizeBytes) ? `· ${bytes(num(f.sizeBytes))}` : ""}{" "}
                                  {f.mimeType
                                    ? `· ${label(str(f.mimeType).split("/")[1] ?? "")}`
                                    : ""}
                                </p>
                              </div>
                              <span className="flex items-center gap-3">
                                {canShare && (
                                  <ToneBadge
                                    text={
                                      str(f.visibility) === "staff"
                                        ? "staff only"
                                        : "learners can see"
                                    }
                                    tone={str(f.visibility) === "staff" ? "warn" : "ok"}
                                  />
                                )}
                                {canShare && (
                                  <TwoStep
                                    danger
                                    label="Stop sharing"
                                    sure="Yes, stop"
                                    disabled={rm.busy}
                                    onYes={() =>
                                      rm.run(
                                        `${B}/shared-files/${encodeURIComponent(str(f.id))}`,
                                        "DELETE",
                                        undefined,
                                        "No longer shared. The file itself is kept.",
                                      )
                                    }
                                  />
                                )}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </Fold>
                    ))}
                  </div>
                )}
              </>
            )}
          </Loaded>
          {canShare && (
            <>
              <SubHead title="Add a file" />
              <ShareBox courseId={id} folders={folders} onDone={() => q.reload()} />
            </>
          )}
        </>
      )}
    </div>
  );
}
