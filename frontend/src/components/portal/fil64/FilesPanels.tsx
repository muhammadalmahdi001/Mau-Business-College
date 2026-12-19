// A64 FIL — handling files safely: short-lived links, previews, files shared with a course, who opened what, and shrinking or converting files.
// Real routes (under /registry-fil38): POST /files/:id/link, GET /files/:id/preview, GET /deliveries, GET /deliveries/stats,
// POST|GET /courses/:id/shared-files, DELETE /shared-files/:id, POST /files/:id/optimise-image, POST /files/:id/transcode-video,
// POST /files/:id/convert-to-pdf, GET /media-jobs, GET /media-jobs/summary, POST /media-jobs/:id/retry.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, Segmented, num, rec, str } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select, State } from "../ui60";
import { AutoTable, Choose1, useCourseList } from "../ui61";
import { NumBox, Section, Stat, Stats, useResult, whole } from "../ui62";
import { F } from "./filRoutes";
import { FilePick, kb, rowsOf } from "./filShared";

type Purpose = "view" | "download" | "preview";

export function SecureLinkPanel() {
  const [file, setFile] = useState("");
  const [purpose, setPurpose] = useState<Purpose>("view");
  const [ttl, setTtl] = useState("300");
  const res = useResult<{ url?: string; expiresAt?: string }>();
  const t = whole(ttl);
  const problem = !file
    ? "Choose a file."
    : t === null || t < 30 || t > 3600
      ? "A link lasts from 30 seconds to 1 hour (3600 seconds)."
      : "";
  const link = str(rec(res.data).url);
  return (
    <div className="space-y-4">
      <Banner>
        A secure link opens one file for a short time and then stops working, so a link pasted in a
        chat cannot be used next week. Each link made is recorded.
      </Banner>
      <FormCard
        title="Make a secure link"
        submit="Make the link"
        busy={res.busy}
        err={res.err}
        disabled={!!problem}
        onSubmit={() => res.run(F.postFilesLink(file), "POST", { purpose, ttlSeconds: t })}
      >
        {problem && <p className="text-xs text-ink/60">Making is off because: {problem}</p>}
        <FilePick value={file} onChange={setFile} />
        <Select
          label="What is it for?"
          value={purpose}
          onChange={(v) => setPurpose(v as Purpose)}
          options={[
            { id: "view", label: "Viewing in the browser" },
            { id: "download", label: "Downloading" },
            { id: "preview", label: "A quick preview" },
          ]}
        />
        <NumBox
          label="Works for"
          value={ttl}
          onChange={setTtl}
          min={30}
          max={3600}
          suffix="seconds"
          hint="300 seconds is five minutes."
        />
      </FormCard>
      {link && (
        <Panel title="Your link">
          <p className="break-all rounded bg-sand p-2 text-xs">{link}</p>
          <div className="flex flex-wrap gap-2">
            <a
              className="inline-flex min-h-[44px] items-center rounded bg-navy px-4 text-sm text-white"
              href={link}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open it
            </a>
            <Go quiet onClick={() => void navigator.clipboard?.writeText(link)}>
              Copy the link
            </Go>
          </div>
          {str(rec(res.data).expiresAt) && (
            <p className="text-xs text-ink/70">
              Stops working at {stamp(str(rec(res.data).expiresAt))}.
            </p>
          )}
        </Panel>
      )}
    </div>
  );
}

export function PreviewPanel() {
  const [file, setFile] = useState("");
  const q = useGet<unknown>(file ? F.getFilesPreview(file) : null, [file]);
  const p = rec(q.data);
  const mode = str(p.mode);
  const url = str(p.url);
  const mime = str(p.mime ?? p.mimeType);
  return (
    <div className="space-y-4">
      <Banner>
        See what is inside a file without downloading it. Pictures, PDFs, audio and video open here;
        plain text is shown as text; anything else offers a download.
      </Banner>
      <FilePick value={file} onChange={setFile} />
      {file && (
        <Loaded q={q}>
          {() => (
            <Panel title={str(p.name, "Preview")}>
              {mode === "inline" && url && mime.startsWith("image/") && (
                <img
                  src={url}
                  alt={str(p.name, "Preview")}
                  className="max-h-96 max-w-full rounded border border-line"
                />
              )}
              {mode === "inline" && url && mime === "application/pdf" && (
                <iframe
                  title="PDF preview"
                  src={url}
                  className="h-96 w-full rounded border border-line"
                />
              )}
              {mode === "inline" && url && mime.startsWith("audio/") && (
                <audio controls src={url} className="w-full" />
              )}
              {mode === "inline" && url && mime.startsWith("video/") && (
                <video controls src={url} className="max-h-96 w-full rounded" />
              )}
              {mode === "text" && (
                <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded bg-sand p-3 text-xs">
                  {str(p.text)}
                </pre>
              )}
              {(mode === "download" || (mode === "inline" && !url)) && (
                <div className="space-y-2">
                  <State tone="neutral">This kind of file cannot be shown here.</State>
                  {url && (
                    <a
                      className="inline-flex min-h-[44px] items-center underline"
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Download it
                    </a>
                  )}
                </div>
              )}
              <p className="text-xs text-ink/60">
                {mime}
                {p.bytes !== undefined && ` · ${kb(num(p.bytes))}`}
              </p>
            </Panel>
          )}
        </Loaded>
      )}
    </div>
  );
}

type Days = "1" | "7" | "30";

export function DeliveriesPanel() {
  const [days, setDays] = useState<Days>("7");
  const [asset, setAsset] = useState("");
  const stats = useGet<unknown>(`${F.getDeliveriesStats}?days=${days}`, [days]);
  const list = useGet<unknown>(
    `${F.getDeliveries}${asset ? `?assetId=${encodeURIComponent(asset)}` : ""}`,
    [asset],
  );
  const s = rec(stats.data);
  const rows = rowsOf(list.data, "items", "deliveries");
  return (
    <div className="space-y-4">
      <Banner>
        A record of every secure link made, so you can see who opened which file and whether
        anything looks unusual.
      </Banner>
      <Segmented<Days>
        name="delivery-days"
        value={days}
        onChange={setDays}
        options={[
          { id: "1", label: "Today" },
          { id: "7", label: "A week" },
          { id: "30", label: "A month" },
        ]}
      />
      <Loaded q={stats}>
        {() => (
          <Stats>
            <Stat label="Links made" value={num(s.total ?? s.links)} />
            <Stat label="People" value={num(s.users ?? s.people)} />
            <Stat label="Files" value={num(s.assets ?? s.files)} />
            <Stat label="Downloads" value={num(s.downloads)} />
          </Stats>
        )}
      </Loaded>
      <Section title="Recent links" note="Choose a file to see only its links.">
        <FilePick value={asset} onChange={setAsset} label="Only this file" />
        <Loaded q={list}>
          {() => (
            <AutoTable
              caption="Recent links"
              rows={rows.map((r) => ({
                When: stamp(str(r.createdAt)),
                Who: str(r.userName ?? r.userId).slice(0, 30),
                File: str(r.assetName ?? r.assetId).slice(0, 30),
                For: str(r.purpose),
                From: str(r.ip),
              }))}
              empty="No links made yet."
              max={6}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

export function SharedFilesPanel({ staff }: { staff: boolean }) {
  const courses = useCourseList();
  const [courseId, setCourseId] = useState("");
  const [folder, setFolder] = useState("");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(
    courseId
      ? `${F.getCoursesSharedFiles(courseId)}${folder ? `?folder=${encodeURIComponent(folder)}` : ""}`
      : null,
    [courseId, folder, n],
  );
  const act = useAction(() => setN((x) => x + 1));
  const [file, setFile] = useState("");
  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [vis, setVis] = useState("students");
  const rows = rowsOf(list.data, "items", "files");
  const folders = [...new Set(rows.map((r) => str(r.folder)).filter(Boolean))];
  const problem = !courseId
    ? "Choose the course."
    : !file
      ? "Choose the file."
      : !/^[A-Za-z0-9 _.-]{1,40}$/.test(name)
        ? "Folder names use letters, digits, spaces, dots and dashes (up to 40)."
        : title.trim().length < 2
          ? "Give the file a title."
          : "";
  return (
    <div className="space-y-4">
      <Banner>
        {staff
          ? "Put files in a course’s shared folders so learners or fellow trainers can find them without asking. Removing a file here only removes it from the course, not from your device."
          : "Files your trainers have shared with your course, grouped in folders."}
      </Banner>
      <Choose1
        label="Course"
        value={courseId}
        onChange={(v) => {
          setCourseId(v);
          setFolder("");
        }}
        options={courses.options}
        none={courses.busy ? "Loading courses…" : "Choose a course…"}
        wide
      />
      {staff && courseId && (
        <FormCard
          title="Share a file with this course"
          submit="Share it"
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          disabled={!!problem}
          onSubmit={async () => {
            const ok = await act.run(
              F.postCoursesSharedFiles(courseId),
              "POST",
              { assetId: file, folder: name.trim(), title: title.trim(), visibility: vis },
              "Shared.",
            );
            if (ok) {
              setFile("");
              setTitle("");
            }
          }}
        >
          {problem && <p className="text-xs text-ink/60">Sharing is off because: {problem}</p>}
          <FilePick
            value={file}
            onChange={(id, f) => {
              setFile(id);
              if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, ""));
            }}
            courseId={courseId}
          />
          <Field
            label="Folder"
            value={name}
            onChange={setName}
            placeholder="Week 1"
            max={40}
            hint="A new name makes a new folder."
          />
          <Field label="Title" value={title} onChange={setTitle} max={120} />
          <Select
            label="Who can see it"
            value={vis}
            onChange={setVis}
            options={[
              { id: "students", label: "Learners and trainers" },
              { id: "trainers", label: "Trainers only" },
            ]}
          />
        </FormCard>
      )}
      {courseId && (
        <Section title="Shared files">
          {folders.length > 0 && (
            <Select
              label="Folder"
              value={folder}
              onChange={setFolder}
              none="All folders"
              options={folders.map((f) => ({ id: f, label: f }))}
            />
          )}
          <Loaded q={list}>
            {() =>
              rows.length === 0 ? (
                <Empty>No files are shared in this course{folder ? " folder" : ""}.</Empty>
              ) : (
                <ul className="space-y-2">
                  {rows.map((r) => (
                    <li
                      key={str(r.id)}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                    >
                      <span>
                        <span className="font-medium">{str(r.title)}</span>
                        <span className="block text-xs text-ink/60">
                          {str(r.folder)} ·{" "}
                          {str(r.visibility) === "trainers"
                            ? "trainers only"
                            : "everyone in the course"}
                          {r.bytes !== undefined && ` · ${kb(num(r.bytes))}`}
                        </span>
                      </span>
                      {staff && (
                        <TwoStep
                          label="Stop sharing"
                          sure="Yes, remove"
                          danger
                          onYes={() =>
                            void act.run(
                              F.deleteSharedFiles(str(r.id)),
                              "DELETE",
                              undefined,
                              "No longer shared.",
                            )
                          }
                        />
                      )}
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </Section>
      )}
    </div>
  );
}

type Job = "image" | "video" | "pdf";

export function MediaJobsPanel() {
  const [n, setN] = useState(0);
  const [file, setFile] = useState("");
  const [job, setJob] = useState<Job>("image");
  const [size, setSize] = useState("1600");
  const [status, setStatus] = useState("");
  const summary = useGet<unknown>(F.getMediaJobsSummary, [n]);
  const list = useGet<unknown>(`${F.getMediaJobs}${status ? `?status=${status}` : ""}`, [
    status,
    n,
  ]);
  const act = useAction(() => setN((x) => x + 1));
  const sz = whole(size);
  const rows = rowsOf(list.data, "items", "jobs");
  const s = rec(summary.data);
  const problem = !file
    ? "Choose a file."
    : job !== "pdf" && (sz === null || sz < 120 || sz > 8000)
      ? "The size is a whole number from 120 to 8000."
      : "";
  const path =
    job === "image"
      ? F.postFilesOptimiseImage(file)
      : job === "video"
        ? F.postFilesTranscodeVideo(file)
        : F.postFilesConvertToPdf(file);
  const body = job === "image" ? { maxSide: sz } : job === "video" ? { height: sz } : undefined;
  return (
    <div className="space-y-4">
      <Banner>
        Heavy jobs run in the background: make a picture smaller, make a video lighter for phones,
        or turn a Word or slide file into a PDF. A job that fails is tried up to three times.
      </Banner>
      <Loaded q={summary}>
        {() => (
          <Stats>
            {["queued", "running", "done", "failed"].map((k) => (
              <Stat
                key={k}
                label={k}
                value={num(s[k])}
                tone={k === "failed" && num(s[k]) ? "danger" : "neutral"}
              />
            ))}
          </Stats>
        )}
      </Loaded>
      <FormCard
        title="Start a job"
        submit="Start"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={() => act.run(path, "POST", body, "The job is queued.")}
      >
        {problem && <p className="text-xs text-ink/60">Start is off because: {problem}</p>}
        <FilePick value={file} onChange={setFile} />
        <Select
          label="What should happen?"
          value={job}
          onChange={(v) => setJob(v as Job)}
          options={[
            { id: "image", label: "Make a picture smaller" },
            { id: "video", label: "Make a video lighter" },
            { id: "pdf", label: "Convert to PDF" },
          ]}
        />
        {job !== "pdf" && (
          <NumBox
            label={job === "image" ? "Longest side" : "Video height"}
            value={size}
            onChange={setSize}
            min={120}
            max={8000}
            suffix="pixels"
          />
        )}
      </FormCard>
      <Section title="Jobs">
        <Select
          label="Show"
          value={status}
          onChange={setStatus}
          none="All"
          options={["queued", "running", "done", "failed"].map((x) => ({ id: x, label: x }))}
        />
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>No jobs yet.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((j) => (
                  <li key={str(j.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{str(j.kind).replace(/_/g, " ")}</span>
                      <StatusPill status={str(j.status)} />
                    </div>
                    <p className="text-xs text-ink/60">
                      Tries {num(j.attempts)} · {stamp(str(j.updatedAt ?? j.createdAt))}
                    </p>
                    {str(j.error ?? j.lastError) && (
                      <p className="mt-1 text-xs text-red-700">
                        {str(j.error ?? j.lastError).slice(0, 200)}
                      </p>
                    )}
                    {str(j.status) === "failed" && (
                      <Go
                        quiet
                        busy={act.busy}
                        onClick={() =>
                          void act.run(
                            F.postMediaJobsRetry(str(j.id)),
                            "POST",
                            undefined,
                            "Queued again.",
                          )
                        }
                      >
                        Try again
                      </Go>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <Tally items={[{ k: "Jobs shown", v: rows.length }]} />
    </div>
  );
}
