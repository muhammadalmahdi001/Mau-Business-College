// A64 EXM — protecting exam material and results: withholding results, approving prints and exports, question-bank grants, who opened what, record retention, and a security summary.
// Real routes (under /exam-ops): GET|POST /result-holds, POST /result-holds/:id/release, GET|POST /exports, POST /exports/:id/decide, POST /exports/:id/use,
// GET|POST /bank-grants, DELETE /bank-grants/:id, GET /access-log, GET /audit-trail/:assessmentId, GET /retention, POST /retention/run, GET /security-review.
import { useState } from "react";
import { confirmAction } from "../../../lib/confirmAction";
import { dateTimeLocalToIso } from "../../../lib/api";
import { Loaded, useAction, useGet } from "../ui51";
import { Check, Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, Segmented, num, rec, str } from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { Go, Tally } from "../ui59";
import { FormCard, Select, State } from "../ui60";
import { AutoTable, Choose1, useUnitOptions } from "../ui61";
import { NumBox, ResultView, Section, Stat, Stats, useResult, whole } from "../ui62";
import { AssessmentChoice, SubmissionChoice, rowsOf } from "../grd64/grdShared";
import { X } from "./exmRoutes";

const HOLD = [
  { id: "fees", label: "Unpaid fees" },
  { id: "integrity_case", label: "Integrity case open" },
  { id: "missing_attendance", label: "Attendance not met" },
  { id: "documents", label: "Missing documents" },
  { id: "other", label: "Something else" },
];

export function ResultHoldsPanel() {
  const [status, setStatus] = useState<"active" | "released">("active");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(`${X.getResultHolds}?status=${status}`, [status, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [aid, setAid] = useState("");
  const [user, setUser] = useState("");
  const [reason, setReason] = useState("fees");
  const [note, setNote] = useState("");
  const [rel, setRel] = useState("");
  const [relNote, setRelNote] = useState("");
  const rows = rowsOf(list.data, "items", "holds");
  const problem = !aid
    ? "Choose the assessment."
    : !user
      ? "Choose the learner."
      : reason === "other" && !note.trim()
        ? "Say what the reason is when you choose Other."
        : note.length > 500
          ? "Keep the note under 500 letters."
          : "";
  return (
    <div className="space-y-4">
      <Banner>
        A result can be withheld for a good reason, such as unpaid fees. The learner is told that it
        is held and why, in kind words, and sees the result as soon as the hold is released.
      </Banner>
      <FormCard
        title="Withhold a result"
        submit="Withhold it"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        danger
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            X.postResultHolds,
            "POST",
            {
              assessmentId: aid,
              studentUserId: user,
              reasonCode: reason,
              note: note.trim() || null,
            },
            "The result is withheld.",
          );
          if (ok) {
            setNote("");
            setUser("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">This is off because: {problem}</p>}
        <AssessmentChoice
          value={aid}
          onChange={(v) => {
            setAid(v);
            setUser("");
          }}
        />
        {aid && (
          <SubmissionChoice
            assessmentId={aid}
            value={user}
            onChange={setUser}
            by="user"
            label="Learner"
          />
        )}
        <Select label="Reason" value={reason} onChange={setReason} options={HOLD} />
        <Field label="Note for staff" value={note} onChange={setNote} area rows={2} max={500} />
      </FormCard>
      <Segmented<"active" | "released">
        name="rh-status"
        value={status}
        onChange={setStatus}
        options={[
          { id: "active", label: "In force" },
          { id: "released", label: "Released" },
        ]}
      />
      <Loaded q={list}>
        {() =>
          rows.length === 0 ? (
            <Empty>No holds here.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((h) => (
                <li key={str(h.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {str(h.studentName)}{" "}
                      <span className="text-xs text-ink/60">{str(h.assessmentTitle)}</span>
                    </span>
                    <StatusPill status={str(h.status)} />
                  </div>
                  <p className="text-xs text-ink/60">
                    {HOLD.find((x) => x.id === str(h.reasonCode))?.label ?? str(h.reasonCode)} ·
                    since {stamp(str(h.createdAt))}
                  </p>
                  {str(h.status) === "active" &&
                    (rel === str(h.id) ? (
                      <div className="mt-2 space-y-2 border-t border-line pt-2">
                        <Field
                          label="Why is it being released?"
                          value={relNote}
                          onChange={setRelNote}
                          max={500}
                        />
                        <div className="flex gap-2">
                          <Go
                            busy={act.busy}
                            disabled={relNote.trim().length < 3}
                            onClick={async () => {
                              if (
                                await act.run(
                                  X.postResultHoldsRelease(str(h.id)),
                                  "POST",
                                  { note: relNote.trim() },
                                  "Released. The learner can see the result.",
                                )
                              )
                                setRel("");
                            }}
                          >
                            Release the result
                          </Go>
                          <Go quiet onClick={() => setRel("")}>
                            Cancel
                          </Go>
                        </div>
                      </div>
                    ) : (
                      <Go
                        quiet
                        onClick={() => {
                          setRel(str(h.id));
                          setRelNote("");
                        }}
                      >
                        Release
                      </Go>
                    ))}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

export function PrintExportPanel({ office }: { office: boolean }) {
  const [status, setStatus] = useState<"pending" | "approved" | "refused">("pending");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(office ? `${X.getExports}?status=${status}` : null, [
    status,
    n,
    office,
  ]);
  const act = useAction(() => setN((x) => x + 1));
  const pol = useGet<unknown>(office ? X.getPolicy : null);
  const [aid, setAid] = useState("");
  const [kind, setKind] = useState("print");
  const [copies, setCopies] = useState("1");
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState("");
  const [note, setNote] = useState("");
  const cap = num(rec(pol.data).maxCopies, 3);
  const c = whole(copies);
  const problem = !aid
    ? "Choose the assessment."
    : c === null || c < 1 || c > cap
      ? `Copies are 1 to ${cap}.`
      : reason.trim().length < 5
        ? "Give the reason (at least 5 letters)."
        : reason.length > 500
          ? "Keep it under 500 letters."
          : "";
  const rows = rowsOf(list.data, "items", "exports");
  return (
    <div className="space-y-4">
      <Banner>
        Exam papers are only printed or exported with approval, a limited number of times, and by
        one person. Once approved, the request can be used once. The person who asks cannot approve
        it.
      </Banner>
      <FormCard
        title="Ask to print or export a paper"
        submit="Ask"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            X.postExports,
            "POST",
            { assessmentId: aid, kind, copies: c, reason: reason.trim() },
            "Requested.",
          );
          if (ok) setReason("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Asking is off because: {problem}</p>}
        <AssessmentChoice value={aid} onChange={setAid} />
        <Select
          label="What do you need?"
          value={kind}
          onChange={setKind}
          options={[
            { id: "print", label: "Print copies" },
            { id: "export", label: "Export a file" },
          ]}
        />
        <NumBox label="Number of copies" value={copies} onChange={setCopies} min={1} max={cap} />
        <Field label="Reason" value={reason} onChange={setReason} max={500} />
      </FormCard>
      {office && (
        <>
          <Segmented
            name="ex-status"
            value={status}
            onChange={(v) => setStatus(v as typeof status)}
            options={[
              { id: "pending", label: "Waiting" },
              { id: "approved", label: "Approved" },
              { id: "refused", label: "Refused" },
            ]}
          />
          <Loaded q={list}>
            {() =>
              rows.length === 0 ? (
                <Empty>No requests here.</Empty>
              ) : (
                <ul className="space-y-2">
                  {rows.map((r) => (
                    <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{str(r.assessmentTitle)}</span>
                        <StatusPill status={str(r.usedAt) ? "used" : str(r.status)} />
                      </div>
                      <p>
                        {str(r.kind) === "print" ? "Print" : "Export"} · {num(r.copies)} cop
                        {num(r.copies) === 1 ? "y" : "ies"} ·{" "}
                        {str(r.requestedByName ?? r.requestedById).slice(0, 24)}
                      </p>
                      <p className="text-ink/80">{str(r.reason)}</p>
                      {str(r.status) === "pending" &&
                        (open === str(r.id) ? (
                          <div className="mt-2 space-y-2 border-t border-line pt-2">
                            <Field
                              label="Note (required if refusing)"
                              value={note}
                              onChange={setNote}
                              max={500}
                            />
                            <div className="flex flex-wrap gap-2">
                              <Go
                                busy={act.busy}
                                onClick={async () => {
                                  if (
                                    await act.run(
                                      X.postExportsDecide(str(r.id)),
                                      "POST",
                                      { approve: true, note: note.trim() || null },
                                      "Approved.",
                                    )
                                  )
                                    setOpen("");
                                }}
                              >
                                Approve
                              </Go>
                              <Go
                                quiet
                                danger
                                busy={act.busy}
                                disabled={!note.trim()}
                                onClick={async () => {
                                  if (
                                    await act.run(
                                      X.postExportsDecide(str(r.id)),
                                      "POST",
                                      { approve: false, note: note.trim() },
                                      "Refused.",
                                    )
                                  )
                                    setOpen("");
                                }}
                              >
                                Refuse
                              </Go>
                              <Go quiet onClick={() => setOpen("")}>
                                Cancel
                              </Go>
                            </div>
                          </div>
                        ) : (
                          <Go
                            quiet
                            onClick={() => {
                              setOpen(str(r.id));
                              setNote("");
                            }}
                          >
                            Decide
                          </Go>
                        ))}
                      {str(r.status) === "approved" && !str(r.usedAt) && (
                        <Go
                          busy={act.busy}
                          onClick={async () => {
                            if (await confirmAction("Use this approval now? It can only be used once."))
                              void act.run(
                                X.postExportsUse(str(r.id)),
                                "POST",
                                undefined,
                                "Approval used. Go ahead and print or export.",
                              );
                          }}
                        >
                          Use my approval
                        </Go>
                      )}
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </>
      )}
      {act.err && <State tone="danger">{act.err}</State>}
    </div>
  );
}

export function BankGrantsPanel() {
  const [n, setN] = useState(0);
  const list = useGet<unknown>(X.getBankGrants, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const dir = useDirectory();
  const units = useUnitOptions();
  const [user, setUser] = useState("");
  const [unit, setUnit] = useState("");
  const [perm, setPerm] = useState("view");
  const [expires, setExpires] = useState("");
  const rows = rowsOf(list.data, "items", "grants");
  const exp = expires ? new Date(expires).getTime() : 0;
  const problem = !user
    ? "Choose the person."
    : !unit
      ? "Choose the unit."
      : !exp
        ? "Choose when access ends."
        : exp <= Date.now()
          ? "Access must end in the future."
          : exp - Date.now() > 366 * 86_400_000
            ? "Access can last at most a year."
            : "";
  return (
    <div className="space-y-4">
      <Banner>
        When the exam rules require grants, only people with a grant can open a unit’s question
        bank. “View” lets them read questions; “edit” lets them change them. Every grant ends on a
        date.
      </Banner>
      <FormCard
        title="Give access to a question bank"
        submit="Give access"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            X.postBankGrants,
            "POST",
            {
              userId: user,
              unitId: unit,
              permission: perm,
              expiresAt: dateTimeLocalToIso(expires),
            },
            "Access given.",
          );
          if (ok) setExpires("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">This is off because: {problem}</p>}
        <PersonPicker
          labelText="Person"
          value={user}
          onChange={setUser}
          people={dir.people}
          ok={dir.ok}
          roles={[
            "TRAINER",
            "PROGRAMME_COORDINATOR",
            "DEPARTMENT_HEAD",
            "QA_OFFICER",
            "EXTERNAL_EXAMINER",
          ]}
        />
        <Choose1
          label="Unit"
          value={unit}
          onChange={setUnit}
          options={units.options}
          none="Choose a unit…"
          wide
        />
        <Select
          label="What may they do?"
          value={perm}
          onChange={setPerm}
          options={[
            { id: "view", label: "View questions" },
            { id: "edit", label: "View and edit questions" },
          ]}
        />
        <label className="block text-sm font-medium">
          Access ends
          <input
            type="datetime-local"
            value={expires}
            onChange={(e) => setExpires(e.target.value)}
            className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
          />
        </label>
      </FormCard>
      <Section title={`Grants (${rows.length})`}>
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>No grants have been given.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((g) => (
                  <li
                    key={str(g.id)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                  >
                    <span>
                      <span className="font-medium">
                        {str(g.userName ?? g.userId).slice(0, 30)}
                      </span>
                      <span className="block text-xs text-ink/60">
                        {str(g.unitCode ?? g.unitId).slice(0, 20)} · {str(g.permission)} · until{" "}
                        {stamp(str(g.expiresAt))}
                        {str(g.revokedAt) && " · withdrawn"}
                      </span>
                    </span>
                    {!str(g.revokedAt) && (
                      <TwoStep
                        label="Withdraw"
                        sure="Yes, withdraw"
                        danger
                        onYes={() =>
                          void act.run(
                            X.deleteBankGrants(str(g.id)),
                            "DELETE",
                            undefined,
                            "Access withdrawn.",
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
    </div>
  );
}

export function ExamLogsPanel() {
  const [aid, setAid] = useState("");
  const [denied, setDenied] = useState(false);
  const [hours, setHours] = useState("24");
  const h = whole(hours);
  const qs = new URLSearchParams();
  if (aid) qs.set("assessmentId", aid);
  if (denied) qs.set("denied", "1");
  if (h && h > 0 && h <= 2160) qs.set("hours", String(h));
  const log = useGet<unknown>(`${X.getAccessLog}?${qs.toString()}`, [aid, denied, hours]);
  const audit = useGet<unknown>(aid ? X.getAuditTrail(aid) : null, [aid]);
  const rows = rowsOf(log.data, "items", "entries");
  const trail = rowsOf(audit.data, "items", "trail", "events");
  return (
    <div className="space-y-4">
      <Banner>
        Who opened exam papers, and everything that happened to one assessment. Refused attempts are
        marked, so a pattern of someone trying to get in early is easy to see.
      </Banner>
      <AssessmentChoice value={aid} onChange={setAid} label="Only this assessment" />
      <div className="grid gap-3 sm:grid-cols-2">
        <NumBox
          label="Look back"
          value={hours}
          onChange={setHours}
          min={1}
          max={2160}
          suffix="hours"
        />
        <Check label="Show refused attempts only" checked={denied} onChange={setDenied} />
      </div>
      <Loaded q={log}>
        {() => (
          <AutoTable
            caption="Access log"
            rows={rows.map((r) => ({
              When: stamp(str(r.createdAt ?? r.at)),
              Who: str(r.userName ?? r.userId).slice(0, 28),
              What: str(r.action ?? r.what).replace(/_/g, " "),
              Result: str(r.allowed) === "false" || r.denied === true ? "Refused" : "Allowed",
            }))}
            empty="Nothing was recorded in this period."
            max={4}
          />
        )}
      </Loaded>
      {aid && (
        <Section title="Everything about this assessment">
          <Loaded q={audit}>
            {() => (
              <AutoTable
                caption="Audit trail"
                rows={trail.map((r) => ({
                  When: stamp(str(r.createdAt ?? r.at)),
                  Event: str(r.action ?? r.event).replace(/_/g, " "),
                  By: str(r.actorName ?? r.actorId).slice(0, 24),
                  Detail: str(r.detail ?? r.note).slice(0, 80),
                }))}
                empty="No events recorded."
                max={4}
              />
            )}
          </Loaded>
        </Section>
      )}
    </div>
  );
}

export function RetentionSecurityPanel({ canRun }: { canRun: boolean }) {
  const hist = useGet<unknown>(X.getRetention);
  const [days, setDays] = useState("30");
  const d = whole(days);
  const review = useGet<unknown>(`${X.getSecurityReview}?days=${d && d > 0 && d <= 365 ? d : 30}`, [
    days,
  ]);
  const run = useResult<Record<string, unknown>>();
  const [sure, setSure] = useState(false);
  const rows = rowsOf(hist.data, "items", "runs");
  const r = rec(review.data);
  return (
    <div className="space-y-4">
      <Banner>
        Old exam records are removed after the time set in the exam rules. Always preview first;
        removal cannot be undone. The security summary shows what looks unusual in the period you
        choose.
      </Banner>
      <Section title="Security summary">
        <NumBox label="Look back" value={days} onChange={setDays} min={1} max={365} suffix="days" />
        <Loaded q={review}>
          {() => (
            <div className="space-y-2">
              <Stats>
                {Object.entries(r)
                  .filter(([, v]) => typeof v === "number")
                  .slice(0, 6)
                  .map(([k, v]) => (
                    <Stat
                      key={k}
                      label={k.replace(/([A-Z])/g, " $1").toLowerCase()}
                      value={String(v)}
                      tone={
                        /denied|refused|critical|malpractice/i.test(k) && (v as number) > 0
                          ? "warn"
                          : "neutral"
                      }
                    />
                  ))}
              </Stats>
              <ResultView data={review.data} caption="Details" />
            </div>
          )}
        </Loaded>
      </Section>
      <Section title="Removing old records">
        <Loaded q={hist}>
          {() => (
            <AutoTable
              caption="Earlier runs"
              rows={rows.map((x) => ({
                When: stamp(str(x.ranAt ?? x.createdAt)),
                Kind: x.dryRun === true ? "Preview" : "Removed",
                "Access log entries": num(x.accessLog ?? x.accessLogRemoved),
                Incidents: num(x.incidents ?? x.incidentsRemoved),
              }))}
              empty="Nothing has been run yet."
            />
          )}
        </Loaded>
        {canRun ? (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <Go
                quiet
                busy={run.busy}
                onClick={async () => {
                  await run.run(X.postRetentionRun, "POST", { dryRun: true });
                  hist.reload();
                }}
              >
                Preview what would be removed
              </Go>
            </div>
            <Check
              label="I have looked at the preview and want the records removed"
              checked={sure}
              onChange={setSure}
            />
            <Go
              danger
              busy={run.busy}
              disabled={!sure}
              onClick={async () => {
                if (await confirmAction("Remove old exam records for good?")) {
                  await run.run(X.postRetentionRun, "POST", { dryRun: false });
                  hist.reload();
                  setSure(false);
                }
              }}
            >
              Remove them now
            </Go>
            {run.err && <State tone="danger">{run.err}</State>}
            {run.data && <ResultView data={run.data} caption="Result" />}
          </div>
        ) : (
          <p className="text-xs text-ink/60">
            Only the super admin or examination office can run this.
          </p>
        )}
      </Section>
      <Tally items={[{ k: "Runs so far", v: rows.length }]} />
    </div>
  );
}
