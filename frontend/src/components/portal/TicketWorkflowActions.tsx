// A31 SUP010/011/013/017-021/030 — escalate, reassign, reopen, refer and audit, shown inside an open ticket (staff).
import { useEffect, useState } from "react";
import { apiFetch } from "../../lib/api";

type Staff = { id: string; email: string; role: string };
type Ref = {
  id: string;
  type: string;
  toUserId: string;
  status: string;
  note: string;
  outcomeNote: string | null;
};
type Item = { at: string; kind: string; actor: string; detail: string };
const TYPES = ["academic", "technical", "accessibility", "library", "assessment"];
const ROLES: Record<string, string[]> = {
  academic: ["PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "TRAINER"],
  technical: ["ICT_ADMIN"],
  accessibility: ["COUNSELLOR"],
  library: ["LIBRARIAN"],
  assessment: ["EXAMINATION_OFFICER", "REGISTRAR"],
};

export default function TicketWorkflowActions({
  ticketId,
  status,
  staff,
  canAudit,
  onChanged,
}: {
  ticketId: string;
  status: string;
  staff: Staff[];
  canAudit: boolean;
  onChanged: () => void;
}) {
  const [reason, setReason] = useState("");
  const [to, setTo] = useState("");
  const [rType, setRType] = useState("academic");
  const [rTo, setRTo] = useState("");
  const [refs, setRefs] = useState<Ref[]>([]);
  const [trail, setTrail] = useState<Item[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const loadRefs = () =>
    apiFetch<Ref[]>(`/support-workflow/tickets/${ticketId}/referrals`)
      .then(setRefs)
      .catch(() => setRefs([]));
  useEffect(() => {
    void loadRefs();
  }, [ticketId]);
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      setReason("");
      setErr(null);
      onChanged();
      await loadRefs();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "That did not work.");
    }
  };
  const post = (path: string, body: unknown) =>
    apiFetch(`/support-workflow/tickets/${ticketId}/${path}`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  const receivers = staff.filter((s) => (ROLES[rType] ?? []).includes(s.role));
  return (
    <div className="mt-2 border-t border-line pt-2 text-sm">
      {err && (
        <p role="alert" className="text-red-700">
          {err}
        </p>
      )}
      <label className="sr-only" htmlFor={`wf-r-${ticketId}`}>
        Reason
      </label>
      <input
        id={`wf-r-${ticketId}`}
        className="input w-full"
        placeholder="Reason (at least 10 characters)"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      <div className="mt-1 flex flex-wrap items-center gap-2">
        {status !== "resolved" && status !== "escalated" && (
          <button
            className="btn-secondary"
            onClick={() => void run(() => post("escalate", { reason }))}
          >
            Escalate
          </button>
        )}
        {status !== "resolved" && (
          <>
            <select
              className="input"
              aria-label="Reassign to"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            >
              <option value="">Reassign to…</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.email}
                </option>
              ))}
            </select>
            <button
              className="btn-secondary"
              disabled={!to}
              onClick={() => void run(() => post("reassign", { toUserId: to, reason }))}
            >
              Reassign
            </button>
          </>
        )}
        {status === "resolved" && (
          <button
            className="btn-secondary"
            onClick={() => void run(() => post("reopen", { reason }))}
          >
            Reopen
          </button>
        )}
      </div>
      {status !== "resolved" && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select
            className="input"
            aria-label="Referral type"
            value={rType}
            onChange={(e) => {
              setRType(e.target.value);
              setRTo("");
            }}
          >
            {TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <select
            className="input"
            aria-label="Refer to"
            value={rTo}
            onChange={(e) => setRTo(e.target.value)}
          >
            <option value="">Refer to…</option>
            {receivers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.email}
              </option>
            ))}
          </select>
          <button
            className="btn-secondary"
            disabled={!rTo}
            onClick={() =>
              void run(() => post("referrals", { type: rType, toUserId: rTo, note: reason }))
            }
          >
            Refer
          </button>
          <span className="text-xs text-ink/50">The reason box is used as the referral note.</span>
        </div>
      )}
      {refs.length > 0 && (
        <ul className="mt-1 text-xs">
          {refs.map((r) => (
            <li key={r.id}>
              Referral: {r.type} · {r.status}
              {r.outcomeNote ? ` · ${r.outcomeNote}` : ""}
            </li>
          ))}
        </ul>
      )}
      {canAudit && (
        <div className="mt-1">
          <button
            className="text-xs underline"
            onClick={async () =>
              setTrail(
                trail
                  ? null
                  : await apiFetch<Item[]>(`/support-workflow/tickets/${ticketId}/audit`).catch(
                      () => [],
                    ),
              )
            }
          >
            {trail ? "Hide audit trail" : "Audit trail"}
          </button>
          {trail && (
            <ul className="text-xs">
              {trail.map((t, i) => (
                <li key={i}>
                  {new Date(t.at).toLocaleString()} · {t.kind.replace(/_/g, " ")} · {t.actor} ·{" "}
                  {t.detail}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
