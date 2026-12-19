// A52 — support and wellbeing in one place: counselling and accommodation requests, booking a talk with staff, reporting study difficulties and barriers, guides and resources, and private messages.
// Real routes: /wellbeing, /registry-sup37, /registry-wel41. Sensitive barrier kinds are routed privately by the server; this screen says so before the student sends one.
import { confirmAction } from "../../lib/confirmAction"; // A55 UX003
import { useState } from "react";
import { Link } from "react-router-dom";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import {
  Loaded,
  Notice,
  Row,
  TabPanel,
  Tabs,
  useAction,
  useGet,
} from "../../components/portal/ui51";
import {
  OPTS,
  Pick,
  Records,
  asRows,
  localToIso,
  toOpts,
  type Rec,
} from "../../components/portal/ui52";
import RelatedTools from "../../components/portal/RelatedTools";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

const TABS = [
  { id: "help", label: "Ask for help" },
  { id: "talk", label: "Book a talk" },
  { id: "study", label: "Study difficulties" },
  { id: "guides", label: "Guides and resources" },
  { id: "msg", label: "Messages" },
];
const TOPICS = [
  ["academic_advice", "Academic advice"],
  ["counselling", "Counselling"],
  ["fees", "Fees"],
  ["records", "Records"],
  ["exams", "Exams"],
  ["technical", "Technical help"],
  ["career", "Career"],
].map(([id, label]) => ({ id, label }));
const MODES = [
  ["video_call", "Video call"],
  ["phone", "Phone call"],
  ["in_app_chat", "Chat in the app"],
].map(([id, label]) => ({ id, label }));
const SENSITIVE = ["health", "safety", "disability", "financial", "caregiving"];
type Mine = { counselling: Rec[]; accommodations: Rec[] };
type Course = { courseId: string; title: string };

function Help() {
  const mine = useGet<Mine>("/wellbeing/mine");
  const act = useAction(mine.reload);
  const [reason, setReason] = useState("");
  const [mode, setMode] = useState("video_call");
  const [need, setNeed] = useState("");
  return (
    <>
      <PortalSection title="Talk to a counsellor">
        <p className="mb-2 max-w-2xl text-sm text-ink/70">
          Only the counselling team sees what you write here. If you are in danger right now, tell
          someone near you or call your local emergency number.
        </p>
        <form
          className="max-w-2xl space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await act.run(
                "/wellbeing/counselling",
                "POST",
                { reason, preferredMode: mode },
                "Request sent. A counsellor will contact you.",
              )
            )
              setReason("");
          }}
        >
          <Row label="What would you like to talk about?" hint="A few words is enough.">
            {(id) => (
              <textarea
                id={id}
                className="input w-full"
                rows={3}
                required
                minLength={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
          </Row>
          <Pick
            label="How would you like to talk?"
            value={mode}
            onChange={setMode}
            options={MODES}
            none="Choose…"
          />
          <Notice msg={act.msg} err={act.err} />
          <button
            className="btn-primary disabled:opacity-50"
            disabled={act.busy || reason.trim().length < 3}
          >
            Send request
          </button>
        </form>
      </PortalSection>
      <PortalSection title="Ask for an adjustment (accommodation)">
        <p className="mb-2 max-w-2xl text-sm text-ink/70">
          For example extra time, a different room, large print or a quiet space. Describe what you
          need; the team will reply with a decision.
        </p>
        <form
          className="max-w-2xl space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await act.run(
                "/wellbeing/accommodations",
                "POST",
                { needDescription: need },
                "Request sent. You will see the decision below.",
              )
            )
              setNeed("");
          }}
        >
          <Row label="What do you need?">
            {(id) => (
              <textarea
                id={id}
                className="input w-full"
                rows={3}
                required
                minLength={3}
                value={need}
                onChange={(e) => setNeed(e.target.value)}
              />
            )}
          </Row>
          <button
            className="btn-primary disabled:opacity-50"
            disabled={act.busy || need.trim().length < 3}
          >
            Send request
          </button>
        </form>
      </PortalSection>
      <PortalSection title="My requests">
        <Loaded q={mine}>
          {(m) => (
            <div className="space-y-4">
              <div>
                <h3 className="font-medium">Counselling</h3>
                <Records
                  rows={m.counselling ?? []}
                  empty={<p className="text-sm text-ink/70">No counselling requests.</p>}
                />
              </div>
              <div>
                <h3 className="font-medium">Adjustments</h3>
                <Records
                  rows={m.accommodations ?? []}
                  empty={<p className="text-sm text-ink/70">No adjustment requests.</p>}
                />
              </div>
            </div>
          )}
        </Loaded>
      </PortalSection>
    </>
  );
}

function Talk() {
  const appts = useGet<unknown>("/registry-sup37/appointments/mine");
  const act = useAction(appts.reload);
  const [topic, setTopic] = useState("");
  const [reason, setReason] = useState("");
  const [t1, setT1] = useState("");
  const [t2, setT2] = useState("");
  const [t3, setT3] = useState("");
  const options = [t1, t2, t3].filter(Boolean).map(localToIso);
  return (
    <>
      <PortalSection title="Book a talk with staff">
        <form
          className="max-w-2xl space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await act.run(
                "/registry-sup37/appointments",
                "POST",
                { topic, reason, options },
                "Request sent. Staff will offer you a time.",
              )
            ) {
              setReason("");
              setT1("");
              setT2("");
              setT3("");
              setTopic("");
            }
          }}
        >
          <Pick
            label="What is it about?"
            required
            value={topic}
            onChange={setTopic}
            options={TOPICS}
          />
          <Row label="Tell us briefly what you want to discuss" hint="At least 10 characters.">
            {(id) => (
              <textarea
                id={id}
                className="input w-full"
                rows={3}
                required
                minLength={10}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
          </Row>
          <fieldset>
            <legend className="text-sm font-medium">
              Times that suit you (1 to 3, in the future)
            </legend>
            <div className="mt-1 grid gap-2 sm:grid-cols-3">
              {[
                [t1, setT1, "First choice"],
                [t2, setT2, "Second choice"],
                [t3, setT3, "Third choice"],
              ].map(([v, set, l], i) => (
                <input
                  key={i}
                  aria-label={l as string}
                  type="datetime-local"
                  className="input w-full"
                  value={v as string}
                  onChange={(e) => (set as (x: string) => void)(e.target.value)}
                  required={i === 0}
                />
              ))}
            </div>
          </fieldset>
          <Notice msg={act.msg} err={act.err} />
          <button
            className="btn-primary disabled:opacity-50"
            disabled={act.busy || !topic || reason.trim().length < 10 || options.length === 0}
          >
            Request a talk
          </button>
        </form>
      </PortalSection>
      <PortalSection title="My bookings">
        <Loaded q={appts}>
          {(d) => (
            <Records
              rows={asRows(d, "appointments").length ? asRows(d, "appointments") : asRows(d)}
              skip={["studentId", "options", "requestedById"]}
              empty={<p className="text-sm text-ink/70">No bookings yet.</p>}
              actions={(r) => {
                const s = String(r.status);
                const id = String(r.id);
                return (
                  <>
                    {s === "offered" && (
                      <>
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={act.busy}
                          onClick={() =>
                            void act.run(
                              `/registry-sup37/appointments/${id}/respond`,
                              "POST",
                              { accept: true },
                              "Time accepted.",
                            )
                          }
                        >
                          Accept the time
                        </button>
                        <button
                          type="button"
                          className="text-sm underline"
                          disabled={act.busy}
                          onClick={() =>
                            void act.run(
                              `/registry-sup37/appointments/${id}/respond`,
                              "POST",
                              { accept: false },
                              "Time declined. Staff will offer another.",
                            )
                          }
                        >
                          Ask for another time
                        </button>
                      </>
                    )}
                    {["requested", "offered", "confirmed", "pending"].includes(s) && (
                      <button
                        type="button"
                        className="text-sm text-red-800 underline"
                        disabled={act.busy}
                        onClick={async () =>
                          (await confirmAction("Cancel this booking?")) &&
                          void act.run(
                            `/registry-sup37/appointments/${id}/cancel`,
                            "POST",
                            undefined,
                            "Booking cancelled.",
                          )
                        }
                      >
                        Cancel
                      </button>
                    )}
                  </>
                );
              }}
            />
          )}
        </Loaded>
      </PortalSection>
    </>
  );
}

function Study() {
  const courses = useGet<Course[]>("/me/courses");
  const cats = useGet<unknown>("/registry-wel41/difficulty/categories");
  const kinds = useGet<unknown>("/registry-wel41/barriers/kinds");
  const diffs = useGet<unknown>("/registry-wel41/difficulty/mine");
  const bars = useGet<unknown>("/registry-wel41/barriers/mine");
  const act = useAction(() => {
    diffs.reload();
    bars.reload();
  });
  const [course, setCourse] = useState("");
  const [cat, setCat] = useState("");
  const [sev, setSev] = useState("medium");
  const [desc, setDesc] = useState("");
  const [bar, setBar] = useState("");
  const [bdesc, setBdesc] = useState("");
  return (
    <>
      <PortalSection title="Tell us what is hard about a course">
        <form
          className="max-w-2xl space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await act.run(
                "/registry-wel41/difficulty",
                "POST",
                {
                  ...(course ? { courseId: course } : {}),
                  category: cat,
                  severity: sev,
                  description: desc,
                },
                "Thank you. Your trainer or support team will respond.",
              )
            ) {
              setDesc("");
              setCat("");
            }
          }}
        >
          <Pick
            label="Course (optional)"
            value={course}
            onChange={setCourse}
            options={(courses.data ?? []).map((c) => ({ id: c.courseId, label: c.title }))}
            none="Not about one course"
          />
          <Pick
            label="What is the difficulty?"
            required
            value={cat}
            onChange={setCat}
            options={
              toOpts(cats.data).length
                ? toOpts(cats.data)
                : OPTS([
                    "comprehension",
                    "workload",
                    "language",
                    "practical_skills",
                    "attendance",
                    "resources",
                    "assessment_anxiety",
                    "other",
                  ])
            }
          />
          <Pick
            label="How serious is it?"
            value={sev}
            onChange={setSev}
            options={OPTS(["low", "medium", "high"])}
            none="Choose…"
          />
          <Row label="Describe it" hint="At least 15 characters.">
            {(id) => (
              <textarea
                id={id}
                className="input w-full"
                rows={4}
                required
                minLength={15}
                maxLength={2000}
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
              />
            )}
          </Row>
          <button
            className="btn-primary disabled:opacity-50"
            disabled={act.busy || !cat || desc.trim().length < 15}
          >
            Send
          </button>
        </form>
        <h3 className="mt-5 font-medium">My reports</h3>
        <Loaded q={diffs}>
          {(d) => (
            <Records
              rows={asRows(d)}
              skip={["studentId", "courseId"]}
              empty={<p className="text-sm text-ink/70">Nothing reported.</p>}
            />
          )}
        </Loaded>
      </PortalSection>
      <PortalSection title="Something is stopping you from learning">
        <p className="mb-2 max-w-2xl text-sm text-ink/70">
          Examples: no internet, no device, money, caring for family, transport, health.{" "}
          {bar && SENSITIVE.includes(bar)
            ? "This kind goes only to the counselling or registry team and is never shown to your trainers."
            : "The right team is told straight away."}
        </p>
        <form
          className="max-w-2xl space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await act.run(
                "/registry-wel41/barriers",
                "POST",
                { barrier: bar, description: bdesc },
                "Reported. The right team has been told.",
              )
            ) {
              setBdesc("");
              setBar("");
            }
          }}
        >
          <Pick
            label="What kind of barrier?"
            required
            value={bar}
            onChange={setBar}
            options={
              toOpts(kinds.data).length
                ? toOpts(kinds.data)
                : OPTS([
                    "connectivity",
                    "device",
                    "health",
                    "financial",
                    "caregiving",
                    "transport",
                    "disability",
                    "language",
                    "safety",
                    "other",
                  ])
            }
          />
          <Row label="Describe it" hint="At least 15 characters.">
            {(id) => (
              <textarea
                id={id}
                className="input w-full"
                rows={4}
                required
                minLength={15}
                maxLength={2000}
                value={bdesc}
                onChange={(e) => setBdesc(e.target.value)}
              />
            )}
          </Row>
          <Notice msg={act.msg} err={act.err} />
          <button
            className="btn-primary disabled:opacity-50"
            disabled={act.busy || !bar || bdesc.trim().length < 15}
          >
            Report it
          </button>
        </form>
        <h3 className="mt-5 font-medium">My reports</h3>
        <Loaded q={bars}>
          {(d) => (
            <Records
              rows={asRows(d)}
              skip={["studentId"]}
              empty={<p className="text-sm text-ink/70">Nothing reported.</p>}
            />
          )}
        </Loaded>
      </PortalSection>
    </>
  );
}

function Guides() {
  const [q, setQ] = useState("");
  const [applied, setApplied] = useState("");
  const cat = useGet<unknown>(
    `/registry-wel41/catalogue${applied ? `?q=${encodeURIComponent(applied)}` : ""}`,
    [applied],
  );
  const skills = useGet<unknown>("/registry-wel41/study-skills");
  const prep = useGet<unknown>("/registry-wel41/exam-preparation");
  const act = useAction();
  const opened = (id: string) =>
    void act.run(`/registry-wel41/study-skills/${id}/opened`, "POST", {}, "");
  const link = (r: Rec) =>
    typeof r.url === "string" && r.url ? (
      <a
        className="text-navy underline"
        href={r.url}
        target="_blank"
        rel="noreferrer"
        onClick={() => r.id && opened(String(r.id))}
      >
        Open
      </a>
    ) : null;
  return (
    <>
      <PortalSection title="Find a resource">
        <form
          className="mb-3 flex max-w-xl gap-2"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            setApplied(q.trim());
          }}
        >
          <input
            className="input w-full"
            aria-label="Search resources"
            placeholder="Search guides, tutoring, funding…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <button className="btn-primary">Search</button>
        </form>
        <Notice msg={act.msg} err={act.err} />
        <Loaded q={cat}>
          {(d) => (
            <Records
              rows={asRows(d, "items").length ? asRows(d, "items") : asRows(d)}
              skip={["tags", "audience", "body", "url"]}
              empty={<p className="text-sm text-ink/70">Nothing matched.</p>}
              actions={(r) => (
                <>
                  {link(r)}
                  <button
                    type="button"
                    className="text-sm underline"
                    onClick={() =>
                      void act.run(
                        `/registry-wel41/catalogue/${String(r.id)}/rate`,
                        "POST",
                        { helpful: true },
                        "Thanks for the feedback.",
                      )
                    }
                  >
                    Helpful
                  </button>
                  <button
                    type="button"
                    className="text-sm underline"
                    onClick={() =>
                      void act.run(
                        `/registry-wel41/catalogue/${String(r.id)}/rate`,
                        "POST",
                        { helpful: false },
                        "Thanks, we will improve it.",
                      )
                    }
                  >
                    Not helpful
                  </button>
                </>
              )}
            />
          )}
        </Loaded>
      </PortalSection>
      <PortalSection title="Study skills">
        <Loaded q={skills}>
          {(d) => (
            <Records
              rows={asRows(d)}
              skip={["tags", "audience", "body", "url"]}
              actions={link}
              empty={<p className="text-sm text-ink/70">No study-skills material yet.</p>}
            />
          )}
        </Loaded>
      </PortalSection>
      <PortalSection title="Getting ready for exams">
        <Loaded q={prep}>
          {(d) => (
            <Records
              rows={asRows(d)}
              skip={["tags", "audience", "body", "url"]}
              actions={link}
              empty={<p className="text-sm text-ink/70">No exam-preparation material yet.</p>}
            />
          )}
        </Loaded>
      </PortalSection>
    </>
  );
}

function Messages() {
  const thread = useGet<unknown>("/registry-wel41/messages/thread");
  const act = useAction(thread.reload);
  const [body, setBody] = useState("");
  return (
    <PortalSection title="Private messages with student support">
      <Loaded q={thread}>
        {(d) => (
          <Records
            rows={asRows(d, "messages").length ? asRows(d, "messages") : asRows(d)}
            skip={["subjectKind", "readAt", "fromId", "toId"]}
            headKeys={["body", "message"]}
            empty={<p className="text-sm text-ink/70">No messages yet.</p>}
          />
        )}
      </Loaded>
      <form
        className="mt-4 max-w-2xl space-y-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await act.run("/registry-wel41/messages", "POST", { body }, "Sent.")) setBody("");
        }}
      >
        <Row label="Write a message">
          {(id) => (
            <textarea
              id={id}
              className="input w-full"
              rows={3}
              required
              maxLength={4000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          )}
        </Row>
        <Notice msg={act.msg} err={act.err} />
        <button className="btn-primary disabled:opacity-50" disabled={act.busy || !body.trim()}>
          Send
        </button>
        <p className="text-xs text-ink/60">
          For a problem that needs a reply from a specific office, use{" "}
          <Link to="/student/support" className="underline">
            Support tickets
          </Link>
          .
        </p>
      </form>
    </PortalSection>
  );
}

export default function StudentSupportWellbeing() {
  const userName = useCurrentUserName();
  const [tab, setTab] = useState("help");
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Support and wellbeing</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        Ask for counselling or an adjustment, book a talk with staff, report what is making study
        hard, find guides, and message support.
      </p>
      <div className="mt-4">
        <Tabs tabs={TABS} value={tab} onChange={setTab} label="Support and wellbeing" />
      </div>
      <TabPanel id={tab}>
        {tab === "help" && <Help />}
        {tab === "talk" && <Talk />}
        {tab === "study" && <Study />}
        {tab === "guides" && <Guides />}
        {tab === "msg" && <Messages />}
      </TabPanel>
      <RelatedTools area="support" />
    </PortalShell>
  );
}
