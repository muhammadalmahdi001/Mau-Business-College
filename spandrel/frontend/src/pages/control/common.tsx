// Small building blocks shared by the Control room and Operations screens. Nothing here talks to the server.
import { ReactNode } from "react";
import { fmtNum, fmtPct, titleCase } from "../../lib/format";
import { Alert, Badge, Card } from "../../ui/kit";

/** A plain-language state pill for a verdict such as "healthy", "degraded", "ready". */
export function Verdict({ value }: { value?: string | null }) {
  if (!value) return <Badge kind="mute">Unknown</Badge>;
  const v = value.toLowerCase();
  const kind = /^(healthy|ready|ok|pass|passed|clean|good|compliant|on|green|within_objective)$/.test(v)
    ? "ok"
    : /(down|fail|blocked|not_ready|critical|poor|bad|unhealthy)/.test(v)
      ? "bad"
      : /(degraded|warn|partial|attention|needs|at_risk|yellow|stale)/.test(v)
        ? "warn"
        : "mute";
  return (
    <Badge kind={kind} dot>
      {titleCase(value.replace(/_/g, " "))}
    </Badge>
  );
}

export const pct = (n?: number | null, frac = true) => (n === null || n === undefined ? "—" : fmtPct(n, 1, frac));
export const num = (n?: number | null, d = 0) => (n === null || n === undefined ? "—" : fmtNum(n, d));

/** A card that explains in words what a screen cannot yet show, instead of leaving a blank panel. */
export function Nothing({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Card>
      <div className="col gap-sm" style={{ alignItems: "flex-start" }}>
        <b>{title}</b>
        {children && <div className="muted small">{children}</div>}
      </div>
    </Card>
  );
}

/** Lists findings the server produced, worst first, each with the thing to do about it. */
export function Findings({
  items,
  empty = "Nothing needs attention.",
}: {
  items: { severity?: string; title: ReactNode; body?: ReactNode; action?: ReactNode }[];
  empty?: string;
}) {
  if (!items.length) return <Alert kind="ok">{empty}</Alert>;
  const rank = (s?: string) => ({ critical: 0, high: 0, fail: 0, warning: 1, medium: 1, warn: 1, low: 2, info: 3 })[(s || "").toLowerCase()] ?? 2;
  return (
    <div className="col gap-sm">
      {[...items]
        .sort((a, b) => rank(a.severity) - rank(b.severity))
        .map((f, i) => (
          <Alert
            key={i}
            kind={rank(f.severity) === 0 ? "bad" : rank(f.severity) === 1 ? "warn" : "info"}
            title={f.title}
          >
            {f.body && <div className="small">{f.body}</div>}
            {f.action && <div className="small mt-sm soft">{f.action}</div>}
          </Alert>
        ))}
    </div>
  );
}

/** Time windows people actually choose between. */
export const WINDOWS: { value: string; label: string; days: number }[] = [
  { value: "7", label: "7 days", days: 7 },
  { value: "30", label: "30 days", days: 30 },
  { value: "90", label: "90 days", days: 90 },
];

export function dayLabels(rows?: { day: string; value: number }[]) {
  return (rows || []).map((r) => r.day.slice(5));
}
