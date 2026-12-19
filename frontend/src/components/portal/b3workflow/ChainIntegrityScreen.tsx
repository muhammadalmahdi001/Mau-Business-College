// B3 ROOT-030 — approvals that did not follow their chain: scan, review and close findings.
// Routes called: GET /registry-b3-workflow/integrity/{summary,findings}; POST /integrity/scan, /integrity/findings/:id/handle
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, when, words } from "../ui51";
import { Card, Chip, Field, Figure, FigureRow } from "../ui56";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";
import { ActionButton, tone } from "../b3shared";

const BASE = "/registry-b3-workflow";
type Finding = {
  id: string;
  request: string;
  kind: string;
  kindText: string;
  severity: string;
  detail: string;
  actor: string;
  status: string;
  frozen: boolean;
  detectedAt: string;
  handledBy: string;
  note: string | null;
};
type Summary = { open: number; openCritical: number; acknowledged: number; closed: number };
const FILTERS = [
  { id: "open", label: "Open" },
  { id: "acknowledged", label: "Acknowledged" },
  { id: "resolved", label: "Resolved" },
  { id: "dismissed", label: "Dismissed" },
];

export default function ChainIntegrityScreen() {
  const [status, setStatus] = useState("open");
  const summary = useGet<Summary>(`${BASE}/integrity/summary`);
  const list = useGet<Finding[]>(`${BASE}/integrity/findings?status=${status}`, [status]);
  const refresh = () => {
    list.reload();
    summary.reload();
  };
  const scan = useAction(refresh);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Approval-chain integrity"
        intro="Checks that every approval came from the people the workflow names, in order, and not from the person who asked. A request with an open critical finding cannot be decided until it is reviewed."
        actions={
          <ActionButton
            busy={scan.busy}
            onClick={() =>
              void scan.run(
                `${BASE}/integrity/scan`,
                "POST",
                { days: 30 },
                "Scan finished. New findings appear below.",
              )
            }
          >
            Scan the last 30 days
          </ActionButton>
        }
      />
      <Notice msg={scan.msg} err={scan.err} />
      <Loaded q={summary}>
        {(s) => (
          <FigureRow>
            <Figure label="Open" value={s.open} tone={s.open ? "warn" : "ok"} />
            <Figure
              label="Critical and open"
              value={s.openCritical}
              tone={s.openCritical ? "danger" : "ok"}
            />
            <Figure label="Acknowledged" value={s.acknowledged} />
            <Figure label="Closed" value={s.closed} />
          </FigureRow>
        )}
      </Loaded>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Status">
        {FILTERS.map((f) => (
          <Chip key={f.id} on={status === f.id} onClick={() => setStatus(f.id)}>
            {f.label}
          </Chip>
        ))}
      </div>
      <Loaded q={list} empty={<Empty>No findings here.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No findings here.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((f) => (
                <li key={f.id}>
                  <FindingCard f={f} onDone={refresh} />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

function FindingCard({ f, onDone }: { f: Finding; onDone: () => void }) {
  const [note, setNote] = useState("");
  const act = useAction(() => {
    setNote("");
    onDone();
  });
  const closed = f.status === "resolved" || f.status === "dismissed";
  return (
    <Card title={`${f.request}`} tone={f.severity === "critical" && !closed ? "danger" : "neutral"}>
      <p className="text-sm">
        <ToneBadge text={f.severity} tone={tone(f.severity)} />{" "}
        <ToneBadge text={words(f.status)} tone={tone(f.status)} /> {f.kindText} ·{" "}
        {when(f.detectedAt)}
      </p>
      <p className="mt-1 text-sm">{f.detail}</p>
      {f.actor && <p className="text-xs text-ink/65">Person involved: {f.actor}</p>}
      {f.frozen && (
        <Banner tone="danger" title="On hold">
          Nobody can decide this request until this finding is handled.
        </Banner>
      )}
      {f.note && (
        <p className="mt-1 text-sm">
          {f.handledBy}: {f.note}
        </p>
      )}
      {!closed && (
        <div className="mt-2 space-y-2">
          <Field
            label="What did you find or do?"
            value={note}
            onChange={setNote}
            area
            rows={2}
            max={1000}
            hint="Needed to resolve or dismiss. Not needed to acknowledge."
          />
          <div className="flex flex-wrap gap-2">
            {f.status === "open" && (
              <ActionButton
                kind="plain"
                busy={act.busy}
                onClick={() =>
                  void act.run(
                    `${BASE}/integrity/findings/${f.id}/handle`,
                    "POST",
                    { to: "acknowledged", note },
                    "Acknowledged.",
                  )
                }
              >
                Acknowledge
              </ActionButton>
            )}
            <ActionButton
              busy={act.busy}
              disabled={note.trim().length < 10}
              why="Write at least 10 characters."
              onClick={() =>
                void act.run(
                  `${BASE}/integrity/findings/${f.id}/handle`,
                  "POST",
                  { to: "resolved", note },
                  "Resolved.",
                )
              }
            >
              Resolve
            </ActionButton>
            <ActionButton
              kind="warn"
              busy={act.busy}
              disabled={note.trim().length < 10}
              why="Say why it is not a problem."
              onClick={() =>
                void act.run(
                  `${BASE}/integrity/findings/${f.id}/handle`,
                  "POST",
                  { to: "dismissed", note },
                  "Dismissed.",
                )
              }
            >
              Dismiss as not a problem
            </ActionButton>
          </div>
        </div>
      )}
      <Notice msg={act.msg} err={act.err} />
    </Card>
  );
}
