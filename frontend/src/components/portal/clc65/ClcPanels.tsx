// A65 CLC — Course lifecycle: archive and restore, copy a course or a template, who teaches it, hand it to another lead trainer, change history, reuse lessons from another course, and the audit trail.
// Real routes (under /courses): POST /:id/archive, POST /:id/restore, GET /admin/retirement-candidates, POST /admin/retire-due, PATCH /:id/template, GET /admin/templates, POST /:id/duplicate,
// GET|POST /:id/co-trainers, DELETE /:id/co-trainers/:trainerId, GET /admin/manager-options, PATCH /:id/manager, POST /:id/transfer, GET /:id/history, POST /:id/history/:revisionId/restore,
// POST /:id/reuse-content, GET /:id/audit.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, TwoStep, dayOnly, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, num, str, type Rec } from "../ui57";
import { Go } from "../ui59";
import { FormCard, Select, TickGroup } from "../ui60";
import { Choose1, useCourseList } from "../ui61";
import { Section, useOutline } from "../ui62";
import { PersonPicker, useDirectory } from "../ui58";
import { L2 } from "./clcRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const nice = (s: string) => {
  const t = s.replace(/[_-]/g, " ").trim();
  return t ? t[0].toUpperCase() + t.slice(1) : t;
};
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
function CoursePick({
  value,
  onChange,
  label = "Course",
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
}) {
  const c = useCourseList();
  return (
    <Choose1
      label={label}
      value={value}
      onChange={onChange}
      options={c.options}
      none="Choose a course…"
      wide
    />
  );
}

export function ArchivePanel() {
  const [n, setN] = useState(0);
  const cand = useGet<unknown>(L2.getAdminRetirementCandidates, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [course, setCourse] = useState("");
  const [why, setWhy] = useState("");
  const [months, setMonths] = useState("24");
  const list = rowsOf(cand.data, "items", "courses", "candidates");
  const problem = !course
    ? "Choose the course."
    : why.trim().length < 3
      ? "Give a reason (3+ letters)."
      : "";
  return (
    <div className="space-y-4">
      <Banner tone="warn">
        An archived course is read-only history: nothing in it can be changed until it is restored.
        Learners keep their results.
      </Banner>
      <Status act={act} />
      <Section title="Courses nobody has used for a long time">
        <Loaded q={cand}>
          {() =>
            list.length === 0 ? (
              <Empty>No course is due for retirement.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {list.map((c) => (
                  <li
                    key={str(c.id)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2"
                  >
                    <span>
                      {str(c.title)}{" "}
                      <span className="text-xs text-ink/60">
                        last used {dayOnly(str(c.lastActivityAt))}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-40">
            <Field label="Unused for (months)" type="number" value={months} onChange={setMonths} />
          </div>
          <TwoStep
            label="Archive all of these"
            sure="Yes, archive them all"
            disabled={!(Number(months) >= 1 && Number(months) <= 120)}
            onYes={() =>
              void act.run(
                `${L2.postAdminRetireDue}?months=${Number(months)}`,
                "POST",
                { reason: `Not used for ${months} months` },
                "Courses archived.",
              )
            }
          />
        </div>
      </Section>
      <FormCard
        title="Archive one course"
        submit="Archive it"
        danger
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              L2.postArchive(course),
              "POST",
              { reason: why.trim() },
              "Course archived.",
            )
          )
            setWhy("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Archiving is off because: {problem}</p>}
        <CoursePick value={course} onChange={setCourse} />
        <Field label="Reason" value={why} onChange={setWhy} max={500} />
      </FormCard>
      <Section title="Bring an archived course back">
        <CoursePick value={course} onChange={setCourse} />
        <TwoStep
          label="Restore this course"
          sure="Yes, restore it"
          disabled={!course}
          onYes={() => void act.run(L2.postRestore(course), "POST", {}, "Course restored.")}
        />
        {!course && (
          <p className="text-xs text-ink/60">Restoring is off until a course is chosen.</p>
        )}
      </Section>
    </div>
  );
}

export function DuplicatePanel() {
  const [n, setN] = useState(0);
  const tpl = useGet<unknown>(L2.getAdminTemplates, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [src, setSrc] = useState("");
  const [title, setTitle] = useState("");
  const [opts, setOpts] = useState<string[]>([
    "copyContent",
    "copyCatalogue",
    "copyCompletionRule",
    "copyGradeWeights",
  ]);
  const [mark, setMark] = useState("");
  const templates = rowsOf(tpl.data, "items", "templates");
  const problem = !src
    ? "Choose the course to copy."
    : title.trim() && title.trim().length < 2
      ? "A title needs at least 2 letters."
      : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Section title="Course templates">
        <Loaded q={tpl}>
          {() =>
            templates.length === 0 ? (
              <Empty>No course is marked as a template.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {templates.map((t) => (
                  <li
                    key={str(t.id)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2"
                  >
                    <span>{str(t.title)}</span>
                    <Go quiet onClick={() => setSrc(str(t.id))}>
                      Copy this one
                    </Go>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Make a copy"
        submit="Copy the course"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              L2.postDuplicate(src),
              "POST",
              {
                title: title.trim() || undefined,
                copyContent: opts.includes("copyContent"),
                copyCatalogue: opts.includes("copyCatalogue"),
                copyCompletionRule: opts.includes("copyCompletionRule"),
                copyGradeWeights: opts.includes("copyGradeWeights"),
                copyCapacity: opts.includes("copyCapacity"),
              },
              "Copy made. It starts as a draft.",
            )
          )
            setTitle("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Copying is off because: {problem}</p>}
        <CoursePick value={src} onChange={setSrc} label="Course to copy" />
        <Field
          label="Title of the copy (leave empty for “Copy of …”)"
          value={title}
          onChange={setTitle}
          max={200}
        />
        <TickGroup
          legend="What to copy"
          value={opts}
          onChange={setOpts}
          options={[
            { id: "copyContent", label: "Lessons and modules" },
            { id: "copyCatalogue", label: "Catalogue entry" },
            { id: "copyCompletionRule", label: "Completion rule" },
            { id: "copyGradeWeights", label: "Grade weights" },
            { id: "copyCapacity", label: "Capacity limits" },
          ]}
        />
      </FormCard>
      <Section title="Mark a course as a template">
        <CoursePick value={mark} onChange={setMark} />
        <div className="flex gap-2">
          <Go
            quiet
            busy={act.busy}
            disabled={!mark}
            onClick={() =>
              void act.run(
                L2.patchTemplate(mark),
                "PATCH",
                { isTemplate: true },
                "Marked as a template.",
              )
            }
          >
            Make it a template
          </Go>
          <Go
            quiet
            busy={act.busy}
            disabled={!mark}
            onClick={() =>
              void act.run(
                L2.patchTemplate(mark),
                "PATCH",
                { isTemplate: false },
                "No longer a template.",
              )
            }
          >
            Stop it being a template
          </Go>
        </div>
      </Section>
    </div>
  );
}

const ROLE = [
  { id: "CO_TRAINER", label: "Co-trainer" },
  { id: "ASSISTANT", label: "Assistant" },
  { id: "GUEST", label: "Guest" },
];
export function CourseTeamPanel() {
  const [course, setCourse] = useState("");
  const [n, setN] = useState(0);
  const team = useGet<unknown>(course ? L2.getCoTrainers(course) : null, [course, n]);
  const mgr = useGet<unknown>(L2.getAdminManagerOptions);
  const act = useAction(() => setN((x) => x + 1));
  const dir = useDirectory();
  const [add, setAdd] = useState("");
  const [role, setRole] = useState("CO_TRAINER");
  const [lead, setLead] = useState("");
  const [why, setWhy] = useState("");
  const [keep, setKeep] = useState(true);
  const [manager, setManager] = useState("");
  const rows = rowsOf(team.data, "items", "coTrainers");
  const managers = rowsOf(mgr.data, "items", "users", "managers").map((m) => ({
    id: str(m.id),
    label: str(m.fullName ?? m.name ?? m.email),
  }));
  const tprob = !course
    ? "Choose the course."
    : !lead
      ? "Choose the new lead trainer."
      : why.trim().length < 3
        ? "Give a reason (3+ letters)."
        : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <CoursePick value={course} onChange={setCourse} />
      {course && (
        <>
          <Section title="Who teaches it">
            <Loaded q={team}>
              {() =>
                rows.length === 0 ? (
                  <Empty>No co-trainers.</Empty>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {rows.map((r) => (
                      <li
                        key={str(r.trainerId ?? r.id)}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2"
                      >
                        <span>
                          {str(r.fullName ?? r.name ?? r.email)} · {nice(str(r.role))}
                        </span>
                        <TwoStep
                          label="Remove"
                          sure="Yes, remove"
                          danger
                          onYes={() =>
                            void act.run(
                              L2.deleteCoTrainers(course, str(r.trainerId ?? r.id)),
                              "DELETE",
                              undefined,
                              "Removed from the course.",
                            )
                          }
                        />
                      </li>
                    ))}
                  </ul>
                )
              }
            </Loaded>
          </Section>
          <FormCard
            title="Add a teacher"
            submit="Add"
            busy={act.busy}
            disabled={!add}
            onSubmit={async () => {
              if (
                await act.run(L2.postCoTrainers(course), "POST", { trainerId: add, role }, "Added.")
              )
                setAdd("");
            }}
          >
            {!add && (
              <p className="text-xs text-ink/60">Adding is off until you choose a person.</p>
            )}
            <PersonPicker
              labelText="Trainer"
              value={add}
              onChange={setAdd}
              people={dir.people}
              ok={dir.ok}
              roles={["TRAINER"]}
            />
            <Select label="As" value={role} onChange={setRole} options={ROLE} />
          </FormCard>
          <Section title="Who is responsible for it">
            <Select
              label="Course manager"
              value={manager}
              onChange={setManager}
              options={managers}
              none="Choose…"
            />
            <Go
              busy={act.busy}
              disabled={!manager}
              onClick={() =>
                void act.run(
                  L2.patchManager(course),
                  "PATCH",
                  { userId: manager },
                  "Manager changed.",
                )
              }
            >
              Save the manager
            </Go>
          </Section>
          <FormCard
            title="Hand the course to a new lead trainer"
            submit="Transfer it"
            danger
            busy={act.busy}
            disabled={!!tprob}
            onSubmit={async () => {
              if (
                await act.run(
                  L2.postTransfer(course),
                  "POST",
                  { toTrainerId: lead, reason: why.trim(), keepFormerAsCoTrainer: keep },
                  "Course transferred.",
                )
              )
                setWhy("");
            }}
          >
            {tprob && <p className="text-xs text-ink/60">Transferring is off because: {tprob}</p>}
            <PersonPicker
              labelText="New lead trainer"
              value={lead}
              onChange={setLead}
              people={dir.people}
              ok={dir.ok}
              roles={["TRAINER"]}
            />
            <Field label="Reason" value={why} onChange={setWhy} max={500} />
            <label className="flex min-h-[44px] items-center gap-2 text-sm">
              <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />{" "}
              Keep the former lead on as a co-trainer
            </label>
          </FormCard>
        </>
      )}
    </div>
  );
}

export function HistoryPanel() {
  const [course, setCourse] = useState("");
  const [n, setN] = useState(0);
  const hist = useGet<unknown>(course ? L2.getHistory(course) : null, [course, n]);
  const audit = useGet<unknown>(course ? L2.getAudit(course) : null, [course, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [view, setView] = useState("changes");
  const rows = rowsOf(hist.data);
  const log = rowsOf(audit.data, "items", "events");
  return (
    <div className="space-y-4">
      <Status act={act} />
      <CoursePick value={course} onChange={setCourse} />
      {course && (
        <>
          <Segmented
            name="clc-hist"
            value={view}
            onChange={setView}
            options={[
              { id: "changes", label: "Changes and restore" },
              { id: "audit", label: "Who did what" },
            ]}
          />
          {view === "changes" ? (
            <Loaded q={hist}>
              {() =>
                rows.length === 0 ? (
                  <Empty>No changes are recorded.</Empty>
                ) : (
                  <ul className="space-y-2">
                    {rows.map((r) => (
                      <li
                        key={str(r.id)}
                        className="rounded border border-line bg-white p-3 text-sm"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium">
                            Version {num(r.revision)} ·{" "}
                            {str(r.summary ?? r.changeSummary ?? "Course details changed")}
                          </span>
                          <span className="text-xs">
                            {stamp(str(r.createdAt ?? r.changedAt))} · {str(r.changedByEmail)}
                          </span>
                        </div>
                        <TwoStep
                          label="Go back to this version"
                          sure="Yes, restore these details"
                          onYes={() =>
                            void act.run(
                              L2.postHistoryRestore(course, str(r.id)),
                              "POST",
                              {},
                              "Course details restored.",
                            )
                          }
                        />
                      </li>
                    ))}
                  </ul>
                )
              }
            </Loaded>
          ) : (
            <Loaded q={audit}>
              {() =>
                log.length === 0 ? (
                  <Empty>The audit trail is empty.</Empty>
                ) : (
                  <ul className="space-y-1 text-xs">
                    {log.map((e, i) => (
                      <li
                        key={str(e.id, String(i))}
                        className="rounded border border-line bg-white p-2"
                      >
                        {stamp(str(e.createdAt))} · {nice(str(e.action))} ·{" "}
                        {str(e.actorEmail ?? e.userId)}
                      </li>
                    ))}
                  </ul>
                )
              }
            </Loaded>
          )}
        </>
      )}
    </div>
  );
}

export function ReuseContentPanel() {
  const [to, setTo] = useState("");
  const [from, setFrom] = useState("");
  const out = useOutline(from);
  const act = useAction();
  const [mods, setMods] = useState<string[]>([]);
  const problem = !to
    ? "Choose the course to add lessons to."
    : !from
      ? "Choose the course to take lessons from."
      : to === from
        ? "These are the same course."
        : "";
  return (
    <div className="space-y-4">
      <Banner>
        Copies modules and their lessons into another course as drafts. The original is not changed.
      </Banner>
      <Status act={act} />
      <CoursePick value={to} onChange={setTo} label="Add lessons to" />
      <CoursePick
        value={from}
        onChange={(v) => {
          setFrom(v);
          setMods([]);
        }}
        label="Take lessons from"
      />
      {from && (
        <TickGroup
          legend="Which modules (leave all unticked to copy everything)"
          value={mods}
          onChange={setMods}
          options={out.outline.modules.map((m) => ({
            id: m.id,
            label: `${m.title} (${m.lessons.length} lessons)`,
          }))}
        />
      )}
      {problem && <p className="text-xs text-ink/60">Copying is off because: {problem}</p>}
      <Go
        busy={act.busy}
        disabled={!!problem}
        onClick={() =>
          void act.run(
            L2.postReuseContent(to),
            "POST",
            { fromCourseId: from, moduleIds: mods.length ? mods : undefined },
            "Lessons copied as drafts.",
          )
        }
      >
        Copy the lessons
      </Go>
    </div>
  );
}
