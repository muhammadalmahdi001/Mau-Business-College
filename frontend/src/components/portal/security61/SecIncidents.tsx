// A61 SEC — security incidents and weaknesses: report and run an incident through its stages, keep the register of known vulnerabilities, and prove that backups can be restored.
// Real routes (under /registry-sec): POST|GET /incidents, GET /incidents/mine|:id, POST /incidents/:id/assign|advance|regulator-notified, POST /incidents/sweep,
// POST|GET /vulnerabilities, POST /vulnerabilities/:id/owner|fixed|false-positive|accept-risk, POST /vulnerabilities/sweep,
// POST|GET /restore-tests, POST /restore-tests/:id/result, GET /restore-tests/due, POST|GET /dr-exercises, POST /dr-exercises/:id/result, GET /dr-exercises/due.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, Check, Figure, FigureRow } from "../ui56";
import { Banner, DateTimeField, NumberField, clip, label as words, num, rec, str } from "../ui57";
import { PersonPicker, Timeline, useDirectory } from "../ui58";
import { Go, ItemList, Panel, idOf, stampOf } from "../ui59";
import { Aside, FormCard, Select } from "../ui60";
import { dayIso, inDays, intOr, iso, realOr, rowsIn, tx } from "../ui61";

export const SEC = "/registry-sec";
const CATS = [
  "unauthorised_access",
  "data_exposure",
  "malware",
  "phishing",
  "account_compromise",
  "denial_of_service",
  "lost_device",
  "misconfiguration",
  "insider",
  "other",
].map((id) => ({ id, label: words(id) }));
const SEV = [
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium" },
  { id: "high", label: "High" },
  { id: "critical", label: "Critical" },
];
const STAGES = ["reported", "triaged", "contained", "eradicated", "recovered", "closed"];
const nextStage = (s: string) => STAGES[Math.min(STAGES.indexOf(s) + 1, STAGES.length - 1)];

function Report() {
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [cat, setCat] = useState("phishing");
  const [sev, setSev] = useState("medium");
  const [seen, setSeen] = useState("");
  const [pd, setPd] = useState(false);
  const act = useAction();
  return (
    <FormCard
      title="Report a security incident"
      note="Anyone can report. Say what happened and when you noticed. Do not paste passwords."
      submit="Send the report"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={title.trim().length < 5 || desc.trim().length < 10}
      onSubmit={async () => {
        if (
          await act.run(
            `${SEC}/incidents`,
            "POST",
            {
              title: title.trim(),
              description: desc.trim(),
              category: cat,
              severity: sev,
              detectedAt: iso(seen),
              affectsPersonalData: pd,
            },
            "The incident was reported.",
          )
        ) {
          setTitle("");
          setDesc("");
          setSeen("");
          setPd(false);
        }
      }}
    >
      <Field label="Short title" value={title} onChange={setTitle} max={160} />
      <Field label="What happened" area rows={4} value={desc} onChange={setDesc} max={4000} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Kind" value={cat} onChange={setCat} options={CATS} />
        <Select label="How serious" value={sev} onChange={setSev} options={SEV} />
      </div>
      <DateTimeField label="When you noticed it" value={seen} onChange={setSeen} />
      <Check
        label="Personal data may be affected"
        checked={pd}
        onChange={setPd}
        hint="Starts the clock for telling the Data Protection Commissioner."
      />
    </FormCard>
  );
}

function Detail({ id, onChange }: { id: string; onChange: () => void }) {
  const q = useGet<unknown>(`${SEC}/incidents/${id}`, [id]);
  const dir = useDirectory();
  const [note, setNote] = useState("");
  const [root, setRoot] = useState("");
  const [lessons, setLessons] = useState("");
  const [owner, setOwner] = useState("");
  const [reg, setReg] = useState("");
  const act = useAction(() => {
    q.reload();
    onChange();
  });
  return (
    <Loaded q={q}>
      {(d) => {
        const o = rec(d);
        const inc = rec(o.incident ?? o);
        const status = str(inc.status ?? inc.state);
        const events = rowsIn(o, "timeline", "events").map((e, i) => ({
          id: String(i),
          at: str(e.at ?? e.createdAt),
          title: words(tx(e, "action", "to", "kind")),
          note: clip(tx(e, "note"), 200),
        }));
        const next = nextStage(status);
        const closing = next === "closed";
        return (
          <div className="space-y-3 border-t border-line pt-3">
            {inc.affectsPersonalData === true && !inc.regulatorNotifiedAt && (
              <Banner tone="warn" title="Personal data may be involved">
                The regulator may need to be told within 72 hours of discovery. Record it below once
                done.
              </Banner>
            )}
            <Timeline items={events} empty="No steps recorded yet." />
            {status !== "closed" && (
              <div className="space-y-2">
                <Field
                  label={`Note for moving to “${words(next)}”`}
                  area
                  rows={2}
                  value={note}
                  onChange={setNote}
                  max={1000}
                />
                {closing && (
                  <>
                    <Field label="Root cause" value={root} onChange={setRoot} max={1000} />
                    <Field
                      label="Lessons learned"
                      value={lessons}
                      onChange={setLessons}
                      max={1000}
                    />
                  </>
                )}
                <Go
                  busy={act.busy}
                  disabled={
                    note.trim().length < 5 || (closing && (!root.trim() || !lessons.trim()))
                  }
                  onClick={() =>
                    act.run(
                      `${SEC}/incidents/${id}/advance`,
                      "POST",
                      {
                        to: next,
                        note: note.trim(),
                        ...(closing ? { rootCause: root.trim(), lessons: lessons.trim() } : {}),
                      },
                      `Moved to ${words(next).toLowerCase()}.`,
                    )
                  }
                >
                  Move to “{words(next)}”
                </Go>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <PersonPicker
                  labelText="Assign to"
                  value={owner}
                  onChange={setOwner}
                  people={dir.people}
                  ok={dir.ok}
                  roles={["ICT_ADMIN", "SUPER_ADMIN", "PRINCIPAL", "SAFETY_OFFICER"]}
                />
                <Go
                  quiet
                  busy={act.busy}
                  disabled={!owner}
                  onClick={() =>
                    act.run(
                      `${SEC}/incidents/${id}/assign`,
                      "POST",
                      { assigneeId: owner },
                      "Assigned.",
                    )
                  }
                >
                  Assign
                </Go>
              </div>
              {inc.affectsPersonalData === true && (
                <div className="space-y-2">
                  <Field
                    label="Regulator told (how and when)"
                    value={reg}
                    onChange={setReg}
                    max={500}
                  />
                  <Go
                    quiet
                    busy={act.busy}
                    disabled={reg.trim().length < 5}
                    onClick={() =>
                      act.run(
                        `${SEC}/incidents/${id}/regulator-notified`,
                        "POST",
                        { note: reg.trim() },
                        "Recorded.",
                      )
                    }
                  >
                    Record it
                  </Go>
                </div>
              )}
            </div>
            {act.err && (
              <p role="alert" className="text-sm text-red-700">
                {act.err}
              </p>
            )}
            {act.msg && (
              <p role="status" className="text-sm text-green-800">
                {act.msg}
              </p>
            )}
          </div>
        );
      }}
    </Loaded>
  );
}

function Register({ manage }: { manage: boolean }) {
  const [status, setStatus] = useState("");
  const [sev, setSev] = useState("");
  const q = useGet<unknown>(
    `${SEC}/incidents?${new URLSearchParams({ ...(status ? { status } : {}), ...(sev ? { severity: sev } : {}) }).toString()}`,
    [status, sev],
  );
  const mine = useGet<unknown>(`${SEC}/incidents/mine`);
  const sweep = useAction(q.reload);
  const [open, setOpen] = useState("");
  const rows = rowsIn(q.data, "incidents", "items");
  const late = rows.filter((r) => r.slaBreached === true || r.overdue === true);
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure
          label="Open incidents"
          value={rows.filter((r) => str(r.status ?? r.state) !== "closed").length}
        />
        <Figure
          label="Critical or high"
          value={
            rows.filter(
              (r) =>
                ["critical", "high"].includes(str(r.severity)) &&
                str(r.status ?? r.state) !== "closed",
            ).length
          }
          tone="warn"
        />
        <Figure
          label="Past their deadline"
          value={late.length}
          tone={late.length ? "danger" : "ok"}
        />
        <Figure label="Reported by me" value={rowsIn(mine.data, "incidents", "items").length} />
      </FigureRow>
      {manage && (
        <Panel
          title="Incident register"
          action={
            <Go
              quiet
              busy={sweep.busy}
              onClick={() =>
                sweep.run(`${SEC}/incidents/sweep`, "POST", undefined, "Deadlines checked.")
              }
            >
              Check deadlines now
            </Go>
          }
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Stage"
              value={status}
              onChange={setStatus}
              none="Any stage"
              options={STAGES.map((s) => ({ id: s, label: words(s) }))}
            />
            <Select label="Seriousness" value={sev} onChange={setSev} none="Any" options={SEV} />
          </div>
          <Loaded q={q}>
            {() => (
              <ItemList
                rows={rows}
                empty="No incidents match."
                tone={(r) =>
                  str(r.severity) === "critical"
                    ? "danger"
                    : r.slaBreached === true
                      ? "warn"
                      : undefined
                }
                title={(r) => str(r.title)}
                status={(r) => tx(r, "status", "state")}
                meta={(r) => [
                  { k: "Kind", v: words(tx(r, "category")) },
                  { k: "Seriousness", v: words(tx(r, "severity")) },
                  { k: "Noticed", v: stampOf(r.detectedAt ?? r.createdAt) },
                  { k: "Personal data", v: r.affectsPersonalData === true ? "Yes" : "" },
                ]}
                actions={(r) => (
                  <button
                    type="button"
                    className="text-sm text-navy underline"
                    onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}
                  >
                    {open === idOf(r) ? "Close" : "Open"}
                  </button>
                )}
                body={(r) =>
                  open === idOf(r) ? <Detail id={idOf(r)} onChange={q.reload} /> : null
                }
              />
            )}
          </Loaded>
          {sweep.err && (
            <p role="alert" className="text-sm text-red-700">
              {sweep.err}
            </p>
          )}
        </Panel>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <Report />
        <Panel title="Incidents I reported">
          <Loaded q={mine}>
            {() => (
              <ItemList
                rows={rowsIn(mine.data, "incidents", "items")}
                empty="You have not reported any."
                title={(r) => str(r.title)}
                status={(r) => tx(r, "status", "state")}
                meta={(r) => [{ k: "Reported", v: stampOf(r.createdAt) }]}
              />
            )}
          </Loaded>
        </Panel>
      </div>
    </div>
  );
}

/* ---------- vulnerabilities ---------- */
const SOURCES = ["manual", "dependency", "sast", "dast", "pentest", "vendor", "report"].map(
  (s) => ({ id: s, label: words(s) }),
);
function Vulns() {
  const [status, setStatus] = useState("");
  const q = useGet<unknown>(`${SEC}/vulnerabilities${status ? `?status=${status}` : ""}`, [status]);
  const dir = useDirectory();
  const [f, setF] = useState({
    title: "",
    component: "",
    source: "manual",
    severity: "",
    cvss: "",
    description: "",
  });
  const [open, setOpen] = useState("");
  const [note, setNote] = useState("");
  const [owner, setOwner] = useState("");
  const [until, setUntil] = useState(inDays(60));
  const act = useAction(() => {
    q.reload();
    setOpen("");
    setNote("");
  });
  const sweep = useAction(q.reload);
  const rows = rowsIn(q.data, "vulnerabilities", "items");
  const cv = realOr(f.cvss);
  return (
    <div className="space-y-4">
      <Aside>
        Every weakness found, by a scanner, a test or a person, is listed here with an owner and a
        deadline set by how serious it is. A weakness can be fixed, ruled a false alarm, or accepted
        for a limited time with a reason.
      </Aside>
      <Panel
        title="Known weaknesses"
        action={
          <Go
            quiet
            busy={sweep.busy}
            onClick={() =>
              sweep.run(`${SEC}/vulnerabilities/sweep`, "POST", undefined, "Deadlines checked.")
            }
          >
            Check deadlines now
          </Go>
        }
      >
        <Select
          label="Show"
          value={status}
          onChange={setStatus}
          none="All"
          options={["open", "in_progress", "fixed", "accepted", "false_positive"].map((s) => ({
            id: s,
            label: words(s),
          }))}
        />
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No weaknesses recorded."
              tone={(r) => (r.overdue === true ? "danger" : undefined)}
              title={(r) => str(r.title)}
              status={(r) => tx(r, "status")}
              meta={(r) => [
                { k: "In", v: tx(r, "component") },
                { k: "Found by", v: words(tx(r, "source")) },
                {
                  k: "Seriousness",
                  v: `${words(tx(r, "severity"))}${r.cvss ? ` (CVSS ${num(r.cvss)})` : ""}`,
                },
                { k: "Fix by", v: stampOf(r.dueAt ?? r.slaDueAt) },
              ]}
              actions={(r) =>
                !["fixed", "false_positive"].includes(str(r.status)) && (
                  <button
                    type="button"
                    className="text-sm text-navy underline"
                    onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}
                  >
                    Deal with it
                  </button>
                )
              }
              body={(r) =>
                open === idOf(r) ? (
                  <div className="space-y-3 border-t border-line pt-3">
                    <Field
                      label="Note (what was done, or why)"
                      value={note}
                      onChange={setNote}
                      max={1000}
                    />
                    <div className="flex flex-wrap gap-2">
                      <Go
                        busy={act.busy}
                        disabled={note.trim().length < 5}
                        onClick={() =>
                          act.run(
                            `${SEC}/vulnerabilities/${idOf(r)}/fixed`,
                            "POST",
                            { note: note.trim() },
                            "Marked as fixed.",
                          )
                        }
                      >
                        It is fixed
                      </Go>
                      <Go
                        quiet
                        busy={act.busy}
                        disabled={note.trim().length < 5}
                        onClick={() =>
                          act.run(
                            `${SEC}/vulnerabilities/${idOf(r)}/false-positive`,
                            "POST",
                            { note: note.trim() },
                            "Marked as a false alarm.",
                          )
                        }
                      >
                        False alarm
                      </Go>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-sm font-medium">
                          Accept the risk until
                          <input
                            type="date"
                            className="input mt-1 w-full"
                            value={until}
                            onChange={(e) => setUntil(e.target.value)}
                          />
                        </label>
                      </div>
                      <div className="flex items-end">
                        <Go
                          quiet
                          busy={act.busy}
                          disabled={note.trim().length < 5 || !until}
                          onClick={() =>
                            act.run(
                              `${SEC}/vulnerabilities/${idOf(r)}/accept-risk`,
                              "POST",
                              { reason: note.trim(), until: dayIso(until) },
                              "Risk accepted until that date.",
                            )
                          }
                        >
                          Accept the risk
                        </Go>
                      </div>
                    </div>
                    <PersonPicker
                      labelText="Or give it an owner"
                      value={owner}
                      onChange={setOwner}
                      people={dir.people}
                      ok={dir.ok}
                      roles={["ICT_ADMIN", "SUPER_ADMIN", "PRINCIPAL"]}
                    />
                    <Go
                      quiet
                      busy={act.busy}
                      disabled={!owner}
                      onClick={() =>
                        act.run(
                          `${SEC}/vulnerabilities/${idOf(r)}/owner`,
                          "POST",
                          { ownerId: owner },
                          "Owner set.",
                        )
                      }
                    >
                      Set the owner
                    </Go>
                  </div>
                ) : null
              }
            />
          )}
        </Loaded>
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
        {act.msg && (
          <p role="status" className="text-sm text-green-800">
            {act.msg}
          </p>
        )}
      </Panel>
      <FormCard
        title="Record a weakness"
        submit="Record it"
        busy={act.busy}
        disabled={
          f.title.trim().length < 3 || !f.component.trim() || (cv !== null && (cv < 0 || cv > 10))
        }
        onSubmit={async () => {
          if (
            await act.run(
              `${SEC}/vulnerabilities`,
              "POST",
              {
                title: f.title.trim(),
                component: f.component.trim(),
                source: f.source,
                severity: f.severity || null,
                cvss: cv,
                description: f.description.trim() || null,
              },
              "Recorded.",
            )
          )
            setF({
              title: "",
              component: "",
              source: "manual",
              severity: "",
              cvss: "",
              description: "",
            });
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Title"
            value={f.title}
            onChange={(v) => setF({ ...f, title: v })}
            max={160}
          />
          <Field
            label="Where (system or package)"
            value={f.component}
            onChange={(v) => setF({ ...f, component: v })}
            max={120}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Select
            label="Found by"
            value={f.source}
            onChange={(v) => setF({ ...f, source: v })}
            options={SOURCES}
          />
          <Select
            label="Seriousness"
            value={f.severity}
            onChange={(v) => setF({ ...f, severity: v })}
            none="Work it out from the score"
            options={SEV}
          />
          <NumberField
            label="CVSS score (0 to 10)"
            value={f.cvss}
            onChange={(v) => setF({ ...f, cvss: v })}
            min={0}
            max={10}
            step={0.1}
          />
        </div>
        <Field
          label="Details"
          area
          rows={3}
          value={f.description}
          onChange={(v) => setF({ ...f, description: v })}
          max={4000}
        />
      </FormCard>
    </div>
  );
}

/* ---------- restore and disaster-recovery tests ---------- */
function Drills({ kind }: { kind: "restore-tests" | "dr-exercises" }) {
  const isDr = kind === "dr-exercises";
  const hist = useGet<unknown>(`${SEC}/${kind}`);
  const due = useGet<unknown>(`${SEC}/${kind}/due`);
  const [scope, setScope] = useState("");
  const [when, setWhen] = useState("");
  const [target, setTarget] = useState("60");
  const [loss, setLoss] = useState("15");
  const [open, setOpen] = useState("");
  const [actual, setActual] = useState("");
  const [lost, setLost] = useState("0");
  const [verified, setVerified] = useState(true);
  const [found, setFound] = useState("");
  const act = useAction(() => {
    hist.reload();
    due.reload();
    setOpen("");
  });
  const rows = rowsIn(hist.data, "tests", "exercises", "items");
  const dueRows = rowsIn(due.data, "due", "items", "tests", "exercises");
  return (
    <div className="space-y-4">
      <Loaded q={due}>
        {() =>
          dueRows.length ? (
            <Banner
              tone="warn"
              title={`${dueRows.length} ${isDr ? "exercise" : "test"}${dueRows.length === 1 ? " is" : "s are"} due`}
            >
              {dueRows.map((r) => tx(r, "scope", "title")).join(" · ")}
            </Banner>
          ) : (
            <Banner tone="ok">Nothing is overdue.</Banner>
          )
        }
      </Loaded>
      <div className="grid gap-4 lg:grid-cols-2">
        <FormCard
          title={isDr ? "Plan a disaster-recovery exercise" : "Plan a restore test"}
          note={
            isDr
              ? "A rehearsal of bringing the whole service back after a failure."
              : "Proves a backup can really be restored, and how long it takes."
          }
          submit="Plan it"
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          disabled={!scope.trim() || !when || (intOr(target) ?? 0) < 1}
          onSubmit={() =>
            act.run(
              `${SEC}/${kind}`,
              "POST",
              {
                scope: scope.trim(),
                scheduledFor: iso(when),
                targetMinutes: intOr(target),
                ...(isDr ? { dataLossMinutesTarget: intOr(loss) ?? 0 } : {}),
              },
              "Planned.",
            )
          }
        >
          <Field
            label="What is covered"
            value={scope}
            onChange={setScope}
            max={120}
            placeholder="e.g. The main database"
          />
          <DateTimeField label="When" value={when} onChange={setWhen} />
          <NumberField
            label="Target time to recover"
            suffix="minutes"
            value={target}
            onChange={setTarget}
            min={1}
          />
          {isDr && (
            <NumberField
              label="Most data we can afford to lose"
              suffix="minutes"
              value={loss}
              onChange={setLoss}
              min={0}
            />
          )}
        </FormCard>
        <Panel title="History">
          <Loaded q={hist}>
            {() => (
              <ItemList
                rows={rows}
                empty="None yet."
                title={(r) => tx(r, "scope")}
                status={(r) => tx(r, "status", "outcome")}
                meta={(r) => [
                  { k: "Planned for", v: stampOf(r.scheduledFor) },
                  { k: "Target", v: `${num(r.targetMinutes)} min` },
                  { k: "Took", v: r.actualMinutes ? `${num(r.actualMinutes)} min` : "" },
                  { k: "Findings", v: clip(tx(r, "findings"), 120) },
                ]}
                actions={(r) =>
                  !r.actualMinutes && (
                    <button
                      type="button"
                      className="text-sm text-navy underline"
                      onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}
                    >
                      Record the result
                    </button>
                  )
                }
                body={(r) =>
                  open === idOf(r) ? (
                    <div className="space-y-2 border-t border-line pt-2">
                      <NumberField
                        label="How long it took"
                        suffix="minutes"
                        value={actual}
                        onChange={setActual}
                        min={0}
                      />
                      {isDr ? (
                        <NumberField
                          label="Data actually lost"
                          suffix="minutes"
                          value={lost}
                          onChange={setLost}
                          min={0}
                        />
                      ) : (
                        <Check
                          label="Checksums matched"
                          checked={verified}
                          onChange={setVerified}
                        />
                      )}
                      <Field label="What you found" value={found} onChange={setFound} max={1000} />
                      <Go
                        busy={act.busy}
                        disabled={intOr(actual) === null}
                        onClick={() =>
                          act.run(
                            `${SEC}/${kind}/${idOf(r)}/result`,
                            "POST",
                            {
                              actualMinutes: intOr(actual),
                              ...(isDr
                                ? { dataLossMinutesActual: intOr(lost) ?? 0 }
                                : { checksumVerified: verified }),
                              findings: found.trim() || null,
                            },
                            "Result recorded.",
                          )
                        }
                      >
                        Save the result
                      </Go>
                    </div>
                  ) : null
                }
              />
            )}
          </Loaded>
        </Panel>
      </div>
    </div>
  );
}

export default function SecIncidents({ manage }: { manage: boolean }) {
  const [part, setPart] = useState("incidents");
  return (
    <div className="space-y-5">
      <Select
        label="Work on"
        value={part}
        onChange={setPart}
        options={[
          { id: "incidents", label: "Security incidents" },
          ...(manage
            ? [
                { id: "vulns", label: "Known weaknesses" },
                { id: "restore", label: "Restore tests" },
                { id: "dr", label: "Disaster-recovery exercises" },
              ]
            : []),
        ]}
      />
      {part === "incidents" && <Register manage={manage} />}
      {part === "vulns" && <Vulns />}
      {part === "restore" && <Drills kind="restore-tests" />}
      {part === "dr" && <Drills kind="dr-exercises" />}
    </div>
  );
}
