// A55 — the quality-control dashboard. Replaces the generated forms for the A45 and A46 test packs (29 packs, ~170 form panels)
// with one screen: a release verdict, a grid of every pack's state, and for the pack you open: its run history, open findings
// (resolvable in one click), a record-a-run form and the self-check button.
// Real routes: GET /registry-tst4x/<pack>/status|runs|findings, POST .../self-check, POST .../runs, POST /registry-tst45/findings/:id/resolve,
// GET /registry-tst45/release-readiness/verdict. The server limits who may see or record; a refusal shows as its own message.
import { useEffect, useMemo, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { Badge, PortalSection, StatCard } from "../../components/portal/Primitives";
import {
  Loaded,
  Notice,
  Row,
  TabPanel,
  Tabs,
  useAction,
  useGet,
} from "../../components/portal/ui51";
import { EmptyState } from "../../components/portal/StateViews";
import { Facts, asRows, type Rec } from "../../components/portal/ui52";
import RelatedTools from "../../components/portal/RelatedTools";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { QC_PACKS, type QcPack } from "../../lib/qc-packs";
import { adminLinks as links } from "./adminLinks";

type PackStatus = {
  code: string;
  title: string;
  deployed: boolean;
  tests: number;
  skipped: number;
  state: string;
  reason: string;
  rolesNeeded: string[];
  rolesExercised: string[];
  rolesMissing: string[];
  lastRun: {
    at: string;
    source: string;
    tests: number;
    passed: number;
    failed: number;
    skipped: number;
    durationMs: number;
  } | null;
};
type Slot = { pack: QcPack; status?: PackStatus; err?: string };

// the generated end-to-end pack is labelled "User acceptance tests" in the feature spec; name it for what it is
const NAME: Record<string, string> = { "end-to-end": "End-to-end journeys" };
const nameOf = (p: QcPack) => NAME[p.slug] ?? p.label.replace(/ tests$/i, "");
const path = (p: QcPack, tail: string) => `${p.api}/${p.slug}/${tail}`;

const STATE: Record<
  string,
  { label: string; tone: "ok" | "warn" | "danger" | "neutral"; rank: number }
> = {
  failing: { label: "Failing", tone: "danger", rank: 0 },
  missing: { label: "Missing", tone: "danger", rank: 1 },
  not_run: { label: "Not run", tone: "warn", rank: 2 },
  stale: { label: "Stale", tone: "warn", rank: 3 },
  untested_here: { label: "Needs other environment", tone: "neutral", rank: 4 },
  passing: { label: "Passing", tone: "ok", rank: 5 },
};
const st = (s?: string) =>
  STATE[s ?? ""] ?? { label: s ?? "Unknown", tone: "neutral" as const, rank: 6 };
const ago = (iso?: string) => {
  if (!iso) return "never";
  const d = (Date.now() - new Date(iso).getTime()) / 86_400_000;
  return d < 1 ? "today" : d < 2 ? "yesterday" : `${Math.floor(d)} days ago`;
};

/** Loads every pack's status, a few at a time, so one slow or refused pack never blocks the grid. */
function useAllStatuses(nonce: number) {
  const [slots, setSlots] = useState<Slot[]>(QC_PACKS.map((pack) => ({ pack })));
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    let live = true;
    setBusy(true);
    (async () => {
      const out: Slot[] = QC_PACKS.map((pack) => ({ pack }));
      let next = 0;
      const worker = async () => {
        while (live) {
          const i = next++;
          if (i >= QC_PACKS.length) return;
          try {
            out[i] = {
              pack: QC_PACKS[i],
              status: await apiFetch<PackStatus>(path(QC_PACKS[i], "status")),
            };
          } catch (e) {
            out[i] = { pack: QC_PACKS[i], err: e instanceof Error ? e.message : "Could not load." };
          }
          if (live) setSlots([...out]);
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      if (live) setBusy(false);
    })();
    return () => {
      live = false;
    };
  }, [nonce]);
  return { slots, busy };
}

function Verdict() {
  const q = useGet<Rec>("/registry-tst45/release-readiness/verdict");
  return (
    <PortalSection title="Release verdict">
      <Loaded q={q}>
        {(d) => {
          const v = String(d.verdict ?? "");
          const tone = v === "ready" ? "ok" : v === "blocked" ? "danger" : "warn";
          const list = (k: string) => (Array.isArray(d[k]) ? (d[k] as string[]) : []);
          return (
            <div className="space-y-3 text-sm">
              <div className="flex flex-wrap items-center gap-3">
                <Badge tone={tone}>{v.replace(/_/g, " ") || "unknown"}</Badge>
                <span className="font-display text-2xl">{String(d.score ?? 0)}%</span>
                <span className="text-ink/60">of testable packs passing</span>
              </div>
              {list("blocking").length > 0 && (
                <p>
                  <strong>Blocking:</strong> {list("blocking").join(", ")}
                </p>
              )}
              {list("unknown").length > 0 && (
                <p>
                  <strong>No recent run:</strong> {list("unknown").join(", ")}
                </p>
              )}
              {list("warnings").length > 0 && (
                <p>
                  <strong>Warnings:</strong> {list("warnings").join(", ")}
                </p>
              )}
              {list("untested").length > 0 && (
                <p className="text-ink/70">
                  <strong>Needs another environment:</strong> {list("untested").join(", ")}
                </p>
              )}
            </div>
          );
        }}
      </Loaded>
    </PortalSection>
  );
}

function Trend({ runs }: { runs: Rec[] }) {
  const rows = [...runs].reverse().slice(-20);
  if (!rows.length) return null;
  const max = Math.max(1, ...rows.map((r) => Number(r.tests ?? 0)));
  return (
    <div
      role="img"
      aria-label={`Pass and fail counts for the last ${rows.length} runs`}
      className="flex h-24 items-end gap-1 border-b border-line pb-1"
    >
      {rows.map((r, i) => {
        const t = Number(r.tests ?? 0),
          f = Number(r.failed ?? 0),
          p = Number(r.passed ?? 0);
        return (
          <div
            key={String(r.id ?? i)}
            className="flex w-full max-w-[18px] flex-col justify-end"
            title={`${new Date(String(r.createdAt)).toLocaleString()}: ${p} passed, ${f} failed of ${t}`}
            style={{ height: `${Math.max(8, (t / max) * 100)}%` }}
          >
            {f > 0 && (
              <div className="bg-red-500" style={{ height: `${(f / Math.max(t, 1)) * 100}%` }} />
            )}
            <div className="flex-1 bg-forest/70" />
          </div>
        );
      })}
    </div>
  );
}

function RunHistory({ pack, nonce }: { pack: QcPack; nonce: number }) {
  const q = useGet<Rec[]>(path(pack, "runs"), [pack.slug, nonce]);
  return (
    <Loaded q={q}>
      {(d) => {
        const rows = asRows(d);
        if (!rows.length)
          return (
            <EmptyState
              title="No runs recorded"
              hint="Record a CI or manual run, or press Run self-check."
            />
          );
        return (
          <div className="space-y-3">
            <Trend runs={rows} />
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-ink/60">
                  <th className="py-1 pr-3 font-medium">When</th>
                  <th className="pr-3 font-medium">Source</th>
                  <th className="pr-3 font-medium">Passed</th>
                  <th className="pr-3 font-medium">Failed</th>
                  <th className="font-medium">Time</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 12).map((r, i) => (
                  <tr key={String(r.id ?? i)} className="border-t border-line">
                    <td className="py-1 pr-3">{new Date(String(r.createdAt)).toLocaleString()}</td>
                    <td className="pr-3">{String(r.source)}</td>
                    <td className="pr-3">{String(r.passed)}</td>
                    <td
                      className={`pr-3 ${Number(r.failed) > 0 ? "font-medium text-red-700" : ""}`}
                    >
                      {String(r.failed)}
                    </td>
                    <td>{Math.round(Number(r.durationMs ?? 0) / 100) / 10}s</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }}
    </Loaded>
  );
}

function Findings({
  pack,
  nonce,
  onChange,
}: {
  pack: QcPack;
  nonce: number;
  onChange: () => void;
}) {
  const [which, setWhich] = useState<"open" | "resolved">("open");
  const q = useGet<Rec[]>(`${path(pack, "findings")}?status=${which}`, [pack.slug, which, nonce]);
  const act = useAction(() => {
    q.reload();
    onChange();
  });
  return (
    <div className="space-y-3">
      <div className="flex gap-2 text-sm">
        {(["open", "resolved"] as const).map((w) => (
          <button
            key={w}
            type="button"
            aria-pressed={which === w}
            onClick={() => setWhich(w)}
            className={`border px-3 py-1 ${which === w ? "border-navy bg-navy text-white" : "border-line"}`}
          >
            {w === "open" ? "Open" : "Resolved"}
          </button>
        ))}
      </div>
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q}>
        {(d) => {
          const rows = asRows(d);
          if (!rows.length)
            return (
              <EmptyState title={which === "open" ? "No open findings" : "Nothing resolved yet"} />
            );
          return (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={String(r.id)} className="border border-line p-3 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <span className="font-medium">{String(r.rule)}</span>
                    <span className="text-xs text-ink/60">
                      {new Date(String(r.createdAt)).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="mt-1 text-ink/70">
                    {String(r.subject)} — {String(r.detail)}
                  </p>
                  {which === "open" && (
                    <button
                      type="button"
                      className="mt-2 text-navy underline disabled:opacity-50"
                      disabled={act.busy}
                      onClick={() =>
                        act.run(
                          `/registry-tst45/findings/${String(r.id)}/resolve`,
                          "POST",
                          undefined,
                          "Finding marked resolved.",
                        )
                      }
                    >
                      Mark resolved
                    </button>
                  )}
                </li>
              ))}
            </ul>
          );
        }}
      </Loaded>
    </div>
  );
}

function RecordRun({ pack, onDone }: { pack: QcPack; onDone: () => void }) {
  const [f, setF] = useState({
    source: "manual",
    passed: "",
    failed: "0",
    skipped: "0",
    seconds: "",
    failures: "",
  });
  const act = useAction(onDone);
  const set =
    (k: keyof typeof f) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setF({ ...f, [k]: e.target.value });
  const n = (v: string) => Math.max(0, Math.floor(Number(v) || 0));
  const total = n(f.passed) + n(f.failed) + n(f.skipped);
  const failures = f.failures
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((name) => ({ name: name.slice(0, 200), message: "reported in the run" }));
  const bad =
    total < 1
      ? "Enter how many tests passed."
      : n(f.failed) > 0 && !failures.length
        ? "Name the failing tests, one per line."
        : "";
  return (
    <form
      className="grid max-w-xl gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (bad) return;
        await act.run(
          path(pack, "runs"),
          "POST",
          {
            source: f.source,
            tests: total,
            passed: n(f.passed),
            failed: n(f.failed),
            skipped: n(f.skipped),
            durationMs: Math.round(Number(f.seconds || 0) * 1000),
            ...(failures.length ? { failures } : {}),
          },
          "Run recorded.",
        );
      }}
    >
      <Row label="Where it ran">
        {(id) => (
          <select id={id} className="input w-full" value={f.source} onChange={set("source")}>
            <option value="manual">Manual</option>
            <option value="ci">CI</option>
          </select>
        )}
      </Row>
      <div className="grid grid-cols-3 gap-2">
        <Row label="Passed">
          {(id) => (
            <input
              id={id}
              type="number"
              min={0}
              className="input w-full"
              value={f.passed}
              onChange={set("passed")}
            />
          )}
        </Row>
        <Row label="Failed">
          {(id) => (
            <input
              id={id}
              type="number"
              min={0}
              className="input w-full"
              value={f.failed}
              onChange={set("failed")}
            />
          )}
        </Row>
        <Row label="Skipped">
          {(id) => (
            <input
              id={id}
              type="number"
              min={0}
              className="input w-full"
              value={f.skipped}
              onChange={set("skipped")}
            />
          )}
        </Row>
      </div>
      <Row label="Duration (seconds)">
        {(id) => (
          <input
            id={id}
            type="number"
            min={0}
            step="0.1"
            className="input w-full"
            value={f.seconds}
            onChange={set("seconds")}
          />
        )}
      </Row>
      {n(f.failed) > 0 && (
        <Row label="Failing tests" hint="One test name per line.">
          {(id) => (
            <textarea
              id={id}
              rows={3}
              className="input w-full"
              value={f.failures}
              onChange={set("failures")}
            />
          )}
        </Row>
      )}
      <p className="text-sm text-ink/70">
        Total {total} tests.{bad && <span className="text-red-700"> {bad}</span>}
      </p>
      <Notice msg={act.msg} err={act.err} />
      <button className="btn-primary w-fit disabled:opacity-50" disabled={act.busy || !!bad}>
        Record run
      </button>
    </form>
  );
}

function PackDetail({
  slot,
  onChange,
  nonce,
}: {
  slot: Slot;
  onChange: () => void;
  nonce: number;
}) {
  const [tab, setTab] = useState("status");
  const { pack, status } = slot;
  const self = useAction(onChange);
  const tabs = [
    { id: "status", label: "Status" },
    { id: "runs", label: "Run history" },
    { id: "findings", label: "Findings" },
    { id: "record", label: "Record a run" },
  ];
  return (
    <PortalSection
      title={`${nameOf(pack)} (${pack.code})`}
      action={
        <button
          type="button"
          className="btn-primary disabled:opacity-50"
          disabled={self.busy}
          onClick={() =>
            self.run(path(pack, "self-check"), "POST", undefined, "Self-check finished.")
          }
        >
          {self.busy ? "Checking…" : "Run self-check"}
        </button>
      }
    >
      <Notice msg={self.msg} err={self.err} />
      <Tabs tabs={tabs} value={tab} onChange={setTab} label={`${nameOf(pack)} views`} />
      <div className="mt-4">
        <TabPanel id={tab}>
          {tab === "status" &&
            (status ? (
              <div className="space-y-3">
                <p className="text-sm">
                  <Badge tone={st(status.state).tone}>{st(status.state).label}</Badge>{" "}
                  <span className="ml-2 text-ink/70">{status.reason}</span>
                </p>
                <Facts
                  data={{
                    tests: status.tests,
                    skipped: status.skipped,
                    lastRun: status.lastRun
                      ? `${status.lastRun.passed} passed, ${status.lastRun.failed} failed (${status.lastRun.source}, ${ago(status.lastRun.at)})`
                      : "none",
                    rolesNeeded: status.rolesNeeded.join(", "),
                    rolesNotYetExercised: status.rolesMissing.join(", ") || "none",
                  }}
                />
              </div>
            ) : (
              <p className="text-sm text-red-700">{slot.err ?? "Not loaded."}</p>
            ))}
          {tab === "runs" && <RunHistory pack={pack} nonce={nonce} />}
          {tab === "findings" && <Findings pack={pack} nonce={nonce} onChange={onChange} />}
          {tab === "record" && (
            <RecordRun
              pack={pack}
              onDone={() => {
                onChange();
                setTab("runs");
              }}
            />
          )}
        </TabPanel>
      </div>
    </PortalSection>
  );
}

export default function QualityControlDashboard() {
  const userName = useCurrentUserName();
  const [nonce, setNonce] = useState(0);
  const { slots, busy } = useAllStatuses(nonce);
  const [filter, setFilter] = useState("all");
  const [text, setText] = useState("");
  const [open, setOpen] = useState("");
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const s of slots) if (s.status) c[s.status.state] = (c[s.status.state] ?? 0) + 1;
    return c;
  }, [slots]);
  const loaded = slots.filter((s) => s.status).length;
  const refused = slots.find((s) => s.err);
  const shown = useMemo(
    () =>
      slots
        .filter(
          (s) =>
            (filter === "all" || s.status?.state === filter) &&
            (nameOf(s.pack) + s.pack.code).toLowerCase().includes(text.toLowerCase()),
        )
        .sort(
          (a, b) =>
            st(a.status?.state).rank - st(b.status?.state).rank ||
            a.pack.code.localeCompare(b.pack.code),
        ),
    [slots, filter, text],
  );
  const current = slots.find((s) => `${s.pack.api}/${s.pack.slug}` === open);
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Quality control</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        Every test pack in one place: what is failing, what has not been run lately, and what each
        pack found. Open a pack to see its history, resolve findings or record a run.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Packs checked"
          value={`${loaded} of ${QC_PACKS.length}`}
          hint={busy ? "Loading…" : undefined}
        />
        <StatCard label="Passing" value={counts.passing ?? 0} />
        <StatCard
          label="Failing or missing"
          value={(counts.failing ?? 0) + (counts.missing ?? 0)}
        />
        <StatCard
          label="Not run or stale"
          value={(counts.not_run ?? 0) + (counts.stale ?? 0)}
          hint={
            counts.untested_here ? `${counts.untested_here} need another environment` : undefined
          }
        />
      </div>
      {refused && !loaded && (
        <p role="alert" className="mt-4 text-sm text-red-700">
          {refused.err}
        </p>
      )}
      <div className="mt-4">
        <Verdict key={nonce} />
      </div>
      <div className="mt-4">
        <PortalSection
          title="Test packs"
          action={
            <button
              type="button"
              className="text-sm text-navy underline"
              onClick={() => setNonce(nonce + 1)}
            >
              Refresh
            </button>
          }
        >
          <div className="mb-3 flex flex-wrap gap-2">
            <input
              aria-label="Search packs"
              placeholder="Search packs"
              className="input w-48"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            {["all", ...Object.keys(STATE)].map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={filter === k}
                onClick={() => setFilter(k)}
                className={`border px-3 py-1 text-sm ${filter === k ? "border-navy bg-navy text-white" : "border-line"}`}
              >
                {k === "all" ? "All" : st(k).label}
                {k !== "all" && counts[k] ? ` (${counts[k]})` : ""}
              </button>
            ))}
          </div>
          {!shown.length ? (
            <EmptyState title="No packs match" />
          ) : (
            <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
              {shown.map((s) => {
                const key = `${s.pack.api}/${s.pack.slug}`;
                const v = st(s.status?.state);
                return (
                  <li key={key}>
                    <button
                      type="button"
                      aria-expanded={open === key}
                      onClick={() => setOpen(open === key ? "" : key)}
                      className={`w-full border p-3 text-left text-sm ${open === key ? "border-navy" : "border-line"}`}
                    >
                      <span className="flex items-start justify-between gap-2">
                        <span className="font-medium">{nameOf(s.pack)}</span>
                        {s.status ? (
                          <Badge tone={v.tone}>{v.label}</Badge>
                        ) : (
                          <span className="text-xs text-ink/50">
                            {s.err ? "Unavailable" : "Loading…"}
                          </span>
                        )}
                      </span>
                      <span className="mt-1 block text-xs text-ink/60">
                        {s.pack.code} ·{" "}
                        {s.status
                          ? `${s.status.tests} tests · last run ${ago(s.status.lastRun?.at)}`
                          : (s.err ?? "")}
                      </span>
                      {s.status && s.status.rolesMissing.length > 0 && (
                        <span className="mt-1 block text-xs text-ink/60">
                          {s.status.rolesMissing.length} role(s) not exercised
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </PortalSection>
      </div>
      {current && (
        <div className="mt-4">
          <PackDetail
            key={open}
            slot={current}
            nonce={nonce}
            onChange={() => setNonce(nonce + 1)}
          />
        </div>
      )}
      <RelatedTools area="qualityControl" />
    </PortalShell>
  );
}
