// B3 WFL-013 — the queue of downstream undo steps after an approval was reversed, with retry and a hand-handled record.
// Routes called: GET /registry-b3-workflow/follow-ups{,/summary}; POST /registry-b3-workflow/follow-ups/:id/{retry,handled}
import { useState } from "react";
import { Loaded, Notice, Tabs, useAction, useGet, when } from "../ui51";
import { Card, Figure, FigureRow } from "../ui56";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";
import { ActionButton, Section, tone } from "../b3shared";
import { Field } from "../ui56";

const BASE = "/registry-b3-workflow";
type Item = {
  id: string;
  request: string;
  reason: string;
  reversedAt: string | null;
  kindLabel: string;
  status: string;
  attempts: number;
  explanation: string;
  lastError: string | null;
  resolvedBy: string | null;
  resolvedNote: string | null;
  updatedAt: string;
  canRetry: boolean;
};
type Summary = { open: number; applied: number; skipped: number; byHand: number };
const TABS = [
  { id: "open", label: "Needs follow-up" },
  { id: "applied", label: "Undone" },
  { id: "handled_manually", label: "Handled by hand" },
  { id: "not_required", label: "Nothing to undo" },
];

export default function ReversalFollowUpScreen() {
  const [tab, setTab] = useState("open");
  const summary = useGet<Summary>(`${BASE}/follow-ups/summary`);
  const q = useGet<Item[]>(`${BASE}/follow-ups?status=${tab}`, [tab]);
  const refresh = () => {
    q.reload();
    summary.reload();
  };
  return (
    <div className="space-y-4">
      <PageHeader
        title="Reversal follow-up"
        intro="When an approved request is reversed, the record it changed has to be put back. Anything that could not be undone automatically waits here."
      />
      <Loaded q={summary}>
        {(s) => (
          <FigureRow>
            <Figure label="Needs follow-up" value={s.open} tone={s.open ? "danger" : "ok"} />
            <Figure label="Undone" value={s.applied} />
            <Figure label="Handled by hand" value={s.byHand} />
            <Figure label="Nothing to undo" value={s.skipped} />
          </FigureRow>
        )}
      </Loaded>
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Follow-up status" />
      <Loaded q={q} empty={<Empty>Nothing here.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>Nothing here.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((i) => (
                <li key={i.id}>
                  <ItemCard item={i} onDone={refresh} />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

function ItemCard({ item, onDone }: { item: Item; onDone: () => void }) {
  const [note, setNote] = useState("");
  const act = useAction(() => {
    setNote("");
    onDone();
  });
  const open = item.status === "failed" || item.status === "pending";
  return (
    <Card title={`${item.kindLabel}: ${item.request}`} tone={open ? "danger" : "neutral"}>
      <p className="text-sm">
        <ToneBadge text={item.status} tone={tone(item.status)} /> · tried {item.attempts} time
        {item.attempts === 1 ? "" : "s"} · {when(item.updatedAt)}
      </p>
      <p className="mt-1 text-sm">{item.explanation}</p>
      {item.reason && <p className="text-xs text-ink/65">Reversed because: {item.reason}</p>}
      {item.lastError && (
        <Banner tone="danger" title="What went wrong">
          {item.lastError}
        </Banner>
      )}
      {item.resolvedNote && (
        <p className="mt-1 text-sm">
          Handled by {item.resolvedBy}: {item.resolvedNote}
        </p>
      )}
      {open && (
        <Section title="What to do">
          <div className="flex flex-wrap gap-3">
            <ActionButton
              kind="plain"
              busy={act.busy}
              disabled={!item.canRetry}
              why="Retried too many times. Fix the cause or record what you did."
              onClick={() =>
                void act.run(
                  `${BASE}/follow-ups/${item.id}/retry`,
                  "POST",
                  undefined,
                  "Tried again.",
                )
              }
            >
              Try the undo again
            </ActionButton>
          </div>
          <Field
            label="Or record what you did by hand"
            value={note}
            onChange={setNote}
            area
            rows={2}
            max={1000}
            hint="For example: Registry phoned the applicant and withdrew the offer in the portal."
          />
          <ActionButton
            busy={act.busy}
            disabled={note.trim().length < 10}
            why="Write at least 10 characters."
            onClick={() =>
              void act.run(
                `${BASE}/follow-ups/${item.id}/handled`,
                "POST",
                { note },
                "Recorded as handled by hand.",
              )
            }
          >
            Mark as handled by hand
          </ActionButton>
        </Section>
      )}
      <Notice msg={act.msg} err={act.err} />
    </Card>
  );
}
