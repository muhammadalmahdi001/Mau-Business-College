// A65 BKP — Backup schedules and recovery targets: database, file and configuration backup jobs, backup history, approving recovery procedures, and recovery-point targets.
// Real routes (under /registry-bkp39): GET|POST /db-jobs, POST /db-jobs/:id/active, GET /db-jobs/due, GET|POST /file-jobs, POST /file-jobs/:id/active, GET|POST /config-jobs,
// GET /history, GET /procedures/coverage, GET /procedures/current/:id, POST /procedures/:id/approve, GET /recovery-targets, POST /recovery-targets/rpo, GET /recovery-targets/rpo-report.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, num, str, type Rec } from "../ui57";
import { Go, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Section } from "../ui62";
import { B2 } from "./bkpRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const nice = (s: string) => {
  const t = s.replace(/[_-]/g, " ").trim();
  return t ? t[0].toUpperCase() + t.slice(1) : t;
};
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
const EVERY = [
  { id: "60", label: "Every hour" },
  { id: "360", label: "Every 6 hours" },
  { id: "720", label: "Every 12 hours" },
  { id: "1440", label: "Every day" },
  { id: "10080", label: "Every week" },
];
const every = (m: number) =>
  EVERY.find((e) => e.id === String(m))?.label.toLowerCase() ?? `every ${m} minutes`;

export function BackupJobsPanel() {
  const [kind, setKind] = useState("db");
  const [n, setN] = useState(0);
  const path = kind === "db" ? B2.getDbJobs : kind === "files" ? B2.getFileJobs : B2.getConfigJobs;
  const jobs = useGet<unknown>(path, [kind, n]);
  const due = useGet<unknown>(kind === "db" ? B2.getDbJobsDue : null, [kind, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [name, setName] = useState("");
  const [freq, setFreq] = useState("1440");
  const [target, setTarget] = useState("");
  const [days, setDays] = useState("30");
  const [enc, setEnc] = useState(true);
  const list = rowsOf(jobs.data, "jobs", "items");
  const dueList = rowsOf(due.data, "jobs", "items");
  const problem =
    name.trim().length < 3
      ? "Name the job."
      : target.trim().length < 3
        ? "Say where the backup is stored."
        : Number(days) < 1 || Number(days) > 3650
          ? "Keep backups between 1 and 3650 days."
          : "";
  const toggle = (id: string, on: boolean) =>
    act.run(
      kind === "db" ? B2.postDbJobsActive(id) : B2.postFileJobsActive(id),
      "POST",
      { enabled: on },
      on ? "Job switched on." : "Job switched off.",
    );
  return (
    <div className="space-y-4">
      <Segmented
        name="bkp-kind"
        value={kind}
        onChange={setKind}
        options={[
          { id: "db", label: "Database" },
          { id: "files", label: "Files" },
          { id: "config", label: "Settings" },
        ]}
      />
      <Status act={act} />
      {kind === "db" && (
        <Loaded q={due}>
          {() =>
            dueList.length > 0 ? (
              <Banner tone="warn">
                {dueList.length} database job{dueList.length === 1 ? " is" : "s are"} due to run
                now: {dueList.map((d) => str(d.name)).join(", ")}.
              </Banner>
            ) : (
              <p className="text-xs text-ink/65">No database job is overdue.</p>
            )
          }
        </Loaded>
      )}
      <Loaded q={jobs}>
        {() =>
          list.length === 0 ? (
            <Empty>No backup jobs of this kind.</Empty>
          ) : (
            <ul className="space-y-2">
              {list.map((j) => (
                <li key={str(j.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{str(j.name)}</span>
                    <StatusPill status={bool(j.enabled) ? "on" : "off"} />
                  </div>
                  <p className="text-xs text-ink/65">
                    Runs {every(num(j.everyMinutes))} · keeps {num(j.retainDays)} days ·{" "}
                    {bool(j.encrypted) ? "encrypted" : "not encrypted"}
                    {str(j.lastRunAt)
                      ? ` · last ran ${stamp(str(j.lastRunAt))}`
                      : " · has not run yet"}
                  </p>
                  {kind !== "config" &&
                    (bool(j.enabled) ? (
                      <TwoStep
                        label="Switch off"
                        sure="Yes, stop this job"
                        danger
                        onYes={() => void toggle(str(j.id), false)}
                      />
                    ) : (
                      <Go quiet busy={act.busy} onClick={() => void toggle(str(j.id), true)}>
                        Switch on
                      </Go>
                    ))}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <FormCard
        title="Add a backup job"
        submit="Add the job"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              kind === "db"
                ? B2.postDbJobs
                : kind === "files"
                  ? B2.postFileJobs
                  : B2.postConfigJobs,
              "POST",
              {
                name: name.trim(),
                everyMinutes: Number(freq),
                target: target.trim(),
                retainDays: Number(days),
                encrypted: enc,
              },
              "Job added.",
            )
          ) {
            setName("");
            setTarget("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Adding is off because: {problem}</p>}
        <Field label="Name" value={name} onChange={setName} max={80} />
        <Select label="How often" value={freq} onChange={setFreq} options={EVERY} />
        <Field
          label="Where it is stored"
          value={target}
          onChange={setTarget}
          hint="For example a storage address such as s3://bucket/path. Only administrators can see it."
          max={300}
        />
        <Field label="Keep each backup for (days)" type="number" value={days} onChange={setDays} />
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          <input type="checkbox" checked={enc} onChange={(e) => setEnc(e.target.checked)} /> Encrypt
          the backup
        </label>
      </FormCard>
    </div>
  );
}

export function BackupHistoryPanel() {
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const q = useGet<unknown>(
    `${B2.getHistory}?limit=100${kind ? `&kind=${kind}` : ""}${status ? `&status=${status}` : ""}${from ? `&from=${from}` : ""}${to ? `&to=${to}T23:59:59` : ""}`,
    [kind, status, from, to],
  );
  const rows = rowsOf(q.data, "runs", "items");
  const bad = from && to && from > to ? "The start is after the end." : "";
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Select
          label="Kind"
          value={kind}
          onChange={setKind}
          options={[
            { id: "db", label: "Database" },
            { id: "files", label: "Files" },
            { id: "config", label: "Settings" },
          ]}
          none="All"
        />
        <Select
          label="Result"
          value={status}
          onChange={setStatus}
          options={[
            { id: "success", label: "Worked" },
            { id: "failed", label: "Failed" },
            { id: "running", label: "Running" },
          ]}
          none="All"
        />
        <Field label="From" type="date" value={from} onChange={setFrom} />
        <Field label="To" type="date" value={to} onChange={setTo} />
      </div>
      {bad && (
        <p role="alert" className="text-sm text-red-700">
          {bad}
        </p>
      )}
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No backup runs match.</Empty>
          ) : (
            <div className="space-y-2">
              <Tally
                items={[
                  { k: "Runs shown", v: rows.length },
                  {
                    k: "Failed",
                    v: rows.filter((r) => str(r.status) === "failed").length,
                    tone: "warn",
                  },
                ]}
              />
              <ul className="space-y-1 text-sm">
                {rows.map((r) => (
                  <li key={str(r.id)} className="rounded border border-line bg-white p-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {nice(str(r.kind))} · {stamp(str(r.startedAt))}
                      </span>
                      <StatusPill status={str(r.status)} />
                    </div>
                    {str(r.error ?? r.message) && (
                      <p className="text-xs text-red-700">{str(r.error ?? r.message)}</p>
                    )}
                    <p className="text-xs text-ink/65">
                      {r.sizeBytes != null
                        ? `${(num(r.sizeBytes) / 1048576).toFixed(1)} MB · `
                        : ""}
                      {bool(r.encrypted) ? "encrypted" : "not encrypted"}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )
        }
      </Loaded>
    </div>
  );
}

const SCEN = [
  "database_loss",
  "file_storage_loss",
  "ransomware",
  "hosting_outage",
  "credential_compromise",
];
export function ProcedureApprovalPanel() {
  const [n, setN] = useState(0);
  const cov = useGet<Rec>(B2.getProceduresCoverage, [n]);
  const [scen, setScen] = useState("");
  const cur = useGet<Rec>(scen ? B2.getProceduresCurrent(scen) : null, [scen, n]);
  const act = useAction(() => setN((x) => x + 1));
  const missing = asArr<string>(cov.data?.missing);
  const covered = rowsOf(cov.data, "covered");
  const steps = asArr<Rec>(cur.data?.steps);
  const awaiting = !!cur.data && str(cur.data.status) !== "approved";
  return (
    <div className="space-y-4">
      <Banner>
        A recovery procedure is only counted once someone other than its author approves it.
      </Banner>
      <Status act={act} />
      <Loaded q={cov}>
        {() => (
          <div className="space-y-2">
            <Tally
              items={[
                { k: "Scenarios covered", v: covered.length },
                { k: "Not covered", v: missing.length, tone: missing.length ? "warn" : "ok" },
              ]}
            />
            {missing.length > 0 && (
              <p className="text-sm">No approved procedure for: {missing.map(nice).join(", ")}.</p>
            )}
          </div>
        )}
      </Loaded>
      <Select
        label="Scenario"
        value={scen}
        onChange={setScen}
        options={(asArr<string>(cov.data?.scenarios).length
          ? asArr<string>(cov.data?.scenarios)
          : SCEN
        ).map((s) => ({ id: s, label: nice(s) }))}
        none="Choose a scenario…"
      />
      {scen && (
        <Loaded q={cur} empty={<Empty>No procedure has been written for this scenario.</Empty>}>
          {() => (
            <div className="space-y-2 rounded border border-line bg-white p-3 text-sm">
              <div className="flex flex-wrap justify-between gap-2">
                <span className="font-medium">
                  {str(cur.data?.title)} (version {num(cur.data?.version)})
                </span>
                <StatusPill status={str(cur.data?.status)} />
              </div>
              <ol className="list-decimal space-y-1 pl-5">
                {steps.map((s, i) => (
                  <li key={i}>
                    {str(s.instruction)}{" "}
                    <span className="text-xs text-ink/65">
                      — {str(s.owner)}, within {num(s.maxMinutes)} min
                    </span>
                  </li>
                ))}
              </ol>
              {awaiting && (
                <TwoStep
                  label="Approve this procedure"
                  sure="Yes, approve it"
                  onYes={() =>
                    void act.run(
                      B2.postProceduresApprove(str(cur.data?.id)),
                      "POST",
                      {},
                      "Procedure approved.",
                    )
                  }
                />
              )}
            </div>
          )}
        </Loaded>
      )}
    </div>
  );
}

export function RecoveryPointPanel() {
  const [n, setN] = useState(0);
  const targets = useGet<unknown>(B2.getRecoveryTargets, [n]);
  const report = useGet<unknown>(B2.getRecoveryTargetsRpoReport, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [svc, setSvc] = useState("");
  const [mins, setMins] = useState("60");
  const [kind, setKind] = useState("db");
  const ts = rowsOf(targets.data, "targets", "items");
  const rep = rowsOf(report.data, "services", "items", "report");
  const problem = !svc
    ? "Choose the service."
    : !(Number(mins) >= 1 && Number(mins) <= 10080)
      ? "Enter a number of minutes from 1 to 10080."
      : "";
  return (
    <div className="space-y-4">
      <Banner>
        The recovery point is how much recent work you could lose. 60 minutes means backups must be
        at most an hour apart.
      </Banner>
      <Status act={act} />
      <Section title="How each service compares">
        <Loaded q={report}>
          {() =>
            rep.length === 0 ? (
              <Empty>No recovery points are set.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {rep.map((r, i) => (
                  <li
                    key={i}
                    className="flex flex-wrap justify-between gap-2 rounded border border-line bg-white p-2"
                  >
                    <span>
                      {nice(str(r.service))} · target {num(r.rpoMinutes)} min
                    </span>
                    <StatusPill status={bool(r.met ?? r.ok) ? "met" : str(r.status, "not met")} />
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Set a recovery point"
        submit="Save it"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={() =>
          act.run(
            B2.postRecoveryTargetsRpo,
            "POST",
            { service: svc, rpoMinutes: Number(mins), backupKind: kind },
            "Recovery point saved.",
          )
        }
      >
        {problem && <p className="text-xs text-ink/60">Saving is off because: {problem}</p>}
        <Loaded q={targets}>
          {() => (
            <Select
              label="Service"
              value={svc}
              onChange={setSvc}
              options={ts.map((t) => ({
                id: str(t.service),
                label: `${nice(str(t.service))} (tier ${num(t.tier)})`,
              }))}
              none={ts.length ? "Choose…" : "No services are listed"}
            />
          )}
        </Loaded>
        <Field
          label="Most work you could lose (minutes)"
          type="number"
          value={mins}
          onChange={setMins}
        />
        <Select
          label="Backup it relies on"
          value={kind}
          onChange={setKind}
          options={[
            { id: "db", label: "Database" },
            { id: "files", label: "Files" },
            { id: "config", label: "Settings" },
          ]}
        />
      </FormCard>
    </div>
  );
}
