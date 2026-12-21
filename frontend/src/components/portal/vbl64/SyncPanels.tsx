// A64 VBL — keeping the portal and the Lab in step: the message ledger, the send queue and its failures, re-sending one learner or unit, checking a unit's data, and the shared keys.
// Real routes (under /integration/v1): GET /events, POST /outbox/dispatch, POST /scheduler/run, GET /outbox/dead-letter, POST /outbox/:eventId/requeue,
// POST /outbox/requeue-dead-letter, POST /students/:id/resync, POST /units/:id/resync, GET /units/:unitId/reconciliation,
// GET|POST /credentials, POST /credentials/rotate, POST /credentials/:id/revoke.
import { useEffect, useState } from "react";
import { confirmAction } from "../../../lib/confirmAction";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, num, rec, str, type Rec } from "../ui57";
import { PersonPicker, Secret, useDirectory } from "../ui58";
import { Go, Panel, Tally } from "../ui59";
import { Select, State } from "../ui60";
import { AutoTable } from "../ui61";
import { NumBox, ResultView, Section, Stat, Stats, useResult, whole } from "../ui62";
import { UnitPick, useAdminUnits } from "./vblShared";
import { V } from "./vblRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);

const EVENT_STATUS = ["PENDING", "SENT", "FAILED", "DEAD_LETTER", "RECEIVED"];

export function LedgerPanel() {
  const [direction, setDirection] = useState("");
  const [status, setStatus] = useState("");
  const [type, setType] = useState("");
  const [cursor, setCursor] = useState("");
  const [pages, setPages] = useState<Rec[]>([]);
  const qs = new URLSearchParams();
  if (direction) qs.set("direction", direction);
  if (status) qs.set("status", status);
  if (type.trim()) qs.set("eventType", type.trim());
  if (cursor) qs.set("cursor", cursor);
  qs.set("take", "25");
  const q = useGet<unknown>(`${V.getEvents}?${qs.toString()}`, [direction, status, type, cursor]);
  const next = str(rec(q.data).nextCursor ?? rec(q.data).cursor);

  useEffect(() => {
    setPages([]);
    setCursor("");
  }, [direction, status, type]);

  useEffect(() => {
    if (q.data === null) return;
    const rows = rowsOf(q.data, "items", "events");
    setPages((p) =>
      cursor ? [...p, ...rows.filter((r) => !p.some((x) => str(x.id) === str(r.id)))] : rows,
    );
  }, [q.data, cursor]);

  return (
    <div className="space-y-4">
      <Banner>
        Every message between the portal and the Lab is kept in this list. Use it to see what was sent,
        what failed and why.
      </Banner>
      <div className="grid gap-3 sm:grid-cols-3">
        <Select
          label="Direction"
          value={direction}
          onChange={setDirection}
          none="Both ways"
          options={[
            { id: "PORTAL_TO_VBL", label: "Portal → Lab" },
            { id: "VBL_TO_PORTAL", label: "Lab → Portal" },
          ]}
        />
        <Select
          label="State"
          value={status}
          onChange={setStatus}
          none="Any"
          options={EVENT_STATUS.map((s) => ({ id: s, label: s.replace(/_/g, " ").toLowerCase() }))}
        />
        <Field
          label="Kind of message contains"
          value={type}
          onChange={setType}
          placeholder="e.g. student"
        />
      </div>
      <Loaded q={q}>
        {() =>
          pages.length === 0 ? (
            <Empty>No messages match.</Empty>
          ) : (
            <div className="space-y-3">
              <AutoTable
                caption="Messages"
                rows={pages.map((e) => ({
                  When: stamp(str(e.createdAt)),
                  Way: str(e.direction) === "PORTAL_TO_VBL" ? "Portal → Lab" : "Lab → Portal",
                  Kind: str(e.eventType),
                  State: str(e.status).replace(/_/g, " ").toLowerCase(),
                  Tries: num(e.attempts),
                  Problem: str(e.lastError).slice(0, 120),
                }))}
                max={6}
              />
              {next && (
                <Go quiet busy={q.busy} onClick={() => setCursor(next)}>
                  Show older messages
                </Go>
              )}
            </div>
          )
        }
      </Loaded>
    </div>
  );
}

export function QueuePanel() {
  const dead = useGet<unknown>(V.getOutboxDeadLetter);
  const dash = useGet<unknown>(V.getDashboard);
  const run = useResult<Rec>();
  const tick = useResult<Rec>();
  const act = useAction(() => {
    dead.reload();
    dash.reload();
  });
  const rows = rowsOf(dead.data, "items", "events");
  const out = rec(rec(rec(dash.data).eventCounts).PORTAL_TO_VBL);
  const d = rec(dash.data);
  return (
    <div className="space-y-4">
      <Banner>
        Messages to the Lab wait in a queue and are sent in batches. If the Lab is down, they are
        retried; after too many tries a message stops and waits here for a person to decide.
      </Banner>
      <Stats>
        <Stat label="Waiting" value={num(out.PENDING)} />
        <Stat
          label="Failed, will retry"
          value={num(out.FAILED)}
          tone={num(out.FAILED) ? "warn" : "ok"}
        />
        <Stat
          label="Stopped"
          value={num(out.DEAD_LETTER)}
          tone={num(out.DEAD_LETTER) ? "danger" : "ok"}
        />
        <Stat
          label="Oldest waiting"
          value={
            str(rec(d.oldestPending).createdAt)
              ? stamp(str(rec(d.oldestPending).createdAt))
              : "None"
          }
        />
      </Stats>
      <Section title="Send now">
        <div className="flex flex-wrap gap-2">
          <Go
            busy={run.busy}
            onClick={async () => {
              const r = await run.run(V.postOutboxDispatch, "POST");
              if (r) {
                dash.reload();
                dead.reload();
              }
            }}
          >
            Send what is waiting
          </Go>
          <Go
            quiet
            busy={tick.busy}
            onClick={async () => {
              const r = await tick.run(V.postSchedulerRun, "POST");
              if (r) {
                dash.reload();
                dead.reload();
              }
            }}
          >
            Run the full routine once
          </Go>
        </div>
        <p className="text-xs text-ink/60">
          “The full routine” is what the automatic scheduler does: send, post approved marks and
          tidy up old records.
        </p>
        {run.err && <State tone="danger">{run.err}</State>}
        {run.data && <ResultView data={run.data} caption="Send result" />}
        {tick.err && <State tone="danger">{tick.err}</State>}
        {tick.data && <ResultView data={tick.data} caption="Routine result" />}
      </Section>
      <Section
        title={`Messages that stopped (${rows.length})`}
        note="Look at the problem first. If it was a short outage, try again."
      >
        <Loaded q={dead}>
          {() =>
            rows.length === 0 ? (
              <Empty>Nothing has stopped.</Empty>
            ) : (
              <div className="space-y-3">
                <TwoStep
                  label={`Try all ${rows.length} again`}
                  sure="Yes, retry them all"
                  onYes={() =>
                    void act.run(
                      V.postOutboxRequeueDeadLetter,
                      "POST",
                      undefined,
                      "All stopped messages are back in the queue.",
                    )
                  }
                />
                <ul className="space-y-2">
                  {rows.map((e) => (
                    <li key={str(e.id)} className="rounded border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{str(e.eventType)}</span>
                        <span className="text-xs text-ink/60">
                          {num(e.attempts)} tries · {stamp(str(e.createdAt))}
                        </span>
                      </div>
                      {str(e.lastError) && (
                        <p className="mt-1 text-xs text-red-700">
                          {str(e.lastError).slice(0, 220)}
                        </p>
                      )}
                      <Go
                        quiet
                        busy={act.busy}
                        onClick={() =>
                          void act.run(
                            V.postOutboxRequeue(str(e.id)),
                            "POST",
                            undefined,
                            "Back in the queue.",
                          )
                        }
                      >
                        Try this one again
                      </Go>
                    </li>
                  ))}
                </ul>
              </div>
            )
          }
        </Loaded>
        {act.err && <State tone="danger">{act.err}</State>}
        {act.msg && (
          <p role="status" className="text-sm text-green-800">
            {act.msg}
          </p>
        )}
      </Section>
    </div>
  );
}

type Who = "student" | "unit";

export function ResyncPanel() {
  const dir = useDirectory();
  const { units, busy, err } = useAdminUnits();
  const [who, setWho] = useState<Who>("student");
  const [student, setStudent] = useState("");
  const [unit, setUnit] = useState("");
  const act = useResult<Rec>();
  const check = useResult<Rec>();
  const rec1 = rec(check.data);
  const issues = rowsOf(rec1.items ?? rec1.rows ?? rec1.mismatches, "items", "rows", "mismatches");
  return (
    <div className="space-y-4">
      <Banner>
        If a learner or a unit looks wrong in the Lab, send its details again. “Check the data”
        compares what the portal holds with what it should hold and says how to fix each difference.
        Every re-send is recorded in the audit log.
      </Banner>
      <Segmented<Who>
        name="resync-who"
        value={who}
        onChange={(v) => {
          setWho(v);
          act.clear();
          check.clear();
        }}
        options={[
          { id: "student", label: "One learner" },
          { id: "unit", label: "One unit" },
        ]}
      />
      {who === "student" ? (
        <Panel title="Send a learner’s details again">
          <PersonPicker
            labelText="Learner"
            value={student}
            onChange={setStudent}
            people={dir.people}
            ok={dir.ok}
            roles={["STUDENT"]}
          />
          <Go
            busy={act.busy}
            disabled={!student}
            onClick={() => void act.run(V.postStudentsResync(student), "POST")}
          >
            Send again
          </Go>
          {!student && <p className="text-xs text-ink/60">Choose a learner first.</p>}
        </Panel>
      ) : (
        <Panel title="Send a unit again">
          <UnitPick
            units={units}
            busy={busy}
            err={err}
            value={unit}
            onChange={(v) => {
              setUnit(v);
              act.clear();
              check.clear();
            }}
          />
          <div className="flex flex-wrap gap-2">
            <Go
              busy={act.busy}
              disabled={!unit}
              onClick={() => void act.run(V.postUnitsResync(unit), "POST")}
            >
              Send the unit again
            </Go>
            <Go
              quiet
              busy={check.busy}
              disabled={!unit}
              onClick={() => void check.run(V.getUnitsReconciliation(unit))}
            >
              Check the data
            </Go>
          </div>
          {!unit && <p className="text-xs text-ink/60">Choose a unit first.</p>}
        </Panel>
      )}
      {act.err && <State tone="danger">{act.err}</State>}
      {act.data && (
        <State tone="ok">
          Sent.{" "}
          {num(rec(act.data).gradebookBackfilled) > 0 &&
            `${num(rec(act.data).gradebookBackfilled)} approved result(s) were also posted to the gradebook.`}
        </State>
      )}
      {act.data && <ResultView data={act.data} caption="What was sent" />}
      {check.err && <State tone="danger">{check.err}</State>}
      {check.data && (
        <Section title="Data check">
          <Tally
            items={[
              { k: "Records checked", v: num(rec1.total) },
              ...Object.entries(rec(rec1.counts))
                .slice(0, 4)
                .map(([k, v]) => ({ k: k.replace(/_/g, " "), v: String(v) })),
            ]}
          />
          {issues.length ? (
            <AutoTable caption="Differences found" rows={issues} />
          ) : (
            <ResultView data={check.data} caption="Check result" />
          )}
        </Section>
      )}
    </div>
  );
}

type Direction = "PORTAL_TO_VBL" | "VBL_TO_PORTAL";

export function KeysPanel() {
  const [filter, setFilter] = useState("");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(`${V.getCredentials}${filter ? `?direction=${filter}` : ""}`, [
    filter,
    n,
  ]);
  const make = useResult<Rec>();
  const [direction, setDirection] = useState<Direction>("PORTAL_TO_VBL");
  const [notes, setNotes] = useState("");
  const [grace, setGrace] = useState("24");
  const act = useAction(() => setN((x) => x + 1));
  const rows = rowsOf(list.data, "items", "credentials");
  const g = whole(grace);
  const secret = str(
    rec(make.data).secret ??
      rec(make.data).token ??
      rec(make.data).plaintext ??
      rec(make.data).apiKey,
  );
  return (
    <div className="space-y-4">
      <Banner tone="warn">
        These keys let the portal and the Lab trust each other. A new key is shown <strong>once</strong>
        : copy it straight away into the other system. When you replace a key, the old one keeps
        working for a short grace period so nothing breaks while you swap.
      </Banner>
      <Panel title="Issue or replace a key">
        <Select
          label="Which direction does it protect?"
          value={direction}
          onChange={(v) => setDirection(v as Direction)}
          options={[
            { id: "PORTAL_TO_VBL", label: "The portal calling the Lab" },
            { id: "VBL_TO_PORTAL", label: "The Lab calling the portal" },
          ]}
        />
        <Field
          label="Note (optional)"
          value={notes}
          onChange={setNotes}
          hint="For example: “Replaced after the staff change in March”."
        />
        <NumBox
          label="Keep the old key working for"
          value={grace}
          onChange={setGrace}
          min={1}
          max={168}
          suffix="hours"
          hint="Used only when replacing. 1 to 168 hours."
        />
        <div className="flex flex-wrap gap-2">
          <Go
            busy={make.busy}
            onClick={async () => {
              const r = await make.run(V.postCredentials, "POST", {
                direction,
                ...(notes.trim() ? { notes: notes.trim() } : {}),
              });
              if (r) setN((x) => x + 1);
            }}
          >
            Issue a new key
          </Go>
          <Go
            quiet
            busy={make.busy}
            disabled={g === null || g < 1 || g > 168}
            onClick={async () => {
              if (
                !(await confirmAction(
                  "Replace the current key? The old one stops working after the grace period.",
                ))
              )
                return;
              const r = await make.run(V.postCredentialsRotate, "POST", {
                direction,
                graceHours: g,
                ...(notes.trim() ? { notes: notes.trim() } : {}),
              });
              if (r) setN((x) => x + 1);
            }}
          >
            Replace the current key
          </Go>
        </div>
        {make.err && <State tone="danger">{make.err}</State>}
        {secret && <Secret value={secret} labelText="New key (shown once)" />}
        {make.data && !secret && (
          <ResultView data={make.data} caption="Key issued" skip={["secretHash", "hash"]} />
        )}
      </Panel>
      <Section title={`Keys in use (${rows.length})`}>
        <Segmented
          name="key-filter"
          value={filter}
          onChange={setFilter}
          options={[
            { id: "", label: "All" },
            { id: "PORTAL_TO_VBL", label: "Portal → Lab" },
            { id: "VBL_TO_PORTAL", label: "Lab → Portal" },
          ]}
        />
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>No keys have been issued.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((c) => (
                  <li
                    key={str(c.id)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                  >
                    <span>
                      <span className="font-medium">
                        {str(c.direction) === "PORTAL_TO_VBL" ? "Portal → Lab" : "Lab → Portal"}
                      </span>
                      <span className="block text-xs text-ink/60">
                        Ends …{str(c.keyId ?? c.hint ?? c.id).slice(-6)} · made{" "}
                        {stamp(str(c.createdAt))}
                        {str(c.expiresAt) && ` · works until ${stamp(str(c.expiresAt))}`}
                      </span>
                      {str(c.notes) && <span className="block text-xs">{str(c.notes)}</span>}
                    </span>
                    <span className="flex items-center gap-2">
                      <StatusPill status={str(c.status).toLowerCase()} />
                      {str(c.status) !== "REVOKED" && (
                        <TwoStep
                          label="Revoke"
                          sure="Yes, revoke it"
                          danger
                          onYes={() =>
                            void act.run(
                              V.postCredentialsRevoke(str(c.id)),
                              "POST",
                              undefined,
                              "Key revoked.",
                            )
                          }
                        />
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
        {act.err && <State tone="danger">{act.err}</State>}
        {act.msg && (
          <p role="status" className="text-sm text-green-800">
            {act.msg}
          </p>
        )}
      </Section>
    </div>
  );
}
