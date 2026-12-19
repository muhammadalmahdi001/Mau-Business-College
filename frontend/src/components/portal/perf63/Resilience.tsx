// A63 PERF — staying up: uptime checks, degraded mode, protective breakers and the promises (SLOs) we make.
// Real routes (under /registry-perf39): GET /availability, POST /availability/targets, POST /availability/probe, GET|POST /degradation,
// GET /circuits, GET /circuits/history, POST /circuits/configure, POST /circuits/reset, GET|POST /slo, POST /slo/:id/remove.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Field, Meter, TwoStep } from "../ui56";
import { Banner, Segmented, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList, Options } from "../ui59";
import { FormCard, LineList, Select } from "../ui60";
import { AutoTable } from "../ui61";
import { NumBox, Section, Stat, Stats, real, whole } from "../ui62";
import { P } from "./perfRoutes";

/* ---------- uptime ---------- */

export function UptimePanel() {
  const [hours, setHours] = useState("24");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(`${P.availability}?hours=${hours}`, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [extra, setExtra] = useState<string[]>([]);
  const rows = asArr<Rec>(rec(q.data).targets ?? rec(q.data).rows ?? q.data);
  const bad = extra.filter((u) => u.trim() && !/^https?:\/\//i.test(u.trim()));
  return (
    <div className="space-y-4">
      <Section
        title="Is it up?"
        note="The server asks each address below for a reply every few minutes and keeps the answers."
        action={
          <Go
            busy={act.busy}
            onClick={() => void act.run(P.probe, "POST", undefined, "Checked just now.")}
          >
            Check everything now
          </Go>
        }
      >
        <Segmented
          name="Period"
          value={hours}
          onChange={setHours}
          options={[
            { id: "1", label: "Last hour" },
            { id: "24", label: "Last day" },
            { id: "168", label: "Last week" },
            { id: "720", label: "Last month" },
          ]}
        />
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
        <Loaded q={q}>
          {() => (
            <ul className="space-y-2">
              {rows.length === 0 && (
                <li className="text-sm text-ink/60">No checks recorded in this period yet.</li>
              )}
              {rows.map((r, i) => {
                const pct = typeof r.uptimePct === "number" ? (r.uptimePct as number) : null;
                return (
                  <li key={str(r.target) || i} className="border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="min-w-0 break-all font-medium">{str(r.target)}</span>
                      <span
                        className={
                          pct === null
                            ? ""
                            : pct < 99
                              ? "text-red-700"
                              : pct < 99.9
                                ? "text-gold-dark"
                                : "text-forest"
                        }
                      >
                        {pct === null ? "No data" : `${Math.round(pct * 100) / 100}% up`}
                      </span>
                    </div>
                    {pct !== null && (
                      <Meter
                        value={pct}
                        label={`${str(r.target)} uptime`}
                        tone={pct < 99 ? "danger" : pct < 99.9 ? "warn" : "ok"}
                      />
                    )}
                    <p className="mt-1 text-xs text-ink/60">
                      {num(r.checks ?? r.total)} checks, {num(r.failures ?? r.down)} failed
                      {r.avgLatencyMs
                        ? `, average reply ${Math.round(num(r.avgLatencyMs))} ms`
                        : ""}
                      {r.lastCheckAt ? `, last check ${when(str(r.lastCheckAt))}` : ""}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </Loaded>
      </Section>
      <FormCard
        title="Add addresses to watch"
        note="This site's own health page is always watched. You may add up to 9 more, for example the payment gateway's status page. Saving replaces the extra list."
        submit="Save the list"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={bad.length > 0 || extra.length > 9}
        onSubmit={async () => {
          await act.run(
            P.setTargets,
            "POST",
            { urls: extra.map((u) => u.trim()).filter(Boolean) },
            "Watch list saved.",
          );
        }}
      >
        {bad.length > 0 && (
          <p className="text-xs text-red-700">
            Save is off: every address must start with http:// or https://. Check “{bad[0]}”.
          </p>
        )}
        <LineList
          label="Extra addresses"
          items={extra}
          max={9}
          onChange={setExtra}
          placeholder="https://status.example.com"
          addLabel="Add an address"
        />
      </FormCard>
    </div>
  );
}

/* ---------- degraded mode and breakers ---------- */

const MODES = [
  { id: "normal", label: "Normal", text: "Everything works." },
  {
    id: "degraded",
    label: "Degraded",
    text: "Optional work such as AI, reports, exports and analytics waits. Learning, exams and sign-in keep working.",
  },
  {
    id: "essential_only",
    label: "Essential only",
    text: "Only sign-in, assessments, attendance and payments work. Use this in an emergency.",
  },
];

function DegradeBlock() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(P.degradation, [n]);
  const [mode, setMode] = useState("normal");
  const [why, setWhy] = useState("");
  const act = useAction(() => setN((x) => x + 1));
  const o = rec(q.data);
  const eff = str(o.effective ?? o.level, "normal");
  const auto = str(o.auto);
  const manual = rec(o.manual);
  return (
    <div className="space-y-3">
      <Section title="What mode is the system in?">
        <Loaded q={q}>
          {() => (
            <div className="space-y-2">
              <Stats>
                <Stat
                  label="Now"
                  value={words(eff)}
                  tone={eff === "normal" ? "ok" : eff === "degraded" ? "warn" : "danger"}
                />
                <Stat label="Server's own choice" value={auto ? words(auto) : "—"} />
                <Stat label="Set by hand" value={manual.level ? words(str(manual.level)) : "No"} />
              </Stats>
              {!!manual.reason && <p className="text-sm">Reason given: {str(manual.reason)}</p>}
              <p className="text-xs text-ink/60">
                The server moves itself to a lighter mode when it is overloaded. Your setting can
                only make it lighter, never heavier than the server needs.
              </p>
            </div>
          )}
        </Loaded>
      </Section>
      <FormCard
        title="Change the mode by hand"
        submit="Apply the mode"
        danger={mode !== "normal"}
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={mode !== "normal" && why.trim().length < 5}
        onSubmit={async () => {
          await act.run(
            P.setDegradation,
            "POST",
            { level: mode, reason: why.trim() },
            "Mode changed.",
          );
        }}
      >
        {mode !== "normal" && why.trim().length < 5 && (
          <p className="text-xs text-ink/60">
            Apply is off until you write a reason of at least 5 letters.
          </p>
        )}
        <Options
          labelText="Mode"
          value={mode}
          onChange={setMode}
          options={MODES.map((m) => ({ id: m.id, label: m.label, note: m.text }))}
        />
        <Field label="Reason" value={why} onChange={setWhy} max={200} area rows={2} />
      </FormCard>
    </div>
  );
}

function BreakerBlock() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(P.circuits, [n]);
  const [pick, setPick] = useState("");
  const hist = useGet<unknown>(
    pick ? `${P.circuitHistory}?name=${encodeURIComponent(pick)}` : null,
    [pick, n],
  );
  const act = useAction(() => setN((x) => x + 1));
  const [name, setName] = useState("");
  const [threshold, setThreshold] = useState("5");
  const [cool, setCool] = useState("30");
  const rows = asArr<Rec>(rec(q.data).circuits ?? q.data);
  const t = whole(threshold);
  const c = whole(cool);
  const problem =
    name.trim().length < 2
      ? "Name the breaker (at least 2 letters)."
      : t === null || t < 1
        ? "Enter how many failures trip it."
        : c === null || c < 1
          ? "Enter how long it rests."
          : "";
  return (
    <div className="space-y-3">
      <Section
        title="Protective breakers"
        note="When a helper service keeps failing (email, SMS, payments, AI), its breaker trips so the rest of the system is not dragged down. It tries again after a rest."
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No breakers have been used since the server started."
              title={(r) => words(str(r.name))}
              status={(r) => str(r.state ?? r.status)}
              tone={(r) => (/open/i.test(str(r.state ?? r.status)) ? "danger" : undefined)}
              meta={(r) => [
                {
                  k: "Recent failures",
                  v: r.failures !== undefined ? String(num(r.failures)) : "",
                },
                { k: "Trips after", v: r.threshold ? `${num(r.threshold)} failures` : "" },
                { k: "Rests for", v: r.cooldownSeconds ? `${num(r.cooldownSeconds)} s` : "" },
                {
                  k: "Last change",
                  v: str(r.changedAt ?? r.openedAt) ? when(str(r.changedAt ?? r.openedAt)) : "",
                },
              ]}
              actions={(r) => (
                <>
                  <Go quiet onClick={() => setPick(pick === str(r.name) ? "" : str(r.name))}>
                    {pick === str(r.name) ? "Hide history" : "History"}
                  </Go>
                  <TwoStep
                    label="Close it now"
                    sure="Yes, reset it"
                    onYes={() =>
                      void act.run(P.resetCircuit, "POST", { name: str(r.name) }, "Breaker reset.")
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
        {pick && (
          <Loaded q={hist}>
            {(d) => {
              const h = asArr<Rec>(rec(d).history ?? rec(d).events ?? d);
              return h.length ? (
                <AutoTable rows={h} caption={`History of ${pick}`} max={15} />
              ) : (
                <p className="text-sm text-ink/60">No history for this breaker.</p>
              );
            }}
          </Loaded>
        )}
      </Section>
      <FormCard
        title="Change when a breaker trips"
        submit="Save"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          await act.run(
            P.configureCircuit,
            "POST",
            { name: name.trim(), threshold: t, cooldownSeconds: c },
            "Breaker settings saved.",
          );
        }}
      >
        {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
        <Select
          label="Breaker"
          value={name}
          onChange={setName}
          none="Choose or type below"
          options={rows.map((r) => ({ id: str(r.name), label: words(str(r.name)) }))}
        />
        <Field label="Or a new breaker name" value={name} onChange={setName} max={60} />
        <div className="flex flex-wrap gap-3">
          <NumBox
            label="Trips after"
            value={threshold}
            onChange={setThreshold}
            min={1}
            suffix="failures in a row"
          />
          <NumBox label="Rests for" value={cool} onChange={setCool} min={1} suffix="seconds" />
        </div>
      </FormCard>
    </div>
  );
}

export function ResiliencePanel() {
  return (
    <div className="space-y-6">
      <DegradeBlock />
      <BreakerBlock />
    </div>
  );
}

/* ---------- promises (SLOs) ---------- */

const KINDS = [
  { id: "availability", label: "Uptime: the share of time the system answers" },
  { id: "latency", label: "Speed: the share of requests that are fast enough" },
  { id: "errors", label: "Reliability: the share of requests that succeed" },
];

export function SloPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(P.slo, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [name, setName] = useState("");
  const [kind, setKind] = useState("availability");
  const [route, setRoute] = useState("");
  const [target, setTarget] = useState("99.5");
  const [days, setDays] = useState("30");
  const rows = asArr<Rec>(rec(q.data).targets ?? rec(q.data).slos ?? q.data);
  const t = real(target);
  const problem = !name.trim()
    ? "Name the promise."
    : t === null || t <= 0 || t > 100
      ? "The target must be above 0 and at most 100."
      : "";
  return (
    <div className="space-y-4">
      <Banner>
        A promise is a measurable goal, for example “99.5% of requests succeed over 30 days”. The
        budget is how much failure you may still afford before the promise is broken.
      </Banner>
      <Section title="Our promises">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No promises set yet."
              title={(r) => str(r.name)}
              status={(r) => (r.met === true ? "met" : r.met === false ? "missed" : "no data")}
              tone={(r) => (r.met === false ? "danger" : undefined)}
              meta={(r) => [
                { k: "Kind", v: words(str(r.kind)) },
                { k: "Target", v: `${num(r.target)}%` },
                {
                  k: "Now",
                  v:
                    r.current !== undefined && r.current !== null
                      ? `${Math.round(num(r.current) * 100) / 100}%`
                      : "",
                },
                { k: "Over", v: r.windowDays ? `${num(r.windowDays)} days` : "" },
                { k: "Address", v: str(r.route) },
                {
                  k: "Budget left",
                  v:
                    r.budgetRemainingPct !== undefined && r.budgetRemainingPct !== null
                      ? `${Math.round(num(r.budgetRemainingPct))}%`
                      : "",
                },
              ]}
              body={(r) =>
                r.budgetRemainingPct !== undefined && r.budgetRemainingPct !== null ? (
                  <Meter
                    value={Math.max(0, num(r.budgetRemainingPct))}
                    label={`${str(r.name)} budget left`}
                    tone={
                      num(r.budgetRemainingPct) < 20
                        ? "danger"
                        : num(r.budgetRemainingPct) < 50
                          ? "warn"
                          : "ok"
                    }
                  />
                ) : null
              }
              actions={(r) => (
                <TwoStep
                  danger
                  label="Remove"
                  sure="Yes, remove this promise"
                  onYes={() =>
                    void act.run(P.removeSlo(str(r.id)), "POST", undefined, "Promise removed.")
                  }
                />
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
      <FormCard
        title="Make a promise"
        submit="Save the promise"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const body: Rec = { name: name.trim(), kind, target: t };
          if (route.trim()) body.route = route.trim();
          const d = whole(days);
          if (d) body.windowDays = d;
          if (await act.run(P.saveSlo, "POST", body, "Promise saved.")) setName("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
        <Field
          label="Name"
          value={name}
          onChange={setName}
          max={80}
          required
          placeholder="Exam sittings stay up"
        />
        <Select label="What is promised" value={kind} onChange={setKind} options={KINDS} />
        {kind !== "availability" && (
          <Field
            label="Only this address (optional)"
            value={route}
            onChange={setRoute}
            max={200}
            hint="For example /api/exams. Leave empty for the whole system."
          />
        )}
        <div className="flex flex-wrap gap-3">
          <NumBox
            label="Target"
            value={target}
            onChange={setTarget}
            min={1}
            max={100}
            step={0.1}
            suffix="%"
          />
          <NumBox
            label="Measured over"
            value={days}
            onChange={setDays}
            min={1}
            max={365}
            suffix="days"
          />
        </div>
      </FormCard>
    </div>
  );
}
