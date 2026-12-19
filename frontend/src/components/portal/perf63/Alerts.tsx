// A63 PERF — the four live monitors that share one shape: a current reading, alert rules and the alerts that fired.
// Real routes (under /registry-perf39): GET /latency, GET|POST /latency/rules, POST /latency/rules/:id/remove, GET /latency/alerts,
// GET /error-rate (+ the same three below it), GET /backlog (+ rules, remove, alerts), GET /resources (+ rules, remove, alerts).
import { useMemo, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Check, Field, TwoStep } from "../ui56";
import { Banner, Segmented, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable } from "../ui61";
import { NumBox, Section, Stat, Stats, real, whole } from "../ui62";
import { MONITORS, type MonitorKey } from "./perfRoutes";

type Info = {
  title: string;
  intro: string;
  reading: string;
  unit: string;
  windowLabel?: string;
  windows?: { id: string; label: string }[];
  query?: string;
  thresholdHint: string;
  routeBased: boolean;
};

const INFO: Record<MonitorKey, Info> = {
  latency: {
    title: "Slow pages",
    intro:
      "How long each part of the system takes to answer. The number shown is the time that 95 out of 100 requests beat (the p95).",
    reading: "p95 answer time",
    unit: "ms",
    query: "minutes",
    windows: [
      { id: "5", label: "Last 5 minutes" },
      { id: "15", label: "Last 15 minutes" },
      { id: "60", label: "Last hour" },
      { id: "360", label: "Last 6 hours" },
      { id: "1440", label: "Last day" },
    ],
    thresholdHint: "Alert when the p95 goes above this many milliseconds.",
    routeBased: true,
  },
  errors: {
    title: "Failing requests",
    intro:
      "The share of requests that ended in a server error, part of the system by part of the system.",
    reading: "Error rate",
    unit: "%",
    query: "minutes",
    windows: [
      { id: "5", label: "Last 5 minutes" },
      { id: "15", label: "Last 15 minutes" },
      { id: "60", label: "Last hour" },
      { id: "360", label: "Last 6 hours" },
    ],
    thresholdHint: "Alert when more than this percentage of requests fail.",
    routeBased: true,
  },
  backlog: {
    title: "Waiting jobs",
    intro: "Background work that is queued but not yet done: emails, exports, reports, imports.",
    reading: "Jobs waiting",
    unit: "jobs",
    thresholdHint: "Alert when this many jobs are waiting.",
    routeBased: false,
  },
  resources: {
    title: "Server strain",
    intro:
      "Memory, disk and how busy the server is. When these run out, everything slows down at once.",
    reading: "Use",
    unit: "%",
    thresholdHint:
      "Alert when use goes above this value (memory and disk in percent, lag in milliseconds).",
    routeBased: false,
  },
};

const SEVERITY = [
  { id: "info", label: "Tell me" },
  { id: "warning", label: "Warning" },
  { id: "critical", label: "Urgent" },
];
const NOTIFY = [
  { id: "ICT_ADMIN", label: "ICT administrators" },
  { id: "SUPER_ADMIN", label: "Super administrators" },
  { id: "SYSTEM_ADMIN", label: "System administrators" },
  { id: "REGISTRAR", label: "Registrars" },
];
const RESOURCE_KINDS = [
  { id: "memory", label: "Memory" },
  { id: "disk", label: "Disk" },
  { id: "event_loop_lag", label: "Server busy-ness (event loop lag)" },
];

const toneOfSeverity = (s: string) =>
  s === "critical" ? "danger" : s === "warning" ? "warn" : undefined;

function Reading({ kind, rows }: { kind: MonitorKey; rows: Rec[] }) {
  const info = INFO[kind];
  if (!rows.length)
    return (
      <p className="text-sm text-ink/60">
        No readings in this window yet. Readings appear as people use the system.
      </p>
    );
  const keyOf = (r: Rec) => str(r.route ?? r.name ?? r.queue ?? r.kind ?? r.resource ?? r.label);
  const valOf = (r: Rec) =>
    num(
      r.p95 ??
        r.p95Ms ??
        r.ratePct ??
        r.errorPct ??
        r.rate ??
        r.value ??
        r.depth ??
        r.waiting ??
        r.usedPct ??
        r.pct,
    );
  const top = Math.max(1, ...rows.map(valOf));
  return (
    <ul className="space-y-1.5" aria-label={info.reading}>
      {rows.slice(0, 20).map((r, i) => {
        const v = valOf(r);
        return (
          <li key={`${keyOf(r)}-${i}`} className="text-sm">
            <div className="flex justify-between gap-3">
              <span className="min-w-0 break-words">{keyOf(r) || `Row ${i + 1}`}</span>
              <span className="shrink-0 tabular-nums">
                {Math.round(v * 10) / 10} {info.unit}
              </span>
            </div>
            <div className="mt-0.5 h-1.5 bg-line" aria-hidden="true">
              <div
                className="h-1.5 bg-navy"
                style={{ width: `${Math.max(2, (v / top) * 100)}%` }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function RuleForm({
  kind,
  edit,
  onDone,
  onClear,
}: {
  kind: MonitorKey;
  edit: Rec | null;
  onDone: () => void;
  onClear: () => void;
}) {
  const info = INFO[kind];
  const paths = MONITORS[kind];
  const [name, setName] = useState(str(edit?.name));
  const [route, setRoute] = useState(str(edit?.route));
  const [threshold, setThreshold] = useState(edit ? String(num(edit.threshold)) : "");
  const [windowMinutes, setWindowMinutes] = useState(
    edit && edit.windowMinutes ? String(num(edit.windowMinutes)) : "15",
  );
  const [severity, setSeverity] = useState(str(edit?.severity, "warning"));
  const [cooldown, setCooldown] = useState(
    edit && edit.cooldownMinutes ? String(num(edit.cooldownMinutes)) : "30",
  );
  const [notify, setNotify] = useState(str(edit?.notifyRole, "ICT_ADMIN"));
  const [enabled, setEnabled] = useState(edit ? edit.enabled !== false : true);
  const [what, setWhat] = useState(str(edit?.kind, "memory"));
  const act = useAction(() => {
    onDone();
  });
  const t = real(threshold);
  const problem = !name.trim()
    ? "Give the rule a name."
    : t === null
      ? "Enter the number that should raise the alert."
      : t < 0
        ? "The limit cannot be negative."
        : "";
  return (
    <FormCard
      title={edit ? `Change the rule “${str(edit.name)}”` : "Add an alert rule"}
      note="A rule watches the reading above and tells the chosen group when it crosses your limit. Saving a rule with an existing name replaces it."
      submit={edit ? "Save changes" : "Add the rule"}
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={async () => {
        const body: Rec = {
          name: name.trim(),
          threshold: t,
          severity,
          cooldownMinutes: whole(cooldown) ?? 30,
          notifyRole: notify,
          enabled,
        };
        if (info.routeBased && route.trim()) body.route = route.trim();
        if (kind === "latency" || kind === "errors")
          body.windowMinutes = whole(windowMinutes) ?? 15;
        if (kind === "resources") body.kind = what;
        if (await act.run(paths.saveRule, "POST", body, "Rule saved.")) {
          onClear();
        }
      }}
    >
      {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
      <Field
        label="Rule name"
        value={name}
        onChange={setName}
        max={80}
        required
        placeholder="Slow sign-in"
      />
      {kind === "resources" && (
        <Select label="What to watch" value={what} onChange={setWhat} options={RESOURCE_KINDS} />
      )}
      {info.routeBased && (
        <Field
          label="Only for this address (optional)"
          value={route}
          onChange={setRoute}
          hint="Leave empty to watch the busiest address. Example: /api/auth/login."
          max={200}
        />
      )}
      <div className="flex flex-wrap gap-3">
        <NumBox
          label="Limit"
          value={threshold}
          onChange={setThreshold}
          hint={info.thresholdHint}
          min={0}
        />
        {(kind === "latency" || kind === "errors") && (
          <NumBox
            label="Look back"
            value={windowMinutes}
            onChange={setWindowMinutes}
            min={1}
            suffix="minutes"
          />
        )}
        <NumBox
          label="Quiet time after an alert"
          value={cooldown}
          onChange={setCooldown}
          min={0}
          suffix="minutes"
        />
      </div>
      <div className="flex flex-wrap gap-3">
        <Select label="How serious" value={severity} onChange={setSeverity} options={SEVERITY} />
        <Select label="Tell" value={notify} onChange={setNotify} options={NOTIFY} />
      </div>
      <Check label="This rule is on" checked={enabled} onChange={setEnabled} />
      {edit && (
        <button type="button" className="text-sm underline" onClick={onClear}>
          Stop editing
        </button>
      )}
    </FormCard>
  );
}

export function MonitorPanel({ kind }: { kind: MonitorKey }) {
  const info = INFO[kind];
  const paths = MONITORS[kind];
  const [win, setWin] = useState(info.windows?.[1]?.id ?? "");
  const [n, setN] = useState(0);
  const [edit, setEdit] = useState<Rec | null>(null);
  const reading = useGet<unknown>(
    info.query ? `${paths.current}?${info.query}=${win}` : paths.current,
    [n],
  );
  const rules = useGet<unknown>(paths.rules, [n]);
  const alerts = useGet<unknown>(paths.alerts, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = useMemo(() => {
    const d = reading.data;
    const list = asArr<Rec>(rec(d).rows ?? rec(d).items ?? rec(d).routes ?? rec(d).queues ?? d);
    if (list.length) return list;
    const o = rec(d);
    // a single record of named readings (memory, disk, …) is shown one line per key
    return Object.entries(o)
      .filter(([, v]) => typeof v === "number")
      .map(([k, v]) => ({ name: words(k), value: v as number }));
  }, [reading.data]);
  const ruleRows = asArr<Rec>(rec(rules.data).rules ?? rules.data);
  const alertRows = asArr<Rec>(rec(alerts.data).alerts ?? alerts.data);
  const open = alertRows.filter((a) => !a.resolvedAt && str(a.status) !== "resolved");
  return (
    <div className="space-y-4">
      <Banner>{info.intro}</Banner>
      <Stats>
        <Stat label="Rules on" value={ruleRows.filter((r) => r.enabled !== false).length} />
        <Stat label="Alerts so far" value={alertRows.length} />
        <Stat label="Still open" value={open.length} tone={open.length ? "danger" : "ok"} />
        <Stat label="Readings" value={rows.length} />
      </Stats>
      <Section
        title={`${info.title}: right now`}
        action={
          <Go quiet onClick={reading.reload}>
            Refresh
          </Go>
        }
      >
        {info.windows && (
          <Segmented
            name="Look back"
            value={win}
            onChange={setWin}
            options={info.windows.map((w) => ({ id: w.id, label: w.label }))}
          />
        )}
        <Loaded q={reading}>{() => <Reading kind={kind} rows={rows} />}</Loaded>
      </Section>
      <Section title="Alert rules" note="Each rule is checked every few minutes by the server.">
        <Loaded q={rules}>
          {() => (
            <ItemList
              rows={ruleRows}
              empty="No rules yet. Add one below so you hear about trouble before people do."
              title={(r) => str(r.name)}
              status={(r) => (r.enabled === false ? "off" : "on")}
              tone={(r) => toneOfSeverity(str(r.severity))}
              meta={(r) => [
                { k: "Limit", v: `${num(r.threshold)} ${info.unit}` },
                { k: "Address", v: str(r.route) || (info.routeBased ? "busiest" : "") },
                { k: "Look back", v: r.windowMinutes ? `${num(r.windowMinutes)} min` : "" },
                { k: "Quiet time", v: r.cooldownMinutes ? `${num(r.cooldownMinutes)} min` : "" },
                { k: "Serious", v: words(str(r.severity)) },
                { k: "Tell", v: words(str(r.notifyRole)) },
              ]}
              actions={(r) => (
                <>
                  <Go quiet onClick={() => setEdit(r)}>
                    Change
                  </Go>
                  <TwoStep
                    danger
                    label="Remove"
                    sure="Yes, remove this rule"
                    onYes={() =>
                      void act.run(paths.removeRule(str(r.id)), "POST", undefined, "Rule removed.")
                    }
                  />
                </>
              )}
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
      </Section>
      <RuleForm
        key={edit ? str(edit.id) : "new"}
        kind={kind}
        edit={edit}
        onDone={() => setN((x) => x + 1)}
        onClear={() => setEdit(null)}
      />
      <Section
        title="Alerts that fired"
        note="Newest first. An alert is closed by the server when the reading drops back under the limit."
      >
        <Loaded q={alerts}>
          {() =>
            alertRows.length ? (
              <AutoTable rows={alertRows} caption="Alerts" max={25} />
            ) : (
              <p className="text-sm text-ink/60">Nothing has fired.</p>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}
