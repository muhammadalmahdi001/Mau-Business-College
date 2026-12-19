// A15 (SEC054, PRV010) — deployment security checks and the data-retention schedule, read-only.
import { useEffect, useState } from "react";
import { PortalSection, Badge } from "./Primitives";
import { LoadingState } from "./StateViews";
import { apiFetch } from "../../lib/api";

type Check = { key: string; level: "pass" | "warn" | "fail"; message: string };
type PolicyItem = { key: string; label: string; value: string; source: string; envVar: string };
type Rule = {
  key: string;
  label: string;
  days: number | null;
  action: "purged" | "kept";
  reason: string;
};
const tone = (l: string) =>
  (l === "pass" ? "ok" : l === "warn" ? "warn" : "danger") as "ok" | "warn" | "danger";

export function SecurityConfigPanel() {
  const [d, setD] = useState<{ overall: string; checks: Check[]; policy?: PolicyItem[] }>();
  const [err, setErr] = useState<string>();
  useEffect(() => {
    apiFetch<{ overall: string; checks: Check[]; policy?: PolicyItem[] }>("/ops/security-config")
      .then(setD)
      .catch((e: Error) => setErr(e.message));
  }, []);
  return (
    <PortalSection title="Deployment security checks">
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
      {!d && !err ? (
        <LoadingState />
      ) : (
        <>
          <p className="mb-2 text-sm">
            Overall: <Badge tone={tone(d!.overall)}>{d!.overall}</Badge>
          </p>
          <ul className="divide-y divide-line">
            {d?.checks.map((c) => (
              <li key={c.key} className="flex items-start justify-between gap-3 py-2 text-sm">
                <span>
                  <span className="font-mono text-xs">{c.key}</span> — {c.message}
                </span>
                <Badge tone={tone(c.level)}>{c.level}</Badge>
              </li>
            ))}
          </ul>
        </>
      )}
    </PortalSection>
  );
}

export function RetentionSchedulePanel() {
  const [d, setD] = useState<{ rules: Rule[]; note: string }>();
  const [err, setErr] = useState<string>();
  useEffect(() => {
    apiFetch<{ rules: Rule[]; note: string }>("/ops/retention-schedule")
      .then(setD)
      .catch((e: Error) => setErr(e.message));
  }, []);
  return (
    <PortalSection title="Data retention schedule">
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
      {!d && !err ? (
        <LoadingState />
      ) : (
        <>
          <ul className="divide-y divide-line">
            {d?.rules.map((r) => (
              <li key={r.key} className="py-2 text-sm">
                <strong>{r.label}</strong> —{" "}
                {r.action === "purged" ? `removed after ${r.days} day(s)` : "kept"}
                <p className="text-xs text-ink/60">{r.reason}</p>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-ink/60">{d?.note}</p>
        </>
      )}
    </PortalSection>
  );
}
