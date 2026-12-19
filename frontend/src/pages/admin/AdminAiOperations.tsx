// A57 — AI operations for administrators: health and alerts, response times, spend and per-course budgets, provider fail-over, priority and caching, who is blocked for misuse, privacy mode,
// the emergency kill switch, what tools AI may use (and who approves), and the evaluation cases and benchmarks that stop a worse model going live.
// Real routes (all under /registry-ai45): GET /ai-health|/ai-health/history|/ai-alerts|/ai-latency|/ai-latency/breaches|/ai-usage|/ai-budgets|/ai-failover|/ai-priority|/ai-priority/stats|/ai-cache|/ai-abuse/blocked|/ai-privacy|
// /ai-kill-switch|/ai-tools/grants|/ai-tools/pending|/ai-resources|/ai-models|/ai-eval/cases|/ai-eval/runs|/ai-benchmarks|/ai-benchmarks/gate, POST /ai-health/snapshot|/ai-alerts/run|/ai-alerts/:id/acknowledge|/ai-latency/detect|
// /ai-cache/purge|/ai-abuse/:id/lift|/ai-kill-switch/engage|release|/ai-tools/calls/:id/decision|/ai-eval/cases|run|/ai-benchmarks, PUT /courses/:id/ai-budget|/ai-failover|/ai-priority|/ai-cache|/ai-latency/limits|/ai-privacy/mode|/ai-tools/grants|/ai-resources.
// Who may act is decided by the server; a refusal shows as its own message. Replaces generated forms for AI051–AI100 on the admin side.
import { useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import RelatedTools from "../../components/portal/RelatedTools";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  BarList,
  Card,
  Check,
  Field,
  Figure,
  FigureRow,
  Meter,
  StatusPill,
  SubHead,
  TwoStep,
  plural,
  stamp,
  useCall,
} from "../../components/portal/ui56";
import { Pick } from "../../components/portal/ui52";
import {
  Banner,
  Cols,
  DataTable,
  Hint,
  KeyValue,
  NumberField,
  PageHeader,
  Segmented,
  Sparkline,
  Toggle,
  ToneBadge,
  asArr,
  bool,
  clip,
  compact,
  first,
  label,
  money2,
  num,
  rec,
  str,
  usePersisted,
  type Rec,
} from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

const A = "/registry-ai45";
const TABS = [
  { id: "health", label: "Health and alerts" },
  { id: "spend", label: "Spend and budgets" },
  { id: "routing", label: "Routing and cache" },
  { id: "safety", label: "Safety" },
  { id: "tools", label: "Tools and data" },
  { id: "eval", label: "Evaluation" },
];

/* ---------- health ---------- */
function HealthTab() {
  const health = useGet<Rec>(`${A}/ai-health`);
  const hist = useGet<Rec>(`${A}/ai-health/history`);
  const alerts = useGet<Rec>(`${A}/ai-alerts`);
  const lat = useGet<Rec>(`${A}/ai-latency`);
  const breaches = useGet<Rec>(`${A}/ai-latency/breaches`);
  const snap = useAction(() => {
    health.reload();
    hist.reload();
  });
  const run = useAction(() => alerts.reload());
  const ack = useAction(() => alerts.reload());
  const detect = useAction(() => breaches.reload());
  const lim = useAction(() => lat.reload());
  const [warn, setWarn] = useState("");
  const [breach, setBreach] = useState("");
  const h = rec(health.data);
  const points = asArr<Rec>(hist.data, "items", "rows", "history").map((p) =>
    num(p.successRate, num(p.score, num(p.okPct))),
  );
  const al = asArr<Rec>(alerts.data, "items", "rows", "alerts");
  const l = rec(lat.data);
  const br = asArr<Rec>(breaches.data, "items", "rows", "breaches");
  const status = first(h.status, h.level, "unknown");
  return (
    <div className="space-y-4">
      <Loaded q={health}>
        {() => (
          <>
            <Banner
              tone={
                /ok|healthy|good/i.test(status)
                  ? "ok"
                  : /warn|degrad/i.test(status)
                    ? "warn"
                    : "danger"
              }
              title={`AI service: ${label(status)}`}
              action={
                <button
                  type="button"
                  className="btn-secondary disabled:opacity-50"
                  disabled={snap.busy}
                  onClick={() => snap.run(`${A}/ai-health/snapshot`, "POST", {}, "Snapshot saved.")}
                >
                  Take a snapshot
                </button>
              }
            >
              {first(h.message, h.summary)}
            </Banner>
            <FigureRow>
              <Figure
                label="Success rate"
                value={`${Math.round(num(h.successRate, num(h.okPct)))}%`}
                tone={num(h.successRate, num(h.okPct)) >= 95 ? "ok" : "warn"}
              />
              <Figure
                label="Median response"
                value={`${(num(h.p50Ms, num(h.medianMs)) / 1000).toFixed(1)} s`}
              />
              <Figure
                label="Slowest 5%"
                value={`${(num(h.p95Ms) / 1000).toFixed(1)} s`}
                tone={num(h.p95Ms) > num(l.warnMs, 8000) ? "warn" : "ok"}
              />
              <Figure label="Calls today" value={compact(num(h.calls, num(h.callsToday)))} />
            </FigureRow>
          </>
        )}
      </Loaded>
      <Notice msg={snap.msg} err={snap.err} />
      <Cols>
        <Card title="Success rate over time">
          <Loaded q={hist}>
            {() => <Sparkline values={points} label="Success rate" tone="forest" />}
          </Loaded>
        </Card>
        <Card title="Response-time limits">
          <Loaded q={lat}>
            {() => (
              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void lim.run(
                    `${A}/ai-latency/limits`,
                    "PUT",
                    {
                      warnMs: Number(warn || num(l.warnMs, 8000)),
                      breachMs: Number(breach || num(l.breachMs, 20000)),
                    },
                    "Limits saved.",
                  );
                }}
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <NumberField
                    label="Slow after"
                    value={warn || String(num(l.warnMs, 8000))}
                    onChange={setWarn}
                    min={500}
                    suffix="ms"
                  />
                  <NumberField
                    label="Too slow after"
                    value={breach || String(num(l.breachMs, 20000))}
                    onChange={setBreach}
                    min={1000}
                    suffix="ms"
                  />
                </div>
                <button className="btn-secondary disabled:opacity-50" disabled={lim.busy}>
                  Save limits
                </button>
                <Notice msg={lim.msg} err={lim.err} />
              </form>
            )}
          </Loaded>
        </Card>
      </Cols>
      <Cols>
        <Card
          title="Alerts"
          action={
            <button
              type="button"
              className="btn-secondary disabled:opacity-50"
              disabled={run.busy}
              onClick={() => run.run(`${A}/ai-alerts/run`, "POST", {}, "Checks finished.")}
            >
              Check now
            </button>
          }
        >
          <Notice msg={run.msg} err={run.err || ack.err} />
          <Loaded q={alerts}>
            {() =>
              al.length === 0 ? (
                <Hint>No alerts.</Hint>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {al.map((a, i) => (
                    <li
                      key={str(a.id, String(i))}
                      className="flex flex-wrap items-center justify-between gap-2 py-2"
                    >
                      <span>
                        <ToneBadge text={first(a.severity, a.level, "info")} />{" "}
                        {clip(first(a.message, a.title, a.kind), 90)}
                        <span className="block text-xs text-ink/60">
                          {stamp(first(a.createdAt))}
                        </span>
                      </span>
                      {!first(a.acknowledgedAt) && (
                        <button
                          type="button"
                          className="text-navy underline"
                          disabled={ack.busy}
                          onClick={() =>
                            ack.run(
                              `${A}/ai-alerts/${str(a.id)}/acknowledge`,
                              "POST",
                              {},
                              "Acknowledged.",
                            )
                          }
                        >
                          Acknowledge
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </Card>
        <Card
          title="Slow responses"
          action={
            <button
              type="button"
              className="btn-secondary disabled:opacity-50"
              disabled={detect.busy}
              onClick={() =>
                detect.run(`${A}/ai-latency/detect`, "POST", {}, "Detection finished.")
              }
            >
              Look for slow spells
            </button>
          }
        >
          <Notice msg={detect.msg} err={detect.err} />
          <Loaded q={breaches}>
            {() =>
              br.length === 0 ? (
                <Hint>No slow spells found.</Hint>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {br.slice(0, 12).map((b, i) => (
                    <li key={i} className="py-1.5">
                      {label(first(b.feature, b.provider, "AI"))} ·{" "}
                      {(num(b.ms, num(b.p95Ms)) / 1000).toFixed(1)} s{" "}
                      <span className="text-xs text-ink/60">{stamp(first(b.createdAt, b.at))}</span>
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </Card>
      </Cols>
    </div>
  );
}

/* ---------- spend ---------- */
function BudgetRow({ row, onSaved }: { row: Rec; onSaved: () => void }) {
  const courseId = str(row.courseId);
  const b = rec(row.budget ?? row);
  const [tokens, setTokens] = useState(String(num(b.monthlyTokens)));
  const [cost, setCost] = useState(String(num(b.monthlyCost)));
  const [alertPct, setAlertPct] = useState(String(num(b.alertPct, 80)));
  const [enabled, setEnabled] = useState(b.enabled === undefined ? true : bool(b.enabled));
  const act = useAction(onSaved);
  return (
    <form
      className="grid items-end gap-2 border-t border-line p-3 sm:grid-cols-5"
      onSubmit={(e) => {
        e.preventDefault();
        void act.run(
          `${A}/courses/${courseId}/ai-budget`,
          "PUT",
          {
            monthlyTokens: Number(tokens),
            monthlyCost: Number(cost),
            alertPct: Number(alertPct),
            enabled,
          },
          "Budget saved.",
        );
      }}
    >
      <NumberField label="Tokens / month" value={tokens} onChange={setTokens} min={0} />
      <NumberField
        label="Cost / month"
        value={cost}
        onChange={setCost}
        min={0}
        step={0.5}
        suffix="USD"
      />
      <NumberField
        label="Warn at"
        value={alertPct}
        onChange={setAlertPct}
        min={1}
        max={100}
        suffix="%"
      />
      <Toggle label="Enforce" on={enabled} onChange={setEnabled} />
      <div className="flex items-center gap-3">
        <button className="btn-secondary disabled:opacity-50" disabled={act.busy}>
          Save
        </button>
        <TwoStep
          label="Remove"
          sure="Yes"
          danger
          onYes={() =>
            act.run(`${A}/courses/${courseId}/ai-budget`, "DELETE", undefined, "Budget removed.")
          }
        />
      </div>
      <div className="sm:col-span-5">
        <Notice msg={act.msg} err={act.err} />
      </div>
    </form>
  );
}

function SpendTab() {
  const usage = useGet<Rec>(`${A}/ai-usage`);
  const budgets = useGet<Rec>(`${A}/ai-budgets`);
  const exps = useGet<Rec>(`${A}/ai-usage/exports`);
  const price = useCall<Rec>();
  const [pc, setPc] = useState("2000");
  const [rc, setRc] = useState("1500");
  const [open, setOpen] = useState("");
  const u = rec(usage.data);
  const feats = asArr<Rec>(u, "byFeature", "features");
  const rows = asArr<Rec>(budgets.data, "items", "rows", "budgets");
  const ex = asArr<Rec>(exps.data, "items", "rows", "exports");
  const p = price.data;
  return (
    <div className="space-y-4">
      <Loaded q={usage}>
        {() => (
          <FigureRow>
            <Figure label="Requests this month" value={compact(num(u.calls, num(u.requests)))} />
            <Figure label="Tokens" value={compact(num(u.tokens, num(u.totalTokens)))} />
            <Figure label="Cost" value={money2(num(u.cost, num(u.totalCost)))} />
            <Figure label="Courses with a budget" value={rows.length} />
          </FigureRow>
        )}
      </Loaded>
      <Cols>
        <Card title="Use by feature">
          {feats.length === 0 ? (
            <Hint>No breakdown yet.</Hint>
          ) : (
            <BarList
              items={feats.map((f) => ({
                label: label(first(f.feature, f.name)),
                value: num(f.calls, num(f.count)),
              }))}
            />
          )}
        </Card>
        <Card title="What would a request cost?">
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              void price.call(`${A}/ai-usage/price-check`, "POST", {
                promptChars: Number(pc),
                responseChars: Number(rc),
              });
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <NumberField
                label="Question length"
                value={pc}
                onChange={setPc}
                min={0}
                suffix="chars"
              />
              <NumberField
                label="Answer length"
                value={rc}
                onChange={setRc}
                min={0}
                suffix="chars"
              />
            </div>
            <button className="btn-secondary disabled:opacity-50" disabled={price.busy}>
              Estimate
            </button>
          </form>
          {p && (
            <p className="mt-2 text-sm">
              About <strong>{money2(num(p.cost, num(p.estimatedCost)))}</strong> ·{" "}
              {compact(num(p.tokens, num(p.estimatedTokens)))} tokens
            </p>
          )}
          {price.err && (
            <p role="alert" className="text-sm text-red-700">
              {price.err}
            </p>
          )}
        </Card>
      </Cols>
      <Card title="Course budgets">
        <Loaded q={budgets}>
          {() =>
            rows.length === 0 ? (
              <Hint>
                No course has a budget. Set one from a course below, or on the Courses page.
              </Hint>
            ) : (
              <ul className="space-y-2">
                {rows.map((r, i) => {
                  const id = str(r.courseId, String(i));
                  const pctUsed = num(r.pct, 0);
                  return (
                    <li key={id} className="border border-line bg-white">
                      <div className="flex flex-wrap items-center justify-between gap-3 p-3">
                        <div className="min-w-0">
                          <p className="font-medium">
                            {first(r.courseTitle, r.title, r.courseCode, "Course")}
                          </p>
                          <p className="text-xs text-ink/60">{pctUsed}% used this month</p>
                        </div>
                        <div className="flex w-48 items-center gap-2">
                          <Meter
                            value={pctUsed}
                            label={`${first(r.title)} ${pctUsed}%`}
                            tone={pctUsed >= 90 ? "danger" : pctUsed >= 70 ? "warn" : "ok"}
                          />
                          <button
                            type="button"
                            className="text-sm text-navy underline"
                            aria-expanded={open === id}
                            onClick={() => setOpen(open === id ? "" : id)}
                          >
                            Edit
                          </button>
                        </div>
                      </div>
                      {open === id && <BudgetRow row={r} onSaved={budgets.reload} />}
                    </li>
                  );
                })}
              </ul>
            )
          }
        </Loaded>
      </Card>
      <Card title="Usage exports">
        <Loaded q={exps}>
          {() =>
            ex.length === 0 ? (
              <Hint>No export has been made.</Hint>
            ) : (
              <DataTable
                caption="Usage exports"
                rows={ex}
                rowKey={(r, i) => str(r.id, String(i))}
                columns={[
                  {
                    key: "w",
                    head: "When",
                    cell: (r) => stamp(first(r.createdAt)),
                    sort: (r) => first(r.createdAt),
                  },
                  { key: "u", head: "By", cell: (r) => first(r.userName, r.by, "—") },
                  {
                    key: "n",
                    head: "Rows",
                    cell: (r) => num(r.rows, num(r.count)),
                    align: "right",
                  },
                ]}
              />
            )
          }
        </Loaded>
        <p className="mt-2 text-xs text-ink/60">
          Making a new export is logged here so it can be audited.
        </p>
      </Card>
    </div>
  );
}

/* ---------- routing ---------- */
function RoutingTab() {
  const fo = useGet<Rec>(`${A}/ai-failover`);
  const pr = useGet<Rec>(`${A}/ai-priority`);
  const st = useGet<Rec>(`${A}/ai-priority/stats`);
  const cache = useGet<Rec>(`${A}/ai-cache`);
  const models = useGet<Rec>(`${A}/ai-models`);
  const cur = useGet<Rec>(`${A}/ai-models/current`);
  const act = useAction(() => {
    fo.reload();
    pr.reload();
    cache.reload();
  });
  const [order, setOrder] = useState<string[] | null>(null);
  const [kind, setKind] = useState("feature");
  const [key, setKey] = useState("");
  const [prio, setPrio] = useState("high");
  const [ttl, setTtl] = useState("");
  const [feature, setFeature] = useState("");
  const providers = asArr<string | Rec>(fo.data, "order", "providers", "chain").map((x) =>
    typeof x === "string" ? x : first(rec(x).name, rec(x).provider),
  );
  const chain = order ?? providers;
  const move = (i: number, d: number) => {
    const n = [...chain];
    const j = i + d;
    if (j < 0 || j >= n.length) return;
    [n[i], n[j]] = [n[j], n[i]];
    setOrder(n);
  };
  const over = asArr<Rec>(pr.data, "items", "overrides", "rows");
  const stats = asArr<Rec>(st.data, "items", "rows", "byPriority");
  const c = rec(cache.data);
  const mrows = asArr<Rec>(models.data, "items", "rows", "models");
  const now = rec(cur.data);
  return (
    <div className="space-y-4">
      <Notice msg={act.msg} err={act.err} />
      <Cols>
        <Card title="If the main AI provider fails, try these in order">
          <Loaded q={fo}>
            {() =>
              chain.length === 0 ? (
                <Hint>No providers configured.</Hint>
              ) : (
                <div className="space-y-2">
                  <ol className="space-y-1">
                    {chain.map((p, i) => (
                      <li
                        key={p}
                        className="flex items-center justify-between gap-2 border border-line px-2 py-1.5 text-sm"
                      >
                        <span>
                          {i + 1}. {label(p)}
                        </span>
                        <span className="flex gap-2">
                          <button
                            type="button"
                            aria-label={`Move ${p} up`}
                            className="px-2"
                            disabled={i === 0}
                            onClick={() => move(i, -1)}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            aria-label={`Move ${p} down`}
                            className="px-2"
                            disabled={i === chain.length - 1}
                            onClick={() => move(i, 1)}
                          >
                            ↓
                          </button>
                        </span>
                      </li>
                    ))}
                  </ol>
                  <button
                    type="button"
                    className="btn-secondary disabled:opacity-50"
                    disabled={act.busy || !order}
                    onClick={() =>
                      act
                        .run(`${A}/ai-failover`, "PUT", { order: chain }, "Order saved.")
                        .then(() => setOrder(null))
                    }
                  >
                    Save order
                  </button>
                </div>
              )
            }
          </Loaded>
        </Card>
        <Card title="Which AI model is in use">
          <Loaded q={cur}>
            {() => (
              <KeyValue
                items={[
                  { k: "Provider", v: label(first(now.provider, "—")) },
                  { k: "Model", v: first(now.modelId, now.model, "—") },
                  {
                    k: "Since",
                    v: first(now.since, now.updatedAt)
                      ? stamp(first(now.since, now.updatedAt))
                      : "—",
                  },
                ]}
              />
            )}
          </Loaded>
          <Loaded q={models}>
            {() =>
              mrows.length > 0 && (
                <ul className="mt-2 divide-y divide-line text-sm">
                  {mrows.slice(0, 8).map((m, i) => (
                    <li key={i} className="py-1">
                      {first(m.modelId, m.model)}{" "}
                      <span className="text-xs text-ink/60">
                        {label(first(m.provider))} · {compact(num(m.calls))} calls
                      </span>
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </Card>
      </Cols>
      <Cols>
        <Card title="Who gets served first when it is busy">
          <form
            className="grid items-end gap-2 sm:grid-cols-4"
            onSubmit={(e) => {
              e.preventDefault();
              void act.run(
                `${A}/ai-priority`,
                "PUT",
                { kind, key: key.trim(), priority: prio === "default" ? null : prio },
                "Priority saved.",
              );
            }}
          >
            <Pick
              label="Applies to"
              value={kind}
              onChange={setKind}
              options={[
                { id: "feature", label: "A feature" },
                { id: "role", label: "A role" },
              ]}
            />
            <Field
              label={kind === "role" ? "Role" : "Feature"}
              value={key}
              onChange={setKey}
              max={60}
              required
            />
            <Pick
              label="Priority"
              value={prio}
              onChange={setPrio}
              options={["critical", "high", "normal", "low", "default"].map((p) => ({
                id: p,
                label: p === "default" ? "Back to default" : label(p),
              }))}
            />
            <button
              className="btn-secondary disabled:opacity-50"
              disabled={act.busy || !key.trim()}
            >
              Save
            </button>
          </form>
          <Loaded q={pr}>
            {() =>
              over.length === 0 ? (
                <Hint>No overrides. Defaults apply.</Hint>
              ) : (
                <ul className="mt-2 divide-y divide-line text-sm">
                  {over.map((o, i) => (
                    <li key={i} className="flex justify-between py-1">
                      <span>
                        {label(first(o.kind))}: {label(first(o.key))}
                      </span>
                      <ToneBadge text={first(o.priority)} />
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
          <Loaded q={st}>
            {() =>
              stats.length > 0 && (
                <div className="mt-3">
                  <SubHead title="Requests by priority" />
                  <BarList
                    items={stats.map((s) => ({
                      label: label(first(s.priority)),
                      value: num(s.count, num(s.calls)),
                    }))}
                  />
                </div>
              )
            }
          </Loaded>
        </Card>
        <Card title="Answer cache">
          <Loaded q={cache}>
            {() => (
              <div className="space-y-2 text-sm">
                <KeyValue
                  items={[
                    {
                      k: "Keeps answers for",
                      v: `${Math.round(num(c.ttlSeconds, 3600) / 60)} min`,
                    },
                    { k: "Stored answers", v: String(num(c.entries, num(c.size))) },
                    {
                      k: "Hit rate",
                      v: `${Math.round(num(c.hitRate) <= 1 ? num(c.hitRate) * 100 : num(c.hitRate))}%`,
                    },
                  ]}
                />
                <form
                  className="flex flex-wrap items-end gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void act.run(
                      `${A}/ai-cache`,
                      "PUT",
                      { ttlSeconds: Number(ttl) * 60 },
                      "Cache time saved.",
                    );
                  }}
                >
                  <NumberField
                    label="Keep for"
                    value={ttl}
                    onChange={setTtl}
                    min={1}
                    max={10080}
                    suffix="min"
                  />
                  <button className="btn-secondary disabled:opacity-50" disabled={act.busy || !ttl}>
                    Save
                  </button>
                </form>
                <div className="flex flex-wrap items-end gap-2 border-t border-line pt-2">
                  <Field
                    label="Clear one feature (empty = all)"
                    value={feature}
                    onChange={setFeature}
                    max={60}
                  />
                  <TwoStep
                    label="Clear cache"
                    sure="Yes, clear"
                    danger
                    onYes={() =>
                      act.run(
                        `${A}/ai-cache/purge`,
                        "POST",
                        feature.trim() ? { feature: feature.trim() } : {},
                        "Cache cleared.",
                      )
                    }
                  />
                </div>
              </div>
            )}
          </Loaded>
        </Card>
      </Cols>
    </div>
  );
}

/* ---------- safety ---------- */
function SafetyTab() {
  const blocked = useGet<Rec>(`${A}/ai-abuse/blocked`);
  const priv = useGet<Rec>(`${A}/ai-privacy`);
  const kill = useGet<Rec>(`${A}/ai-kill-switch`);
  const lift = useAction(() => blocked.reload());
  const mode = useAction(() => priv.reload());
  const ks = useAction(() => kill.reload());
  const [scope, setScope] = useState("all");
  const [target, setTarget] = useState("");
  const [reason, setReason] = useState("");
  const [reset, setReset] = useState(true);
  const rows = asArr<Rec>(blocked.data, "items", "rows", "blocked");
  const active = asArr<Rec>(kill.data, "items", "active", "rows", "switches");
  const curMode = first(rec(priv.data).mode, "redact");
  return (
    <div className="space-y-4">
      <Card title="Emergency kill switch" tone={active.length ? "danger" : undefined}>
        <Loaded q={kill}>
          {() =>
            active.length === 0 ? (
              <p className="text-sm text-ink/70">AI is running normally everywhere.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {active.map((s, i) => (
                  <li
                    key={i}
                    className="flex flex-wrap items-center justify-between gap-2 border border-red-300 bg-red-50/40 p-2"
                  >
                    <span>
                      <strong>
                        {label(first(s.scope))}
                        {first(s.target) ? `: ${first(s.target)}` : ""}
                      </strong>{" "}
                      is switched off. <span className="text-ink/70">{first(s.reason)}</span>
                    </span>
                    <TwoStep
                      label="Switch back on"
                      sure="Yes, release"
                      onYes={() =>
                        ks.run(
                          `${A}/ai-kill-switch/release`,
                          "POST",
                          {
                            scope: first(s.scope),
                            target: first(s.target) || undefined,
                            note: "Released from the AI operations screen.",
                          },
                          "Released.",
                        )
                      }
                    />
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
        <form
          className="mt-3 grid items-end gap-2 border-t border-line pt-3 sm:grid-cols-4"
          onSubmit={(e) => e.preventDefault()}
        >
          <Pick
            label="Switch off"
            value={scope}
            onChange={setScope}
            options={[
              { id: "all", label: "All AI" },
              { id: "feature", label: "One feature" },
              { id: "provider", label: "One provider" },
              { id: "course", label: "One course" },
            ]}
          />
          <Field
            label={scope === "all" ? "Target" : label(scope)}
            value={target}
            onChange={setTarget}
            disabled={scope === "all"}
            max={60}
          />
          <Field label="Reason" value={reason} onChange={setReason} max={200} required />
          <TwoStep
            danger
            label="Switch off now"
            sure="Yes, switch off"
            disabled={reason.trim().length < 5 || (scope !== "all" && !target.trim())}
            onYes={() =>
              ks.run(
                `${A}/ai-kill-switch/engage`,
                "POST",
                {
                  scope,
                  target: scope === "all" ? undefined : target.trim(),
                  reason: reason.trim(),
                },
                "AI switched off.",
              )
            }
          />
        </form>
        <Notice msg={ks.msg} err={ks.err} />
      </Card>
      <Cols>
        <Card title="Privacy before text reaches an AI">
          <Loaded q={priv}>
            {() => (
              <div className="space-y-2">
                <Segmented
                  name="Privacy mode"
                  value={curMode as "off" | "redact" | "block"}
                  onChange={(m) =>
                    mode.run(`${A}/ai-privacy/mode`, "PUT", { mode: m }, "Mode saved.")
                  }
                  options={[
                    { id: "off", label: "Off" },
                    { id: "redact", label: "Remove personal details" },
                    { id: "block", label: "Block the request" },
                  ]}
                />
                <p className="text-sm text-ink/70">
                  {curMode === "off"
                    ? "Text goes to the AI as written. Not recommended."
                    : curMode === "redact"
                      ? "Phone numbers, e-mail addresses and ID numbers are removed first."
                      : "A request that contains personal details is refused."}
                </p>
                <Notice msg={mode.msg} err={mode.err} />
              </div>
            )}
          </Loaded>
        </Card>
        <Card title="People blocked for misuse">
          <Check
            label="Also clear their warnings when lifting a block"
            checked={reset}
            onChange={setReset}
          />
          <Notice msg={lift.msg} err={lift.err} />
          <Loaded q={blocked}>
            {() =>
              rows.length === 0 ? (
                <Hint>Nobody is blocked.</Hint>
              ) : (
                <ul className="mt-2 divide-y divide-line text-sm">
                  {rows.map((r, i) => (
                    <li
                      key={str(r.id, String(i))}
                      className="flex flex-wrap items-center justify-between gap-2 py-2"
                    >
                      <span>
                        {first(r.userName, r.name, r.userRef, "A user")}
                        <span className="block text-xs text-ink/60">
                          {num(r.strikes)} warnings
                          {first(r.until) ? ` · until ${stamp(first(r.until))}` : ""}
                        </span>
                      </span>
                      <TwoStep
                        label="Lift block"
                        sure="Yes, lift"
                        onYes={() =>
                          lift.run(
                            `${A}/ai-abuse/${str(r.id)}/lift`,
                            "POST",
                            { resetStrikes: reset },
                            "Block lifted.",
                          )
                        }
                      />
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </Card>
      </Cols>
    </div>
  );
}

/* ---------- tools and data ---------- */
function ToolsTab() {
  const grants = useGet<Rec>(`${A}/ai-tools/grants`);
  const pending = useGet<Rec>(`${A}/ai-tools/pending`);
  const res = useGet<Rec>(`${A}/ai-resources`);
  const act = useAction(() => {
    grants.reload();
    pending.reload();
    res.reload();
  });
  const [tool, setTool] = useState("");
  const [role, setRole] = useState("TRAINER");
  const [needsOk, setNeedsOk] = useState(true);
  const [rKind, setRKind] = useState("grades");
  const [rRole, setRRole] = useState("TRAINER");
  const g = asArr<Rec>(grants.data, "items", "rows", "grants");
  const pd = asArr<Rec>(pending.data, "items", "rows", "pending");
  const rs = asArr<Rec>(res.data, "items", "rows", "resources");
  const KINDS = [
    "course_content",
    "library",
    "policy",
    "student_record",
    "grades",
    "attendance",
    "finance",
    "timetable",
    "announcements",
  ];
  return (
    <div className="space-y-4">
      <Notice msg={act.msg} err={act.err} />
      <Card title={`Waiting for approval (${pd.length})`} tone={pd.length ? "warn" : undefined}>
        <Loaded q={pending}>
          {() =>
            pd.length === 0 ? (
              <Hint>AI is not waiting to use any tool.</Hint>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {pd.map((p, i) => (
                  <li key={str(p.id, String(i))} className="py-2">
                    <p>
                      <strong>{label(first(p.tool))}</strong> for{" "}
                      {first(p.userName, label(first(p.role)))}{" "}
                      <span className="text-xs text-ink/60">{stamp(first(p.createdAt))}</span>
                    </p>
                    <p className="text-ink/70">
                      {clip(first(p.summary, JSON.stringify(p.args ?? {})), 140)}
                    </p>
                    <p className="mt-1 flex gap-3">
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={act.busy}
                        onClick={() =>
                          act.run(
                            `${A}/ai-tools/calls/${str(p.id)}/decision`,
                            "POST",
                            { approve: true },
                            "Approved.",
                          )
                        }
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={act.busy}
                        onClick={() =>
                          act.run(
                            `${A}/ai-tools/calls/${str(p.id)}/decision`,
                            "POST",
                            { approve: false },
                            "Refused.",
                          )
                        }
                      >
                        Refuse
                      </button>
                    </p>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Card>
      <Cols>
        <Card title="Which roles may use which AI tools">
          <form
            className="grid items-end gap-2 sm:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault();
              void act.run(
                `${A}/ai-tools/grants`,
                "PUT",
                { tool: tool.trim(), role, enabled: true, requiresApproval: needsOk },
                "Access saved.",
              );
            }}
          >
            <Field
              label="Tool name"
              value={tool}
              onChange={setTool}
              max={60}
              required
              hint="Lower case, e.g. send_notice."
            />
            <Pick
              label="Role"
              value={role}
              onChange={setRole}
              options={["TRAINER", "STUDENT", "REGISTRAR", "PRINCIPAL", "ICT_ADMIN"].map((r) => ({
                id: r,
                label: label(r),
              }))}
            />
            <button
              className="btn-secondary disabled:opacity-50"
              disabled={act.busy || tool.trim().length < 3}
            >
              Allow
            </button>
            <div className="sm:col-span-3">
              <Check
                label="A person must approve each use"
                checked={needsOk}
                onChange={setNeedsOk}
              />
            </div>
          </form>
          <Loaded q={grants}>
            {() =>
              g.length === 0 ? (
                <Hint>No tool is open to any role.</Hint>
              ) : (
                <ul className="mt-2 divide-y divide-line text-sm">
                  {g.map((x, i) => (
                    <li
                      key={i}
                      className="flex flex-wrap items-center justify-between gap-2 py-1.5"
                    >
                      <span>
                        {label(first(x.tool))} → {label(first(x.role))}{" "}
                        {bool(x.requiresApproval) && (
                          <ToneBadge text="needs approval" tone="warn" />
                        )}
                      </span>
                      <TwoStep
                        label="Remove"
                        sure="Yes"
                        danger
                        onYes={() =>
                          act.run(
                            `${A}/ai-tools/grants?tool=${encodeURIComponent(first(x.tool))}&role=${encodeURIComponent(first(x.role))}`,
                            "DELETE",
                            undefined,
                            "Removed.",
                          )
                        }
                      />
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </Card>
        <Card title="Which college data AI may read">
          <form
            className="grid items-end gap-2 sm:grid-cols-3"
            onSubmit={(e) => e.preventDefault()}
          >
            <Pick
              label="Data"
              value={rKind}
              onChange={setRKind}
              options={KINDS.map((k) => ({ id: k, label: label(k) }))}
            />
            <Pick
              label="For"
              value={rRole}
              onChange={setRRole}
              options={["STUDENT", "TRAINER", "REGISTRAR", "PRINCIPAL"].map((r) => ({
                id: r,
                label: label(r),
              }))}
            />
            <div className="flex gap-2">
              <button
                type="button"
                className="btn-secondary"
                disabled={act.busy}
                onClick={() =>
                  act.run(
                    `${A}/ai-resources`,
                    "PUT",
                    { kind: rKind, role: rRole, allowed: true },
                    "Allowed.",
                  )
                }
              >
                Allow
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={act.busy}
                onClick={() =>
                  act.run(
                    `${A}/ai-resources`,
                    "PUT",
                    { kind: rKind, role: rRole, allowed: false },
                    "Blocked.",
                  )
                }
              >
                Block
              </button>
            </div>
          </form>
          {["student_record", "grades", "attendance", "finance"].includes(rKind) && (
            <Banner tone="warn" title="Sensitive data">
              Allow this only where a person is accountable for the answer.
            </Banner>
          )}
          <Loaded q={res}>
            {() =>
              rs.length === 0 ? (
                <Hint>Only the default data is open.</Hint>
              ) : (
                <ul className="mt-2 divide-y divide-line text-sm">
                  {rs.map((r, i) => (
                    <li key={i} className="flex justify-between py-1.5">
                      <span>
                        {label(first(r.kind))} · {label(first(r.role))}
                      </span>
                      <ToneBadge
                        text={bool(r.allowed) ? "allowed" : "blocked"}
                        tone={bool(r.allowed) ? "ok" : "danger"}
                      />
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </Card>
      </Cols>
    </div>
  );
}

/* ---------- evaluation ---------- */
function EvalTab() {
  const cases = useGet<Rec>(`${A}/ai-eval/cases`);
  const runs = useGet<Rec>(`${A}/ai-eval/runs`);
  const bench = useGet<Rec>(`${A}/ai-benchmarks`);
  const gate = useGet<Rec>(`${A}/ai-benchmarks/gate`);
  const act = useAction(() => {
    cases.reload();
    runs.reload();
    bench.reload();
    gate.reload();
  });
  const [name, setName] = useState("");
  const [baseline, setBaseline] = useState("");
  const cs = asArr<Rec>(cases.data, "items", "rows", "cases");
  const rn = asArr<Rec>(runs.data, "items", "rows", "runs");
  const bm = asArr<Rec>(bench.data, "items", "rows", "benchmarks");
  const gt = rec(gate.data);
  const passRates = rn
    .slice()
    .reverse()
    .map((r) => num(r.passRate, num(r.passPct)));
  return (
    <div className="space-y-4">
      <Loaded q={gate}>
        {() => (
          <Banner
            tone={
              bool(gt.pass) || bool(gt.ok)
                ? "ok"
                : /no|none|empty/i.test(str(gt.status))
                  ? "neutral"
                  : "danger"
            }
            title={
              bool(gt.pass) || bool(gt.ok)
                ? "The current model passes the release gate"
                : "Release gate"
            }
          >
            {first(gt.message, gt.reason, gt.summary)}
          </Banner>
        )}
      </Loaded>
      <Notice msg={act.msg} err={act.err} />
      <Cols>
        <Card
          title="Test questions"
          action={
            <button
              type="button"
              className="btn-secondary disabled:opacity-50"
              disabled={act.busy || cs.length === 0}
              onClick={() => act.run(`${A}/ai-eval/run`, "POST", {}, "Evaluation run started.")}
            >
              Run all
            </button>
          }
        >
          <Loaded q={cases}>
            {() =>
              cs.length === 0 ? (
                <Hint>No test cases yet. They are added from the evaluation pack.</Hint>
              ) : (
                <ul className="max-h-72 divide-y divide-line overflow-y-auto text-sm">
                  {cs.map((c, i) => (
                    <li
                      key={str(c.id, String(i))}
                      className="flex flex-wrap items-center justify-between gap-2 py-1.5"
                    >
                      <span>{clip(first(c.name, c.prompt, c.question), 70)}</span>
                      <span className="flex items-center gap-3">
                        <Toggle
                          label="On"
                          on={c.enabled !== false}
                          onChange={(v) =>
                            act.run(
                              `${A}/ai-eval/cases/${str(c.id)}`,
                              "PUT",
                              { enabled: v },
                              v ? "Case on." : "Case off.",
                            )
                          }
                        />
                        <TwoStep
                          label="Delete"
                          sure="Yes"
                          danger
                          onYes={() =>
                            act.run(
                              `${A}/ai-eval/cases/${str(c.id)}`,
                              "DELETE",
                              undefined,
                              "Deleted.",
                            )
                          }
                        />
                      </span>
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </Card>
        <Card title="Pass rate over runs">
          <Loaded q={runs}>
            {() => (
              <div className="space-y-2">
                <Sparkline values={passRates} label="Pass rate" tone="forest" />
                {rn.slice(0, 5).map((r, i) => (
                  <p key={i} className="text-sm">
                    {stamp(first(r.createdAt, r.startedAt))} ·{" "}
                    {Math.round(
                      num(r.passRate, num(r.passPct)) <= 1
                        ? num(r.passRate) * 100
                        : num(r.passRate, num(r.passPct)),
                    )}
                    % passed · {plural(num(r.cases, num(r.total)), "case")}
                  </p>
                ))}
              </div>
            )}
          </Loaded>
        </Card>
      </Cols>
      <Card title="Benchmarks">
        <form
          className="grid items-end gap-2 sm:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault();
            void act
              .run(
                `${A}/ai-benchmarks`,
                "POST",
                { name: name.trim(), baselineId: baseline || undefined },
                "Benchmark saved.",
              )
              .then(() => setName(""));
          }}
        >
          <Field
            label="Name"
            value={name}
            onChange={setName}
            max={60}
            required
            hint="For example: new model, March."
          />
          <Pick
            label="Compare with"
            value={baseline}
            onChange={setBaseline}
            options={bm.map((b) => ({ id: str(b.id), label: first(b.name, "Benchmark") }))}
            none="No baseline"
          />
          <button
            className="btn-secondary disabled:opacity-50"
            disabled={act.busy || name.trim().length < 3}
          >
            Record benchmark
          </button>
        </form>
        <Loaded q={bench}>
          {() =>
            bm.length === 0 ? (
              <Hint>No benchmark recorded.</Hint>
            ) : (
              <div className="mt-3">
                <DataTable
                  caption="Benchmarks"
                  rows={bm}
                  rowKey={(r, i) => str(r.id, String(i))}
                  columns={[
                    { key: "n", head: "Name", cell: (r) => first(r.name) },
                    {
                      key: "w",
                      head: "When",
                      cell: (r) => stamp(first(r.createdAt)),
                      sort: (r) => first(r.createdAt),
                    },
                    {
                      key: "s",
                      head: "Score",
                      cell: (r) =>
                        `${Math.round(num(r.score, num(r.passRate)) <= 1 ? num(r.score, num(r.passRate)) * 100 : num(r.score, num(r.passRate)))}%`,
                      sort: (r) => num(r.score, num(r.passRate)),
                      align: "right",
                    },
                    {
                      key: "t",
                      head: "",
                      cell: (r) => <StatusPill status={first(r.verdict, r.status)} />,
                    },
                  ]}
                />
              </div>
            )
          }
        </Loaded>
      </Card>
    </div>
  );
}

export default function AdminAiOperations() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a57.aiops.tab", "health");
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <PageHeader
        title="AI operations"
        intro="Keep AI healthy, affordable and safe: watch response times and cost, set budgets and fail-over, protect personal data, control what AI may do, and test models before they go live."
      />
      <div className="mt-4">
        <PortalSection title="AI service">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="AI operations sections" />
          <TabPanel id={tab}>
            {tab === "health" && <HealthTab />}
            {tab === "spend" && <SpendTab />}
            {tab === "routing" && <RoutingTab />}
            {tab === "safety" && <SafetyTab />}
            {tab === "tools" && <ToolsTab />}
            {tab === "eval" && <EvalTab />}
          </TabPanel>
        </PortalSection>
      </div>
      <RelatedTools area="qualityControl" />
    </PortalShell>
  );
}
