// A62 COL — keeping discussions safe: the moderation queue with its escalation ladder, and staff handling of harassment reports.
// Real routes (under /registry-col44): GET /escalation/queue, GET /escalation/ladder, POST /reports/:id/claim, POST /reports/:id/escalate, POST /escalation/sweep,
// GET /harassment/:id, POST /harassment/:id/close.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Field, TwoStep } from "../ui56";
import { Banner, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard } from "../ui60";
import { FactList } from "../ui61";
import { ResultView, Section, Stat, Stats, useResult } from "../ui62";

const B = "/registry-col44";

export function EscalationPanel({ admin }: { admin: boolean }) {
  const q = useGet<unknown>(`${B}/escalation/queue`);
  const ladder = useGet<unknown>(`${B}/escalation/ladder`);
  const [open, setOpen] = useState("");
  const [note, setNote] = useState("");
  const act = useAction(() => {
    q.reload();
    setOpen("");
    setNote("");
  });
  const sweep = useAction(q.reload);
  const rows = asArr<Rec>(rec(q.data).reports ?? rec(q.data).queue ?? q.data);
  const steps = asArr<Rec>(rec(ladder.data).steps ?? rec(ladder.data).levels ?? ladder.data);
  const overdue = rows.filter((r) => r.overdue === true).length;
  return (
    <div className="space-y-4">
      <Section
        title="How reports move up"
        note="A report starts with the course trainer. If it is not handled in time it moves up to the next level automatically."
      >
        <Loaded q={ladder}>
          {() =>
            steps.length ? (
              <ol className="space-y-1 text-sm">
                {steps.map((s, i) => (
                  <li key={i} className="flex items-start gap-3 border border-line bg-white p-2">
                    <span className="font-display text-lg">{i + 1}</span>
                    <span>
                      <span className="font-medium">{words(str(s.role ?? s.name ?? s.level))}</span>
                      <span className="block text-xs text-ink/60">
                        {s.hours !== undefined ? `Within ${num(s.hours)} hours` : str(s.note)}
                      </span>
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <ResultView data={ladder.data} />
            )
          }
        </Loaded>
      </Section>
      <Section title="Reports waiting for you">
        <Loaded q={q}>
          {() => (
            <>
              <Stats>
                <Stat label="Waiting" value={rows.length} tone={rows.length ? "warn" : "ok"} />
                <Stat label="Overdue" value={overdue} tone={overdue ? "danger" : "ok"} />
                <Stat
                  label="Not yet claimed"
                  value={rows.filter((r) => !r.claimedBy && !r.claimed).length}
                />
              </Stats>
              <ItemList
                rows={rows}
                empty="Nothing is waiting for you."
                title={(r) => `${words(str(r.category))} · ${when(str(r.createdAt))}`}
                status={(r) =>
                  r.overdue === true ? "overdue" : r.claimedBy || r.claimed ? "claimed" : "open"
                }
                tone={(r) => (r.overdue === true ? "danger" : undefined)}
                body={(r) => (
                  <>
                    <p>{str(r.detail)}</p>
                    {!!str(r.postBody) && (
                      <blockquote className="mt-1 border-l-4 border-line pl-3 text-ink/80">
                        {str(r.postBody)}
                      </blockquote>
                    )}
                    {open === str(r.id) && (
                      <div className="mt-2 space-y-2 border-t border-line pt-2">
                        <Field
                          label="Why it needs to go up a level"
                          area
                          rows={2}
                          value={note}
                          onChange={setNote}
                          max={500}
                        />
                        <div className="flex gap-3">
                          <Go
                            busy={act.busy}
                            disabled={note.trim().length < 5}
                            onClick={() =>
                              void act.run(
                                `${B}/reports/${str(r.id)}/escalate`,
                                "POST",
                                { note: note.trim() },
                                "Escalated to the next level.",
                              )
                            }
                          >
                            Escalate
                          </Go>
                          <Go quiet onClick={() => setOpen("")}>
                            Cancel
                          </Go>
                        </div>
                      </div>
                    )}
                  </>
                )}
                meta={(r) => [
                  { k: "Level", v: String(num(r.level)) },
                  { k: "Due", v: r.dueAt ? when(str(r.dueAt)) : "" },
                  { k: "Course", v: str(r.courseTitle) },
                ]}
                actions={(r) => (
                  <span className="flex flex-wrap gap-3">
                    {!r.claimedBy && !r.claimed && (
                      <TwoStep
                        label="Take this one"
                        sure="Yes, I will handle it"
                        onYes={() =>
                          void act.run(
                            `${B}/reports/${str(r.id)}/claim`,
                            "POST",
                            undefined,
                            "You are handling this report.",
                          )
                        }
                      />
                    )}
                    <button
                      type="button"
                      className="min-h-[44px] text-sm text-navy underline"
                      onClick={() => setOpen(open === str(r.id) ? "" : str(r.id))}
                    >
                      Escalate
                    </button>
                  </span>
                )}
              />
              {act.msg && (
                <p role="status" className="text-sm text-forest">
                  {act.msg}
                </p>
              )}
              {act.err && (
                <p role="alert" className="text-sm text-red-700">
                  {act.err}
                </p>
              )}
            </>
          )}
        </Loaded>
      </Section>
      {admin && (
        <Section
          title="Move overdue reports up now"
          note="This happens automatically every hour. Administrators can run it straight away."
        >
          <div className="flex flex-wrap items-center gap-3">
            <TwoStep
              label="Escalate every overdue report"
              sure="Yes, escalate them"
              onYes={() =>
                void sweep.run(
                  `${B}/escalation/sweep`,
                  "POST",
                  undefined,
                  "Overdue reports moved up.",
                )
              }
            />
            {sweep.msg && (
              <span role="status" className="text-xs text-forest">
                {sweep.msg}
              </span>
            )}
            {sweep.err && (
              <span role="alert" className="text-xs text-red-700">
                {sweep.err}
              </span>
            )}
          </div>
        </Section>
      )}
    </div>
  );
}

export function HarassmentStaffPanel() {
  const [id, setId] = useState("");
  const [go, setGo] = useState("");
  const q = useGet<unknown>(go ? `${B}/harassment/${go}` : null, [go]);
  const [res, setRes] = useState("");
  const close = useResult<unknown>();
  const d = rec(q.data);
  return (
    <div className="space-y-4">
      <Banner tone="neutral" title="Handle these with care">
        Harassment reports are private. Only open one if you have been given the case, and write the
        outcome so the person who reported can read it.
      </Banner>
      <FormCard
        title="Open a case"
        submit="Open"
        disabled={id.trim().length < 3}
        onSubmit={() => setGo(id.trim())}
      >
        <Field
          label="Case reference"
          value={id}
          onChange={setId}
          max={40}
          hint="From the notification e-mail or the escalation queue."
        />
      </FormCard>
      {go && (
        <Loaded q={q}>
          {() => (
            <Section title={`${words(str(d.category))} · ${str(d.status)}`}>
              <FactList data={d} skip={["detail", "id"]} />
              <p className="whitespace-pre-wrap border border-line bg-white p-3 text-sm">
                {str(d.detail)}
              </p>
              {str(d.status) !== "closed" ? (
                <FormCard
                  title="Close the case"
                  note="Say what was decided and done. The person who reported will see this."
                  submit="Close the case"
                  danger
                  busy={close.busy}
                  err={close.err}
                  disabled={res.trim().length < 20}
                  onSubmit={() =>
                    void close
                      .run(`${B}/harassment/${go}/close`, "POST", { resolution: res.trim() })
                      .then((r) => {
                        if (r) {
                          q.reload();
                          setRes("");
                        }
                      })
                  }
                >
                  <Field
                    label="Outcome"
                    area
                    rows={5}
                    value={res}
                    onChange={setRes}
                    max={2000}
                    hint="At least 20 characters."
                  />
                </FormCard>
              ) : (
                <Banner tone="ok" title="This case is closed">
                  {str(d.resolution)}
                </Banner>
              )}
            </Section>
          )}
        </Loaded>
      )}
    </div>
  );
}
