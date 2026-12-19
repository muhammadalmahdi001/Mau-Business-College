// B2 workflow desk — the case view of one request: stages, evidence, decision, history, cancel/reverse/resubmit.
// Routes called:
//   GET  /workflows/instances/:id/case          POST /workflows/instances/:id/act
//   POST /workflows/instances/:id/evidence      POST /workflows/evidence/:id/withdraw
//   POST /workflows/instances/:id/resubmit      POST /workflows/instances/:id/cancel
//   POST /workflows/instances/:id/reverse       GET  /workflows/instances/:id/integrity
import { useState } from "react";
import { apiFetch, openEvidenceFile, uploadEvidenceFile } from "../../../lib/api";
import { Loaded, Notice, useAction, useGet, when } from "../ui51";
import { Card, Check, Chip, Field, TwoStep } from "../ui56";
import { Banner, Hint, ToneBadge } from "../ui57";
import { Timeline } from "../ui58";
import {
  ACTION_TEXT,
  STATUS_TEXT,
  bandText,
  numOrNullText,
  roleName,
  statusTone,
  type CaseData,
} from "./wfShared";

const BASE = "/workflows";

export default function WorkflowCasePanel({
  id,
  onChanged,
}: {
  id: string;
  onChanged?: () => void;
}) {
  const q = useGet<CaseData>(`${BASE}/instances/${id}/case`);
  const refresh = () => {
    q.reload();
    onChanged?.();
  };
  return <Loaded q={q}>{(c) => <CaseBody id={id} c={c} refresh={refresh} />}</Loaded>;
}

function CaseBody({ id, c, refresh }: { id: string; c: CaseData; refresh: () => void }) {
  const s = c.summary;
  const act = useAction(refresh);
  const [comment, setComment] = useState("");
  const [note, setNote] = useState("");
  const [checked, setChecked] = useState<null | {
    ok: boolean;
    total: number;
    sealed: number;
    legacy: number;
    reason?: string;
  }>(null);
  const [checking, setChecking] = useState(false);

  async function recheck() {
    setChecking(true);
    try {
      setChecked(
        await apiFetch<{
          ok: boolean;
          total: number;
          sealed: number;
          legacy: number;
          reason?: string;
        }>(`${BASE}/instances/${id}/integrity`),
      );
    } catch {
      setChecked({
        ok: false,
        total: 0,
        sealed: 0,
        legacy: 0,
        reason: "The check could not be run. Try again.",
      });
    } finally {
      setChecking(false);
    }
  }
  const shown = checked ?? c.integrity;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-xl">{s.title}</h2>
          <p className="text-sm text-ink/70">
            {s.workflow} (version {s.version}) · started by {s.startedByName} on {when(s.startedAt)}
            {s.amount !== null && <> · amount KES {s.amount.toLocaleString()}</>}
          </p>
        </div>
        <ToneBadge text={STATUS_TEXT[s.status] ?? s.status} tone={statusTone(s.status)} />
      </div>

      {s.status === "in_progress" && s.dueAt && (
        <Banner
          tone={c.dueText.includes("overdue") ? "danger" : "neutral"}
          title={`${s.currentStageName ?? "Current stage"}: ${c.dueText}`}
        >
          {s.escalationLevel > 0
            ? `Escalated ${s.escalationLevel} time${s.escalationLevel === 1 ? "" : "s"}.`
            : "No escalation yet."}
        </Banner>
      )}
      {s.status === "returned" && (
        <Banner tone="warn" title="Sent back">
          The requester must fix the points raised and resubmit. Resubmissions so far:{" "}
          {s.resubmitCount}.
        </Banner>
      )}
      {s.cancelReason && (
        <Banner tone="danger" title="Cancelled">
          {s.cancelReason}
        </Banner>
      )}
      {s.reverseReason && (
        <Banner tone="danger" title="Approval reversed">
          {s.reverseReason}
        </Banner>
      )}

      <Card title="Route">
        <ol className="space-y-2">
          {c.stages.map((st) => (
            <li
              key={st.order}
              className={`flex flex-wrap items-center justify-between gap-2 border px-3 py-2 text-sm ${st.state === "current" ? "border-navy bg-navy/5" : "border-line"}`}
            >
              <span>
                <strong>
                  {st.order}. {st.name}
                </strong>
                <span className="text-ink/65">
                  {" "}
                  —{" "}
                  {st.namedApprovers.length
                    ? st.namedApprovers.join(", ")
                    : roleName(st.approverRole)}
                </span>
                {(st.minAmount !== null || st.maxAmount !== null) && (
                  <span className="block text-xs text-ink/60">
                    {bandText(st.minAmount, st.maxAmount)}
                  </span>
                )}
              </span>
              <ToneBadge
                text={
                  st.state === "current" ? "Now" : st.state === "approved" ? "Approved" : "Later"
                }
                tone={st.state === "approved" ? "ok" : st.state === "current" ? "warn" : "neutral"}
              />
            </li>
          ))}
        </ol>
      </Card>

      <EvidenceBlock id={id} c={c} refresh={refresh} />

      {(s.status === "in_progress" || s.status === "returned") && (
        <Card title="Your decision">
          {c.you.actingForDelegator && (
            <Banner tone="neutral" title="Acting as a delegate">
              You are deciding this on behalf of someone who delegated their approvals to you. It is
              recorded that way.
            </Banner>
          )}
          {c.you.canDecide ? (
            <div className="space-y-3">
              {c.checklist.missing.length > 0 && (
                <Banner tone="warn" title="Evidence missing">
                  Attach: {c.checklist.missing.join(", ")} before approving.
                </Banner>
              )}
              <Field
                label="Comment"
                area
                rows={3}
                value={comment}
                onChange={setComment}
                hint="Required when you reject. Visible in the history."
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="min-h-[44px] bg-navy px-4 text-sm text-white disabled:opacity-50"
                  disabled={act.busy || c.checklist.missing.length > 0}
                  onClick={async () => {
                    if (
                      await act.run(
                        `${BASE}/instances/${id}/act`,
                        "POST",
                        { action: "approve", comment: comment || undefined },
                        "Approved.",
                      )
                    )
                      setComment("");
                  }}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="min-h-[44px] border border-red-700 px-4 text-sm text-red-700 disabled:opacity-50"
                  disabled={act.busy || comment.trim().length < 5}
                  onClick={async () => {
                    if (
                      await act.run(
                        `${BASE}/instances/${id}/act`,
                        "POST",
                        { action: "reject", comment },
                        "Sent back with your reason.",
                      )
                    )
                      setComment("");
                  }}
                >
                  Reject
                </button>
              </div>
              {c.checklist.missing.length > 0 && (
                <Hint>Approve is off until the required evidence is attached.</Hint>
              )}
              {comment.trim().length < 5 && (
                <Hint>Reject is off until you give a reason of at least 5 characters.</Hint>
              )}
            </div>
          ) : (
            <p className="text-sm text-ink/70">
              {c.you.cannotDecideBecause ?? "You cannot decide this request."}
            </p>
          )}
          {s.status === "in_progress" && (
            <div className="mt-3 border-t border-line pt-3">
              <Field label="Add a note without deciding" value={note} onChange={setNote} />
              <button
                type="button"
                className="mt-2 min-h-[44px] border border-navy px-3 text-sm text-navy disabled:opacity-50"
                disabled={act.busy || !note.trim()}
                onClick={async () => {
                  if (
                    await act.run(
                      `${BASE}/instances/${id}/act`,
                      "POST",
                      { action: "comment", comment: note },
                      "Note added.",
                    )
                  )
                    setNote("");
                }}
              >
                Add note
              </button>
            </div>
          )}
          <Notice msg={act.msg} err={act.err} />
        </Card>
      )}

      {c.you.canResubmit && <ResubmitBlock id={id} amount={s.amount} refresh={refresh} />}
      {(c.you.canCancel || c.you.canReverse) && <EndBlock id={id} c={c} refresh={refresh} />}

      <Card
        title="History"
        action={
          <button
            type="button"
            className="min-h-[44px] text-sm text-navy underline disabled:opacity-50"
            disabled={checking}
            onClick={recheck}
          >
            {checking ? "Checking…" : "Check history is untampered"}
          </button>
        }
      >
        {shown.ok ? (
          <Banner tone="ok" title="History verified">
            {shown.sealed} sealed step{shown.sealed === 1 ? "" : "s"} are intact
            {shown.legacy
              ? `; ${shown.legacy} older step${shown.legacy === 1 ? "" : "s"} pre-date sealing and cannot be verified`
              : ""}
            .
          </Banner>
        ) : (
          <Banner tone="danger" title="History does not verify">
            {shown.reason ?? "A step was changed or removed."}
          </Banner>
        )}
        <div className="mt-3">
          <Timeline
            items={c.history.map((h) => ({
              id: h.id,
              at: h.actedAt,
              title: `${ACTION_TEXT[h.action] ?? h.action} by ${h.actedByName}${h.onBehalfOfName ? ` (for ${h.onBehalfOfName})` : ""}`,
              note: h.comment ?? undefined,
              tone:
                h.action === "approve"
                  ? "ok"
                  : h.action === "reject" || h.action === "cancel" || h.action === "reverse"
                    ? "danger"
                    : "neutral",
            }))}
          />
        </div>
      </Card>

      {c.escalations.length > 0 && (
        <Card title="Escalations">
          <ul className="space-y-1 text-sm">
            {c.escalations.map((e) => (
              <li key={e.id}>
                Level {e.level}: escalated to {roleName(e.toRole)} — {e.reason} ({when(e.at)})
              </li>
            ))}
          </ul>
        </Card>
      )}
      {c.compensations.length > 0 && (
        <Card title="Undo actions after reversal">
          <ul className="space-y-1 text-sm">
            {c.compensations.map((e) => (
              <li key={e.id}>
                {e.kind.replace(/_/g, " ")}: {e.status} ({when(e.at)}, by {e.requestedByName})
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function EvidenceBlock({ id, c, refresh }: { id: string; c: CaseData; refresh: () => void }) {
  const act = useAction(refresh);
  const open = c.summary.status === "in_progress" || c.summary.status === "returned";
  const labels = c.checklist.items.map((i) => i.label);
  const [label, setLabel] = useState("");
  const [link, setLink] = useState("");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [pct, setPct] = useState<number | null>(null);
  const [err, setErr] = useState("");

  async function add() {
    setErr("");
    let assetId: string | undefined;
    let fileName: string | undefined;
    try {
      if (file) {
        setPct(0);
        const up = await uploadEvidenceFile(file, setPct);
        assetId =
          (up as unknown as { id?: string; assetId?: string }).id ??
          (up as unknown as { assetId?: string }).assetId;
        fileName = file.name;
        setPct(null);
      }
    } catch (e) {
      setPct(null);
      setErr((e as Error).message || "The file could not be uploaded.");
      return;
    }
    const ok = await act.run(
      `${BASE}/instances/${id}/evidence`,
      "POST",
      {
        label: label.trim(),
        assetId,
        fileName,
        url: link.trim() || undefined,
        note: text.trim() || undefined,
      },
      "Evidence added.",
    );
    if (ok) {
      setLabel("");
      setLink("");
      setText("");
      setFile(null);
    }
  }
  const ready = label.trim().length > 0 && (!!file || link.trim() || text.trim());
  const live = c.evidence.filter((e) => e.live);
  return (
    <Card title="Evidence">
      {c.checklist.items.length > 0 && (
        <ul className="mb-3 space-y-1 text-sm">
          {c.checklist.items.map((i) => (
            <li key={i.label} className="flex items-center gap-2">
              <span aria-hidden>{i.provided ? "✔" : "○"}</span>
              <span>
                {i.label}
                {i.required ? "" : " (optional)"}
              </span>
              <span className={i.provided ? "text-green-800" : "text-red-700"}>
                {i.provided ? "attached" : "missing"}
              </span>
            </li>
          ))}
        </ul>
      )}
      {live.length === 0 ? (
        <Hint>Nothing attached yet.</Hint>
      ) : (
        <ul className="mb-3 divide-y divide-line border border-line text-sm">
          {live.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span>
                <strong>{e.label}</strong> — {e.fileName ?? e.url ?? e.note}
                <span className="block text-xs text-ink/60">
                  Added by {e.addedByName} · {when(e.addedAt)} · stage {e.stageOrder}
                </span>
              </span>
              <span className="flex items-center gap-3">
                {e.assetId && (
                  <button
                    type="button"
                    className="min-h-[44px] text-navy underline"
                    onClick={() => void openEvidenceFile(e.assetId as string)}
                  >
                    Open file
                  </button>
                )}
                {e.url && (
                  <a className="text-navy underline" href={e.url} target="_blank" rel="noreferrer">
                    Open link
                  </a>
                )}
                {open && (
                  <TwoStep
                    label="Withdraw"
                    danger
                    sure="Yes, withdraw"
                    onYes={() =>
                      void act.run(
                        `${BASE}/evidence/${e.id}/withdraw`,
                        "POST",
                        undefined,
                        "Evidence withdrawn.",
                      )
                    }
                  />
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <div className="space-y-2 border-t border-line pt-3">
          <p className="text-sm font-medium">Add evidence</p>
          {labels.length > 0 && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Pick a required item">
              {labels.map((l) => (
                <Chip key={l} on={label === l} onClick={() => setLabel(l)}>
                  {l}
                </Chip>
              ))}
            </div>
          )}
          <Field
            label="What is it?"
            value={label}
            onChange={setLabel}
            max={120}
            hint="Pick a required item above or type your own."
          />
          <div>
            <label htmlFor="wf-ev-file" className="block text-sm font-medium">
              File
            </label>
            <input
              id="wf-ev-file"
              type="file"
              className="mt-1 block min-h-[44px] text-sm"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            {pct !== null && (
              <p className="text-xs text-ink/60" role="status">
                Uploading… {pct}%
              </p>
            )}
          </div>
          <Field label="Or a link" value={link} onChange={setLink} placeholder="https://" />
          <Field label="Or a note" value={text} onChange={setText} area rows={2} />
          <button
            type="button"
            className="min-h-[44px] bg-navy px-4 text-sm text-white disabled:opacity-50"
            disabled={!ready || act.busy || pct !== null}
            onClick={add}
          >
            Attach evidence
          </button>
          {!ready && (
            <Hint>Save is off until you name the evidence and add a file, link or note.</Hint>
          )}
          <Notice msg={act.msg} err={err || act.err} />
        </div>
      )}
    </Card>
  );
}

function ResubmitBlock({
  id,
  amount,
  refresh,
}: {
  id: string;
  amount: number | null;
  refresh: () => void;
}) {
  const act = useAction(refresh);
  const [note, setNote] = useState("");
  const [amt, setAmt] = useState(amount === null ? "" : String(amount));
  return (
    <Card title="Fix and resubmit" tone="warn">
      <Field
        label="What did you change?"
        area
        rows={3}
        value={note}
        onChange={setNote}
        hint="Approvers will read this first."
      />
      <Field label="Amount (KES), if it changed" value={amt} onChange={setAmt} type="text" />
      <button
        type="button"
        className="mt-2 min-h-[44px] bg-navy px-4 text-sm text-white disabled:opacity-50"
        disabled={act.busy || note.trim().length < 5}
        onClick={() =>
          void act.run(
            `${BASE}/instances/${id}/resubmit`,
            "POST",
            { note, amount: numOrNullText(amt) },
            "Resubmitted for approval.",
          )
        }
      >
        Resubmit
      </button>
      {note.trim().length < 5 && <Hint>Resubmit is off until you describe what changed.</Hint>}
      <Notice msg={act.msg} err={act.err} />
    </Card>
  );
}

function EndBlock({ id, c, refresh }: { id: string; c: CaseData; refresh: () => void }) {
  const act = useAction(refresh);
  const [reason, setReason] = useState("");
  const [sure, setSure] = useState(false);
  return (
    <Card title={c.you.canReverse ? "Reverse this approval" : "Cancel this request"} tone="danger">
      <Field
        label="Reason"
        area
        rows={2}
        value={reason}
        onChange={setReason}
        hint={
          c.you.canReverse
            ? "At least 10 characters. The programme or decision this approval changed will be put back."
            : "At least 5 characters. Everyone waiting on it is told."
        }
      />
      <Check label="I understand this cannot be undone" checked={sure} onChange={setSure} />
      <div className="mt-2">
        {c.you.canReverse ? (
          <TwoStep
            danger
            label="Reverse approval"
            sure="Yes, reverse it"
            disabled={!sure || reason.trim().length < 10 || act.busy}
            onYes={() =>
              void act.run(
                `${BASE}/instances/${id}/reverse`,
                "POST",
                { reason },
                "Approval reversed.",
              )
            }
          />
        ) : (
          <TwoStep
            danger
            label="Cancel request"
            sure="Yes, cancel it"
            disabled={!sure || reason.trim().length < 5 || act.busy}
            onYes={() =>
              void act.run(
                `${BASE}/instances/${id}/cancel`,
                "POST",
                { reason },
                "Request cancelled.",
              )
            }
          />
        )}
      </div>
      {(!sure || reason.trim().length < 5) && (
        <Hint>The button needs a reason and the tick box.</Hint>
      )}
      <Notice msg={act.msg} err={act.err} />
    </Card>
  );
}
