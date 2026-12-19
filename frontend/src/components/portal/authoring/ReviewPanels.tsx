// A62 CNT — quality review of a lesson, and taking lessons out of the system as files or print pages.
// Real routes (under /registry-cnt43): GET /quality-checklist, POST /lessons/:id/quality-review, GET /lessons/:id/quality-reviews, GET /courses/:id/quality-status,
// GET /lessons/:id/export, GET /courses/:id/export, GET /lessons/:id/print.
import { useEffect, useMemo, useState } from "react";
import { apiFetchBlob, openOrDownloadBlob } from "../../../lib/api";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Meter } from "../ui56";
import { Banner, Segmented, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { Field } from "../ui56";
import { FormCard } from "../ui60";
import { YesNoList, type Item } from "../ui61";
import { ResultView, Section, Stat, Stats, type LessonPick } from "../ui62";

const B = "/registry-cnt43";

export function ReviewPanel({ p, canReview }: { p: LessonPick; canReview: boolean }) {
  const list = useGet<unknown>(`${B}/quality-checklist`);
  const hist = useGet<unknown>(`${B}/lessons/${p.lessonId}/quality-reviews`, [p.lessonId]);
  const status = useGet<unknown>(canReview ? `${B}/courses/${p.courseId}/quality-status` : null, [
    p.courseId,
  ]);
  const [ticks, setTicks] = useState<Record<string, boolean | undefined>>({});
  const [comment, setComment] = useState("");
  const act = useAction(() => {
    hist.reload();
    status.reload();
  });
  const items: Item[] = useMemo(
    () =>
      asArr<Rec>(rec(list.data).items ?? list.data).map((i) => ({
        id: str(i.id ?? i.key),
        label: str(i.label ?? i.title ?? i.text),
        hint: str(i.hint ?? i.description) || undefined,
      })),
    [list.data],
  );
  useEffect(() => setTicks({}), [p.lessonId]);
  const answered = items.filter((i) => ticks[i.id] !== undefined).length;
  const yes = items.filter((i) => ticks[i.id] === true).length;
  const reviews = asArr<Rec>(hist.data);
  const s = rec(status.data);
  return (
    <div className="space-y-4">
      {canReview && (
        <Section title="Course quality status" note="How many lessons have passed review.">
          <Loaded q={status}>
            {() => (
              <>
                <Stats>
                  <Stat label="Lessons" value={num(s.lessons ?? s.total)} />
                  <Stat label="Reviewed" value={num(s.reviewed)} />
                  <Stat label="Passed" value={num(s.passed ?? s.approved)} tone="ok" />
                  <Stat
                    label="Needs work"
                    value={num(s.failed ?? s.needsWork)}
                    tone={num(s.failed ?? s.needsWork) ? "warn" : "ok"}
                  />
                </Stats>
                <Meter
                  label="Lessons passed review"
                  value={num(s.passed ?? s.approved)}
                  max={Math.max(1, num(s.lessons ?? s.total))}
                />
              </>
            )}
          </Loaded>
        </Section>
      )}
      {canReview ? (
        <FormCard
          title={`Review “${p.lessonTitle}”`}
          note="Answer every question about the lesson. A lesson passes when every item is a yes."
          submit="Record my review"
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          disabled={!items.length || answered < items.length}
          onSubmit={async () => {
            if (
              await act.run(
                `${B}/lessons/${p.lessonId}/quality-review`,
                "POST",
                {
                  items: Object.fromEntries(items.map((i) => [i.id, ticks[i.id] === true])),
                  ...(comment.trim() ? { comment: comment.trim() } : {}),
                },
                "Review recorded.",
              )
            ) {
              setTicks({});
              setComment("");
            }
          }}
        >
          <Loaded q={list}>
            {() => (
              <YesNoList
                legend="Quality checklist"
                items={items}
                value={ticks}
                onChange={setTicks}
              />
            )}
          </Loaded>
          <p className="text-xs text-ink/60">
            {answered} of {items.length} answered · {yes} yes
          </p>
          <Field
            label="Comment (optional)"
            area
            rows={3}
            value={comment}
            onChange={setComment}
            max={1500}
          />
        </FormCard>
      ) : (
        <Banner tone="neutral" title="Reviews are recorded by quality staff">
          You can read the review history below.
        </Banner>
      )}
      <Section title="Review history for this lesson">
        <Loaded q={hist}>
          {() => (
            <ItemList
              rows={reviews}
              empty="This lesson has not been reviewed yet."
              title={(r) =>
                `${str(r.reviewerName ?? r.reviewer ?? "Reviewer")} · ${when(str(r.createdAt))}`
              }
              status={(r) => (r.passed === true ? "passed" : "needs work")}
              tone={(r) => (r.passed === true ? undefined : "warn")}
              body={(r) => (
                <>
                  {str(r.comment) && <p>{str(r.comment)}</p>}
                  {Object.keys(rec(r.items)).length > 0 && (
                    <p className="text-xs text-ink/60">
                      {Object.values(rec(r.items)).filter((v) => v === true).length} of{" "}
                      {Object.keys(rec(r.items)).length} items passed.
                    </p>
                  )}
                </>
              )}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- export and print ---------- */

export function ExportPanel({ p, canCourse }: { p: LessonPick; canCourse: boolean }) {
  const [format, setFormat] = useState<"html" | "markdown" | "json" | "text">("html");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const run = async (kind: string, fn: () => Promise<void>) => {
    setBusy(kind);
    setErr("");
    setOk("");
    try {
      await fn();
      setOk("Ready: check your downloads.");
    } catch (e) {
      setErr((e as Error).message || "That did not work.");
    } finally {
      setBusy("");
    }
  };
  return (
    <div className="space-y-4">
      <Section
        title="Download this lesson"
        note="A file you can keep, send or open without the system."
      >
        <Segmented
          name="File type"
          value={format}
          onChange={setFormat}
          options={[
            { id: "html", label: "Web page" },
            { id: "markdown", label: "Markdown" },
            { id: "text", label: "Plain text" },
            { id: "json", label: "Data (JSON)" },
          ]}
        />
        <Go
          busy={busy === "lesson"}
          onClick={() =>
            void run("lesson", async () => {
              const f = await apiFetchBlob(`${B}/lessons/${p.lessonId}/export?format=${format}`);
              openOrDownloadBlob(
                f.blob,
                f.filename ??
                  `lesson.${format === "markdown" ? "md" : format === "text" ? "txt" : format}`,
              );
            })
          }
        >
          Download “{p.lessonTitle.slice(0, 30)}”
        </Go>
      </Section>
      <Section
        title="Print-friendly page"
        note="Opens a clean page with no menus, ready for the browser's Print command."
      >
        <Go
          quiet
          busy={busy === "print"}
          onClick={() =>
            void run("print", async () => {
              const f = await apiFetchBlob(`${B}/lessons/${p.lessonId}/print`);
              openOrDownloadBlob(f.blob, null);
            })
          }
        >
          Open the print page
        </Go>
      </Section>
      {canCourse && (
        <Section
          title="Download the whole course"
          note="Every lesson in one file. For trainers and administrators."
        >
          <Go
            quiet
            busy={busy === "course"}
            onClick={() =>
              void run("course", async () => {
                const f = await apiFetchBlob(`${B}/courses/${p.courseId}/export`);
                openOrDownloadBlob(f.blob, f.filename ?? "course-export.html");
              })
            }
          >
            Download the course
          </Go>
        </Section>
      )}
      {ok && (
        <p role="status" className="text-sm text-forest">
          {ok}
        </p>
      )}
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
      <ResultView data={null} />
    </div>
  );
}
export { words };
