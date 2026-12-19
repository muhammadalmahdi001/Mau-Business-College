// A59 REG002–REG016 — the regulatory register workspace for quality, registry and the principal: everything about one regulatory requirement in one place
// (where it comes from, how it changed, whether it applies, who owns and reviews it, when it was last reviewed and signed off), plus a board of what needs attention across all of them.
// Real routes: GET /compliance (the requirements), and under /registry-reg37: citations (GET|POST /requirements/:id/citations, POST /citations/:id/verify, DELETE /citations/:id, GET /citations/gaps),
// versions (GET|POST /requirements/:id/versions, GET …/versions/compare), applicability (GET|POST /requirements/:id/applicability, GET /applicability), owners (GET|POST /requirements/:id/owners,
// POST /requirements/:id/owner/transfer, POST /owners/:id/release, GET /my-requirements, GET /owner-gaps), reviews (GET /review-schedule, POST /requirements/:id/next-review, GET /requirements/:id/suggest-review,
// POST /review-reminders/send, GET|POST /requirements/:id/reviews, GET /reviews/recent), sign-off (GET /reviews/awaiting-sign-off, POST /reviews/:id/sign-off|revoke-sign-off, GET /requirements/:id/sign-offs).
import { useMemo, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  Check,
  Field,
  Figure,
  FigureRow,
  SearchBox,
  TwoStep,
  plural,
  useCall,
  useFilter,
} from "../../components/portal/ui56";
import { Pick } from "../../components/portal/ui52";
import {
  Banner,
  DataTable,
  PageHeader,
  Segmented,
  ToneBadge,
  asArr,
  bool,
  downloadFrom,
  label,
  num,
  rec,
  str,
  usePersisted,
  type Rec,
} from "../../components/portal/ui57";
import { Explain, PersonPicker, Timeline, useDirectory } from "../../components/portal/ui58";
import {
  Go,
  ItemList,
  NoteBox,
  Options,
  Panel,
  Tally,
  daysUntil,
  dayOf,
  idOf,
  pick,
  stampOf,
  whoIs,
} from "../../components/portal/ui59";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

const B = "/registry-reg37";
const TABS = [
  { id: "board", label: "What needs attention" },
  { id: "one", label: "One requirement" },
  { id: "mine", label: "My requirements" },
];
const ONE_TABS = [
  { id: "cite", label: "Source" },
  { id: "ver", label: "Versions" },
  { id: "apply", label: "Does it apply?" },
  { id: "owner", label: "Owners" },
  { id: "review", label: "Reviews" },
];
const CITE_KINDS = [
  { id: "clause", label: "A clause" },
  { id: "section", label: "A section" },
  { id: "page", label: "A page" },
  { id: "url", label: "A web address" },
];
const APPLY = [
  { id: "applicable" as const, label: "Applies to us", note: "We must comply." },
  {
    id: "not_applicable" as const,
    label: "Does not apply",
    note: "A reason is needed so an inspector can see why.",
  },
  {
    id: "conditional" as const,
    label: "Applies in some cases",
    note: "Say which parts of the college it applies to.",
  },
  {
    id: "under_review" as const,
    label: "Still being decided",
    note: "Shown as undecided on the board.",
  },
];
const APPLY_WORDS: Record<string, string> = {
  applicable: "Applies",
  not_applicable: "Does not apply",
  conditional: "Applies in some cases",
  under_review: "Being decided",
};
const OWNER_KINDS = [
  { id: "owner", label: "Owner — answers for it" },
  { id: "reviewer", label: "Reviewer — checks the owner’s work" },
  { id: "backup", label: "Backup — covers when the owner is away" },
];
const OUTCOMES = [
  {
    id: "confirmed" as const,
    label: "Confirmed — nothing has changed",
    note: "The requirement and our response still stand.",
  },
  {
    id: "updated" as const,
    label: "Updated — we changed something",
    note: "Say what changed in the notes.",
  },
  {
    id: "issue_found" as const,
    label: "Issue found — we are not compliant",
    note: "This raises it on the board.",
  },
];
const OUTCOME_WORDS: Record<string, string> = {
  confirmed: "Confirmed",
  updated: "Updated",
  issue_found: "Issue found",
};

type Req = {
  id: string;
  regulator: string;
  category: string;
  requirement: string;
  mandatory: boolean;
  status: string;
  nextReviewDue: string;
};
const toReq = (r: Rec): Req => ({
  id: str(r.id),
  regulator: str(r.regulator),
  category: str(r.category),
  requirement: str(r.requirement),
  mandatory: bool(r.mandatory),
  status: str(r.status),
  nextReviewDue: str(r.nextReviewDue),
});
const shortReq = (r: Req | undefined) =>
  r ? `${r.regulator}: ${r.requirement}`.slice(0, 110) : "";

/* ---------- board ---------- */
function BoardTab({ onOpen }: { onOpen: (id: string) => void }) {
  const app = useGet<unknown>(`${B}/applicability`);
  const sched = useGet<unknown>(`${B}/review-schedule`);
  const gaps = useGet<unknown>(`${B}/citations/gaps`);
  const og = useGet<unknown>(`${B}/owner-gaps`);
  const sign = useGet<unknown>(`${B}/reviews/awaiting-sign-off`);
  const recent = useGet<unknown>(`${B}/reviews/recent?days=90`);
  const act = useAction(() => {
    sign.reload();
    sched.reload();
  });
  const remind = useCall<Rec>();
  const [open, setOpen] = useState("");
  const [err, setErr] = useState("");
  const a = rec(app.data);
  const due = asArr<Rec>(sched.data, "rows", "schedule", "items");
  const overdue = due.filter((r) => (daysUntil(r.nextReviewDue ?? r.next ?? r.dueAt) ?? 1) < 0);
  const cg = asArr<Rec>(gaps.data, "rows", "gaps", "requirements");
  const ogs = asArr<Rec>(og.data, "rows", "gaps", "requirements");
  const waiting = asArr<Rec>(sign.data, "rows", "reviews", "items");
  const rec90 = asArr<Rec>(recent.data, "rows", "reviews", "items");
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Requirements" value={num(a.total)} />
        <Figure
          label="Not yet decided"
          value={num(a.under_review)}
          tone={num(a.under_review) ? "warn" : "ok"}
        />
        <Figure
          label="Mandatory and undecided"
          value={num(a.undecidedMandatory)}
          tone={num(a.undecidedMandatory) ? "danger" : "ok"}
        />
        <Figure
          label="Decisions over a year old"
          value={num(a.staleDecisions)}
          tone={num(a.staleDecisions) ? "warn" : "ok"}
        />
      </FigureRow>
      <FigureRow>
        <Figure
          label="Reviews overdue"
          value={overdue.length}
          tone={overdue.length ? "danger" : "ok"}
        />
        <Figure label="No source cited" value={cg.length} tone={cg.length ? "warn" : "ok"} />
        <Figure label="No owner" value={ogs.length} tone={ogs.length ? "danger" : "ok"} />
        <Figure
          label="Reviews to sign off"
          value={waiting.length}
          tone={waiting.length ? "warn" : "ok"}
        />
      </FigureRow>
      <Panel
        title="Reviews to sign off"
        note="A review counts as complete once someone other than the reviewer signs it off."
      >
        <Loaded q={sign}>
          {() => (
            <ItemList
              rows={waiting}
              empty="Nothing is waiting for sign-off."
              title={(r) =>
                shortReq({
                  id: "",
                  regulator: pick(r, "regulator"),
                  category: "",
                  requirement: pick(r, "requirement", "title"),
                  mandatory: false,
                  status: "",
                  nextReviewDue: "",
                })
              }
              status={(r) => str(r.outcome)}
              meta={(r) => [
                { k: "Reviewed by", v: whoIs(r, "reviewerName", "reviewedByName") },
                { k: "On", v: stampOf(r.createdAt ?? r.reviewedAt) },
                { k: "Outcome", v: OUTCOME_WORDS[str(r.outcome)] ?? "" },
              ]}
              body={(r) => <p className="whitespace-pre-wrap text-ink/80">{pick(r, "notes")}</p>}
              actions={(r) =>
                open === idOf(r) ? (
                  <div className="w-full border-t border-line pt-2">
                    <NoteBox
                      labelText="Your sign-off statement"
                      submit="Sign off this review"
                      min={15}
                      busy={act.busy}
                      hint="For example: I have read the notes and the evidence and agree with the outcome."
                      onSubmit={async (t) => {
                        await act.run(
                          `${B}/reviews/${idOf(r)}/sign-off`,
                          "POST",
                          { statement: t },
                          "Signed off.",
                        );
                        setOpen("");
                      }}
                    />
                  </div>
                ) : (
                  <>
                    <Go onClick={() => setOpen(idOf(r))}>Sign off</Go>
                    {str(r.requirementId) && (
                      <Go quiet onClick={() => onOpen(str(r.requirementId))}>
                        Open the requirement
                      </Go>
                    )}
                  </>
                )
              }
            />
          )}
        </Loaded>
        <Notice msg={act.msg} err={act.err} />
      </Panel>
      <Panel
        title="Review schedule"
        action={
          <div className="flex flex-wrap gap-2">
            <Go
              quiet
              onClick={() => {
                setErr("");
                downloadFrom(`${B}/review-schedule.ics`, "regulatory-reviews.ics").catch(
                  (e: Error) => setErr(e.message),
                );
              }}
            >
              Add to my calendar
            </Go>
            <Go
              quiet
              busy={remind.busy}
              onClick={() => void remind.call(`${B}/review-reminders/send`, "POST")}
            >
              Send reminders now
            </Go>
          </div>
        }
      >
        {err && (
          <p role="alert" className="text-sm text-red-700">
            {err}
          </p>
        )}
        {remind.data && (
          <Banner tone="ok">{plural(num(remind.data.sent), "reminder")} sent to owners.</Banner>
        )}
        {remind.err && (
          <p role="alert" className="text-sm text-red-700">
            {remind.err}
          </p>
        )}
        <Loaded q={sched}>
          {() => (
            <ItemList
              rows={[...due]
                .sort(
                  (x, y) =>
                    (daysUntil(x.nextReviewDue ?? x.next ?? x.dueAt) ?? 9999) -
                    (daysUntil(y.nextReviewDue ?? y.next ?? y.dueAt) ?? 9999),
                )
                .slice(0, 25)}
              empty="No reviews are scheduled."
              tone={(r) =>
                (daysUntil(r.nextReviewDue ?? r.next ?? r.dueAt) ?? 1) < 0 ? "danger" : undefined
              }
              title={(r) =>
                `${pick(r, "regulator")}: ${pick(r, "requirement", "title")}`.slice(0, 110)
              }
              status={(r) =>
                (daysUntil(r.nextReviewDue ?? r.next ?? r.dueAt) ?? 1) < 0 ? "overdue" : "scheduled"
              }
              meta={(r) => [
                { k: "Due", v: dayOf(r.nextReviewDue ?? r.next ?? r.dueAt) },
                { k: "Owner", v: whoIs(r, "ownerName") },
              ]}
              actions={(r) =>
                str(r.requirementId ?? r.id) !== "" && (
                  <Go quiet onClick={() => onOpen(str(r.requirementId) || idOf(r))}>
                    Open
                  </Go>
                )
              }
            />
          )}
        </Loaded>
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Requirements without an owner">
          <Loaded q={og}>
            {() => (
              <ItemList
                rows={ogs.slice(0, 15)}
                empty="Every requirement has an owner."
                title={(r) => `${pick(r, "regulator")}: ${pick(r, "requirement")}`.slice(0, 100)}
                status={(r) => (bool(r.mandatory) ? "mandatory" : "")}
                actions={(r) => (
                  <Go quiet onClick={() => onOpen(idOf(r))}>
                    Assign
                  </Go>
                )}
              />
            )}
          </Loaded>
        </Panel>
        <Panel title="Requirements with no source cited">
          <Loaded q={gaps}>
            {() => (
              <ItemList
                rows={cg.slice(0, 15)}
                empty="Every requirement cites its source."
                title={(r) => `${pick(r, "regulator")}: ${pick(r, "requirement")}`.slice(0, 100)}
                status={(r) => (bool(r.mandatory) ? "mandatory" : "")}
                actions={(r) => (
                  <Go quiet onClick={() => onOpen(idOf(r))}>
                    Add source
                  </Go>
                )}
              />
            )}
          </Loaded>
        </Panel>
      </div>
      <Panel title="Reviews in the last 90 days">
        <Loaded q={recent}>
          {() => (
            <Timeline
              items={rec90
                .slice(0, 15)
                .map((r, i) => ({
                  id: idOf(r) || String(i),
                  at: str(r.createdAt ?? r.reviewedAt),
                  title: `${OUTCOME_WORDS[str(r.outcome)] ?? label(str(r.outcome))} — ${pick(r, "requirement", "title").slice(0, 80)}`,
                  note: pick(r, "notes"),
                  tone:
                    str(r.outcome) === "issue_found"
                      ? "danger"
                      : str(r.outcome) === "updated"
                        ? "warn"
                        : "ok",
                }))}
              empty="No reviews were recorded in this period."
            />
          )}
        </Loaded>
      </Panel>
    </div>
  );
}

/* ---------- one requirement: source ---------- */
function CiteTab({ id }: { id: string }) {
  const q = useGet<unknown>(`${B}/requirements/${id}/citations`, [id]);
  const act = useAction(q.reload);
  const [kind, setKind] = useState("clause");
  const [reference, setReference] = useState("");
  const [doc, setDoc] = useState("");
  const [version, setVersion] = useState("");
  const [quote, setQuote] = useState("");
  const [url, setUrl] = useState("");
  const add = useAction(() => {
    q.reload();
    setReference("");
    setQuote("");
    setUrl("");
  });
  const rows = asArr<Rec>(q.data, "rows", "citations");
  return (
    <div className="space-y-4">
      <Explain title="Why cite the source">
        An inspector will ask where each requirement comes from. A citation names the document, its
        version and the clause, so anyone can check the wording against the original.
      </Explain>
      <Panel title="Where this comes from">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No source has been cited for this requirement."
              title={(r) =>
                `${pick(r, "document")} (version ${pick(r, "version")}) — ${label(pick(r, "kind"))} ${pick(r, "reference")}`
              }
              status={(r) => (r.verifiedAt ? "verified" : "unchecked")}
              meta={(r) => [
                { k: "Verified by", v: whoIs(r, "verifiedByName") },
                { k: "On", v: r.verifiedAt ? dayOf(r.verifiedAt) : "" },
              ]}
              body={(r) => (
                <>
                  {pick(r, "quote") && (
                    <blockquote className="border-l-4 border-line pl-2 text-ink/80">
                      {pick(r, "quote")}
                    </blockquote>
                  )}
                  {pick(r, "url") && (
                    <a
                      className="break-all text-navy underline"
                      href={pick(r, "url")}
                      target="_blank"
                      rel="noreferrer noopener"
                    >
                      {pick(r, "url")}
                    </a>
                  )}
                </>
              )}
              actions={(r) => (
                <>
                  {!r.verifiedAt && (
                    <Go
                      quiet
                      onClick={() =>
                        void act.run(
                          `${B}/citations/${idOf(r)}/verify`,
                          "POST",
                          undefined,
                          "Marked as checked against the original.",
                        )
                      }
                    >
                      I checked it against the original
                    </Go>
                  )}
                  <TwoStep
                    danger
                    label="Remove"
                    sure="Yes, remove"
                    onYes={() =>
                      void act.run(`${B}/citations/${idOf(r)}`, "DELETE", undefined, "Removed.")
                    }
                  />
                </>
              )}
            />
          )}
        </Loaded>
        <Notice msg={act.msg} err={act.err} />
      </Panel>
      <Panel title="Add a source">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Document"
            value={doc}
            onChange={setDoc}
            max={160}
            placeholder="For example: TVETA Standards 2023"
            required
          />
          <Field label="Version or date" value={version} onChange={setVersion} max={40} required />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Pick label="Points to" value={kind} onChange={setKind} options={CITE_KINDS} />
          <Field
            label={kind === "url" ? "Address" : "Which one"}
            value={reference}
            onChange={setReference}
            max={120}
            placeholder={kind === "clause" ? "4.2.1" : undefined}
            required
          />
        </div>
        <Field
          label="Exact wording (optional)"
          value={quote}
          onChange={setQuote}
          area
          rows={3}
          max={1000}
        />
        <Field
          label="Link to the document (optional)"
          value={url}
          onChange={setUrl}
          type="url"
          placeholder="https://…"
        />
        <Go
          busy={add.busy}
          disabled={!doc.trim() || !version.trim() || !reference.trim()}
          onClick={() =>
            void add.run(
              `${B}/requirements/${id}/citations`,
              "POST",
              {
                kind,
                reference: reference.trim(),
                document: doc.trim(),
                version: version.trim(),
                quote: quote.trim() || undefined,
                url: url.trim() || undefined,
              },
              "Source added.",
            )
          }
        >
          Add source
        </Go>
        <Notice msg={add.msg} err={add.err} />
      </Panel>
    </div>
  );
}

/* ---------- versions ---------- */
function VerTab({ id }: { id: string }) {
  const q = useGet<unknown>(`${B}/requirements/${id}/versions`, [id]);
  const note = useAction(q.reload);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const diff = useCall<unknown>();
  const rows = asArr<Rec>(q.data, "rows", "versions");
  const d = rec(diff.data);
  const changes = asArr<Rec>(d, "changes", "fields", "diff");
  return (
    <div className="space-y-4">
      <Panel
        title="History of this requirement"
        note="A new version is recorded automatically when the wording, whether it is mandatory, its source version or its start date changes."
      >
        <Loaded q={q}>
          {() => (
            <Timeline
              items={rows.map((r, i) => ({
                id: idOf(r) || String(i),
                at: str(r.createdAt ?? r.at),
                title: `Version ${num(r.version)}`,
                note: pick(r, "note", "summary"),
              }))}
              empty="Only the original version exists."
            />
          )}
        </Loaded>
      </Panel>
      <Panel title="Record a change you made elsewhere">
        <NoteBox
          labelText="What changed and why"
          submit="Record a new version"
          min={10}
          busy={note.busy}
          onSubmit={(t) =>
            note
              .run(`${B}/requirements/${id}/versions`, "POST", { note: t }, "New version recorded.")
              .then(() => undefined)
          }
        />
        <Notice msg={note.msg} err={note.err} />
      </Panel>
      {rows.length > 1 && (
        <Panel title="Compare two versions">
          <div className="grid gap-3 sm:grid-cols-2">
            <Pick
              label="Older"
              value={from}
              onChange={setFrom}
              options={rows.map((r) => ({
                id: str(r.version),
                label: `Version ${num(r.version)}`,
              }))}
              none="Choose…"
            />
            <Pick
              label="Newer"
              value={to}
              onChange={setTo}
              options={rows.map((r) => ({
                id: str(r.version),
                label: `Version ${num(r.version)}`,
              }))}
              none="Choose…"
            />
          </div>
          <Go
            busy={diff.busy}
            disabled={!from || !to || from === to}
            onClick={() =>
              void diff.call(`${B}/requirements/${id}/versions/compare?from=${from}&to=${to}`)
            }
          >
            Show what changed
          </Go>
          {diff.err && (
            <p role="alert" className="text-sm text-red-700">
              {diff.err}
            </p>
          )}
          {diff.data !== null &&
            (changes.length ? (
              <DataTable
                caption="What changed between versions"
                rows={changes}
                rowKey={(_r, i) => String(i)}
                columns={[
                  { key: "f", head: "What", cell: (r) => label(pick(r, "field", "name")) },
                  { key: "a", head: "Before", cell: (r) => str(r.from ?? r.before) },
                  { key: "b", head: "After", cell: (r) => str(r.to ?? r.after) },
                ]}
              />
            ) : (
              <p className="text-sm text-ink/60">No difference between these two versions.</p>
            ))}
        </Panel>
      )}
    </div>
  );
}

/* ---------- applicability ---------- */
function ApplyTab({ id }: { id: string }) {
  const q = useGet<unknown>(`${B}/requirements/${id}/applicability`, [id]);
  const [status, setStatus] = useState<
    "applicable" | "not_applicable" | "conditional" | "under_review"
  >("applicable");
  const [reason, setReason] = useState("");
  const [parts, setParts] = useState("");
  const save = useAction(q.reload);
  const cur = rec(q.data);
  const needReason = status !== "applicable" && status !== "under_review";
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {() => (
          <Panel title="Current decision">
            {str(cur.status) ? (
              <Tally
                items={[
                  {
                    k: "Decision",
                    v: APPLY_WORDS[str(cur.status)] ?? label(str(cur.status)),
                    tone: str(cur.status) === "applicable" ? "ok" : undefined,
                  },
                  { k: "Decided", v: cur.decidedAt ? dayOf(cur.decidedAt) : "—" },
                  { k: "By", v: whoIs(cur, "decidedByName") || "—" },
                ]}
              />
            ) : (
              <Banner tone="warn">
                No decision has been made. It is shown as “being decided”.
              </Banner>
            )}
            {pick(cur, "reason") && (
              <p className="text-sm text-ink/80">Reason: {pick(cur, "reason")}</p>
            )}
            {asArr<string>(cur.appliesTo).length > 0 && (
              <p className="text-sm text-ink/80">
                Applies to: {asArr<string>(cur.appliesTo).join(", ")}
              </p>
            )}
          </Panel>
        )}
      </Loaded>
      <Panel title="Decide">
        <Options
          labelText="Does this requirement apply to the college?"
          value={status}
          onChange={setStatus}
          options={APPLY}
        />
        {needReason && (
          <Field
            label="Reason"
            value={reason}
            onChange={setReason}
            area
            rows={3}
            max={600}
            hint="At least 15 characters. This is shown to inspectors."
          />
        )}
        {status === "conditional" && (
          <Field
            label="Which parts of the college"
            value={parts}
            onChange={setParts}
            hint="Separate with commas, for example: boarding, ICT programmes."
          />
        )}
        <Go
          busy={save.busy}
          disabled={
            (needReason && reason.trim().length < 15) || (status === "conditional" && !parts.trim())
          }
          onClick={() =>
            void save.run(
              `${B}/requirements/${id}/applicability`,
              "POST",
              {
                status,
                reason: reason.trim() || undefined,
                appliesTo:
                  status === "conditional"
                    ? parts
                        .split(",")
                        .map((p) => p.trim())
                        .filter(Boolean)
                    : undefined,
              },
              "Decision recorded.",
            )
          }
        >
          Record decision
        </Go>
        <Notice msg={save.msg} err={save.err} />
      </Panel>
    </div>
  );
}

/* ---------- owners ---------- */
function OwnerTab({ id }: { id: string }) {
  const q = useGet<unknown>(`${B}/requirements/${id}/owners`, [id]);
  const dir = useDirectory();
  const [user, setUser] = useState("");
  const [kind, setKind] = useState("owner");
  const [to, setTo] = useState("");
  const act = useAction(q.reload);
  const rows = asArr<Rec>(q.data, "rows", "owners");
  const staff = dir.people.filter((p) => p.role !== "STUDENT");
  return (
    <div className="space-y-4">
      <Panel title="Who looks after this requirement">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="Nobody is assigned. Add an owner below."
              tone={(r) => (str(r.kind) === "owner" ? undefined : undefined)}
              title={(r) => whoIs(r, "userName", "fullName") || "Staff member"}
              status={(r) => str(r.kind)}
              meta={(r) => [{ k: "Since", v: dayOf(r.createdAt) }]}
              actions={(r) => (
                <TwoStep
                  label="Release"
                  sure="Yes, release them"
                  onYes={() =>
                    void act.run(`${B}/owners/${idOf(r)}/release`, "POST", undefined, "Released.")
                  }
                />
              )}
            />
          )}
        </Loaded>
        <Notice msg={act.msg} err={act.err} />
      </Panel>
      <Panel title="Add someone">
        <PersonPicker
          labelText="Staff member"
          value={user}
          onChange={setUser}
          people={staff}
          ok={dir.ok}
        />
        <Pick label="Their part" value={kind} onChange={setKind} options={OWNER_KINDS} />
        <Go
          busy={act.busy}
          disabled={!user}
          onClick={() =>
            void act.run(`${B}/requirements/${id}/owners`, "POST", { userId: user, kind }, "Added.")
          }
        >
          Add
        </Go>
      </Panel>
      <Panel
        title="Hand over ownership"
        note="The new owner is told. The previous owner becomes a backup."
      >
        <PersonPicker
          labelText="New owner"
          value={to}
          onChange={setTo}
          people={staff}
          ok={dir.ok}
        />
        <TwoStep
          label="Transfer ownership"
          sure="Yes, transfer it"
          onYes={() => {
            if (to)
              void act.run(
                `${B}/requirements/${id}/owner/transfer`,
                "POST",
                { userId: to },
                "Ownership transferred.",
              );
          }}
        />
        {!to && <p className="text-xs text-ink/60">Choose the new owner first.</p>}
      </Panel>
    </div>
  );
}

/* ---------- reviews ---------- */
function ReviewTab({ id }: { id: string }) {
  const q = useGet<unknown>(`${B}/requirements/${id}/reviews`, [id]);
  const so = useGet<unknown>(`${B}/requirements/${id}/sign-offs`, [id]);
  const sug = useGet<unknown>(`${B}/requirements/${id}/suggest-review`, [id]);
  const [outcome, setOutcome] = useState<"confirmed" | "updated" | "issue_found">("confirmed");
  const [notes, setNotes] = useState("");
  const [next, setNext] = useState("");
  const rev = useAction(() => {
    q.reload();
    so.reload();
    setNotes("");
  });
  const when = useAction(sug.reload);
  const revoke = useAction(so.reload);
  const [setDate, setSetDate] = useState("");
  const [rv, setRv] = useState("");
  const rows = asArr<Rec>(q.data, "rows", "reviews", "timeline");
  const sos = asArr<Rec>(so.data, "rows", "signOffs");
  const s = rec(sug.data);
  return (
    <div className="space-y-4">
      <Panel title="Record a review">
        <Options
          labelText="What did the review find?"
          value={outcome}
          onChange={setOutcome}
          options={OUTCOMES}
        />
        <Field
          label="Notes"
          value={notes}
          onChange={setNotes}
          area
          rows={5}
          max={4000}
          hint="At least 20 characters: what you checked and what you saw."
          required
        />
        <Field
          label="Next review due (optional)"
          type="date"
          value={next}
          onChange={setNext}
          hint={
            str(s.suggested ?? s.next) ? `Suggested: ${dayOf(s.suggested ?? s.next)}` : undefined
          }
        />
        <Go
          busy={rev.busy}
          disabled={notes.trim().length < 20}
          onClick={() =>
            void rev.run(
              `${B}/requirements/${id}/reviews`,
              "POST",
              {
                outcome,
                notes: notes.trim(),
                nextDue: next ? new Date(`${next}T09:00:00`).toISOString() : undefined,
              },
              "Review recorded. Someone else must now sign it off.",
            )
          }
        >
          Record review
        </Go>
        <Notice msg={rev.msg} err={rev.err} />
      </Panel>
      <Panel title="When is the next review?">
        <Tally
          items={[
            { k: "Suggested date", v: dayOf(s.suggested ?? s.next) },
            { k: "Why", v: pick(s, "reason", "basis") || "—" },
          ]}
        />
        <Field label="Set the date" type="date" value={setDate} onChange={setSetDate} />
        <Go
          busy={when.busy}
          disabled={!setDate}
          onClick={() =>
            void when.run(
              `${B}/requirements/${id}/next-review`,
              "POST",
              { next: new Date(`${setDate}T09:00:00`).toISOString() },
              "Next review date set.",
            )
          }
        >
          Set review date
        </Go>
        <Notice msg={when.msg} err={when.err} />
      </Panel>
      <Panel title="Past reviews">
        <Loaded q={q}>
          {() => (
            <Timeline
              items={rows.map((r, i) => ({
                id: idOf(r) || String(i),
                at: str(r.createdAt ?? r.reviewedAt),
                title: `${OUTCOME_WORDS[str(r.outcome)] ?? label(str(r.outcome))} — ${whoIs(r, "reviewerName", "reviewedByName") || "a reviewer"}`,
                note: pick(r, "notes"),
                tone:
                  str(r.outcome) === "issue_found"
                    ? "danger"
                    : str(r.outcome) === "updated"
                      ? "warn"
                      : "ok",
              }))}
              empty="This requirement has not been reviewed yet."
            />
          )}
        </Loaded>
      </Panel>
      <Panel title="Sign-offs">
        <Loaded q={so}>
          {() => (
            <ItemList
              rows={sos}
              empty="No review has been signed off."
              title={(r) => `Signed by ${whoIs(r, "signedByName", "userName") || "a colleague"}`}
              status={(r) => (r.revokedAt ? "revoked" : "signed")}
              meta={(r) => [
                { k: "On", v: stampOf(r.createdAt ?? r.signedAt) },
                { k: "Revoked because", v: pick(r, "revokeReason") },
              ]}
              body={(r) => <p className="text-ink/80">{pick(r, "statement")}</p>}
              actions={(r) =>
                !r.revokedAt &&
                (rv === idOf(r) ? (
                  <div className="w-full border-t border-line pt-2">
                    <NoteBox
                      labelText="Why is the sign-off being withdrawn?"
                      submit="Withdraw sign-off"
                      danger
                      min={10}
                      busy={revoke.busy}
                      onSubmit={async (t) => {
                        await revoke.run(
                          `${B}/reviews/${str(r.reviewId) || idOf(r)}/revoke-sign-off`,
                          "POST",
                          { reason: t },
                          "Sign-off withdrawn.",
                        );
                        setRv("");
                      }}
                    />
                  </div>
                ) : (
                  <Go quiet onClick={() => setRv(idOf(r))}>
                    Withdraw
                  </Go>
                ))
              }
            />
          )}
        </Loaded>
        <Notice msg={revoke.msg} err={revoke.err} />
      </Panel>
    </div>
  );
}

/* ---------- one requirement ---------- */
function OneTab({
  reqs,
  selected,
  setSelected,
}: {
  reqs: Req[];
  selected: string;
  setSelected: (v: string) => void;
}) {
  const [sub, setSub] = usePersisted("a59.register.sub", "cite");
  const search = useFilter(reqs, (r) => `${r.regulator} ${r.requirement} ${r.category}`);
  const [mandatory, setMandatory] = useState(false);
  const shown = search.shown.filter((r) => !mandatory || r.mandatory);
  const cur = reqs.find((r) => r.id === selected);
  const options = useMemo(
    () => shown.slice(0, 200).map((r) => ({ id: r.id, label: shortReq(r) })),
    [shown],
  );
  return (
    <div className="space-y-4">
      <Panel title="Choose a requirement">
        <SearchBox
          value={search.query}
          onChange={search.setQuery}
          label="Find a requirement"
          placeholder="Regulator, topic or wording"
        />
        <Check label="Only mandatory requirements" checked={mandatory} onChange={setMandatory} />
        <Pick
          label={`Requirement (${shown.length} shown)`}
          value={selected}
          onChange={setSelected}
          options={options}
          none="Choose…"
        />
      </Panel>
      {cur && (
        <section aria-label="Requirement" className="space-y-3 border border-navy/30 bg-white p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-xs uppercase tracking-wide text-ink/55">
                {cur.regulator} · {label(cur.category)}
              </p>
              <h3 className="text-base font-semibold">{cur.requirement}</h3>
            </div>
            <div className="flex gap-1">
              {cur.mandatory && <ToneBadge text="mandatory" tone="warn" />}
              <ToneBadge text={cur.status || "pending"} />
            </div>
          </div>
          {cur.nextReviewDue && (
            <p className="text-sm text-ink/70">Next review due {dayOf(cur.nextReviewDue)}</p>
          )}
          <Segmented name="Section" value={sub} onChange={setSub} options={ONE_TABS} />
          {sub === "cite" && <CiteTab id={cur.id} />}
          {sub === "ver" && <VerTab id={cur.id} />}
          {sub === "apply" && <ApplyTab id={cur.id} />}
          {sub === "owner" && <OwnerTab id={cur.id} />}
          {sub === "review" && <ReviewTab id={cur.id} />}
        </section>
      )}
    </div>
  );
}

/* ---------- my requirements ---------- */
function MineTab({ onOpen }: { onOpen: (id: string) => void }) {
  const q = useGet<unknown>(`${B}/my-requirements`);
  const rows = asArr<Rec>(q.data, "rows", "requirements");
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="I look after" value={rows.length} />
        <Figure
          label="Reviews overdue"
          value={rows.filter((r) => (daysUntil(r.nextReviewDue) ?? 1) < 0).length}
          tone={rows.some((r) => (daysUntil(r.nextReviewDue) ?? 1) < 0) ? "danger" : "ok"}
        />
      </FigureRow>
      <Panel title="Requirements assigned to me">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No requirement is assigned to you."
              tone={(r) => ((daysUntil(r.nextReviewDue) ?? 1) < 0 ? "danger" : undefined)}
              title={(r) => `${pick(r, "regulator")}: ${pick(r, "requirement")}`.slice(0, 120)}
              status={(r) => str(r.kind, "owner")}
              meta={(r) => [{ k: "Next review", v: dayOf(r.nextReviewDue) }]}
              actions={(r) => (
                <Go quiet onClick={() => onOpen(str(r.requirementId) || idOf(r))}>
                  Open
                </Go>
              )}
            />
          )}
        </Loaded>
      </Panel>
    </div>
  );
}

/* ---------- page ---------- */
export default function AdminRegulatoryRegister() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a59.register.tab", "board");
  const [selected, setSelected] = usePersisted("a59.register.selected", "");
  const all = useGet<unknown>("/compliance");
  const reqs = useMemo(
    () =>
      asArr<Rec>(all.data)
        .map(toReq)
        .filter((r) => r.id),
    [all.data],
  );
  const open = (id: string) => {
    setSelected(id);
    setTab("one");
  };
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <PageHeader
        title="Regulatory register"
        intro="Where each requirement comes from, whether it applies, who owns it, and when it was last reviewed and signed off."
      />
      <div className="mt-4">
        <PortalSection title="Register">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Register sections" />
          <TabPanel id={tab}>
            {tab === "board" && <BoardTab onOpen={open} />}
            {tab === "one" && (
              <Loaded q={all}>
                {() => <OneTab reqs={reqs} selected={selected} setSelected={setSelected} />}
              </Loaded>
            )}
            {tab === "mine" && <MineTab onOpen={open} />}
          </TabPanel>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
