// A60 PERF006-PERF040 — room to grow and ways to stay up: database and storage capacity with snapshots and reports, slow queries and advice, running in reduced mode, circuit breakers,
// limits per role, cache lifetimes and invalidation, service targets (SLOs) and load-test results.
// Real routes (under /registry-perf39): GET /database-capacity, POST /database-capacity/snapshot, GET /storage-capacity, POST /storage-capacity/snapshot, GET|POST /capacity-reports, GET /slow-queries?days=,
// POST /slow-queries/threshold, GET /query-advice?days=, GET /connection-pool, GET|POST /degradation, GET /circuits, POST /circuits/configure|reset, GET|POST /role-limits, POST /role-limits/remove,
// GET|POST /cache-strategy, POST /cache-strategy/remove, GET|POST /cache-invalidation, GET /cache-invalidation/tag?tag=, GET /slo, POST /slo, POST /slo/:id/remove, GET|POST /test-runs.
import { useState } from "react";
import { Loaded, Notice, useAction, useGet } from "../ui51";
import { Chip, Figure, FigureRow, Meter, TwoStep, useCall } from "../ui56";
import { Field } from "../ui56";
import {
  Banner,
  DataTable,
  Hint,
  NumberField,
  asArr,
  bool,
  num,
  rec,
  str,
  type Rec,
} from "../ui57";
import { Go, ItemList, NoteBox, Tally, idOf, pick, stampOf } from "../ui59";
import { Aside, Block, FormCard, Select, State, listIn, plainFacts, sizeOf } from "../ui60";

const B = "/registry-perf39";

/* ---------- capacity ---------- */
function Capacity() {
  const db = useGet<Rec>(`${B}/database-capacity`);
  const st = useGet<Rec>(`${B}/storage-capacity`);
  const reps = useGet<unknown>(`${B}/capacity-reports`);
  const act = useAction(() => {
    db.reload();
    st.reload();
    reps.reload();
  });
  const one = useCall<Rec>();
  const [open, setOpen] = useState("");
  const part = (q: Rec | null, title: string, path: string) => {
    const d = q ?? {};
    const used = num(d.usedBytes ?? d.sizeBytes ?? d.bytes);
    const limit = num(d.limitBytes ?? d.capacityBytes);
    const pct = limit ? Math.round((used / limit) * 100) : num(d.usedPercent);
    return (
      <Block
        title={title}
        action={
          <Go
            quiet
            onClick={() => act.run(`${B}/${path}/snapshot`, "POST", undefined, "Snapshot taken.")}
            busy={act.busy}
          >
            Take a snapshot
          </Go>
        }
      >
        <FigureRow>
          <Figure label="In use" value={used ? sizeOf(used) : "—"} />
          <Figure
            label="Grows by"
            value={
              d.growthBytesPerDay !== undefined ? `${sizeOf(num(d.growthBytesPerDay))}/day` : "—"
            }
          />
          <Figure
            label="Full in"
            value={
              d.daysUntilFull !== undefined && d.daysUntilFull !== null
                ? `${num(d.daysUntilFull)} days`
                : "Not known"
            }
            tone={
              d.daysUntilFull !== undefined && d.daysUntilFull !== null && num(d.daysUntilFull) < 60
                ? "warn"
                : undefined
            }
          />
        </FigureRow>
        {pct > 0 && (
          <Meter
            value={pct}
            max={100}
            label={`${pct} percent used`}
            tone={pct >= 85 ? "danger" : pct >= 70 ? "warn" : "ok"}
          />
        )}
        <dl className="grid gap-1 text-sm sm:grid-cols-2">
          {plainFacts(d, [
            "usedBytes",
            "sizeBytes",
            "bytes",
            "limitBytes",
            "capacityBytes",
            "growthBytesPerDay",
            "daysUntilFull",
          ])
            .slice(0, 8)
            .map((f) => (
              <div key={f.k} className="flex justify-between gap-3 border border-line bg-white p-2">
                <dt className="text-ink/60">{f.k}</dt>
                <dd className="font-medium">{f.v}</dd>
              </div>
            ))}
        </dl>
      </Block>
    );
  };
  const rows = listIn(reps.data);
  return (
    <div className="space-y-4">
      <Aside>
        Snapshots record how much space is used each time so the page can say how fast it grows and
        when it would run out. Take one at least once a week.
      </Aside>
      <Loaded q={db}>{() => part(db.data, "Database", "database-capacity")}</Loaded>
      <Loaded q={st}>{() => part(st.data, "File storage", "storage-capacity")}</Loaded>
      <Notice msg={act.msg} err={act.err} />
      <Block
        title="Capacity reports"
        action={
          <Go
            onClick={() => act.run(`${B}/capacity-reports`, "POST", undefined, "Report made.")}
            busy={act.busy}
          >
            Make a report
          </Go>
        }
      >
        <Loaded q={reps}>
          {() => (
            <ItemList
              rows={rows}
              empty="No reports yet."
              title={(r) => `Report of ${stampOf(r.createdAt)}`}
              meta={(r) => [{ k: "Recommendations", v: asArr(r, "recommendations").length }]}
              body={(r) =>
                open === idOf(r) ? (
                  <div className="text-sm">
                    {one.data ? (
                      <ul className="list-disc pl-5">
                        {asArr<unknown>(one.data, "recommendations", "advice").map((x, i) => (
                          <li key={i}>
                            {typeof x === "string"
                              ? x
                              : pick(rec(x), "message") || pick(rec(x), "text")}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {one.err && <Banner tone="danger">{one.err}</Banner>}
                  </div>
                ) : null
              }
              actions={(r) => (
                <Go
                  quiet
                  onClick={() => {
                    setOpen(open === idOf(r) ? "" : idOf(r));
                    if (open !== idOf(r))
                      void one.call(`${B}/capacity-reports/${encodeURIComponent(idOf(r))}`);
                  }}
                >
                  {open === idOf(r) ? "Close" : "Read"}
                </Go>
              )}
            />
          )}
        </Loaded>
      </Block>
    </div>
  );
}

/* ---------- queries ---------- */
function Queries() {
  const [days, setDays] = useState("7");
  const slow = useGet<unknown>(`${B}/slow-queries?days=${days}`);
  const advice = useGet<unknown>(`${B}/query-advice?days=${days}`);
  const pool = useGet<Rec>(`${B}/connection-pool`);
  const act = useAction(slow.reload);
  const [ms, setMs] = useState("");
  const rows = listIn(slow.data);
  const adv = asArr<unknown>(advice.data, "advice", "suggestions", "items");
  const o = rec(slow.data);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Select
          label="Look back"
          value={days}
          onChange={setDays}
          options={[
            { id: "1", label: "Day" },
            { id: "7", label: "Week" },
            { id: "30", label: "30 days" },
          ]}
        />
      </div>
      <Loaded q={pool}>
        {() => (
          <Tally
            items={plainFacts(pool.data ?? {})
              .slice(0, 5)
              .map((f) => ({ k: f.k, v: f.v }))}
          />
        )}
      </Loaded>
      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Block title="Slowest database queries">
          <Loaded q={slow}>
            {() => (
              <>
                {num(o.thresholdMs) > 0 && (
                  <p className="text-sm text-ink/60">
                    Queries slower than {num(o.thresholdMs)} ms are listed.
                  </p>
                )}
                <DataTable
                  caption="Slow queries"
                  rows={rows.length ? rows : asArr<Rec>(slow.data, "queries", "slow")}
                  rowKey={(r, i) => pick(r, "query", "shape", "model") || String(i)}
                  pageSize={8}
                  empty="No slow queries in this time."
                  columns={[
                    {
                      key: "q",
                      head: "Query",
                      cell: (r) => (
                        <code className="text-xs">
                          {(
                            pick(r, "query", "shape") || `${pick(r, "model")}.${pick(r, "action")}`
                          ).slice(0, 80)}
                        </code>
                      ),
                    },
                    {
                      key: "n",
                      head: "Times",
                      cell: (r) => num(r.count),
                      align: "right",
                      sort: (r) => num(r.count),
                    },
                    {
                      key: "m",
                      head: "Slowest",
                      cell: (r) => `${num(r.maxMs ?? r.max)} ms`,
                      align: "right",
                      sort: (r) => num(r.maxMs ?? r.max),
                    },
                  ]}
                />
              </>
            )}
          </Loaded>
        </Block>
        <FormCard
          title="What counts as slow"
          submit="Save"
          busy={act.busy}
          disabled={!(Number(ms) >= 50 && Number(ms) <= 10000)}
          msg={act.msg}
          err={act.err}
          onSubmit={() =>
            act.run(`${B}/slow-queries/threshold`, "POST", { ms: Number(ms) }, "Threshold saved.")
          }
        >
          <NumberField
            label="Slower than"
            value={ms}
            onChange={setMs}
            min={50}
            max={10000}
            suffix="ms"
            hint="50 to 10 000."
          />
        </FormCard>
      </div>
      <Block title="Advice" hint="Suggestions drawn from the slow queries.">
        <Loaded q={advice}>
          {() =>
            adv.length === 0 ? (
              <p className="text-sm text-ink/60">No advice for this period.</p>
            ) : (
              <ul className="space-y-1">
                {adv.map((a, i) => (
                  <li key={i} className="border border-line bg-white p-2 text-sm">
                    {typeof a === "string"
                      ? a
                      : pick(rec(a), "message") ||
                        pick(rec(a), "advice") ||
                        plainFacts(rec(a))
                          .map((f) => `${f.k}: ${f.v}`)
                          .join(" · ")}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Block>
    </div>
  );
}

/* ---------- protection ---------- */
const LEVELS = [
  { id: "normal", label: "Normal: everything works" },
  { id: "degraded", label: "Reduced: heavy features slowed or paused" },
  { id: "essential_only", label: "Essential only: sign-in, learning and exams" },
];
function Protection() {
  const deg = useGet<Rec>(`${B}/degradation`);
  const circ = useGet<unknown>(`${B}/circuits`);
  const lim = useGet<unknown>(`${B}/role-limits`);
  const act = useAction(() => {
    deg.reload();
    circ.reload();
    lim.reload();
  });
  const [level, setLevel] = useState("");
  const [why, setWhy] = useState("");
  const [cn, setCn] = useState("");
  const [ct, setCt] = useState("5");
  const [cc, setCc] = useState("30");
  const [role, setRole] = useState("");
  const [mult, setMult] = useState("100");
  const cur = str(deg.data?.level, "normal");
  const circuits = listIn(circ.data);
  const limits = listIn(lim.data);
  return (
    <div className="space-y-4">
      <Loaded q={deg}>
        {() => (
          <Banner
            tone={cur === "normal" ? "ok" : "warn"}
            title={`Running mode: ${LEVELS.find((l) => l.id === cur)?.label ?? cur}`}
          >
            {str(deg.data?.reason) || (cur === "normal" ? "No restrictions are in place." : "")}
            {deg.data?.automatic !== undefined &&
              ` ${bool(deg.data.automatic) ? "Chosen automatically." : "Set by hand."}`}
          </Banner>
        )}
      </Loaded>
      <div className="grid gap-4 lg:grid-cols-2">
        <FormCard
          title="Change the running mode"
          note="Use reduced modes when the system is under strain. Learners see a notice."
          submit="Change mode"
          busy={act.busy}
          disabled={!level || level === cur || (level !== "normal" && why.trim().length < 5)}
          msg={act.msg}
          err={act.err}
          danger={level === "essential_only"}
          onSubmit={() =>
            act.run(`${B}/degradation`, "POST", { level, reason: why.trim() }, "Mode changed.")
          }
        >
          <div role="radiogroup" aria-label="Running mode" className="space-y-1">
            {LEVELS.map((l) => (
              <label
                key={l.id}
                className={`flex cursor-pointer items-start gap-2 border p-2 text-sm ${level === l.id ? "border-navy bg-cream" : "border-line bg-white"}`}
              >
                <input
                  type="radio"
                  name="a60-mode"
                  className="mt-1"
                  checked={level === l.id}
                  onChange={() => setLevel(l.id)}
                />
                {l.label}
              </label>
            ))}
          </div>
          <Field
            label="Why"
            value={why}
            onChange={setWhy}
            max={200}
            hint={level && level !== "normal" ? "Required." : "Optional."}
          />
        </FormCard>
        <Block
          title="Limits per role"
          hint="100 means the normal rate. 50 halves what that role may do per minute."
        >
          <Loaded q={lim}>
            {() => (
              <ItemList
                rows={limits}
                empty="Every role has the standard limit."
                title={(r) => pick(r, "role")}
                meta={(r) => [{ k: "Rate", v: `${num(r.multiplierPct)}%` }]}
                actions={(r) => (
                  <TwoStep
                    label="Remove"
                    danger
                    sure="Yes"
                    onYes={() =>
                      act.run(
                        `${B}/role-limits/remove`,
                        "POST",
                        { role: pick(r, "role") },
                        "Limit removed.",
                      )
                    }
                  />
                )}
              />
            )}
          </Loaded>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[10rem] flex-1">
              <Field
                label="Role"
                value={role}
                onChange={(v) => setRole(v.toUpperCase())}
                placeholder="STUDENT"
              />
            </div>
            <div className="w-28">
              <NumberField
                label="Rate"
                value={mult}
                onChange={setMult}
                min={10}
                max={500}
                suffix="%"
              />
            </div>
            <Go
              disabled={!role.trim() || !(Number(mult) >= 10 && Number(mult) <= 500)}
              busy={act.busy}
              onClick={() =>
                act.run(
                  `${B}/role-limits`,
                  "POST",
                  { role: role.trim(), multiplierPct: Number(mult) },
                  "Limit saved.",
                )
              }
            >
              Save
            </Go>
          </div>
        </Block>
      </div>
      <Block
        title="Circuit breakers"
        hint="A breaker stops calls to something that keeps failing, so the rest keeps working, and tries again after a cool-down."
      >
        <Loaded q={circ}>
          {() => (
            <ItemList
              rows={circuits}
              empty="No circuits are being watched."
              title={(r) => pick(r, "name")}
              status={(r) => pick(r, "state")}
              meta={(r) => [
                { k: "Failures in a row", v: `${num(r.failures)} of ${num(r.threshold)}` },
                { k: "Cool-down", v: `${num(r.cooldownSeconds)} s` },
              ]}
              actions={(r) => (
                <>
                  <Go
                    quiet
                    onClick={() => {
                      setCn(pick(r, "name"));
                      setCt(String(num(r.threshold, 5)));
                      setCc(String(num(r.cooldownSeconds, 30)));
                    }}
                  >
                    Edit
                  </Go>
                  {pick(r, "state") !== "closed" && (
                    <TwoStep
                      label="Reset"
                      sure="Yes, close it"
                      onYes={() =>
                        act.run(
                          `${B}/circuits/reset`,
                          "POST",
                          { name: pick(r, "name") },
                          "Circuit reset.",
                        )
                      }
                    />
                  )}
                </>
              )}
            />
          )}
        </Loaded>
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[10rem] flex-1">
            <Field label="Name" value={cn} onChange={setCn} />
          </div>
          <div className="w-24">
            <NumberField label="Open after" value={ct} onChange={setCt} min={1} suffix="fails" />
          </div>
          <div className="w-28">
            <NumberField label="Cool-down" value={cc} onChange={setCc} min={5} suffix="s" />
          </div>
          <Go
            disabled={!cn.trim() || !(Number(ct) >= 1) || !(Number(cc) >= 5)}
            busy={act.busy}
            onClick={() =>
              act.run(
                `${B}/circuits/configure`,
                "POST",
                { name: cn.trim(), threshold: Number(ct), cooldownSeconds: Number(cc) },
                "Circuit saved.",
              )
            }
          >
            Save
          </Go>
        </div>
      </Block>
    </div>
  );
}

/* ---------- cache ---------- */
function CacheTab() {
  const strat = useGet<unknown>(`${B}/cache-strategy`);
  const inval = useGet<unknown>(`${B}/cache-invalidation`);
  const act = useAction(() => {
    strat.reload();
    inval.reload();
  });
  const look = useCall<Rec>();
  const [tag, setTag] = useState("");
  const [ttl, setTtl] = useState("");
  const [note, setNote] = useState("");
  const [it, setIt] = useState("");
  const rows = asArr<Rec>(strat.data, "policies", "strategy", "tags").length
    ? asArr<Rec>(strat.data, "policies", "strategy", "tags")
    : listIn(strat.data);
  const recent = listIn(inval.data);
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Block title="How long each kind of answer is kept">
          <Loaded q={strat}>
            {() => (
              <ItemList
                rows={rows}
                empty="No cache lifetimes are set."
                title={(r) => pick(r, "tag")}
                meta={(r) => [
                  { k: "Kept for", v: `${num(r.ttlSeconds)} s` },
                  { k: "Hit rate", v: r.hitRate !== undefined ? `${num(r.hitRate)}%` : "—" },
                  { k: "Note", v: pick(r, "note") || "—" },
                ]}
                actions={(r) => (
                  <>
                    <Go
                      quiet
                      onClick={() => {
                        setTag(pick(r, "tag"));
                        setTtl(String(num(r.ttlSeconds)));
                        setNote(pick(r, "note"));
                      }}
                    >
                      Edit
                    </Go>
                    <TwoStep
                      label="Remove"
                      danger
                      sure="Yes"
                      onYes={() =>
                        act.run(
                          `${B}/cache-strategy/remove`,
                          "POST",
                          { tag: pick(r, "tag") },
                          "Removed.",
                        )
                      }
                    />
                  </>
                )}
              />
            )}
          </Loaded>
        </Block>
        <FormCard
          title="Set a lifetime"
          submit="Save"
          busy={act.busy}
          disabled={!tag.trim() || !(Number(ttl) >= 1 && Number(ttl) <= 86400)}
          msg={act.msg}
          err={act.err}
          onSubmit={() =>
            act.run(
              `${B}/cache-strategy`,
              "POST",
              {
                tag: tag.trim(),
                ttlSeconds: Number(ttl),
                ...(note.trim() ? { note: note.trim() } : {}),
              },
              "Saved.",
            )
          }
        >
          <Field label="Kind of answer" value={tag} onChange={setTag} required max={60} />
          <NumberField
            label="Keep for"
            value={ttl}
            onChange={setTtl}
            min={1}
            max={86400}
            suffix="seconds"
            hint="Up to a day."
          />
          <Field label="Note" value={note} onChange={setNote} max={200} />
        </FormCard>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <NoteBox
          labelText="Clear a kind of answer: why?"
          submit="Clear it"
          min={5}
          busy={act.busy}
          onSubmit={async (reason) => {
            if (it.trim())
              await act.run(
                `${B}/cache-invalidation`,
                "POST",
                { tag: it.trim(), reason },
                "Cleared.",
              );
          }}
          hint="Type the kind of answer below, then say why."
        />
        <div className="space-y-2">
          <Field label="Kind of answer to clear" value={it} onChange={setIt} />
          <Go
            quiet
            disabled={!it.trim()}
            busy={look.busy}
            onClick={() =>
              look.call(`${B}/cache-invalidation/tag?tag=${encodeURIComponent(it.trim())}`)
            }
          >
            See what is kept for it
          </Go>
          {look.data && (
            <Tally
              items={plainFacts(look.data)
                .slice(0, 5)
                .map((f) => ({ k: f.k, v: f.v }))}
            />
          )}
        </div>
      </div>
      <Block title="Recently cleared">
        <Loaded q={inval}>
          {() => (
            <ItemList
              rows={recent}
              empty="Nothing has been cleared."
              title={(r) => pick(r, "tag")}
              meta={(r) => [
                { k: "When", v: stampOf(r.createdAt ?? r.at) },
                { k: "Why", v: pick(r, "reason") },
              ]}
            />
          )}
        </Loaded>
      </Block>
    </div>
  );
}

/* ---------- targets and tests ---------- */
const SLO_KINDS = [
  { id: "availability", label: "Uptime (%)" },
  { id: "latency_p95", label: "Slowest 5% response (ms)" },
  { id: "error_rate", label: "Error rate (%)" },
];
function Targets() {
  const slo = useGet<unknown>(`${B}/slo`);
  const runs = useGet<unknown>(`${B}/test-runs`);
  const act = useAction(() => {
    slo.reload();
    runs.reload();
  });
  const [name, setName] = useState("");
  const [kind, setKind] = useState("availability");
  const [route, setRoute] = useState("");
  const [target, setTarget] = useState("");
  const [win, setWin] = useState("30");
  const rows = listIn(slo.data);
  const rr = listIn(runs.data);
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Block
          title="Service targets"
          hint="A target says how good the service should be. The page shows whether it is being met."
        >
          <Loaded q={slo}>
            {() => (
              <ItemList
                rows={rows}
                empty="No targets set."
                title={(r) => pick(r, "name")}
                status={(r) => (r.met === undefined ? "" : bool(r.met) ? "met" : "missed")}
                meta={(r) => [
                  {
                    k: "Measures",
                    v: SLO_KINDS.find((k) => k.id === pick(r, "kind"))?.label ?? pick(r, "kind"),
                  },
                  { k: "Target", v: String(num(r.target)) },
                  {
                    k: "Now",
                    v: r.current !== undefined && r.current !== null ? String(num(r.current)) : "—",
                  },
                  { k: "Over", v: `${num(r.windowDays, 30)} days` },
                ]}
                actions={(r) => (
                  <TwoStep
                    label="Remove"
                    danger
                    sure="Yes"
                    onYes={() =>
                      act.run(
                        `${B}/slo/${encodeURIComponent(idOf(r))}/remove`,
                        "POST",
                        undefined,
                        "Target removed.",
                      )
                    }
                  />
                )}
              />
            )}
          </Loaded>
        </Block>
        <FormCard
          title="Set a target"
          submit="Save target"
          busy={act.busy}
          disabled={name.trim().length < 3 || !(Number(target) > 0)}
          msg={act.msg}
          err={act.err}
          onSubmit={async () => {
            if (
              await act.run(
                `${B}/slo`,
                "POST",
                {
                  name: name.trim(),
                  kind,
                  ...(route.trim() ? { route: route.trim() } : {}),
                  target: Number(target),
                  windowDays: Number(win) || 30,
                },
                "Target saved.",
              )
            ) {
              setName("");
              setTarget("");
            }
          }}
        >
          <Field label="Name" value={name} onChange={setName} required max={80} />
          <Select label="Measures" value={kind} onChange={setKind} options={SLO_KINDS} />
          <Field
            label="Only this route"
            value={route}
            onChange={setRoute}
            placeholder="/api/exams"
          />
          <NumberField label="Target" value={target} onChange={setTarget} min={0} />
          <NumberField
            label="Measured over"
            value={win}
            onChange={setWin}
            min={1}
            max={365}
            suffix="days"
          />
        </FormCard>
      </div>
      <Block
        title="Load tests"
        hint="Results of tests run with the load-testing tool, kept so changes can be compared over time."
      >
        <Loaded q={runs}>
          {() => (
            <DataTable
              caption="Load test runs"
              rows={rr}
              rowKey={(r, i) => idOf(r) || String(i)}
              pageSize={8}
              empty="No test has been recorded."
              columns={[
                {
                  key: "n",
                  head: "Test",
                  cell: (r) => pick(r, "name"),
                  sort: (r) => pick(r, "name"),
                },
                {
                  key: "w",
                  head: "When",
                  cell: (r) => stampOf(r.createdAt),
                  sort: (r) => str(r.createdAt),
                },
                { key: "c", head: "Users", cell: (r) => num(r.concurrency), align: "right" },
                {
                  key: "p",
                  head: "Slowest 5%",
                  cell: (r) => `${num(r.p95)} ms`,
                  align: "right",
                  sort: (r) => num(r.p95),
                },
                {
                  key: "e",
                  head: "Errors",
                  cell: (r) => (
                    <State tone={num(r.errors) ? "warn" : "ok"}>
                      {num(r.errors)} of {num(r.requests)}
                    </State>
                  ),
                },
                {
                  key: "ok",
                  head: "Passed",
                  cell: (r) => (r.passed === undefined ? "—" : bool(r.passed) ? "Yes" : "No"),
                },
              ]}
            />
          )}
        </Loaded>
        <Hint>
          Tests are recorded from the command line; this list is for reading and comparing.
        </Hint>
      </Block>
    </div>
  );
}

export default function PerfProtect() {
  const [part, setPart] = useState("cap");
  const parts = [
    { id: "cap", label: "Room to grow" },
    { id: "query", label: "Database queries" },
    { id: "prot", label: "Staying up" },
    { id: "cache", label: "Cache" },
    { id: "slo", label: "Targets and tests" },
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Capacity and protection">
        {parts.map((p) => (
          <Chip key={p.id} on={part === p.id} onClick={() => setPart(p.id)}>
            {p.label}
          </Chip>
        ))}
      </div>
      {part === "cap" && <Capacity />}
      {part === "query" && <Queries />}
      {part === "prot" && <Protection />}
      {part === "cache" && <CacheTab />}
      {part === "slo" && <Targets />}
    </div>
  );
}
