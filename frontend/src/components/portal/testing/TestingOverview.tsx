// A62 TST — the health of all 29 packs at once. Reads GET <pack>/status for each pack, a few at a time, and groups them by what they protect.
import { useCallback, useMemo, useRef, useState } from "react";
import { apiFetch } from "../../../lib/api";
import { when } from "../ui51";
import { Banner, asArr, num, rec, str, type Rec } from "../ui57";
import { Go } from "../ui59";
import { Meter } from "../ui56";
import { Stat, Stats } from "../ui62";
import { GROUPS, PACKS, type Pack } from "./packs";
import { routesOf } from "./packRoutes";
import { stateWords } from "./PackParts";

type Row = {
  state: string;
  tests: number;
  failed: number;
  at: string;
  reason: string;
  err?: string;
};

const tone = (r?: Row) => {
  if (!r) return "border-line bg-white";
  if (r.err) return "border-red-300 bg-red-50/40";
  const s = r.state.toLowerCase();
  if (r.failed > 0 || /(red|fail)/.test(s)) return "border-red-300 bg-red-50/40";
  if (/(green|blue|pass)/.test(s)) return "border-forest/40 bg-forest/5";
  return "border-gold/60 bg-gold/5";
};

export default function TestingOverview({ onOpen }: { onOpen: (p: Pack) => void }) {
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const stop = useRef(false);

  const load = useCallback(async () => {
    stop.current = false;
    setBusy(true);
    setDone(0);
    const queue = [...PACKS];
    const worker = async () => {
      while (queue.length && !stop.current) {
        const p = queue.shift() as Pack;
        try {
          const s = rec(await apiFetch<unknown>(routesOf(p.code).status));
          const last = rec(s.lastRun);
          setRows((x) => ({
            ...x,
            [p.code]: {
              state: str(s.state),
              tests: num(s.tests),
              failed: num(last.failed),
              at: str(last.at),
              reason: str(s.reason),
            },
          }));
        } catch (e) {
          setRows((x) => ({
            ...x,
            [p.code]: {
              state: "",
              tests: 0,
              failed: 0,
              at: "",
              reason: "",
              err: (e as Error).message || "Could not read",
            },
          }));
        }
        setDone((n) => n + 1);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    setBusy(false);
  }, []);

  const all = Object.values(rows);
  const failing = all.filter((r) => r.failed > 0 || /(red|fail)/i.test(r.state)).length;
  const good = all.filter((r) => r.failed === 0 && /(green|blue|pass)/i.test(r.state)).length;
  const never = all.filter((r) => !r.err && !r.at).length;
  const errs = all.filter((r) => r.err).length;
  const total = useMemo(() => all.reduce((n, r) => n + r.tests, 0), [all]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Go busy={busy} onClick={() => void load()}>
          {all.length ? "Refresh all packs" : "Read all 29 packs"}
        </Go>
        {busy && (
          <Go
            quiet
            onClick={() => {
              stop.current = true;
            }}
          >
            Stop
          </Go>
        )}
        {busy && (
          <span className="text-xs text-ink/60" role="status">
            {done} of {PACKS.length} read…
          </span>
        )}
      </div>
      {busy && (
        <Meter
          label={`${done} of ${PACKS.length} packs read`}
          value={done}
          max={PACKS.length}
          tone="neutral"
        />
      )}
      {all.length > 0 && (
        <Stats>
          <Stat label="Packs read" value={`${all.length} of ${PACKS.length}`} />
          <Stat label="Passing" value={good} tone="ok" />
          <Stat label="Failing" value={failing} tone={failing ? "danger" : "ok"} />
          <Stat
            label="Never run"
            value={never}
            tone={never ? "warn" : "ok"}
            hint={`${total} tests in files`}
          />
        </Stats>
      )}
      {errs > 0 && (
        <Banner tone="warn" title={`${errs} pack${errs === 1 ? "" : "s"} could not be read`}>
          Your role may not be allowed to see them, or the server is busy. Open a pack to see the
          message.
        </Banner>
      )}
      {GROUPS.map((g) => {
        const packs = PACKS.filter((p) => p.group === g.id);
        return (
          <section key={g.id} aria-labelledby={`g-${g.id}`}>
            <h3 id={`g-${g.id}`} className="font-display text-lg">
              {g.label}
            </h3>
            <p className="mb-2 text-xs text-ink/60">{g.blurb}</p>
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {packs.map((p) => {
                const r = rows[p.code];
                return (
                  <li key={p.code}>
                    <button
                      type="button"
                      onClick={() => onOpen(p)}
                      className={`min-h-[44px] w-full border p-3 text-left text-sm hover:border-navy ${tone(r)}`}
                    >
                      <span className="flex items-start justify-between gap-2">
                        <span className="font-medium">{p.title}</span>
                        <span className="text-xs text-ink/50">{p.code}</span>
                      </span>
                      <span className="mt-1 block text-xs text-ink/70">
                        {r
                          ? r.err
                            ? r.err
                            : `${stateWords(r.state)}${r.at ? ` · last run ${when(r.at)}` : " · never run"}`
                          : "Not read yet"}
                      </span>
                      {r && !r.err && r.reason && (
                        <span className="mt-0.5 block text-xs text-ink/55">{r.reason}</span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      <p className="text-xs text-ink/50">
        {asArr<Rec>([]).length === 0
          ? "A pack is “passing” when its last run had no failures and is recent."
          : ""}
      </p>
    </div>
  );
}
