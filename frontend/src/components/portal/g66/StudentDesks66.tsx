// A66 — Student desks. Real routes called here:
//   GET    /me/enrollments            every unit the student is or was enrolled in
//   GET    /me/term-registration      what can be registered this term and whether it is open
//   POST   /me/register-unit          register a batch of courses or units for the term
//   GET    /me/notebook               study journal entries (search, filter by unit)
//   POST   /me/notebook               add an entry
//   PATCH  /me/notebook/:id           change an entry
//   DELETE /me/notebook/:id           delete an entry
//   GET    /dashboard-widgets/preferences   saved display settings
//   PUT    /dashboard-widgets/preferences   save them
//   GET    /career/roles/:programmeSlug     roles a programme leads to
//   GET    /programmes                      to find the student's programme
//   GET    /enrolment-requests/       the student's own requests
//   POST   /enrolment-requests/:id/cancel   withdraw a request that is still waiting
//   GET    /trainer-self/messages/inbox     one row per conversation, newest first
//   GET    /trainer-self/messages/thread/:otherUserId   the messages of one conversation
//   POST   /trainer-self/messages           send a message
//   POST   /ai/escalate               pass an AI answer to a person
//   GET    /rpl/track/:code           status of a recognition-of-prior-learning application (no account needed)
//   POST   /rpl/track/:code/evidence  add evidence to it
import { useEffect, useMemo, useState } from "react";
import { Loaded, Tabs, TabPanel, day, useAction, useGet, when } from "../ui51";
import { Field, Meter, TwoStep } from "../ui56";
import { Banner, PageHeader, bool, label, num, str, type Rec } from "../ui57";
import { Go, ItemList, Panel } from "../ui59";
import { FormCard, Select, TickGroup } from "../ui60";
import { Strip, countOf, nameFrom, newestFirst, rowsFrom } from "./kit66";

const ME = "/me";
const DW = "/dashboard-widgets";
const CAR = "/career";
const ENR = "/enrolment-requests";
const MSG = "/trainer-self";
const AI = "/ai";
const RPL = "/rpl";

const rec0 = (d: unknown): Rec =>
  d && typeof d === "object" && !Array.isArray(d) ? (d as Rec) : {};

/* ------------------------------------------------- enrolments and terms */

function EnrolmentsPanel() {
  const q = useGet<unknown>(`${ME}/enrollments`);
  const [status, setStatus] = useState("");
  const rows = useMemo(() => rowsFrom(q.data, "enrollments", "items"), [q.data]);
  const statuses = useMemo(
    () => [...new Set(rows.map((r) => str(r.status)).filter(Boolean))],
    [rows],
  );
  const shown = rows.filter((r) => !status || str(r.status) === status);
  const credits = rows
    .filter((r) => /active|enrolled|in_progress/i.test(str(r.status)))
    .reduce((n, r) => n + num(rec0(r.unit).credits), 0);
  return (
    <Loaded q={q}>
      {() => (
        <div className="space-y-3">
          <Strip
            items={[
              { k: "Units", v: rows.length },
              {
                k: "Current",
                v: rows.filter((r) => /active|enrolled|in_progress/i.test(str(r.status))).length,
              },
              {
                k: "Completed",
                v: rows.filter((r) => /complete|passed/i.test(str(r.status))).length,
                tone: "ok",
              },
              { k: "Credits now", v: credits },
            ]}
          />
          <Select
            label="Show"
            value={status}
            onChange={setStatus}
            none="Every status"
            options={statuses.map((s) => ({ id: s, label: label(s) }))}
          />
          <ItemList
            rows={shown}
            empty="You are not enrolled in any unit yet."
            title={(r) =>
              `${nameFrom(rec0(r.unit), "code")} ${nameFrom(rec0(r.unit), "title")}`.trim() ||
              "Unit"
            }
            status={(r) => str(r.status)}
            meta={(r) => [
              { k: "Credits", v: String(num(rec0(r.unit).credits) || "") },
              { k: "Semester", v: String(num(rec0(r.unit).semester) || "") },
              { k: "Since", v: day(str(r.createdAt)) },
            ]}
          />
        </div>
      )}
    </Loaded>
  );
}

function RegistrationPanel() {
  const q = useGet<unknown>(`${ME}/term-registration`);
  const [pickedCourses, setPickedCourses] = useState<string[]>([]);
  const [pickedUnits, setPickedUnits] = useState<string[]>([]);
  const act = useAction(q.reload);
  const d = rec0(q.data);
  const term = rec0(d.term);
  const courses = rowsFrom(d.courses);
  const standalone = rowsFrom(d.standaloneUnits);
  const open = bool(d.canRegister);
  const unitOfCourse = (c: Rec) => str(c.unitId) || str(rec0(c.unit).id);
  const selections = [
    ...pickedCourses.map((id) => {
      const c = courses.find((x) => str(x.id) === id);
      return { unitId: c ? unitOfCourse(c) : "", courseId: id };
    }),
    ...pickedUnits.map((id) => ({ unitId: id })),
  ].filter((s) => s.unitId);
  const credits =
    pickedCourses.reduce(
      (n, id) =>
        n +
        num(
          rec0(courses.find((x) => str(x.id) === id)?.unit).credits ??
            courses.find((x) => str(x.id) === id)?.credits,
        ),
      0,
    ) +
    pickedUnits.reduce((n, id) => n + num(standalone.find((x) => str(x.id) === id)?.credits), 0);
  const why = !open
    ? str(d.blockReason) || "Registration is not open."
    : selections.length === 0
      ? "Tick at least one course or unit."
      : selections.length > 36
        ? "You can register at most 36 at once."
        : "";
  const go = async () => {
    const ok = await act.run(
      `${ME}/register-unit`,
      "POST",
      { termConfigId: str(term.id), selections },
      "Registered. Your invoice for the term is updated.",
    );
    if (ok) {
      setPickedCourses([]);
      setPickedUnits([]);
    }
  };
  return (
    <Loaded q={q}>
      {() => (
        <div className="space-y-4">
          {!term.id ? (
            <Banner tone="warn" title="No active term">
              {str(d.blockReason) || "No term is open for your programme."}
            </Banner>
          ) : (
            <Banner
              tone={open ? "ok" : "warn"}
              title={`${str(term.academicYear)} term ${num(term.semesterNumber)}`}
            >
              {open ? "Registration is open." : str(d.blockReason) || "Registration is closed."}
            </Banner>
          )}
          {open && (
            <FormCard
              title="Choose what to register"
              submit={`Register ${countOf(selections.length, "item")}`}
              onSubmit={go}
              busy={act.busy}
              msg={act.msg}
              err={act.err}
              disabled={!!why}
            >
              <TickGroup
                legend="Courses"
                value={pickedCourses}
                onChange={setPickedCourses}
                options={courses.map((c) => ({
                  id: str(c.id),
                  label: nameFrom(c, "title") || "Course",
                  note: nameFrom(rec0(c.unit), "code"),
                }))}
              />
              {standalone.length > 0 && (
                <TickGroup
                  legend="Single units"
                  value={pickedUnits}
                  onChange={setPickedUnits}
                  options={standalone.map((u) => ({
                    id: str(u.id),
                    label: `${nameFrom(u, "code")} ${nameFrom(u, "title")}`.trim(),
                    note: `${num(u.credits)} credits`,
                  }))}
                />
              )}
              <p className="text-sm">
                Credits chosen: <strong>{credits}</strong>
              </p>
              {why && <p className="text-xs text-ink/60">Register is off: {why}</p>}
            </FormCard>
          )}
          <Panel title="Already registered this term">
            <ItemList
              rows={rowsFrom(d.enrolled)}
              empty="Nothing registered yet."
              title={(r) =>
                nameFrom(r, "title", "unitTitle") ||
                `${nameFrom(rec0(r.unit), "code")} ${nameFrom(rec0(r.unit), "title")}`.trim() ||
                "Unit"
              }
              status={(r) => str(r.status)}
            />
          </Panel>
        </div>
      )}
    </Loaded>
  );
}

/* -------------------------------------------------------------- notebook */

function NotebookPanel() {
  const [text, setText] = useState("");
  const [unit, setUnit] = useState("");
  const params = `${text.trim() ? `q=${encodeURIComponent(text.trim())}` : ""}${unit ? `${text.trim() ? "&" : ""}unitId=${encodeURIComponent(unit)}` : ""}`;
  const listPath = `${ME}/notebook`;
  const q = useGet<unknown>(params ? `${listPath}?${params}` : listPath, [params]);
  const units = useGet<unknown>(`${ME}/enrollments`);
  const [editing, setEditing] = useState("");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [forUnit, setForUnit] = useState("");
  const done = () => {
    setEditing("");
    setTitle("");
    setContent("");
    setForUnit("");
    q.reload();
  };
  const act = useAction(done);
  const rows = useMemo(
    () => newestFirst(rowsFrom(q.data, "entries", "items", "notes"), "updatedAt", "createdAt"),
    [q.data],
  );
  const unitOpts = useMemo(() => {
    const seen = new Map<string, string>();
    for (const e of rowsFrom(units.data, "enrollments")) {
      const u = rec0(e.unit);
      if (str(u.id)) seen.set(str(u.id), `${nameFrom(u, "code")} ${nameFrom(u, "title")}`.trim());
    }
    return [...seen.entries()].map(([id, l]) => ({ id, label: l }));
  }, [units.data]);
  const why = !title.trim()
    ? "Give the note a title."
    : !content.trim()
      ? "Write something in the note."
      : "";
  const save = () => {
    const body = { title: title.trim(), content: content.trim(), unitId: forUnit || null };
    return editing
      ? act.run(`${ME}/notebook/${editing}`, "PATCH", body, "Note updated.")
      : act.run(`${ME}/notebook`, "POST", body, "Note saved.");
  };
  const edit = (r: Rec) => {
    setEditing(str(r.id));
    setTitle(str(r.title));
    setContent(str(r.content));
    setForUnit(str(r.unitId));
  };
  return (
    <div className="space-y-4">
      <FormCard
        title={editing ? "Change this note" : "Write a note"}
        submit={editing ? "Save changes" : "Save note"}
        onSubmit={save}
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!why}
      >
        <Field label="Title" value={title} onChange={setTitle} required />
        <Field label="Note" value={content} onChange={setContent} area rows={5} required />
        <Select
          label="About which unit? (optional)"
          value={forUnit}
          onChange={setForUnit}
          none="No unit"
          options={unitOpts}
        />
        {why && <p className="text-xs text-ink/60">Save is off: {why}</p>}
        {editing && (
          <Go quiet onClick={done}>
            Stop editing
          </Go>
        )}
      </FormCard>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Search my notes" value={text} onChange={setText} />
        <Select
          label="Only this unit"
          value={unit}
          onChange={setUnit}
          none="All units"
          options={unitOpts}
        />
      </div>
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="No notes match."
            title={(r) => nameFrom(r, "title") || "Note"}
            status={(r) => (str(r.sourceType) === "ai_tutor" ? "from_ai_tutor" : "")}
            meta={(r) => [{ k: "Updated", v: when(str(r.updatedAt) || str(r.createdAt)) }]}
            body={(r) => <p className="whitespace-pre-wrap text-sm">{str(r.content)}</p>}
            actions={(r) => (
              <>
                <Go quiet onClick={() => edit(r)}>
                  Edit
                </Go>
                <TwoStep
                  label="Delete"
                  sure="Yes, delete this note"
                  danger
                  onYes={() =>
                    void act.run(
                      `${ME}/notebook/${str(r.id)}`,
                      "DELETE",
                      undefined,
                      "Note deleted.",
                    )
                  }
                />
              </>
            )}
          />
        )}
      </Loaded>
    </div>
  );
}

/* ---------------------------------------------------------- preferences */

const DENSITY = [
  { id: "comfortable", label: "Comfortable (more space)" },
  { id: "compact", label: "Compact (more on screen)" },
];
const SCALE = [
  { id: "100", label: "Normal text" },
  { id: "115", label: "Larger text" },
  { id: "130", label: "Largest text" },
];

function PreferencesPanel() {
  const q = useGet<unknown>(`${DW}/preferences`);
  const [hidden, setHidden] = useState<string[]>([]);
  const [density, setDensity] = useState("comfortable");
  const [scale, setScale] = useState("100");
  const act = useAction(q.reload);
  const saved = rec0(q.data);
  useEffect(() => {
    if (!q.data) return;
    setHidden(Array.isArray(saved.hidden) ? (saved.hidden as unknown[]).map(String) : []);
    setDensity(str(saved.density) || "comfortable");
    setScale(str(saved.textScale) || "100");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data]);
  const widgets = useGet<unknown>(DW);
  const names = useMemo(() => {
    const raw = rec0(widgets.data);
    const list = rowsFrom(raw.widgets ?? widgets.data, "widgets", "items");
    return list
      .map((w) => ({
        id: str(w.key) || str(w.id),
        label: nameFrom(w, "title", "label", "name") || str(w.key),
      }))
      .filter((w) => w.id);
  }, [widgets.data]);
  return (
    <Loaded q={q}>
      {() => (
        <FormCard
          title="How your dashboard looks"
          submit="Save display settings"
          onSubmit={() =>
            act.run(
              `${DW}/preferences`,
              "PUT",
              { hidden, density, textScale: scale },
              "Saved. Your dashboard uses these next time it loads.",
            )
          }
          busy={act.busy}
          msg={act.msg}
          err={act.err}
        >
          <TickGroup
            legend="Hide these cards"
            value={hidden}
            onChange={setHidden}
            options={names}
          />
          <Select label="Spacing" value={density} onChange={setDensity} options={DENSITY} />
          <Select label="Text size" value={scale} onChange={setScale} options={SCALE} />
        </FormCard>
      )}
    </Loaded>
  );
}

/* --------------------------------------------------------------- career */

function CareerPanel() {
  const programmes = useGet<unknown>("/programmes");
  const [slug, setSlug] = useState("");
  const q = useGet<unknown>(slug ? `${CAR}/roles/${slug}` : null);
  const opts = useMemo(
    () =>
      rowsFrom(programmes.data, "programmes", "items")
        .filter((p) => str(p.slug))
        .map((p) => ({ id: str(p.slug), label: nameFrom(p, "name", "title") || str(p.slug) })),
    [programmes.data],
  );
  return (
    <div className="space-y-3">
      <Select
        label="Programme"
        value={slug}
        onChange={setSlug}
        none="Choose a programme…"
        options={opts}
        hint="See the kinds of work a programme prepares you for."
      />
      {slug && (
        <Loaded q={q}>
          {(d) => {
            const roles = (Array.isArray(rec0(d).roles) ? (rec0(d).roles as unknown[]) : []).map(
              String,
            );
            return roles.length ? (
              <ul className="grid gap-2 sm:grid-cols-2" aria-label="Roles">
                {roles.map((r) => (
                  <li key={r} className="border border-line bg-white p-3 text-sm font-medium">
                    {r}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink/60">No roles are listed for this programme yet.</p>
            );
          }}
        </Loaded>
      )}
    </div>
  );
}

/* ----------------------------------------------------- enrolment requests */

function RequestsPanel() {
  const q = useGet<unknown>(`${ENR}/`);
  const act = useAction(q.reload);
  const rows = useMemo(
    () => newestFirst(rowsFrom(q.data, "requests", "items"), "createdAt"),
    [q.data],
  );
  return (
    <Loaded q={q}>
      {() => (
        <div className="space-y-2">
          {act.err && (
            <p role="alert" className="text-sm text-red-700">
              {act.err}
            </p>
          )}
          {act.msg && (
            <p role="status" className="text-sm text-green-800">
              {act.msg}
            </p>
          )}
          <ItemList
            rows={rows}
            empty="You have not asked to join any unit."
            title={(r) =>
              `${nameFrom(rec0(r.unit), "code")} ${nameFrom(rec0(r.unit), "title")}`.trim() ||
              nameFrom(r, "unitTitle") ||
              "Enrolment request"
            }
            status={(r) => str(r.status)}
            meta={(r) => [
              { k: "Asked", v: day(str(r.createdAt)) },
              { k: "Semester", v: str(r.semester) },
              { k: "Reason", v: str(r.reason) },
              { k: "Decision note", v: nameFrom(r, "decisionNote", "note") },
            ]}
            actions={(r) =>
              /pending|waiting|submitted/i.test(str(r.status)) ? (
                <TwoStep
                  label="Withdraw this request"
                  sure="Yes, withdraw it"
                  danger
                  onYes={() =>
                    void act.run(
                      `${ENR}/${str(r.id)}/cancel`,
                      "POST",
                      undefined,
                      "Request withdrawn.",
                    )
                  }
                />
              ) : null
            }
          />
        </div>
      )}
    </Loaded>
  );
}

/* ----------------------------------------------------------------- inbox */

function InboxPanel() {
  const q = useGet<unknown>(`${MSG}/messages/inbox`);
  const rows = useMemo(() => rowsFrom(q.data, "conversations", "inbox", "items"), [q.data]);
  const [other, setOther] = useState("");
  const thread = useGet<unknown>(other ? `${MSG}/messages/thread/${other}` : null);
  const [body, setBody] = useState("");
  const send = useAction(() => {
    setBody("");
    thread.reload();
    q.reload();
  });
  const msgs = useMemo(
    () =>
      rowsFrom(thread.data, "messages", "items").sort(
        (a, b) => Date.parse(str(a.sentAt)) - Date.parse(str(b.sentAt)),
      ),
    [thread.data],
  );
  const unread = rows.reduce((n, r) => n + num(r.unread), 0);
  const who = nameFrom(
    rows.find((r) => str(r.otherUserId) === other || str(r.userId) === other) ?? {},
    "name",
    "fullName",
    "otherName",
  );
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <Loaded q={q}>
        {() => (
          <Panel title="Conversations" note={unread ? `${unread} unread` : "All read"}>
            <ItemList
              rows={rows}
              empty="No messages yet."
              title={(r) => nameFrom(r, "name", "fullName", "otherName") || "Conversation"}
              status={(r) => (num(r.unread) > 0 ? "unread" : "")}
              meta={(r) => [
                { k: "Latest", v: nameFrom(r, "preview", "body", "lastMessage") },
                { k: "When", v: when(str(r.sentAt) || str(r.lastAt)) },
              ]}
              actions={(r) => (
                <Go quiet onClick={() => setOther(str(r.otherUserId) || str(r.userId))}>
                  Open
                </Go>
              )}
            />
          </Panel>
        )}
      </Loaded>
      {other ? (
        <Panel title={who ? `With ${who}` : "Conversation"}>
          <Loaded q={thread}>
            {() => (
              <ul className="max-h-80 space-y-2 overflow-auto" aria-label="Messages">
                {msgs.map((m, i) => {
                  const mine = str(m.recipientId) === other;
                  return (
                    <li
                      key={str(m.id) || String(i)}
                      className={`max-w-[85%] border p-2 text-sm ${mine ? "ml-auto border-navy/30 bg-white" : "border-line bg-cream/60"}`}
                    >
                      <p className="whitespace-pre-wrap">{str(m.body)}</p>
                      <p className="mt-1 text-xs text-ink/55">{when(str(m.sentAt))}</p>
                    </li>
                  );
                })}
                {msgs.length === 0 && (
                  <li className="text-sm text-ink/60">No messages in this conversation yet.</li>
                )}
              </ul>
            )}
          </Loaded>
          <form
            className="mt-3 space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              void send.run(
                `${MSG}/messages`,
                "POST",
                { recipientId: other, body: body.trim() },
                "Sent.",
              );
            }}
          >
            <Field label="Reply" value={body} onChange={setBody} area rows={3} />
            <div className="flex items-center gap-3">
              <Go type="submit" busy={send.busy} disabled={!body.trim()}>
                Send
              </Go>
              {send.err && (
                <span role="alert" className="text-sm text-red-700">
                  {send.err}
                </span>
              )}
            </div>
          </form>
        </Panel>
      ) : (
        <p className="text-sm text-ink/60">Open a conversation to read and reply.</p>
      )}
    </div>
  );
}

/* ----------------------------------------------------------- ask a person */

function EscalatePanel() {
  const courses = useGet<unknown>(`${ME}/courses`);
  const opts = useMemo(
    () =>
      rowsFrom(courses.data, "courses")
        .map((c) => ({ id: str(c.courseId) || str(c.id), label: nameFrom(c, "title") || "Course" }))
        .filter((o) => o.id),
    [courses.data],
  );
  const [courseId, setCourseId] = useState("");
  const [message, setMessage] = useState("");
  const [aiReply, setAiReply] = useState("");
  const act = useAction();
  const why = !courseId
    ? "Choose the course it is about."
    : !message.trim()
      ? "Write your question."
      : message.length > 2000
        ? "Keep the question under 2000 characters."
        : "";
  const go = async () => {
    const ok = await act.run(
      `${AI}/escalate`,
      "POST",
      {
        context: `tutor:${courseId}`,
        message: message.trim(),
        ...(aiReply.trim() ? { aiReply: aiReply.trim().slice(0, 4000) } : {}),
      },
      "Sent to the help desk. A person will reply.",
    );
    if (ok) {
      setMessage("");
      setAiReply("");
    }
  };
  return (
    <FormCard
      title="Ask a person instead"
      note="Use this when the AI tutor could not help. A helpdesk ticket is opened for you."
      submit="Send to the help desk"
      onSubmit={go}
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!why}
    >
      <Select
        label="Which course"
        value={courseId}
        onChange={setCourseId}
        none="Choose a course…"
        options={opts}
      />
      <Field
        label="Your question"
        value={message}
        onChange={setMessage}
        area
        rows={4}
        max={2000}
        required
      />
      <Field
        label="What the AI said (optional)"
        value={aiReply}
        onChange={setAiReply}
        area
        rows={3}
        hint="Paste it so the person can see what you were told."
      />
      {why && <p className="text-xs text-ink/60">Send is off: {why}</p>}
    </FormCard>
  );
}

/* -------------------------------------------------------------------- rpl */

function RplPanel() {
  const [code, setCode] = useState("");
  const [asked, setAsked] = useState("");
  const q = useGet<unknown>(asked ? `${RPL}/track/${encodeURIComponent(asked)}` : null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [link, setLink] = useState("");
  const act = useAction(q.reload);
  const linkBad = link.trim() && !/^https?:\/\//i.test(link.trim());
  const why = !title.trim()
    ? "Name the evidence."
    : !description.trim()
      ? "Say what it shows."
      : linkBad
        ? "A link must start with http:// or https://."
        : "";
  const add = async () => {
    const ok = await act.run(
      `${RPL}/track/${encodeURIComponent(asked)}/evidence`,
      "POST",
      { title: title.trim(), description: description.trim(), evidenceUrl: link.trim() || null },
      "Evidence added.",
    );
    if (ok) {
      setTitle("");
      setDescription("");
      setLink("");
    }
  };
  return (
    <div className="space-y-4">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setAsked(code.trim());
        }}
      >
        <div className="min-w-[14rem] flex-1">
          <Field label="Tracking code from your receipt" value={code} onChange={setCode} />
        </div>
        <Go type="submit" disabled={!code.trim()}>
          Check status
        </Go>
      </form>
      {asked && (
        <Loaded q={q}>
          {(d) => {
            const r = rec0(d);
            const ev = rowsFrom(r.evidence);
            return (
              <div className="space-y-3">
                <Banner tone="neutral" title={`Status: ${label(str(r.status)) || "received"}`}>
                  {nameFrom(r, "unitTitle", "unit", "programme")}
                </Banner>
                {ev.length > 0 && (
                  <Meter
                    label="Evidence reviewed"
                    value={
                      ev.filter((e) => /approved|accepted|reviewed/i.test(str(e.status))).length
                    }
                    max={ev.length}
                  />
                )}
                <ItemList
                  rows={ev}
                  empty="No evidence has been added yet."
                  title={(e) => nameFrom(e, "title") || "Evidence"}
                  status={(e) => str(e.status)}
                  meta={(e) => [{ k: "About", v: nameFrom(e, "description") }]}
                />
                <FormCard
                  title="Add more evidence"
                  submit="Add evidence"
                  onSubmit={add}
                  busy={act.busy}
                  msg={act.msg}
                  err={act.err}
                  disabled={!!why}
                >
                  <Field label="Title" value={title} onChange={setTitle} required />
                  <Field
                    label="What it shows"
                    value={description}
                    onChange={setDescription}
                    area
                    rows={3}
                    required
                  />
                  <Field label="Link (optional)" value={link} onChange={setLink} type="url" />
                  {why && <p className="text-xs text-ink/60">Add is off: {why}</p>}
                </FormCard>
              </div>
            );
          }}
        </Loaded>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ desks */

export function StudyRecordDesk66() {
  const [tab, setTab] = useState("units");
  return (
    <div className="space-y-4">
      <PageHeader
        title="My units and study notes"
        intro="Your enrolments, term registration, requests and private study journal."
      />
      <Tabs
        label="Study record sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "units", label: "My units" },
          { id: "register", label: "Register for the term" },
          { id: "requests", label: "My requests" },
          { id: "notes", label: "Study notes" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "units" ? (
          <EnrolmentsPanel />
        ) : tab === "register" ? (
          <RegistrationPanel />
        ) : tab === "requests" ? (
          <RequestsPanel />
        ) : (
          <NotebookPanel />
        )}
      </TabPanel>
    </div>
  );
}

export function StudentExtrasDesk66() {
  const [tab, setTab] = useState("inbox");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Messages, help and my dashboard"
        intro="Talk to your trainers, ask a person when the AI cannot help, and set how your dashboard looks."
      />
      <Tabs
        label="Student sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "inbox", label: "Messages" },
          { id: "ask", label: "Ask a person" },
          { id: "career", label: "Careers" },
          { id: "display", label: "Dashboard display" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "inbox" ? (
          <InboxPanel />
        ) : tab === "ask" ? (
          <EscalatePanel />
        ) : tab === "career" ? (
          <CareerPanel />
        ) : (
          <PreferencesPanel />
        )}
      </TabPanel>
    </div>
  );
}

export function RplTrackDesk66() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Track my recognition of prior learning"
        intro="Use the code on your application receipt to see where it is and add evidence."
      />
      <RplPanel />
    </div>
  );
}
