// A58 COM — the message studio for staff: write to a group, one person or from a template, check a text before it goes, schedule for later, and follow large sends that wait for approval.
// Real routes (under /registry-com): GET /audiences, POST /group-messages, POST /users/:id/email|/users/:id/sms|/users/:id/push|/users/:id/from-template, GET /sms/preview,
// GET /templates, POST /templates/preview, GET|POST /scheduled, POST /scheduled/:id/cancel, GET /bulk/mine|/bulk/pending, POST /bulk/:id/cancel|/bulk/:id/decide,
// GET /dedupe/check, GET /announcements/classify, POST /courses/:id/urgent-announcement.
// The server decides who may send to whom: trainers reach only the learners of a course they teach. Replaces generated forms for COM002, COM003, COM004, COM009, COM010, COM022, COM028 and COM034.
import { useEffect, useMemo, useState } from "react";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet, when } from "./ui51";
import { Card, Field, Figure, FigureRow, SubHead, TwoStep, plural, useCall } from "./ui56";
import {
  Banner,
  Cols,
  DataTable,
  Empty,
  Hint,
  KeyValue,
  Segmented,
  ToneBadge,
  asArr,
  bool,
  first,
  label,
  num,
  rec,
  str,
  toLocalInput,
  usePersisted,
  useDebounced,
  type Rec,
} from "./ui57";
import { ChipGroup, Choose, Dot, Explain, PersonPicker, andList, useDirectory } from "./ui58";
import { apiFetch } from "../../lib/api";

const B = "/registry-com";
const TABS = [
  { id: "group", label: "Message a group" },
  { id: "one", label: "Message one person" },
  { id: "template", label: "From a template" },
  { id: "urgent", label: "Urgent course notice" },
  { id: "later", label: "Scheduled" },
  { id: "bulk", label: "Large sends" },
];
const CHANNELS = [
  { id: "in_app", label: "In the portal" },
  { id: "email", label: "E-mail" },
  { id: "sms", label: "Text" },
  { id: "push", label: "Push" },
];
const ROLES = [
  "STUDENT",
  "TRAINER",
  "REGISTRAR",
  "PRINCIPAL",
  "DEPARTMENT_HEAD",
  "FINANCE_OFFICER",
  "LIBRARIAN",
].map((r) => ({ id: r, label: label(r) }));
const PRIORITY = [
  { id: "normal", label: "Normal" },
  { id: "urgent", label: "Urgent" },
];

type Course = { id: string; label: string };
function useCourses(): Course[] {
  const [rows, setRows] = useState<Course[]>([]);
  useEffect(() => {
    let live = true;
    const read = (d: unknown): Course[] =>
      asArr<Rec>(d, "courses", "items")
        .map((c) => ({ id: str(c.id), label: str(c.title) }))
        .filter((c) => c.id);
    apiFetch<unknown>("/trainer-self/course-options")
      .then((d) => {
        const r = read(d);
        if (r.length) return r;
        return apiFetch<unknown>("/courses").then(read);
      })
      .catch(() =>
        apiFetch<unknown>("/courses")
          .then(read)
          .catch(() => []),
      )
      .then((r) => live && setRows(r));
    return () => {
      live = false;
    };
  }, []);
  return rows;
}

/** Which kinds of audience the person may use, from the server. */
function useAudienceRules() {
  const q = useGet<Rec>(`${B}/audiences`);
  const kinds = asArr<Rec>(q.data, "kinds");
  return {
    q,
    allowed: (k: string) =>
      kinds.length === 0 || kinds.some((x) => str(x.kind) === k && bool(x.allowed)),
    note: (k: string) => str(kinds.find((x) => str(x.kind) === k)?.note),
  };
}

/* ---------- a short text-length helper ---------- */
const smsParts = (n: number) => (n === 0 ? 0 : n <= 160 ? 1 : Math.ceil(n / 153));

/* ---------- group ---------- */
type Aud = "course" | "roles" | "users";
function GroupTab({ courses }: { courses: Course[] }) {
  const rules = useAudienceRules();
  const send = useCall<Rec>();
  const dir = useDirectory();
  const [kind, setKind] = useState<Aud>("course");
  const [courseId, setCourseId] = useState("");
  const [roles, setRoles] = useState<string[]>([]);
  const [people, setPeople] = useState<string[]>([]);
  const [pick, setPick] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [chans, setChans] = useState<string[]>([]);
  const [prio, setPrio] = useState("normal");
  const dTitle = useDebounced(title, 500);
  const dBody = useDebounced(body, 500);
  const cls = useGet<Rec>(
    prio === "normal" && dTitle.length > 3
      ? `${B}/announcements/classify?title=${encodeURIComponent(dTitle)}&body=${encodeURIComponent(dBody)}`
      : null,
    [dTitle, dBody, prio],
  );
  const hint = rec(cls.data);
  useEffect(() => {
    if (pick && !people.includes(pick)) setPeople((p) => [...p, pick]);
    if (pick) setPick("");
  }, [pick, people]);
  const audience =
    kind === "course"
      ? { kind, courseId }
      : kind === "roles"
        ? { kind, roles }
        : { kind, userIds: people };
  const ready =
    title.trim() &&
    body.trim() &&
    (kind === "course" ? courseId : kind === "roles" ? roles.length > 0 : people.length > 0);
  const out = rec(send.data);
  const options: { id: Aud; label: string; count?: number }[] = [
    { id: "course", label: "A course" },
    ...(rules.allowed("roles") ? [{ id: "roles" as Aud, label: "A role" }] : []),
    ...(rules.allowed("users") ? [{ id: "users" as Aud, label: "Chosen people" }] : []),
  ];
  return (
    <div className="space-y-4">
      <Cols>
        <Card title="Who gets it">
          <div className="space-y-3">
            <Segmented name="Audience" value={kind} onChange={setKind} options={options} />
            {kind === "course" && (
              <Choose
                labelText="Course"
                value={courseId}
                onChange={setCourseId}
                options={courses}
                none="Choose a course…"
                hint="Everyone enrolled in it."
              />
            )}
            {kind === "roles" && (
              <ChipGroup labelText="Roles" options={ROLES} value={roles} onChange={setRoles} />
            )}
            {kind === "users" && (
              <div className="space-y-2">
                <PersonPicker
                  labelText="Add a person"
                  value={pick}
                  onChange={setPick}
                  people={dir.people}
                  ok={dir.ok}
                />
                {people.length > 0 && (
                  <ul className="flex flex-wrap gap-2">
                    {people.map((p) => (
                      <li
                        key={p}
                        className="flex items-center gap-1 border border-line bg-cream px-2 py-1 text-xs"
                      >
                        {dir.people.find((x) => x.id === p)?.email ?? p.slice(0, 8)}
                        <button
                          type="button"
                          aria-label="Remove"
                          className="text-ink/60"
                          onClick={() => setPeople((x) => x.filter((y) => y !== p))}
                        >
                          ×
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {!rules.allowed(kind) && (
              <Banner tone="warn">
                {rules.note(kind) || "Your role may not message this audience."}
              </Banner>
            )}
          </div>
        </Card>
        <Card title="What to say">
          <form
            className="space-y-3"
            onSubmit={async (ev) => {
              ev.preventDefault();
              const r = await send.call(`${B}/group-messages`, "POST", {
                audience,
                title,
                body,
                channels: chans.length ? chans : undefined,
                priority: prio,
              });
              if (r) {
                setTitle("");
                setBody("");
              }
            }}
          >
            <Field label="Title" value={title} onChange={setTitle} max={120} required />
            <Field
              label="Message"
              area
              rows={5}
              value={body}
              onChange={setBody}
              max={4000}
              required
            />
            <ChipGroup
              labelText="Send by"
              options={CHANNELS}
              value={chans}
              onChange={setChans}
              hint="Leave all off for the usual channels."
            />
            <Choose labelText="Priority" value={prio} onChange={setPrio} options={PRIORITY} />
            {prio === "normal" && bool(hint.urgent) && (
              <Banner tone="warn" title="This reads like an urgent notice">
                Consider setting the priority to urgent so it is not held back during quiet hours.
              </Banner>
            )}
            <button
              className="btn-primary disabled:opacity-50"
              disabled={send.busy || !ready || !rules.allowed(kind)}
            >
              {send.busy ? "Sending…" : "Send"}
            </button>
            {send.err && (
              <p role="alert" className="text-sm text-red-700">
                {send.err}
              </p>
            )}
            {send.data && (
              <p role="status" className="text-sm text-green-800">
                {bool(out.pendingApproval) || str(out.status) === "pending_approval"
                  ? "This reaches many people, so it is waiting for approval. Follow it under Large sends."
                  : `Sent to ${plural(num(first(out.recipients, out.sent, out.count)), "person", "people")}.`}
              </p>
            )}
          </form>
        </Card>
      </Cols>
      <Explain title="Large messages wait for approval">
        A message to a very large group goes to a senior officer before it is sent. This protects
        people from mistakes and spam.
      </Explain>
    </div>
  );
}

/* ---------- one person ---------- */
function OneTab() {
  const dir = useDirectory();
  const send = useCall<Rec>();
  const prev = useCall<Rec>();
  const dup = useCall<Rec>();
  const [who, setWho] = useState("");
  const [how, setHow] = useState<"email" | "sms" | "push">("email");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [prio, setPrio] = useState("normal");
  const [phone, setPhone] = useState("");
  const p = rec(prev.data);
  const d = rec(dup.data);
  const ready = who && title.trim() && body.trim();
  return (
    <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
      <Card title="Write to one person">
        <form
          className="space-y-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            const r = await send.call(`${B}/users/${encodeURIComponent(who)}/${how}`, "POST", {
              title,
              body,
              priority: prio,
            });
            if (r) {
              setTitle("");
              setBody("");
            }
          }}
        >
          <PersonPicker
            labelText="To"
            value={who}
            onChange={setWho}
            people={dir.people}
            ok={dir.ok}
          />
          <Segmented
            name="Channel"
            value={how}
            onChange={setHow}
            options={[
              { id: "email", label: "E-mail" },
              { id: "sms", label: "Text" },
              { id: "push", label: "Push notice" },
            ]}
          />
          <Field label="Title" value={title} onChange={setTitle} max={200} required />
          <Field
            label="Message"
            area
            rows={5}
            value={body}
            onChange={setBody}
            max={4000}
            required
          />
          <Choose labelText="Priority" value={prio} onChange={setPrio} options={PRIORITY} />
          <div className="flex flex-wrap items-center gap-3">
            <button className="btn-primary disabled:opacity-50" disabled={send.busy || !ready}>
              Send
            </button>
            <button
              type="button"
              className="btn-secondary disabled:opacity-50"
              disabled={dup.busy || !ready}
              onClick={() =>
                dup.call(
                  `${B}/dedupe/check?userId=${encodeURIComponent(who)}&channel=${how}&category=announcement&title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`,
                )
              }
            >
              Would this be a duplicate?
            </button>
          </div>
          {send.err && (
            <p role="alert" className="text-sm text-red-700">
              {send.err}
            </p>
          )}
          {send.data && (
            <p role="status" className="text-sm text-green-800">
              Sent.
            </p>
          )}
          {dup.data && (
            <Banner tone={bool(d.duplicate) ? "warn" : "ok"}>
              {bool(d.duplicate)
                ? "They received almost the same message recently, so this would be held back."
                : "No recent duplicate. This would go through."}
            </Banner>
          )}
        </form>
      </Card>
      <div className="space-y-4">
        {how === "sms" && (
          <Card title="Check a text">
            <div className="space-y-2">
              <p className="text-sm">
                {body.length} characters · about {plural(smsParts(body.length), "text message")}
              </p>
              <Field
                label="Phone number to check"
                value={phone}
                onChange={setPhone}
                hint="Optional. Checks the number is valid."
              />
              <button
                className="btn-secondary disabled:opacity-50"
                disabled={prev.busy || !body}
                onClick={() =>
                  prev.call(
                    `${B}/sms/preview?text=${encodeURIComponent(body)}&phone=${encodeURIComponent(phone)}`,
                  )
                }
              >
                Check
              </button>
              {prev.data && (
                <KeyValue
                  items={[
                    { k: "Number valid", v: bool(p.valid) ? "Yes" : "No" },
                    { k: "Segments", v: num(p.segments) },
                    { k: "Too long", v: bool(p.tooLong) ? "Yes, shorten it" : "No" },
                  ]}
                />
              )}
            </div>
          </Card>
        )}
        <Explain title="Before you send">
          Messages go out under your name and are logged. People who declined a channel will not
          receive it, even if urgent.
        </Explain>
      </div>
    </div>
  );
}

/* ---------- template ---------- */
function TemplateTab() {
  const dir = useDirectory();
  const tpl = useGet<unknown>(`${B}/templates`);
  const send = useCall<Rec>();
  const prev = useCall<Rec>();
  const [who, setWho] = useState("");
  const [key, setKey] = useState("");
  const [lang, setLang] = useState("");
  const [vars, setVars] = useState<Record<string, string>>({});
  const [chans, setChans] = useState<string[]>([]);
  const groups = asArr<Rec>(tpl.data);
  const chosen = groups.find((g) => str(g.key) === key);
  const variants = asArr<Rec>(chosen?.variants);
  const variant = variants.find((v) => str(v.language) === lang) ?? variants[0];
  const holders = asArr<string>(variant?.placeholders);
  const text = rec(prev.data);
  const ready = who && key && holders.every((h) => (vars[h] ?? "").trim());
  return (
    <div className="space-y-4">
      <Loaded q={tpl}>
        {() =>
          groups.length === 0 ? (
            <Empty>No templates are set up. The ICT office can add some under Delivery desk.</Empty>
          ) : (
            <Cols>
              <Card title="Send a ready-made message">
                <form
                  className="space-y-3"
                  onSubmit={async (ev) => {
                    ev.preventDefault();
                    await send.call(`${B}/users/${encodeURIComponent(who)}/from-template`, "POST", {
                      key,
                      vars,
                      channels: chans.length ? chans : undefined,
                    });
                  }}
                >
                  <PersonPicker
                    labelText="To"
                    value={who}
                    onChange={setWho}
                    people={dir.people}
                    ok={dir.ok}
                  />
                  <Choose
                    labelText="Template"
                    value={key}
                    onChange={(k) => {
                      setKey(k);
                      setLang("");
                      setVars({});
                    }}
                    options={groups.map((g) => ({ id: str(g.key), label: label(str(g.key)) }))}
                    none="Choose a template…"
                  />
                  {variants.length > 1 && (
                    <Choose
                      labelText="Language"
                      value={str(variant?.language)}
                      onChange={setLang}
                      options={variants.map((v) => ({
                        id: str(v.language),
                        label: str(v.language).toUpperCase(),
                      }))}
                    />
                  )}
                  {holders.map((h) => (
                    <Field
                      key={h}
                      label={label(h)}
                      value={vars[h] ?? ""}
                      onChange={(v) => setVars((x) => ({ ...x, [h]: v }))}
                      required
                    />
                  ))}
                  <ChipGroup
                    labelText="Send by"
                    options={CHANNELS}
                    value={chans}
                    onChange={setChans}
                  />
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      className="btn-secondary disabled:opacity-50"
                      disabled={prev.busy || !key || !variant}
                      onClick={() =>
                        prev.call(`${B}/templates/preview`, "POST", {
                          key,
                          language: str(variant?.language),
                          channel: str(variant?.channel),
                          vars,
                        })
                      }
                    >
                      Preview
                    </button>
                    <button
                      className="btn-primary disabled:opacity-50"
                      disabled={send.busy || !ready}
                    >
                      Send
                    </button>
                  </div>
                  {send.err && (
                    <p role="alert" className="text-sm text-red-700">
                      {send.err}
                    </p>
                  )}
                  {send.data && (
                    <p role="status" className="text-sm text-green-800">
                      Sent.
                    </p>
                  )}
                </form>
              </Card>
              <Card title="Preview">
                {prev.err && (
                  <p role="alert" className="text-sm text-red-700">
                    {prev.err}
                  </p>
                )}
                {!prev.data ? (
                  <Hint>Fill in the values and press Preview to see the final message.</Hint>
                ) : (
                  <div className="space-y-2 text-sm">
                    {!!text.subject && <p className="font-medium">{str(text.subject)}</p>}
                    <p className="whitespace-pre-wrap">{str(first(text.body, text.text))}</p>
                  </div>
                )}
                {variant && (
                  <p className="mt-3 text-xs text-ink/60">
                    Placeholders: {holders.length ? holders.join(", ") : "none"}
                  </p>
                )}
              </Card>
            </Cols>
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- urgent ---------- */
function UrgentTab({ courses }: { courses: Course[] }) {
  const [courseId, setCourseId] = useState("");
  const q = useGet<unknown>(
    courseId ? `${B}/courses/${encodeURIComponent(courseId)}/urgent` : null,
    [courseId],
  );
  const post = useAction(() => q.reload());
  const imp = useAction(() => q.reload());
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const rows = asArr<Rec>(q.data);
  return (
    <div className="space-y-4">
      <Choose
        labelText="Course"
        value={courseId}
        onChange={setCourseId}
        options={courses}
        none="Choose a course…"
      />
      {courseId && (
        <>
          <Card title="Post an urgent announcement">
            <form
              className="space-y-3"
              onSubmit={async (ev) => {
                ev.preventDefault();
                if (
                  await post.run(
                    `${B}/courses/${encodeURIComponent(courseId)}/urgent-announcement`,
                    "POST",
                    { title, content },
                    "Posted. Learners are being notified.",
                  )
                ) {
                  setTitle("");
                  setContent("");
                }
              }}
            >
              <Field label="Title" value={title} onChange={setTitle} max={100} required />
              <Field
                label="Announcement"
                area
                rows={4}
                value={content}
                onChange={setContent}
                max={4000}
                required
              />
              <button
                className="btn-primary disabled:opacity-50"
                disabled={post.busy || !title.trim() || !content.trim()}
              >
                Post urgently
              </button>
              <Notice msg={post.msg} err={post.err} />
            </form>
          </Card>
          <SubHead title="Urgent announcements in this course" />
          <Notice msg={imp.msg} err={imp.err} />
          <Loaded q={q}>
            {() =>
              rows.length === 0 ? (
                <Empty>No urgent announcements.</Empty>
              ) : (
                <ul className="space-y-2">
                  {rows.map((r) => (
                    <li
                      key={str(r.id)}
                      className="flex flex-wrap items-center justify-between gap-2 border border-line bg-white p-3 text-sm"
                    >
                      <div>
                        <p className="font-medium">{str(r.title)}</p>
                        <p className="text-xs text-ink/60">{when(str(r.createdAt))}</p>
                      </div>
                      <TwoStep
                        label="Make it normal"
                        sure="Yes"
                        disabled={imp.busy}
                        onYes={() =>
                          imp.run(
                            `${B}/announcements/${encodeURIComponent(str(r.id))}/importance`,
                            "PUT",
                            { importance: "normal" },
                            "Changed.",
                          )
                        }
                      />
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </>
      )}
    </div>
  );
}

/* ---------- scheduled ---------- */
function LaterTab({ courses }: { courses: Course[] }) {
  const [status, setStatus] = useState("pending");
  const q = useGet<unknown>(`${B}/scheduled?status=${status}`, [status]);
  const act = useAction(() => q.reload());
  const [kind, setKind] = useState<Aud>("course");
  const [courseId, setCourseId] = useState("");
  const [roles, setRoles] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [chans, setChans] = useState<string[]>([]);
  const [prio, setPrio] = useState("normal");
  const [runAt, setRunAt] = useState(toLocalInput(new Date(Date.now() + 3600000)));
  const rows = asArr<Rec>(q.data);
  const audience = kind === "course" ? { kind, courseId } : { kind, roles };
  const ok =
    title.trim() && body.trim() && runAt && (kind === "course" ? courseId : roles.length > 0);
  return (
    <div className="space-y-4">
      <Card title="Schedule a message">
        <form
          className="space-y-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (
              await act.run(
                `${B}/scheduled`,
                "POST",
                {
                  audience,
                  title,
                  body,
                  channels: chans.length ? chans : undefined,
                  priority: prio,
                  runAt: new Date(runAt).toISOString(),
                },
                "Scheduled.",
              )
            ) {
              setTitle("");
              setBody("");
            }
          }}
        >
          <Segmented
            name="Audience"
            value={kind}
            onChange={setKind}
            options={[
              { id: "course" as Aud, label: "A course" },
              { id: "roles" as Aud, label: "A role" },
            ]}
          />
          {kind === "course" ? (
            <Choose
              labelText="Course"
              value={courseId}
              onChange={setCourseId}
              options={courses}
              none="Choose a course…"
            />
          ) : (
            <ChipGroup labelText="Roles" options={ROLES} value={roles} onChange={setRoles} />
          )}
          <Field label="Title" value={title} onChange={setTitle} max={120} required />
          <Field
            label="Message"
            area
            rows={4}
            value={body}
            onChange={setBody}
            max={4000}
            required
          />
          <ChipGroup labelText="Send by" options={CHANNELS} value={chans} onChange={setChans} />
          <Choose labelText="Priority" value={prio} onChange={setPrio} options={PRIORITY} />
          <Field label="Send at" type="datetime-local" value={runAt} onChange={setRunAt} required />
          <button className="btn-primary disabled:opacity-50" disabled={act.busy || !ok}>
            Schedule
          </button>
          <Notice msg={act.msg} err={act.err} />
        </form>
      </Card>
      <Segmented
        name="Scheduled status"
        value={status}
        onChange={setStatus}
        options={[
          { id: "pending", label: "Waiting" },
          { id: "sent", label: "Sent" },
          { id: "cancelled", label: "Cancelled" },
        ]}
      />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>Nothing here.</Empty>
          ) : (
            <DataTable
              caption="Scheduled messages"
              rows={rows}
              rowKey={(r) => str(r.id)}
              initialSort={{ key: "at", dir: 1 }}
              columns={[
                { key: "t", head: "Message", cell: (r) => str(r.title) },
                {
                  key: "a",
                  head: "To",
                  cell: (r) => {
                    const a = rec(r.audience);
                    return str(a.kind) === "roles"
                      ? andList(asArr<string>(a.roles).map(label))
                      : label(str(a.kind));
                  },
                },
                {
                  key: "p",
                  head: "Priority",
                  cell: (r) => <ToneBadge text={str(r.priority, "normal")} />,
                },
                {
                  key: "at",
                  head: "Goes out",
                  cell: (r) => when(str(r.runAt)),
                  sort: (r) => str(r.runAt),
                },
                {
                  key: "x",
                  head: "",
                  cell: (r) =>
                    status === "pending" ? (
                      <TwoStep
                        danger
                        label="Cancel it"
                        sure="Yes, cancel"
                        disabled={act.busy}
                        onYes={() =>
                          act.run(
                            `${B}/scheduled/${encodeURIComponent(str(r.id))}/cancel`,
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

/* ---------- bulk ---------- */
function BulkTab() {
  const mine = useGet<unknown>(`${B}/bulk/mine`);
  const pending = useGet<unknown>(`${B}/bulk/pending`);
  const act = useAction(() => {
    mine.reload();
    pending.reload();
  });
  const [note, setNote] = useState<Record<string, string>>({});
  const m = asArr<Rec>(mine.data);
  const p = asArr<Rec>(pending.data);
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="My large sends" value={m.length} />
        <Figure
          label="Waiting for approval"
          value={m.filter((r) => str(r.status) === "pending_approval").length}
          tone="warn"
        />
        <Figure label="For me to decide" value={p.length} tone={p.length ? "warn" : "ok"} />
      </FigureRow>
      <Notice msg={act.msg} err={act.err} />
      <SubHead title="Waiting for my decision" hint="Only senior officers see this list." />
      <Loaded q={pending}>
        {() =>
          p.length === 0 ? (
            <Empty>Nothing is waiting for you.</Empty>
          ) : (
            <ul className="space-y-2">
              {p.map((r) => {
                const id = str(r.id);
                return (
                  <li key={id} className="border border-line bg-white p-3 text-sm">
                    <p className="font-medium">{first(r.title, "Large message")}</p>
                    <p className="text-xs text-ink/60">
                      {num(first(r.recipients, r.recipientCount))} people · asked{" "}
                      {when(str(r.createdAt))}
                    </p>
                    {!!r.body && <p className="mt-1 line-clamp-3">{str(r.body)}</p>}
                    <div className="mt-2 space-y-2">
                      <Field
                        label="Note (optional)"
                        value={note[id] ?? ""}
                        onChange={(v) => setNote((x) => ({ ...x, [id]: v }))}
                        max={500}
                      />
                      <div className="flex gap-4">
                        <TwoStep
                          label="Approve and send"
                          sure="Yes, send"
                          disabled={act.busy}
                          onYes={() =>
                            act.run(
                              `${B}/bulk/${encodeURIComponent(id)}/decide`,
                              "POST",
                              { outcome: "approved", note: note[id] || undefined },
                              "Approved.",
                            )
                          }
                        />
                        <TwoStep
                          danger
                          label="Reject"
                          sure="Yes, reject"
                          disabled={act.busy}
                          onYes={() =>
                            act.run(
                              `${B}/bulk/${encodeURIComponent(id)}/decide`,
                              "POST",
                              { outcome: "rejected", note: note[id] || undefined },
                              "Rejected.",
                            )
                          }
                        />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
      <SubHead title="My large sends" />
      <Loaded q={mine}>
        {() =>
          m.length === 0 ? (
            <Empty>You have not sent a large message.</Empty>
          ) : (
            <DataTable
              caption="My large sends"
              rows={m}
              rowKey={(r) => str(r.id)}
              initialSort={{ key: "at", dir: -1 }}
              columns={[
                { key: "t", head: "Message", cell: (r) => first(r.title, "Large message") },
                {
                  key: "n",
                  head: "People",
                  align: "right",
                  cell: (r) => num(first(r.recipients, r.recipientCount)),
                },
                { key: "s", head: "Status", cell: (r) => <ToneBadge text={str(r.status)} /> },
                {
                  key: "at",
                  head: "Asked",
                  cell: (r) => when(str(r.createdAt)),
                  sort: (r) => str(r.createdAt),
                },
                {
                  key: "x",
                  head: "",
                  cell: (r) =>
                    str(r.status) === "pending_approval" ? (
                      <TwoStep
                        danger
                        label="Cancel"
                        sure="Yes, cancel"
                        disabled={act.busy}
                        onYes={() =>
                          act.run(
                            `${B}/bulk/${encodeURIComponent(str(r.id))}/cancel`,
                            "POST",
                            undefined,
                            "Cancelled.",
                          )
                        }
                      />
                    ) : (
                      <Dot tone="neutral" text="Done" />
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

export default function MessageStudio() {
  const [tab, setTab] = usePersisted("a58.studio.tab", "group");
  const courses = useCourses();
  const list = useMemo(() => courses, [courses]);
  return (
    <div>
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Message studio sections" />
      <TabPanel id={tab}>
        {tab === "group" && <GroupTab courses={list} />}
        {tab === "one" && <OneTab />}
        {tab === "template" && <TemplateTab />}
        {tab === "urgent" && <UrgentTab courses={list} />}
        {tab === "later" && <LaterTab courses={list} />}
        {tab === "bulk" && <BulkTab />}
      </TabPanel>
    </div>
  );
}
