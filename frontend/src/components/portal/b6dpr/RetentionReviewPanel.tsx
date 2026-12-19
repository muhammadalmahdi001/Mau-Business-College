// Routes called: GET /registry-b6-dpr/reviews, /deletions, /deletions/:id/certificate; POST /reviews/schedule|mark-overdue, /reviews/:id/complete, /deletions, /deletions/:id/verify
import { useState } from "react";
import { Loaded, useGet, day, when, words } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Banner, DataTable, Empty, ToneBadge, type Column } from "../ui57";
import { ActionButton, DateBox, NumberBox, SelectField, tone } from "../b3shared";
import { Item, inputDate, useDo } from "../b6shared/b6kit";
import { downloadFrom } from "../../../lib/api";

const BASE = "/registry-b6-dpr";
type Rev = {
  id: string;
  recordClass: string;
  retainDays: number | null;
  action: string | null;
  dueAt: string;
  state: string;
  held: boolean;
  outcome: string | null;
  note: string | null;
  reviewer: string | null;
  completedAt: string | null;
};
type Reviews = {
  items: Rev[];
  outcomes: { id: string; label: string }[];
  canWork: boolean;
  tally: { overdue: number; dueSoon: number; completed: number };
};
type Ev = {
  id: string;
  code: string;
  recordClass: string;
  itemCount: number;
  method: string;
  executedAt: string;
  executedBy: string;
  digest: string;
  backupExpiresAt: string | null;
  verifiedBy: string | null;
  backup: { state: string; label: string };
  intact: boolean;
};
type Evs = {
  items: Ev[];
  methods: { id: string; label: string }[];
  backupDays: number;
  canWork: boolean;
  tally: { inBackups: number; toVerify: number; complete: number };
};

export default function RetentionReviewPanel() {
  const q = useGet<Reviews>(`${BASE}/reviews`);
  const e = useGet<Evs>(`${BASE}/deletions`);
  const act = useDo(() => {
    q.reload();
    e.reload();
  });
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-6">
      {act.view}
      <Loaded q={q}>
        {(d) => (
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Yearly retention reviews</h2>
            <FigureRow>
              <Figure
                label="Overdue"
                value={d.tally.overdue}
                tone={d.tally.overdue ? "danger" : undefined}
              />
              <Figure label="Due in 30 days" value={d.tally.dueSoon} />
              <Figure label="Completed" value={d.tally.completed} />
            </FigureRow>
            {d.canWork && (
              <div className="flex gap-3">
                <ActionButton
                  kind="plain"
                  busy={act.busy}
                  onClick={() =>
                    void act.run(
                      `${BASE}/reviews/schedule`,
                      "POST",
                      {},
                      "Reviews scheduled for every retention rule.",
                    )
                  }
                >
                  Schedule missing reviews
                </ActionButton>
                <ActionButton
                  kind="plain"
                  busy={act.busy}
                  onClick={() =>
                    void act.run(
                      `${BASE}/reviews/mark-overdue`,
                      "POST",
                      {},
                      "Overdue reviews marked.",
                    )
                  }
                >
                  Mark overdue
                </ActionButton>
              </div>
            )}
            {d.items.filter((r) => r.state !== "completed").length === 0 && (
              <Empty>No open reviews. Schedule them to begin.</Empty>
            )}
            {d.items
              .filter((r) => r.state !== "completed")
              .map((r) => (
                <Item
                  key={r.id}
                  title={r.recordClass.replace(/_/g, " ")}
                  sub={`Due ${day(r.dueAt)}${r.retainDays ? ` · kept ${r.retainDays} days, then ${r.action}` : ""}`}
                  badges={
                    <>
                      <ToneBadge text={words(r.state)} tone={tone(r.state)} />
                      {r.held && <ToneBadge text="On hold" tone="danger" />}
                    </>
                  }
                  actions={
                    d.canWork ? (
                      <button
                        type="button"
                        className="min-h-[44px] text-sm underline"
                        onClick={() => setOpen(open === r.id ? null : r.id)}
                      >
                        {open === r.id ? "Close" : "Do this review"}
                      </button>
                    ) : undefined
                  }
                >
                  {open === r.id && (
                    <Complete
                      r={r}
                      outcomes={d.outcomes}
                      done={() => {
                        setOpen(null);
                        q.reload();
                      }}
                    />
                  )}
                </Item>
              ))}
          </section>
        )}
      </Loaded>
      <Loaded q={e}>
        {(d) => (
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Deletion evidence</h2>
            <Banner tone="neutral" title="Backups">
              Deleted data can stay in backups for up to {d.backupDays} days. A deletion is complete
              only once the backups have rolled over and someone else has checked.
            </Banner>
            <FigureRow>
              <Figure label="Still in backups" value={d.tally.inBackups} />
              <Figure
                label="Ready to verify"
                value={d.tally.toVerify}
                tone={d.tally.toVerify ? "warn" : undefined}
              />
              <Figure label="Complete" value={d.tally.complete} />
            </FigureRow>
            {d.canWork && (
              <ActionButton kind={adding ? "plain" : "primary"} onClick={() => setAdding(!adding)}>
                {adding ? "Close" : "Record a deletion"}
              </ActionButton>
            )}
            {adding && (
              <Record
                evs={d}
                reviews={q.data?.items.map((r) => r.recordClass) ?? []}
                done={() => {
                  setAdding(false);
                  e.reload();
                }}
              />
            )}
            <DataTable<Ev>
              rows={d.items}
              rowKey={(x) => x.id}
              caption="Deletions"
              empty="No deletions recorded."
              columns={
                [
                  {
                    key: "c",
                    head: "Code",
                    cell: (x) => (
                      <span>
                        {x.code}
                        <span className="block text-xs text-ink/60">
                          {when(x.executedAt)} by {x.executedBy}
                        </span>
                      </span>
                    ),
                  },
                  {
                    key: "r",
                    head: "Records",
                    cell: (x) => `${x.itemCount} ${x.recordClass.replace(/_/g, " ")}`,
                  },
                  { key: "m", head: "Method", cell: (x) => x.method },
                  {
                    key: "b",
                    head: "Backups",
                    cell: (x) => (
                      <ToneBadge
                        text={x.backup.label}
                        tone={
                          x.backup.state === "complete"
                            ? "ok"
                            : x.backup.state === "verify"
                              ? "warn"
                              : "neutral"
                        }
                      />
                    ),
                  },
                  {
                    key: "a",
                    head: "",
                    cell: (x) => (
                      <span className="flex gap-3">
                        {d.canWork && x.backup.state === "verify" && (
                          <button
                            type="button"
                            className="min-h-[44px] text-sm underline"
                            onClick={() =>
                              void act.run(
                                `${BASE}/deletions/${x.id}/verify`,
                                "POST",
                                {},
                                "Verified.",
                              )
                            }
                          >
                            Verify
                          </button>
                        )}
                        <button
                          type="button"
                          className="min-h-[44px] text-sm underline"
                          onClick={() =>
                            void downloadFrom(
                              `${BASE}/deletions/${x.id}/certificate`,
                              `${x.code}.txt`,
                            )
                          }
                        >
                          Certificate
                        </button>
                      </span>
                    ),
                  },
                ] as Column<Ev>[]
              }
            />
          </section>
        )}
      </Loaded>
    </div>
  );
}
function Complete({
  r,
  outcomes,
  done,
}: {
  r: Rev;
  outcomes: { id: string; label: string }[];
  done: () => void;
}) {
  const [o, setO] = useState("keep");
  const [n, setN] = useState("");
  const act = useDo(done);
  const min = o === "extend" ? 40 : 20;
  const why =
    n.trim().length < min
      ? `Record what you checked (${min} characters or more).`
      : o === "dispose" && r.held
        ? "This class is on hold."
        : "";
  return (
    <div className="space-y-2">
      {act.view}
      <SelectField label="Outcome" value={o} options={outcomes} onChange={setO} />
      <Field
        label="What you checked and decided"
        area
        rows={3}
        value={n}
        onChange={setN}
        max={2000}
      />
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/reviews/${r.id}/complete`,
            "POST",
            { outcome: o, note: n },
            "Review recorded. The next one is scheduled.",
          )
        }
      >
        Complete review
      </ActionButton>
    </div>
  );
}
function Record({ evs, reviews, done }: { evs: Evs; reviews: string[]; done: () => void }) {
  const [f, setF] = useState({
    recordClass: "",
    method: "row_delete",
    count: "",
    date: inputDate(0),
    ref: "",
  });
  const act = useDo(done);
  const classes = [...new Set(reviews)];
  const why = !f.recordClass
    ? "Choose the record class."
    : !f.count || Number(f.count) < 1
      ? "Enter how many records."
      : "";
  return (
    <Card title="Record a deletion">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label="Record class"
          value={f.recordClass}
          blank="Choose…"
          options={classes.map((c) => ({ id: c, label: c.replace(/_/g, " ") }))}
          onChange={(v) => setF({ ...f, recordClass: v })}
        />
        <SelectField
          label="How it was deleted"
          value={f.method}
          options={evs.methods}
          onChange={(v) => setF({ ...f, method: v })}
        />
        <NumberBox
          label="Records deleted"
          value={f.count}
          onChange={(v) => setF({ ...f, count: v })}
          min={1}
        />
        <DateBox label="Date" value={f.date} onChange={(v) => setF({ ...f, date: v })} />
        <Field
          label="Reference (ticket, job)"
          value={f.ref}
          onChange={(v) => setF({ ...f, ref: v })}
          max={200}
        />
      </div>
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/deletions`,
            "POST",
            {
              recordClass: f.recordClass,
              itemCount: Number(f.count),
              method: f.method,
              executedAt: new Date(`${f.date}T12:00:00`).toISOString(),
              sourceRef: f.ref || null,
            },
            "Recorded with a tamper-evident digest.",
          )
        }
      >
        Save
      </ActionButton>
    </Card>
  );
}
