// A59 EXT — the examination office's desk for external examiners: invite an examiner and re-send a setup link, check identity documents, extend or revoke an appointment,
// see who is expiring, answer discrepancies, acknowledge end-of-appointment reports, handle declared conflicts, and read what examiners have viewed.
// Real routes under /registry-ext: POST|GET /examiners, POST /examiners/:id/setup-link, POST /appointments/:id/id-document|verify-identity|extend|revoke, GET /appointments/unverified|expiring|revoked,
// GET /appointments/:id/revocation-impact, POST /settings/require-verified-id, GET /discrepancies, POST /discrepancies/:id/respond, GET /reports, POST /appointments/:id/report/acknowledge,
// GET /conflicts, POST /conflicts/:id/lift, GET /trail, GET /trail/summary, GET /trail/csv, GET /confidentiality/behind, POST /sweeps/expiry.
import { useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import { Field, Figure, FigureRow, TwoStep, useCall, plural } from "../../components/portal/ui56";
import { Pick } from "../../components/portal/ui52";
import {
  Banner,
  DataTable,
  PageHeader,
  Segmented,
  ToneBadge,
  asArr,
  downloadFrom,
  label,
  num,
  rec,
  str,
  usePersisted,
  type Rec,
} from "../../components/portal/ui57";
import { Explain, Timeline } from "../../components/portal/ui58";
import {
  Go,
  ItemList,
  NoteBox,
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

const B = "/registry-ext";
const TABS = [
  { id: "people", label: "Examiners" },
  { id: "ident", label: "Identity checks" },
  { id: "time", label: "Appointment dates" },
  { id: "disc", label: "Discrepancies" },
  { id: "report", label: "Reports" },
  { id: "conf", label: "Conflicts" },
  { id: "trail", label: "Access log" },
];
const ID_KINDS = [
  { id: "passport", label: "Passport" },
  { id: "national_id", label: "National ID" },
  { id: "staff_card", label: "Staff card from their institution" },
  { id: "letter_of_appointment", label: "Letter of appointment" },
];
const STATES = [
  { id: "acknowledged", label: "Acknowledge" },
  { id: "resolved", label: "Resolved" },
  { id: "disputed", label: "We dispute this" },
];
const KIND_WORDS: Record<string, string> = {
  marking_inconsistent: "Marking is inconsistent",
  marks_total_wrong: "Marks do not add up",
  guide_unclear: "The marking guide is unclear",
  question_error: "A question has an error",
  grade_boundary: "A grade boundary looks wrong",
  other: "Something else",
};
const REC_WORDS: Record<string, string> = {
  confirm: "Confirm the results",
  confirm_with_changes: "Confirm, with changes",
  do_not_confirm: "Do not confirm",
};
const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());

/* ---------- examiners ---------- */
function PeopleTab() {
  const list = useGet<unknown>(`${B}/examiners`);
  const act = useAction(list.reload);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [inst, setInst] = useState("");
  const add = useCall<Rec>();
  const sweep = useCall<Rec>();
  const rows = asArr<Rec>(list.data, "rows", "examiners");
  return (
    <div className="space-y-4">
      <Explain title="How an examiner starts">
        Inviting an examiner creates their account and emails a setup link. They cannot see anything
        until they have an appointment, their identity is checked (if your college requires it), and
        they have accepted the confidentiality terms.
      </Explain>
      <Panel title="Examiners">
        <Loaded q={list}>
          {() => (
            <ItemList
              rows={rows}
              empty="No external examiners yet."
              title={(r) => whoIs(r, "fullName") || pick(r, "email")}
              status={(r) => str(r.status, str(r.state))}
              meta={(r) => [
                { k: "Email", v: pick(r, "email") },
                { k: "Institution", v: pick(r, "institution") },
                {
                  k: "Appointments",
                  v: r.appointments === undefined ? "" : String(num(r.appointments)),
                },
                { k: "Last signed in", v: r.lastLoginAt ? stampOf(r.lastLoginAt) : "" },
              ]}
              actions={(r) => (
                <TwoStep
                  label="Send a new setup link"
                  sure="Yes, send it"
                  onYes={() =>
                    void act.run(
                      `${B}/examiners/${idOf(r)}/setup-link`,
                      "POST",
                      {},
                      "A new setup link was emailed. The old one no longer works.",
                    )
                  }
                />
              )}
            />
          )}
        </Loaded>
        <Notice msg={act.msg} err={act.err} />
      </Panel>
      <Panel title="Invite an examiner">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Full name" value={name} onChange={setName} max={120} required />
          <Field label="Email" type="email" value={email} onChange={setEmail} required />
        </div>
        <Field label="Institution (optional)" value={inst} onChange={setInst} max={160} />
        <Go
          busy={add.busy}
          disabled={name.trim().length < 3 || !emailOk(email)}
          onClick={async () => {
            const out = await add.call(`${B}/examiners`, "POST", {
              email: email.trim(),
              fullName: name.trim(),
              institution: inst.trim() || null,
            });
            if (out) {
              list.reload();
              setName("");
              setEmail("");
              setInst("");
            }
          }}
        >
          Invite
        </Go>
        {add.err && (
          <p role="alert" className="text-sm text-red-700">
            {add.err}
          </p>
        )}
        {add.data && <Banner tone="ok">Invitation sent. They have a setup link by email.</Banner>}
      </Panel>
      <Panel
        title="Close expired appointments"
        note="Appointments end by themselves at their last day; this makes the check run right now."
      >
        <Go
          quiet
          busy={sweep.busy}
          onClick={() => void sweep.call(`${B}/sweeps/expiry`, "POST", {})}
        >
          Check for expired appointments
        </Go>
        {sweep.err && (
          <p role="alert" className="text-sm text-red-700">
            {sweep.err}
          </p>
        )}
        {sweep.data && (
          <Banner tone="ok">
            {plural(num(sweep.data.expired, num(sweep.data.closed)), "appointment")} closed.
          </Banner>
        )}
      </Panel>
    </div>
  );
}

/* ---------- identity checks ---------- */
function IdentTab() {
  const un = useGet<unknown>(`${B}/appointments/unverified`);
  const reload = un.reload;
  const act = useAction(reload);
  const [open, setOpen] = useState("");
  const [kind, setKind] = useState("");
  const [ref, setRef] = useState("");
  const [rule, setRule] = useState<"on" | "off">("on");
  const setting = useAction();
  const rows = asArr<Rec>(un.data, "rows", "appointments");
  return (
    <div className="space-y-4">
      <Explain title="Why check identity">
        Papers and scripts are confidential. When identity checking is on, an examiner’s access
        stays closed until someone in the office has seen an identity document and marked it
        verified. Record only the document’s reference, never a copy.
      </Explain>
      <Panel title="College setting">
        <Segmented
          name="Require a verified ID before access"
          value={rule}
          onChange={setRule}
          options={[
            { id: "on", label: "Required" },
            { id: "off", label: "Not required" },
          ]}
        />
        <Go
          busy={setting.busy}
          onClick={() =>
            void setting.run(
              `${B}/settings/require-verified-id`,
              "POST",
              { on: rule === "on" },
              rule === "on"
                ? "Identity checks are now required."
                : "Identity checks are no longer required.",
            )
          }
        >
          Save setting
        </Go>
        <Notice msg={setting.msg} err={setting.err} />
      </Panel>
      <Panel title="Appointments waiting for a check">
        <Loaded q={un}>
          {() => (
            <ItemList
              rows={rows}
              empty="Every active appointment is verified."
              tone={(r) => ((daysUntil(r.validFrom) ?? 9) <= 3 ? "warn" : undefined)}
              title={(r) =>
                `${whoIs(r, "examinerName", "fullName") || "Examiner"} — ${pick(r, "scope", "title")}`
              }
              status={() => "not verified"}
              meta={(r) => [
                { k: "Starts", v: dayOf(r.validFrom) },
                { k: "Document recorded", v: pick(r, "idKind") ? label(pick(r, "idKind")) : "" },
              ]}
              actions={(r) =>
                open === idOf(r) ? (
                  <div className="w-full space-y-2 border-t border-line pt-2">
                    <Pick
                      label="Document seen"
                      value={kind}
                      onChange={setKind}
                      options={ID_KINDS}
                      none="Choose…"
                    />
                    <Field
                      label="Document reference"
                      value={ref}
                      onChange={setRef}
                      hint="The number on the document, not a scan."
                      max={80}
                    />
                    <div className="flex flex-wrap gap-2">
                      <Go
                        quiet
                        busy={act.busy}
                        disabled={!kind || ref.trim().length < 4}
                        onClick={() =>
                          void act.run(
                            `${B}/appointments/${idOf(r)}/id-document`,
                            "POST",
                            { kind, reference: ref.trim() },
                            "Document recorded.",
                          )
                        }
                      >
                        Record document
                      </Go>
                      <Go
                        busy={act.busy}
                        onClick={() =>
                          void act.run(
                            `${B}/appointments/${idOf(r)}/verify-identity`,
                            "POST",
                            {},
                            "Verified. Their access can open.",
                          )
                        }
                      >
                        Mark identity verified
                      </Go>
                      <Go quiet onClick={() => setOpen("")}>
                        Close
                      </Go>
                    </div>
                  </div>
                ) : (
                  <Go
                    onClick={() => {
                      setOpen(idOf(r));
                      setKind("");
                      setRef("");
                    }}
                  >
                    Check identity
                  </Go>
                )
              }
            />
          )}
        </Loaded>
        <Notice msg={act.msg} err={act.err} />
      </Panel>
    </div>
  );
}

/* ---------- appointment dates ---------- */
function TimeTab() {
  const [within, setWithin] = useState("30");
  const soon = useGet<unknown>(`${B}/appointments/expiring?withinDays=${within}`, [within]);
  const gone = useGet<unknown>(`${B}/appointments/revoked`);
  const act = useAction(() => {
    soon.reload();
    gone.reload();
  });
  const [open, setOpen] = useState("");
  const [mode, setMode] = useState<"extend" | "revoke">("extend");
  const [newEnd, setNewEnd] = useState("");
  const impact = useGet<unknown>(
    open && mode === "revoke" ? `${B}/appointments/${open}/revocation-impact` : null,
    [open, mode],
  );
  const rows = asArr<Rec>(soon.data, "rows", "appointments");
  const out = asArr<Rec>(gone.data, "rows", "appointments");
  const im = rec(impact.data);
  const imNums = Object.entries(im).filter(([, v]) => typeof v === "number") as [string, number][];
  return (
    <div className="space-y-4">
      <Segmented
        name="Ending within"
        value={within}
        onChange={setWithin}
        options={[
          { id: "14", label: "2 weeks" },
          { id: "30", label: "A month" },
          { id: "90", label: "A term" },
        ]}
      />
      <Panel
        title="Appointments ending soon"
        note="An extension needs a written reason and a later end date. Revoking removes access at once."
      >
        <Loaded q={soon}>
          {() => (
            <ItemList
              rows={rows}
              empty="No appointment ends in this period."
              tone={(r) => ((daysUntil(r.validTo) ?? 99) <= 7 ? "warn" : undefined)}
              title={(r) =>
                `${whoIs(r, "examinerName", "fullName") || "Examiner"} — ${pick(r, "scope", "title")}`
              }
              status={(r) => `${Math.max(0, daysUntil(r.validTo) ?? 0)} days left`}
              meta={(r) => [
                { k: "Ends", v: dayOf(r.validTo) },
                { k: "Report", v: label(pick(r, "reportStatus")) },
              ]}
              actions={(r) =>
                open === idOf(r) ? (
                  <div className="w-full space-y-3 border-t border-line pt-2">
                    <Segmented
                      name="Action"
                      value={mode}
                      onChange={setMode}
                      options={[
                        { id: "extend", label: "Extend" },
                        { id: "revoke", label: "Revoke access" },
                      ]}
                    />
                    {mode === "extend" ? (
                      <>
                        <Field
                          label="New last day"
                          type="date"
                          value={newEnd}
                          onChange={setNewEnd}
                        />
                        <NoteBox
                          labelText="Reason"
                          submit="Extend the appointment"
                          min={10}
                          busy={act.busy}
                          onSubmit={async (t) => {
                            if (!newEnd) return;
                            await act.run(
                              `${B}/appointments/${idOf(r)}/extend`,
                              "POST",
                              { newEnd: new Date(`${newEnd}T23:59:00`).toISOString(), reason: t },
                              "Extended. The examiner has been told.",
                            );
                            setOpen("");
                          }}
                        />
                        {!newEnd && (
                          <p className="text-xs text-ink/60">Choose the new last day first.</p>
                        )}
                      </>
                    ) : (
                      <>
                        <Loaded q={impact}>
                          {() => (
                            <Tally
                              items={imNums.slice(0, 6).map(([k, v]) => ({ k: label(k), v }))}
                            />
                          )}
                        </Loaded>
                        <NoteBox
                          labelText="Why is access being withdrawn?"
                          submit="Revoke access now"
                          danger
                          min={5}
                          busy={act.busy}
                          onSubmit={async (t) => {
                            await act.run(
                              `${B}/appointments/${idOf(r)}/revoke`,
                              "POST",
                              { reason: t },
                              "Access revoked.",
                            );
                            setOpen("");
                          }}
                        />
                      </>
                    )}
                    <Go quiet onClick={() => setOpen("")}>
                      Close
                    </Go>
                  </div>
                ) : (
                  <Go
                    quiet
                    onClick={() => {
                      setOpen(idOf(r));
                      setNewEnd("");
                    }}
                  >
                    Extend or revoke
                  </Go>
                )
              }
            />
          )}
        </Loaded>
        <Notice msg={act.msg} err={act.err} />
      </Panel>
      <Panel title="Revoked appointments">
        <Loaded q={gone}>
          {() => (
            <ItemList
              rows={out}
              empty="No appointment has been revoked."
              title={(r) =>
                `${whoIs(r, "examinerName", "fullName") || "Examiner"} — ${pick(r, "scope", "title")}`
              }
              status={() => "revoked"}
              meta={(r) => [
                { k: "Revoked", v: stampOf(r.revokedAt) },
                { k: "Reason", v: pick(r, "revokedReason", "reason") },
              ]}
            />
          )}
        </Loaded>
      </Panel>
    </div>
  );
}

/* ---------- discrepancies ---------- */
function DiscTab() {
  const [status, setStatus] = useState("open");
  const q = useGet<unknown>(`${B}/discrepancies?status=${status}`, [status]);
  const act = useAction(q.reload);
  const [open, setOpen] = useState("");
  const [state, setState] = useState("");
  const rows = asArr<Rec>(q.data, "rows", "discrepancies");
  return (
    <div className="space-y-4">
      <Segmented
        name="Show"
        value={status}
        onChange={setStatus}
        options={[
          { id: "open", label: "New" },
          { id: "acknowledged", label: "Acknowledged" },
          { id: "disputed", label: "Disputed" },
          { id: "resolved", label: "Resolved" },
        ]}
      />
      <FigureRow>
        <Figure
          label="Shown"
          value={rows.length}
          tone={status === "open" && rows.length ? "warn" : undefined}
        />
        <Figure
          label="Oldest (days)"
          value={
            rows.length ? Math.max(0, ...rows.map((r) => -(daysUntil(r.createdAt) ?? 0))) : "—"
          }
          tone={
            rows.some((r) => (daysUntil(r.createdAt) ?? 0) <= -7) && status === "open"
              ? "danger"
              : undefined
          }
        />
      </FigureRow>
      <Panel
        title="Problems examiners raised"
        note="Examiners cannot submit a clean report while any of these are unanswered."
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="Nothing in this list."
              tone={(r) =>
                (daysUntil(r.createdAt) ?? 0) <= -7 && str(r.state) === "open"
                  ? "danger"
                  : undefined
              }
              title={(r) =>
                `${KIND_WORDS[str(r.kind)] ?? label(str(r.kind))}${pick(r, "assessmentTitle") ? ` — ${pick(r, "assessmentTitle")}` : ""}`
              }
              status={(r) => str(r.state)}
              meta={(r) => [
                { k: "Examiner", v: whoIs(r, "examinerName") },
                { k: "Candidate", v: pick(r, "candidateCode") },
                { k: "Raised", v: stampOf(r.createdAt) },
              ]}
              body={(r) => (
                <>
                  <p className="whitespace-pre-wrap text-ink/85">{pick(r, "detail")}</p>
                  {pick(r, "responseNote", "note") && (
                    <p className="mt-1 rounded bg-cream/60 p-2 text-xs">
                      Our reply: {pick(r, "responseNote", "note")}
                    </p>
                  )}
                </>
              )}
              actions={(r) =>
                str(r.state) === "resolved" ? undefined : open === idOf(r) ? (
                  <div className="w-full space-y-2 border-t border-line pt-2">
                    <Pick
                      label="Your answer"
                      value={state}
                      onChange={setState}
                      options={STATES}
                      none="Choose…"
                    />
                    <NoteBox
                      labelText="Note to the examiner"
                      submit="Send answer"
                      min={state === "resolved" || state === "disputed" ? 10 : 0}
                      busy={act.busy}
                      onSubmit={async (t) => {
                        if (!state) return;
                        await act.run(
                          `${B}/discrepancies/${idOf(r)}/respond`,
                          "POST",
                          { state, note: t },
                          "Answer sent to the examiner.",
                        );
                        setOpen("");
                        setState("");
                      }}
                    />
                    {!state && <p className="text-xs text-ink/60">Choose your answer first.</p>}
                  </div>
                ) : (
                  <Go onClick={() => setOpen(idOf(r))}>Answer</Go>
                )
              }
            />
          )}
        </Loaded>
        <Notice msg={act.msg} err={act.err} />
      </Panel>
    </div>
  );
}

/* ---------- reports ---------- */
function ReportTab() {
  const q = useGet<unknown>(`${B}/reports`);
  const act = useAction(q.reload);
  const rows = asArr<Rec>(q.data, "rows", "reports");
  const waiting = rows.filter((r) => str(r.status) === "submitted");
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Reports" value={rows.length} />
        <Figure
          label="Waiting to be acknowledged"
          value={waiting.length}
          tone={waiting.length ? "warn" : "ok"}
        />
        <Figure
          label="Not confirming"
          value={rows.filter((r) => str(r.recommendation) === "do_not_confirm").length}
          tone={rows.some((r) => str(r.recommendation) === "do_not_confirm") ? "danger" : "ok"}
        />
      </FigureRow>
      <Panel
        title="Examiner reports"
        note="Acknowledging tells the examiner the report arrived. It does not agree with it."
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No reports have been written."
              tone={(r) => (str(r.recommendation) === "do_not_confirm" ? "danger" : undefined)}
              title={(r) =>
                `${whoIs(r, "examinerName") || "Examiner"} — ${pick(r, "scope", "title")}`
              }
              status={(r) => str(r.status)}
              meta={(r) => [
                {
                  k: "Recommends",
                  v: REC_WORDS[str(r.recommendation)] ?? label(str(r.recommendation)),
                },
                { k: "Submitted", v: r.submittedAt ? stampOf(r.submittedAt) : "" },
                {
                  k: "Open discrepancies",
                  v: num(r.openDiscrepancies) ? String(num(r.openDiscrepancies)) : "",
                },
              ]}
              body={(r) => (
                <p className="line-clamp-6 whitespace-pre-wrap text-ink/85">{pick(r, "summary")}</p>
              )}
              actions={(r) =>
                str(r.status) === "submitted" && (
                  <Go
                    onClick={() =>
                      void act.run(
                        `${B}/appointments/${str(r.assignmentId) || idOf(r)}/report/acknowledge`,
                        "POST",
                        {},
                        "Acknowledged. The examiner has been thanked.",
                      )
                    }
                  >
                    Acknowledge receipt
                  </Go>
                )
              }
            />
          )}
        </Loaded>
        <Notice msg={act.msg} err={act.err} />
      </Panel>
    </div>
  );
}

/* ---------- conflicts ---------- */
function ConflictTab() {
  const q = useGet<unknown>(`${B}/conflicts`);
  const act = useAction(q.reload);
  const [open, setOpen] = useState("");
  const rows = asArr<Rec>(q.data, "rows", "conflicts");
  return (
    <div className="space-y-4">
      <Explain title="What a conflict means">
        The examiner has told us they cannot judge this course fairly and no longer see it. Arrange
        another examiner. Lift a conflict only if it was declared in error and you are sure it is
        not real.
      </Explain>
      <Panel title="Declared conflicts">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No conflicts have been declared."
              title={(r) =>
                `${whoIs(r, "examinerName") || "Examiner"} — ${pick(r, "courseTitle", "title")}`
              }
              status={(r) => (r.liftedAt ? "lifted" : "active")}
              meta={(r) => [
                { k: "Declared", v: stampOf(r.createdAt) },
                { k: "Lifted", v: r.liftedAt ? stampOf(r.liftedAt) : "" },
                { k: "Reason lifted", v: pick(r, "liftReason") },
              ]}
              body={(r) => <p className="text-ink/85">{pick(r, "note")}</p>}
              actions={(r) =>
                !r.liftedAt &&
                (open === idOf(r) ? (
                  <div className="w-full border-t border-line pt-2">
                    <NoteBox
                      labelText="Why is it safe to lift?"
                      submit="Lift the conflict"
                      min={15}
                      busy={act.busy}
                      onSubmit={async (t) => {
                        await act.run(
                          `${B}/conflicts/${idOf(r)}/lift`,
                          "POST",
                          { reason: t },
                          "Conflict lifted.",
                        );
                        setOpen("");
                      }}
                    />
                  </div>
                ) : (
                  <Go quiet onClick={() => setOpen(idOf(r))}>
                    Lift this conflict
                  </Go>
                ))
              }
            />
          )}
        </Loaded>
        <Notice msg={act.msg} err={act.err} />
      </Panel>
    </div>
  );
}

/* ---------- access log ---------- */
function TrailTab() {
  const [scope, setScope] = useState("");
  const [allowed, setAllowed] = useState("");
  const sum = useGet<unknown>(
    `${B}/trail/summary${scope ? `?scope=${encodeURIComponent(scope)}` : ""}`,
    [scope],
  );
  const trail = useGet<unknown>(
    `${B}/trail?limit=100${scope ? `&scope=${encodeURIComponent(scope)}` : ""}${allowed ? `&allowed=${allowed}` : ""}`,
    [scope, allowed],
  );
  const behind = useGet<unknown>(`${B}/confidentiality/behind`);
  const [err, setErr] = useState("");
  const rows = asArr<Rec>(trail.data, "rows", "items", "entries");
  const s = rec(sum.data);
  const sNums = Object.entries(s).filter(([, v]) => typeof v === "number") as [string, number][];
  const late = asArr<Rec>(behind.data, "rows", "examiners", "behind");
  return (
    <div className="space-y-4">
      {late.length > 0 && (
        <Banner
          tone="warn"
          title={`${plural(late.length, "examiner")} have not accepted the confidentiality terms`}
        >
          {late
            .slice(0, 5)
            .map((e) => whoIs(e, "examinerName", "fullName") || "An examiner")
            .join(", ")}
          {late.length > 5 ? " and others." : "."}
        </Banner>
      )}
      <Panel title="Summary">
        <Loaded q={sum}>
          {() => (
            <Tally
              items={sNums
                .slice(0, 8)
                .map(([k, v]) => ({
                  k: label(k),
                  v,
                  tone: /denied|refused/i.test(k) && v > 0 ? "warn" : undefined,
                }))}
            />
          )}
        </Loaded>
      </Panel>
      <Panel
        title="What examiners opened"
        action={
          <Go
            quiet
            onClick={() => {
              setErr("");
              downloadFrom(
                `${B}/trail/csv${scope ? `?scope=${encodeURIComponent(scope)}` : ""}`,
                "examiner-access-log.csv",
              ).catch((e: Error) => setErr(e.message));
            }}
          >
            Download as CSV
          </Go>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Pick
            label="What was opened"
            value={scope}
            onChange={setScope}
            options={[
              { id: "paper", label: "Papers" },
              { id: "sample", label: "Samples" },
              { id: "courses", label: "Course lists" },
              { id: "report", label: "Reports" },
            ]}
            none="Everything"
          />
          <Pick
            label="Result"
            value={allowed}
            onChange={setAllowed}
            options={[
              { id: "true", label: "Allowed" },
              { id: "false", label: "Refused" },
            ]}
            none="Allowed and refused"
          />
        </div>
        {err && (
          <p role="alert" className="text-sm text-red-700">
            {err}
          </p>
        )}
        <Loaded q={trail}>
          {() => (
            <DataTable
              caption="Examiner access log"
              rows={rows}
              rowKey={(r, i) => idOf(r) || String(i)}
              pageSize={15}
              empty="Nothing logged."
              columns={[
                {
                  key: "t",
                  head: "When",
                  sort: (r) => str(r.at ?? r.createdAt),
                  cell: (r) => stampOf(r.at ?? r.createdAt),
                },
                {
                  key: "e",
                  head: "Examiner",
                  sort: (r) => whoIs(r, "examinerName"),
                  cell: (r) => whoIs(r, "examinerName") || "—",
                },
                { key: "s", head: "Opened", cell: (r) => label(pick(r, "scope", "kind")) },
                { key: "a", head: "Action", cell: (r) => label(pick(r, "action")) },
                {
                  key: "ok",
                  head: "Result",
                  cell: (r) =>
                    r.allowed === false ? <ToneBadge text="refused" tone="warn" /> : "allowed",
                },
              ]}
            />
          )}
        </Loaded>
      </Panel>
      {rows.length > 0 && (
        <Panel title="Most recent">
          <Timeline
            items={rows
              .slice(0, 8)
              .map((r, i) => ({
                id: idOf(r) || String(i),
                at: str(r.at ?? r.createdAt),
                title: `${whoIs(r, "examinerName") || "An examiner"} — ${label(pick(r, "scope", "kind"))}`,
                tone: r.allowed === false ? "warn" : "neutral",
              }))}
          />
        </Panel>
      )}
    </div>
  );
}

/* ---------- page ---------- */
export default function AdminExaminerOffice() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a59.examiner-office.tab", "people");
  const disc = useGet<unknown>(`${B}/discrepancies?status=open`);
  const soon = useGet<unknown>(`${B}/appointments/expiring?withinDays=7`);
  const nd = asArr<Rec>(disc.data, "rows", "discrepancies").length;
  const ns = asArr<Rec>(soon.data, "rows", "appointments").length;
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <PageHeader
        title="Examiner office"
        intro="Invite and verify external examiners, manage their appointment dates, answer what they raise, and see what they have opened."
      />
      {(nd > 0 || ns > 0) && (
        <div className="mt-3 space-y-2">
          {nd > 0 && (
            <Banner tone="warn">
              {plural(nd, "new discrepancy", "new discrepancies")} waiting for an answer.
            </Banner>
          )}
          {ns > 0 && <Banner tone="warn">{plural(ns, "appointment")} ending within a week.</Banner>}
        </div>
      )}
      <div className="mt-4">
        <PortalSection title="Examiners">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Examiner office sections" />
          <TabPanel id={tab}>
            {tab === "people" && <PeopleTab />}
            {tab === "ident" && <IdentTab />}
            {tab === "time" && <TimeTab />}
            {tab === "disc" && <DiscTab />}
            {tab === "report" && <ReportTab />}
            {tab === "conf" && <ConflictTab />}
            {tab === "trail" && <TrailTab />}
          </TabPanel>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
