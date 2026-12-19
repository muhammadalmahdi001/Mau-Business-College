// A65 EXD — Support case actions. Real routes: GET /support/tickets, POST /support-workflow/tickets/:id/escalate, /reassign, /reopen, GET|POST /support-workflow/tickets/:id/referrals,
// GET /support-workflow/tickets/:id/audit, GET /support-workflow/referrals/mine, POST /support-workflow/referrals/:id/decide.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Empty, Segmented, asArr, str, type Rec } from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { Go } from "../ui59";
import { Select } from "../ui60";
import { nice } from "../ui61";
import { Section } from "../ui62";
import { SW } from "./support-workflowRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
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
const KINDS = [
  { id: "academic", label: "Academic" },
  { id: "technical", label: "Technical" },
  { id: "accessibility", label: "Accessibility" },
  { id: "library", label: "Library" },
  { id: "assessment", label: "Assessment" },
];
const FOR_KIND: Record<string, string[]> = {
  academic: ["PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "TRAINER"],
  technical: ["ICT_ADMIN"],
  accessibility: ["COUNSELLOR"],
  library: ["LIBRARIAN"],
  assessment: ["EXAMINATION_OFFICER", "TRAINER"],
};

export function TicketActionsPanel() {
  const [state, setState] = useState("");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(`/support/tickets${state ? `?status=${state}` : ""}`, [state, n]);
  const [open, setOpen] = useState("");
  const [mode, setMode] = useState("escalate");
  const dir = useDirectory();
  const act = useAction(() => setN((x) => x + 1));
  const [reason, setReason] = useState("");
  const [to, setTo] = useState("");
  const [kind, setKind] = useState("academic");
  const refs = useGet<unknown>(open && mode === "refer" ? SW.getTicketsReferrals(open) : null, [
    open,
    mode,
    n,
  ]);
  const trail = useGet<unknown>(open && mode === "audit" ? SW.getTicketsAudit(open) : null, [
    open,
    mode,
  ]);
  const rows = rowsOf(list.data, "tickets", "items", "rows");
  const ticket = rows.find((t) => str(t.id) === open);
  const rBad = reason.trim().length < 10 ? "Write a reason of at least 10 characters." : "";
  const toBad = mode === "reassign" || mode === "refer" ? (to ? "" : "Choose who it goes to.") : "";
  const problem = mode === "audit" ? "" : rBad || toBad;
  const send = async () => {
    const id = open;
    const ok =
      mode === "escalate"
        ? await act.run(
            SW.postTicketsEscalate(id),
            "POST",
            { reason: reason.trim(), toUserId: to || undefined },
            "Escalated.",
          )
        : mode === "reassign"
          ? await act.run(
              SW.postTicketsReassign(id),
              "POST",
              { toUserId: to, reason: reason.trim() },
              "Reassigned.",
            )
          : mode === "reopen"
            ? await act.run(
                SW.postTicketsReopen(id),
                "POST",
                { reason: reason.trim() },
                "Reopened.",
              )
            : await act.run(
                SW.postTicketsReferrals(id),
                "POST",
                { type: kind, toUserId: to, note: reason.trim() },
                "Referred.",
              );
    if (ok) {
      setReason("");
      setTo("");
    }
  };
  return (
    <div className="space-y-3">
      <Status act={act} />
      <Segmented
        name="ticket-state"
        value={state}
        onChange={setState}
        options={[
          { id: "", label: "All" },
          { id: "open", label: "Open" },
          { id: "escalated", label: "Escalated" },
          { id: "resolved", label: "Resolved" },
        ]}
      />
      <Loaded q={list}>
        {() =>
          rows.length === 0 ? (
            <Empty>No ticket matches.</Empty>
          ) : (
            <ul className="space-y-1">
              {rows.map((t) => (
                <li key={str(t.id)} className="rounded border border-line bg-white p-2 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {str(t.subject ?? t.title)}{" "}
                      <span className="text-xs text-ink/60">{stamp(str(t.createdAt))}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      <StatusPill status={str(t.status) || "open"} />
                      <Go quiet onClick={() => setOpen(open === str(t.id) ? "" : str(t.id))}>
                        {open === str(t.id) ? "Close" : "Act on it"}
                      </Go>
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      {ticket && (
        <Section title={`Ticket: ${str(ticket.subject ?? ticket.title)}`}>
          <Segmented
            name="ticket-mode"
            value={mode}
            onChange={(v) => {
              setMode(v);
              setTo("");
            }}
            options={[
              { id: "escalate", label: "Escalate" },
              { id: "reassign", label: "Reassign" },
              { id: "reopen", label: "Reopen" },
              { id: "refer", label: "Refer" },
              { id: "audit", label: "History" },
            ]}
          />
          {mode === "audit" ? (
            <Loaded q={trail}>
              {() => {
                const items = rowsOf(trail.data, "items", "events");
                return items.length === 0 ? (
                  <Empty>Nothing has been done on this ticket yet.</Empty>
                ) : (
                  <ul className="space-y-1 text-xs">
                    {items.map((a, i) => (
                      <li key={i} className="rounded bg-cream p-2">
                        {stamp(str(a.at ?? a.createdAt))} · {nice(str(a.kind ?? a.action))} ·{" "}
                        {str(a.detail)}
                      </li>
                    ))}
                  </ul>
                );
              }}
            </Loaded>
          ) : (
            <div className="mt-2 space-y-2">
              {mode === "refer" && (
                <Select
                  label="Kind of help needed"
                  value={kind}
                  onChange={(v) => {
                    setKind(v);
                    setTo("");
                  }}
                  options={KINDS}
                />
              )}
              {(mode === "reassign" || mode === "refer" || mode === "escalate") && (
                <PersonPicker
                  labelText={mode === "escalate" ? "Escalate to (optional)" : "Send to"}
                  value={to}
                  onChange={setTo}
                  people={dir.people}
                  ok={dir.ok}
                  roles={mode === "refer" ? FOR_KIND[kind] : undefined}
                />
              )}
              <Field
                label={mode === "refer" ? "Note for the person" : "Reason"}
                value={reason}
                onChange={setReason}
                area
                hint="At least 10 characters. It is kept on the ticket's history."
              />
              {problem && <p className="text-xs text-ink/60">This is off because: {problem}</p>}
              <TwoStep
                label={nice(mode)}
                sure="Yes, do it"
                disabled={!!problem || act.busy}
                onYes={send}
              />
            </div>
          )}
          {mode === "refer" && (
            <Loaded q={refs}>
              {() => {
                const rs = rowsOf(refs.data);
                return rs.length === 0 ? null : (
                  <ul className="mt-2 space-y-1 text-xs">
                    {rs.map((r) => (
                      <li key={str(r.id)} className="rounded bg-cream p-2">
                        {nice(str(r.type))} →{" "}
                        {dir.people.find((p) => p.id === str(r.toUserId))?.label ?? "a colleague"}{" "}
                        <StatusPill status={str(r.status)} />
                        {str(r.outcomeNote) && <span> — {str(r.outcomeNote)}</span>}
                      </li>
                    ))}
                  </ul>
                );
              }}
            </Loaded>
          )}
        </Section>
      )}
    </div>
  );
}

export function MyReferralsPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(SW.getReferralsMine, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [open, setOpen] = useState("");
  const [d, setD] = useState({ status: "accepted", note: "" });
  const rows = rowsOf(q.data);
  const bad =
    d.status !== "accepted" && d.note.trim().length < 3
      ? "Say why, so the sender knows what to do next."
      : "";
  return (
    <div className="space-y-3">
      <Status act={act} />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No one has referred a ticket to you.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{nice(str(r.type))} referral</span>
                    <StatusPill status={str(r.status)} />
                  </div>
                  <p className="text-xs">{str(r.note)}</p>
                  {str(r.status) === "pending" || str(r.status) === "open" ? (
                    open === str(r.id) ? (
                      <div className="mt-2 space-y-2">
                        <Select
                          label="Your answer"
                          value={d.status}
                          onChange={(v) => setD({ ...d, status: v })}
                          options={[
                            { id: "accepted", label: "I will take it" },
                            { id: "completed", label: "Done" },
                            { id: "declined", label: "I cannot take it" },
                          ]}
                        />
                        <Field
                          label="Note"
                          value={d.note}
                          onChange={(v) => setD({ ...d, note: v })}
                          area
                        />
                        {bad && (
                          <p className="text-xs text-ink/60">Sending is off because: {bad}</p>
                        )}
                        <div className="flex gap-2">
                          <Go
                            busy={act.busy}
                            disabled={!!bad}
                            onClick={async () => {
                              if (
                                await act.run(
                                  SW.postReferralsDecide(str(r.id)),
                                  "POST",
                                  { status: d.status, outcomeNote: d.note.trim() || undefined },
                                  "Answer sent.",
                                )
                              )
                                setOpen("");
                            }}
                          >
                            Send answer
                          </Go>
                          <Go quiet onClick={() => setOpen("")}>
                            Cancel
                          </Go>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-2">
                        <Go
                          quiet
                          onClick={() => {
                            setOpen(str(r.id));
                            setD({ status: "accepted", note: "" });
                          }}
                        >
                          Answer
                        </Go>
                      </div>
                    )
                  ) : str(r.outcomeNote) ? (
                    <p className="text-xs text-ink/60">Outcome: {str(r.outcomeNote)}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}
