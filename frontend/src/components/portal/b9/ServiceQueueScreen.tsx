// B9 — staff queue for student and alumni requests.
// Routes called: GET /registry-b9-desk/requests/queue, /requests/summary, /requests/:id; POST /requests/:id/take, /ask, /decide, /complete
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, when, words } from "../ui51";
import { Figure, FigureRow } from "../ui56";
import { Empty, PageHeader } from "../ui57";
import { ActionButton, SelectField } from "../b3shared";
import { Pill, TextArea, statusTone } from "./b9ui";

const BASE = "/registry-b9-desk";
type Q = {
  id: string;
  refNo: string;
  kindLabel: string;
  subject: string;
  requester: string;
  requesterRole: string;
  status: string;
  statusText: string;
  handler: string;
  ageDays: number;
  moves: string[];
};
type D = Q & {
  details: Record<string, unknown>;
  timeline: { id: string; action: string; note: string; by: string; at: string }[];
};
type Sum = { kind: string; label: string; open: number; done: number }[];

function Case({ r, reload }: { r: Q; reload: () => void }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const d = useGet<D>(open ? `${BASE}/requests/${r.id}` : null, [r.status]);
  const act = useAction(() => {
    setNote("");
    reload();
    d.reload();
  });
  const go = (p: string, body: unknown, ok: string) =>
    void act.run(`${BASE}/requests/${r.id}/${p}`, "POST", body, ok);
  return (
    <li className="border border-line bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-xs text-ink/60">
            {r.refNo} · {r.ageDays}d old
          </span>
          <p className="font-medium">{r.subject}</p>
          <p className="text-xs text-ink/65">
            {r.kindLabel} · from {r.requester} ({words(r.requesterRole)})
            {r.handler ? ` · handled by ${r.handler}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Pill text={r.statusText} tone={statusTone(r.status)} />
          <button
            type="button"
            className="min-h-[44px] px-2 text-sm text-navy underline"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? "Close" : "Open"}
          </button>
        </div>
      </div>
      {open && (
        <div className="mt-3 space-y-3 border-t border-line pt-3">
          <Loaded q={d}>
            {(x) => (
              <>
                <dl className="grid gap-1 text-sm sm:grid-cols-2">
                  {Object.entries(x.details).map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-xs text-ink/60">{words(k)}</dt>
                      <dd>{String(v)}</dd>
                    </div>
                  ))}
                </dl>
                <ol className="space-y-1 text-sm" aria-label="History">
                  {x.timeline.map((t) => (
                    <li key={t.id}>
                      <span className="text-ink/60">{when(t.at)}</span> — {words(t.action)} by{" "}
                      {t.by}
                      {t.note ? `: ${t.note}` : ""}
                    </li>
                  ))}
                </ol>
                {x.moves.length > 0 && (
                  <TextArea
                    label="Note to the person (required when asking or declining)"
                    value={note}
                    onChange={setNote}
                    rows={2}
                  />
                )}
                <div className="flex flex-wrap gap-2">
                  {x.moves.includes("take") && (
                    <ActionButton
                      kind="plain"
                      onClick={() => go("take", {}, "You are handling this request.")}
                      busy={act.busy}
                    >
                      Take it
                    </ActionButton>
                  )}
                  {x.moves.includes("ask") && (
                    <ActionButton
                      kind="plain"
                      onClick={() => go("ask", { note }, "Question sent.")}
                      disabled={note.trim().length < 5}
                      why="Write what you need first."
                      busy={act.busy}
                    >
                      Ask for more
                    </ActionButton>
                  )}
                  {x.moves.includes("decide") && (
                    <ActionButton
                      onClick={() => go("decide", { decision: "approved", note }, "Approved.")}
                      busy={act.busy}
                    >
                      Approve
                    </ActionButton>
                  )}
                  {x.moves.includes("decide") && (
                    <ActionButton
                      kind="warn"
                      onClick={() => go("decide", { decision: "rejected", note }, "Declined.")}
                      disabled={note.trim().length < 10}
                      why="Give the reason (10+ characters) to decline."
                      busy={act.busy}
                    >
                      Decline
                    </ActionButton>
                  )}
                  {x.moves.includes("complete") && (
                    <ActionButton
                      onClick={() => go("complete", { note }, "Marked done.")}
                      busy={act.busy}
                    >
                      Mark done
                    </ActionButton>
                  )}
                </div>
                <Notice msg={act.msg} err={act.err} />
              </>
            )}
          </Loaded>
        </div>
      )}
    </li>
  );
}

export default function ServiceQueueScreen() {
  const [status, setStatus] = useState("");
  const q = useGet<Q[]>(`${BASE}/requests/queue${status ? `?status=${status}` : ""}`, [status]);
  const sum = useGet<Sum>(`${BASE}/requests/summary`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Service requests"
        intro="Requests from students and alumni that your office handles. Take one, ask a question, decide, then mark it done."
      />
      <Loaded q={sum}>
        {(s) => (
          <FigureRow>
            {s.map((x) => (
              <Figure key={x.kind} label={x.label} value={x.open} />
            ))}
          </FigureRow>
        )}
      </Loaded>
      <SelectField
        label="Show"
        value={status}
        onChange={setStatus}
        blank="Waiting for action"
        options={[
          { id: "all", label: "Everything" },
          { id: "completed", label: "Done" },
          { id: "rejected", label: "Declined" },
          { id: "cancelled", label: "Cancelled" },
        ]}
      />
      <Loaded q={q} empty={<Empty>Nothing to show.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>Nothing to show.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <Case
                  key={r.id}
                  r={r}
                  reload={() => {
                    q.reload();
                    sum.reload();
                  }}
                />
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}
