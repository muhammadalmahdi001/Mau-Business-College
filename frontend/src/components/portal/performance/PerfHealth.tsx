// A60 PERF001-PERF026 — is the platform up and fast: availability with probes, response time, error rate, queue backlog and server resources, each with alert rules and fired alerts.
// Real routes (under /registry-perf39): GET /availability?hours=, POST /availability/targets, POST /availability/probe, GET /latency?minutes=, GET /error-rate?minutes=, GET /backlog, GET /resources,
// and for each of latency, error-rate, backlog, resources: GET|POST /<x>/rules, POST /<x>/rules/:id/remove, GET /<x>/alerts.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Chip, Figure, FigureRow, Meter, TwoStep } from "../ui56";
import { Field } from "../ui56";
import {
  DataTable,
  Hint,
  NumberField,
  Toggle,
  asArr,
  bool,
  num,
  rec,
  str,
  type Rec,
} from "../ui57";
import { Go, ItemList, pick, stampOf } from "../ui59";
import { Aside, Block, FormCard, LineList, Select, State, listIn, plainFacts } from "../ui60";

const B = "/registry-perf39";
const SEV = [
  { id: "info", label: "Information" },
  { id: "warning", label: "Warning" },
  { id: "critical", label: "Critical" },
];
const ROLE_OPTS = [
  { id: "ICT_ADMIN", label: "ICT administrators" },
  { id: "SUPER_ADMIN", label: "Super administrators" },
  { id: "PRINCIPAL", label: "Principal" },
];

/* ---------- alert rules shared by four areas ---------- */
function Rules({
  area,
  thresholdLabel,
  unit,
  withRoute = true,
  kinds,
}: {
  area: "latency" | "error-rate" | "backlog" | "resources";
  thresholdLabel: string;
  unit: string;
  withRoute?: boolean;
  kinds?: { id: string; label: string }[];
}) {
  const rules = useGet<unknown>(`${B}/${area}/rules`);
  const alerts = useGet<unknown>(`${B}/${area}/alerts`);
  const act = useAction(() => {
    rules.reload();
    alerts.reload();
  });
  const [name, setName] = useState("");
  const [route, setRoute] = useState("");
  const [threshold, setThreshold] = useState("");
  const [win, setWin] = useState("15");
  const [sev, setSev] = useState("warning");
  const [cool, setCool] = useState("60");
  const [role, setRole] = useState("ICT_ADMIN");
  const [kind, setKind] = useState(kinds?.[0]?.id ?? "");
  const [enabled, setEnabled] = useState(true);
  const r = listIn(rules.data);
  const a = listIn(alerts.data);
  const ok =
    name.trim().length >= 3 && Number(threshold) > 0 && Number(win) >= 1 && Number(cool) >= 1;
  return (
    <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
      <div className="space-y-4">
        <Block title="Alerts that fired">
          <Loaded q={alerts}>
            {() => (
              <ItemList
                rows={a}
                empty="No alert has fired."
                title={(x) => pick(x, "name", "ruleName") || pick(x, "message") || "Alert"}
                status={(x) => pick(x, "severity")}
                meta={(x) => [
                  { k: "When", v: stampOf(x.createdAt ?? x.firedAt ?? x.at) },
                  { k: "Value", v: pick(x, "value") || "—" },
                  { k: "Route", v: pick(x, "route") || "—" },
                ]}
                body={(x) =>
                  pick(x, "message") ? <span className="text-sm">{pick(x, "message")}</span> : null
                }
              />
            )}
          </Loaded>
        </Block>
        <Block title="Rules">
          <Loaded q={rules}>
            {() => (
              <ItemList
                rows={r}
                empty="No rules yet."
                title={(x) => pick(x, "name")}
                status={(x) => (bool(x.enabled) ? "on" : "off")}
                meta={(x) => [
                  ...(withRoute ? [{ k: "Route", v: pick(x, "route") || "Everything" }] : []),
                  { k: thresholdLabel, v: `${num(x.threshold)} ${unit}` },
                  { k: "Looks back", v: `${num(x.windowMinutes)} min` },
                  { k: "Quiet for", v: `${num(x.cooldownMinutes)} min after` },
                  { k: "Tells", v: pick(x, "notifyRole") || "—" },
                ]}
                actions={(x) => (
                  <TwoStep
                    label="Remove"
                    danger
                    sure="Yes, remove"
                    onYes={() =>
                      act.run(
                        `${B}/${area}/rules/${encodeURIComponent(pick(x, "id"))}/remove`,
                        "POST",
                        undefined,
                        "Rule removed.",
                      )
                    }
                  />
                )}
              />
            )}
          </Loaded>
        </Block>
      </div>
      <FormCard
        title="Add an alert rule"
        submit="Save rule"
        busy={act.busy}
        disabled={!ok}
        msg={act.msg}
        err={act.err}
        onSubmit={async () => {
          const body: Record<string, unknown> = {
            name: name.trim(),
            threshold: Number(threshold),
            windowMinutes: Number(win),
            severity: sev,
            cooldownMinutes: Number(cool),
            notifyRole: role,
            enabled,
          };
          if (withRoute && route.trim()) body.route = route.trim();
          if (kinds) body.kind = kind;
          if (await act.run(`${B}/${area}/rules`, "POST", body, "Rule saved.")) {
            setName("");
            setThreshold("");
            setRoute("");
          }
        }}
      >
        <Field label="Name" value={name} onChange={setName} required max={80} />
        {kinds && <Select label="What to watch" value={kind} onChange={setKind} options={kinds} />}
        {withRoute && (
          <Field
            label="Only this route"
            value={route}
            onChange={setRoute}
            placeholder="/api/courses"
            hint="Leave empty for everything."
          />
        )}
        <NumberField
          label={`Alert when ${thresholdLabel.toLowerCase()} passes`}
          value={threshold}
          onChange={setThreshold}
          min={0}
          suffix={unit}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <NumberField
            label="Look back over"
            value={win}
            onChange={setWin}
            min={1}
            suffix="minutes"
          />
          <NumberField
            label="Then stay quiet for"
            value={cool}
            onChange={setCool}
            min={1}
            suffix="minutes"
          />
        </div>
        <Select label="How serious" value={sev} onChange={setSev} options={SEV} />
        <Select label="Tell" value={role} onChange={setRole} options={ROLE_OPTS} />
        <Toggle label="Switched on" on={enabled} onChange={setEnabled} />
      </FormCard>
    </div>
  );
}

/* ---------- availability ---------- */
function Availability() {
  const [hours, setHours] = useState("24");
  const q = useGet<Rec>(`${B}/availability?hours=${hours}`);
  const act = useAction(q.reload);
  const [urls, setUrls] = useState<string[]>([]);
  const [seen, setSeen] = useState(false);
  const d = q.data ?? {};
  const targets = asArr<Rec>(d, "targets", "checks");
  const pct = num(d.uptimePercent ?? d.uptime);
  if (!seen && q.data) {
    setSeen(true);
    setUrls(
      asArr<unknown>(d, "targetUrls")
        .map(String)
        .concat(targets.map((t) => pick(t, "url")).filter(Boolean))
        .filter((v, i, arr) => arr.indexOf(v) === i),
    );
  }
  const bad = urls.filter((u) => u.trim() && !/^https:\/\//i.test(u.trim()));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Select
          label="Over the last"
          value={hours}
          onChange={setHours}
          options={[
            { id: "1", label: "Hour" },
            { id: "24", label: "Day" },
            { id: "168", label: "Week" },
            { id: "720", label: "30 days" },
          ]}
        />
        <Go
          onClick={() => act.run(`${B}/availability/probe`, "POST", undefined, "Probes sent.")}
          busy={act.busy}
        >
          Check everything now
        </Go>
      </div>
      <Loaded q={q}>
        {() => (
          <>
            <FigureRow>
              <Figure
                label="Uptime"
                value={`${pct}%`}
                tone={pct >= 99.5 ? "ok" : pct >= 98 ? "warn" : "danger"}
              />
              <Figure label="Checks" value={num(d.checks ?? d.total)} />
              <Figure
                label="Failed"
                value={num(d.failures ?? d.failed)}
                tone={num(d.failures ?? d.failed) ? "warn" : "ok"}
              />
            </FigureRow>
            <Meter
              value={pct}
              max={100}
              label={`${pct} percent of checks passed`}
              tone={pct >= 99.5 ? "ok" : "warn"}
            />
            {targets.length > 0 && (
              <DataTable
                caption="Availability by address"
                rows={targets}
                rowKey={(r, i) => pick(r, "url") || String(i)}
                pageSize={8}
                empty=""
                columns={[
                  { key: "u", head: "Address", cell: (r) => pick(r, "url") },
                  {
                    key: "p",
                    head: "Uptime",
                    cell: (r) => `${num(r.uptimePercent ?? r.uptime)}%`,
                    align: "right",
                  },
                  {
                    key: "l",
                    head: "Last check",
                    cell: (r) => (
                      <State tone={bool(r.lastOk ?? r.ok) ? "ok" : "danger"}>
                        {r.lastAt ? stampOf(r.lastAt) : "—"}
                      </State>
                    ),
                  },
                ]}
              />
            )}
          </>
        )}
      </Loaded>
      <FormCard
        title="Addresses to watch"
        note="The platform asks each one every few minutes and keeps the answers."
        submit="Save addresses"
        busy={act.busy}
        disabled={bad.length > 0}
        msg={act.msg}
        err={act.err}
        onSubmit={() =>
          act.run(
            `${B}/availability/targets`,
            "POST",
            { urls: urls.map((u) => u.trim()).filter(Boolean) },
            "Addresses saved.",
          )
        }
      >
        <LineList
          label="Addresses"
          items={urls}
          onChange={setUrls}
          max={20}
          placeholder="https://college.example/health"
          addLabel="Add an address"
        />
        {bad.length > 0 && <Hint>Every address must start with https://</Hint>}
      </FormCard>
    </div>
  );
}

/* ---------- live number panels ---------- */
function Live({
  area,
  label,
  unit,
  minutes,
}: {
  area: "latency" | "error-rate" | "backlog" | "resources";
  label: string;
  unit: string;
  minutes?: boolean;
}) {
  const [mins, setMins] = useState("15");
  const q = useGet<unknown>(`${B}/${area}${minutes ? `?minutes=${mins}` : ""}`);
  const rows = listIn(q.data);
  const o = rec(q.data);
  return (
    <div className="space-y-3">
      {minutes && (
        <Select
          label="Look at the last"
          value={mins}
          onChange={setMins}
          options={[
            { id: "5", label: "5 minutes" },
            { id: "15", label: "15 minutes" },
            { id: "60", label: "Hour" },
            { id: "360", label: "6 hours" },
          ]}
        />
      )}
      <Loaded q={q}>
        {() =>
          rows.length > 0 ? (
            <DataTable
              caption={label}
              rows={rows}
              rowKey={(r, i) => pick(r, "route", "name", "kind") || String(i)}
              pageSize={8}
              empty="Nothing measured."
              columns={Object.keys(rows[0])
                .slice(0, 6)
                .map((k) => ({
                  key: k,
                  head: k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()),
                  cell: (r: Rec) =>
                    typeof r[k] === "number"
                      ? `${Math.round((r[k] as number) * 100) / 100}${k.toLowerCase().includes("ms") ? " ms" : k.toLowerCase().includes("percent") ? "%" : ""}`
                      : typeof r[k] === "object"
                        ? "…"
                        : str(r[k]) || "—",
                  sort: (r: Rec) => (typeof r[k] === "number" ? (r[k] as number) : str(r[k])),
                }))}
            />
          ) : (
            <dl className="grid gap-2 sm:grid-cols-2">
              {plainFacts(o).map((f) => (
                <div
                  key={f.k}
                  className="flex justify-between gap-3 border border-line bg-white p-2 text-sm"
                >
                  <dt className="text-ink/60">{f.k}</dt>
                  <dd className="font-medium">{f.v}</dd>
                </div>
              ))}
              {plainFacts(o).length === 0 && (
                <p className="text-sm text-ink/60">Nothing is measured yet ({unit}).</p>
              )}
            </dl>
          )
        }
      </Loaded>
    </div>
  );
}

export default function PerfHealth() {
  const [part, setPart] = useState("avail");
  const [view, setView] = useState<"now" | "rules">("now");
  const parts = [
    { id: "avail", label: "Is it up" },
    { id: "latency", label: "Response time" },
    { id: "error-rate", label: "Errors" },
    { id: "backlog", label: "Waiting work" },
    { id: "resources", label: "Server strain" },
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="What to look at">
        {parts.map((p) => (
          <Chip key={p.id} on={part === p.id} onClick={() => setPart(p.id)}>
            {p.label}
          </Chip>
        ))}
      </div>
      {part === "avail" ? (
        <Availability />
      ) : (
        <>
          <div className="flex gap-2" role="group" aria-label="Now or rules">
            <Chip on={view === "now"} onClick={() => setView("now")}>
              Right now
            </Chip>
            <Chip on={view === "rules"} onClick={() => setView("rules")}>
              Alert rules
            </Chip>
          </div>
          {part === "latency" &&
            (view === "now" ? (
              <Live area="latency" label="Response time by route" unit="ms" minutes />
            ) : (
              <Rules area="latency" thresholdLabel="Slowest 5%" unit="ms" />
            ))}
          {part === "error-rate" &&
            (view === "now" ? (
              <Live area="error-rate" label="Error rate by route" unit="%" minutes />
            ) : (
              <Rules area="error-rate" thresholdLabel="Error rate" unit="%" />
            ))}
          {part === "backlog" &&
            (view === "now" ? (
              <Live area="backlog" label="Waiting work" unit="items" />
            ) : (
              <Rules area="backlog" thresholdLabel="Items waiting" unit="items" withRoute={false} />
            ))}
          {part === "resources" &&
            (view === "now" ? (
              <Live area="resources" label="Server strain" unit="" />
            ) : (
              <Rules
                area="resources"
                thresholdLabel="Level"
                unit=""
                withRoute={false}
                kinds={[
                  { id: "memory", label: "Memory use (%)" },
                  { id: "disk", label: "Disk use (%)" },
                  { id: "event_loop_lag", label: "Delay in the server loop (ms)" },
                ]}
              />
            ))}
        </>
      )}
      <Aside>
        Alerts go to the role you choose. A rule stays quiet for its cool-down time after it fires
        so one problem does not send fifty messages.
      </Aside>
    </div>
  );
}
