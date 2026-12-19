import SupportNoticesBanner from "../../components/portal/SupportNoticesBanner"; // A31 SUP033
import { useUnsavedChanges } from "../../lib/useUnsavedChanges"; // A40 UX009
import { useFormDraft } from "../../lib/useFormDraft"; // A40 UX022
import TicketAttachments from "../../components/support/TicketAttachments"; // A38 SUP009
import { FormEvent, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { useEffect } from "react";
import FormField from "../../components/portal/FormField"; // A30 UX004
import { splitServerError } from "../../lib/field-errors";
import SupportKbSearch from "../../components/portal/SupportKbSearch"; // A30 SUP022
import { LoadingState } from "../../components/portal/StateViews"; // A25 (UX005)

const links = [
  { to: "/student/dashboard", label: "Dashboard" },
  { to: "/student/profile", label: "My Profile" },
  { to: "/student/id-card", label: "Digital ID" },
  { to: "/student/roadmap", label: "Programme Roadmap" },
  { to: "/student/courses", label: "My Courses" },
  { to: "/student/assignments", label: "Assignment Centre" },
  { to: "/student/exams", label: "Assessment Centre" },
  { to: "/student/alerts", label: "Academic Alerts" },
  { to: "/student/notebook", label: "Knowledge Notebook" },
  { to: "/student/portfolio", label: "Digital Portfolio" },
  { to: "/student/advisor", label: "AI Study Advisor" },
  { to: "/student/letters", label: "Official Letters" },
  { to: "/student/receipts", label: "Payment Receipts" },
  { to: "/student/research", label: "Research Workspace" },
  { to: "/student/messages", label: "Messages & Office Hours" },
  { to: "/student/forums", label: "Discussion Forums" },
  { to: "/student/timetable", label: "Timetable" },
  { to: "/student/attendance", label: "Attendance" },
  { to: "/student/achievements", label: "Achievements" },
  { to: "/student/library", label: "Digital Library" },
  { to: "/student/tutor", label: "AI Tutor" },
  { to: "/student/career", label: "Career Services" },
  { to: "/student/job-matches", label: "Job Matches" },
  { to: "/student/simulation", label: "Business Simulation Lab" },
  { to: "/student/virtual-lab", label: "Virtual Business Lab" },
  { to: "/student/viva", label: "AI Viva Practice" },
  { to: "/student/passport", label: "Competency Passport" },
  { to: "/student/grades", label: "Grades & Transcript" },
  { to: "/student/appeals", label: "Appeals" },
  { to: "/student/fees", label: "Fees" },
  { to: "/student/attachment", label: "Industrial Attachment" },
  { to: "/student/graduation", label: "Graduation Status" },
  { to: "/student/wellbeing", label: "Counselling & Support" },
  { to: "/student/events", label: "Clubs & Events" },
  { to: "/student/support", label: "Support" },
  { to: "/student/accessibility", label: "Accessibility Settings" },
  { to: "/student/credit-transfer", label: "Credit Transfer" },
  { to: "/student/tutor-sessions", label: "Tutor Session History" },
];

const faqs = [
  {
    q: "How do I obtain an official transcript?",
    a: "Go to Grades & Transcript and select 'Request official transcript'. It's issued once fees are cleared.",
  },
  {
    q: "How do I appeal a grade?",
    a: "Message your trainer first; if unresolved within 5 days, raise a ticket here tagged 'Academic appeal'.",
  },
  {
    q: "When is registration for next semester?",
    a: "Check the announcement banner on your dashboard — dates are published there first.",
  },
];

type Mine = {
  id: string;
  categoryLabel: string;
  subject: string;
  status: string;
  statusLabel: string;
  createdAt: string;
  rating: number | null;
  canRate: boolean;
};
const CATEGORIES = [
  ["learning_support", "Learning support"],
  ["technical", "Technical problem"],
  ["academic_appeal", "Academic appeal"],
  ["other", "Other"],
] as const;

export default function StudentSupport() {
  const userName = useCurrentUserName();
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [category, setCategory] = useState<string>("learning_support");
  const [courseId, setCourseId] = useState("");
  const [courses, setCourses] = useState<{ courseId: string; title: string }[]>([]);
  const [mine, setMine] = useState<Mine[] | null>(null);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState(() => crypto.randomUUID()); // one key per submission attempt: a double click replays the first result
  // A16 (SUP007) — the conversation on one of my tickets
  const [openId, setOpenId] = useState<string | null>(null);
  const [thread, setThread] = useState<{
    ticket: { body: string; resolutionNote: string | null; status: string };
    messages: { id: string; fromStaff: boolean; body: string; createdAt: string }[];
  } | null>(null);
  const [reply, setReply] = useState("");
  // A39 SUP028/SUP029 — duplicate prompt before submit, and "make confidential"
  const [dups, setDups] = useState<
    { id: string; subject: string; yours: boolean; status: string }[] | null
  >(null);
  const [confidential, setConfidential] = useState(false);
  useUnsavedChanges(!sent && !!(subject || body));
  const draftStore = useFormDraft<{ subject: string; body: string }>("student-support");
  useEffect(() => {
    const d = draftStore.restore();
    if (d?.subject) setSubject(d.subject);
    if (d?.body) setBody(d.body);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    draftStore.save({ subject, body });
  }, [subject, body]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadMine = () =>
    apiFetch<Mine[]>("/support/tickets/mine")
      .then(setMine)
      .catch(() => setMine([]));
  useEffect(() => {
    loadMine();
    apiFetch<{ courseId: string; title: string }[]>("/me/courses")
      .then(setCourses)
      .catch(() => undefined);
  }, []);

  async function handleSubmit(e: FormEvent, skipDuplicateCheck = false) {
    e.preventDefault();
    setError(null);
    try {
      if (!skipDuplicateCheck) {
        const found = await apiFetch<
          { id: string; subject: string; yours: boolean; status: string }[]
        >("/registry-sup37/duplicates/check", {
          method: "POST",
          body: JSON.stringify({ subject, body, category, ...(courseId ? { courseId } : {}) }),
        }).catch(() => []);
        if (found.length > 0) {
          setDups(found);
          return;
        } // SUP028: show what already exists before creating another
      }
      setDups(null);
      draftStore.clear();
      const created = await apiFetch<{ id?: string }>("/support/tickets", {
        method: "POST",
        headers: { "Idempotency-Key": key },
        body: JSON.stringify({ subject, body, category, ...(courseId ? { courseId } : {}) }),
      });
      if (confidential && created?.id)
        await apiFetch(`/registry-sup37/tickets/${created.id}/privacy`, {
          method: "POST",
          body: JSON.stringify({
            confidential: true,
            allowedUserIds: [],
            reason: "Marked confidential by the learner when raising the ticket.",
          }),
        });
      setConfidential(false);
      setSent(true);
      setSubject("");
      setBody("");
      setKey(crypto.randomUUID());
      loadMine();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit your ticket.");
    }
  }

  function loadThread(id: string) {
    apiFetch<NonNullable<typeof thread>>(`/support/tickets/mine/${id}`)
      .then(setThread)
      .catch((e) => setError(e instanceof Error ? e.message : "Could not open the ticket."));
  }
  function toggle(id: string) {
    if (openId === id) {
      setOpenId(null);
      setThread(null);
      return;
    }
    setOpenId(id);
    setThread(null);
    setReply("");
    loadThread(id);
  }
  async function sendReply(id: string) {
    setError(null);
    try {
      await apiFetch(`/support/tickets/mine/${id}/messages`, {
        method: "POST",
        body: JSON.stringify({ body: reply }),
      });
      setReply("");
      loadMine();
      loadThread(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send your message.");
    }
  }

  async function rate(id: string, rating: number) {
    try {
      await apiFetch(`/support/tickets/${id}/rating`, {
        method: "POST",
        body: JSON.stringify({ rating }),
      });
      loadMine();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save your rating.");
    }
  }

  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Support</h1>
      <SupportNoticesBanner />

      <div className="mt-8">
        <PortalSection title="Search help articles">
          <SupportKbSearch />
        </PortalSection>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <PortalSection title="Frequently asked">
          <div className="divide-y divide-line">
            {faqs.map((f) => (
              <details key={f.q} className="py-3">
                <summary className="cursor-pointer text-sm font-medium">{f.q}</summary>
                <p className="mt-2 text-sm text-ink/65">{f.a}</p>
              </details>
            ))}
          </div>
        </PortalSection>

        <PortalSection title="Raise a ticket">
          {sent && (
            <p className="mb-3 flex items-center gap-2 text-sm text-forest">
              <Badge tone="ok">Sent</Badge> It is listed below; its status updates there.
            </p>
          )}
          <form onSubmit={handleSubmit} className="space-y-4">
            <label className="block">
              <span className="text-sm font-medium text-ink/80">What do you need help with?</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="input mt-1.5"
              >
                {CATEGORIES.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            {courses.length > 0 && (
              <label className="block">
                <span className="text-sm font-medium text-ink/80">Course (optional)</span>
                <select
                  value={courseId}
                  onChange={(e) => setCourseId(e.target.value)}
                  className="input mt-1.5"
                >
                  <option value="">Not about one course</option>
                  {courses.map((c) => (
                    <option key={c.courseId} value={c.courseId}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {(() => {
              const where = splitServerError(error, {
                subject: ["subject"],
                body: ["details", "body"],
              });
              return (
                <>
                  <FormField
                    id="ticket-subject"
                    label="Subject"
                    required
                    error={where.field === "subject" ? (error ?? undefined) : undefined}
                  >
                    {(f) => (
                      <input
                        {...f}
                        required
                        maxLength={200}
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                        className="input mt-1.5"
                      />
                    )}
                  </FormField>
                  <FormField
                    id="ticket-body"
                    label="Details"
                    required
                    error={where.field === "body" ? (error ?? undefined) : undefined}
                  >
                    {(f) => (
                      <textarea
                        {...f}
                        required
                        rows={4}
                        maxLength={5000}
                        value={body}
                        onChange={(e) => setBody(e.target.value)}
                        className="input mt-1.5"
                      />
                    )}
                  </FormField>
                  {where.form && (
                    <p role="alert" className="text-xs text-navy-dark">
                      {where.form}
                    </p>
                  )}
                </>
              );
            })()}
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={confidential}
                onChange={(e) => setConfidential(e.target.checked)}
                className="mt-1"
              />
              <span>
                <span className="font-medium text-ink/80">Make this confidential</span>
                <br />
                <span className="text-ink/60">
                  Only the staff member handling it, a counsellor and the principal will be able to
                  read it.
                </span>
              </span>
            </label>
            {dups && dups.length > 0 && (
              <div role="alert" className="rounded-sm border border-navy/20 bg-white p-3 text-sm">
                <p className="font-medium">This looks like a request that already exists:</p>
                <ul className="mt-1 list-disc pl-5">
                  {dups.map((d) => (
                    <li key={d.id}>
                      {d.subject}{" "}
                      <span className="text-ink/60">
                        ({d.yours ? `your ticket, ${d.status}` : "asked by another learner"})
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-ink/70">
                  Check "My requests" below first. If yours is different, send it anyway.
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={(e) => void handleSubmit(e as unknown as FormEvent, true)}
                  >
                    Submit anyway
                  </button>
                  <button
                    type="button"
                    className="rounded-sm border border-navy/30 px-3 py-1.5"
                    onClick={() => setDups(null)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
            <button type="submit" className="btn-primary w-full justify-center">
              Submit ticket
            </button>
          </form>
        </PortalSection>
      </div>

      <div className="mt-6">
        <PortalSection title="My requests">
          {mine && mine.length === 0 && (
            <p className="text-sm text-ink/50">You have not raised any tickets.</p>
          )}
          <ul className="divide-y divide-line">
            {mine?.map((t) => (
              <li key={t.id} className="py-3 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <button
                      type="button"
                      onClick={() => toggle(t.id)}
                      className="text-left font-medium underline-offset-2 hover:underline"
                    >
                      {t.subject}
                    </button>
                    <p className="text-xs text-ink/50">
                      {t.categoryLabel} · {new Date(t.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="text-right">
                    <Badge
                      tone={
                        t.status === "resolved"
                          ? "ok"
                          : t.status === "escalated"
                            ? "warn"
                            : "neutral"
                      }
                    >
                      {t.statusLabel}
                    </Badge>
                    {t.rating != null && (
                      <p className="mt-1 text-xs text-ink/50">You rated it {t.rating}/5</p>
                    )}
                    {t.canRate && (
                      <span className="mt-1 flex justify-end gap-1">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button
                            key={n}
                            type="button"
                            aria-label={`Rate ${n} out of 5`}
                            onClick={() => rate(t.id, n)}
                            className="border border-line px-1.5 text-xs"
                          >
                            {n}
                          </button>
                        ))}
                      </span>
                    )}
                  </div>
                </div>
                {openId === t.id && (
                  <div className="mt-3 rounded-sm bg-navy/[0.03] p-3">
                    {!thread && <LoadingState label="Loading…" />}
                    {thread && (
                      <>
                        <p className="whitespace-pre-wrap text-ink/70">{thread.ticket.body}</p>
                        <ul className="mt-3 space-y-2">
                          {thread.messages.map((m) => (
                            <li
                              key={m.id}
                              className={`rounded-sm p-2 text-xs ${m.fromStaff ? "bg-navy/[0.06]" : "bg-white"}`}
                            >
                              <span className="font-medium">{m.fromStaff ? "Support" : "You"}</span>{" "}
                              · {new Date(m.createdAt).toLocaleString()}
                              <p className="mt-1 whitespace-pre-wrap text-sm">{m.body}</p>
                            </li>
                          ))}
                        </ul>
                        {thread.ticket.resolutionNote && (
                          <p className="mt-3 text-xs text-ink/70">
                            <span className="font-medium">How it was resolved:</span>{" "}
                            {thread.ticket.resolutionNote}
                          </p>
                        )}
                        <div className="mt-3 space-y-2">
                          <textarea
                            aria-label="Reply"
                            value={reply}
                            onChange={(e) => setReply(e.target.value)}
                            rows={2}
                            maxLength={5000}
                            className="input w-full"
                            placeholder={
                              thread.ticket.status === "resolved"
                                ? "Not solved? Reply to reopen this ticket"
                                : "Add more details"
                            }
                          />
                          <button
                            type="button"
                            disabled={!reply.trim()}
                            onClick={() => sendReply(t.id)}
                            className="rounded-sm bg-navy px-3 py-1.5 text-xs text-paper disabled:opacity-50"
                          >
                            Send
                          </button>
                        </div>
                        <TicketAttachments ticketId={t.id} /> {/* A38 SUP009 */}
                      </>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
