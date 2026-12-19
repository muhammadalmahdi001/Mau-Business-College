// A15 (SEC040) — "What I have agreed to": each purpose with its current answer and a way to change it. Changes are dated server-side.
import { useEffect, useState } from "react";
import { PortalSection } from "./Primitives";
import { LoadingState } from "./StateViews";
import { apiFetch } from "../../lib/api";

type Purpose = {
  key: string;
  label: string;
  description: string;
  granted: boolean;
  changedAt: string | null;
  explicit: boolean;
};
type Resp = { noticeVersion?: string; purposes: Purpose[] };

export default function ConsentPanel() {
  const [d, setD] = useState<Purpose[]>();
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState<string>();
  useEffect(() => {
    apiFetch<Resp>("/self/consents")
      .then((r) => setD(r.purposes))
      .catch((e: Error) => setErr(e.message));
  }, []);
  async function toggle(p: Purpose) {
    setBusy(p.key);
    setErr(undefined);
    try {
      const r = await apiFetch<Resp>("/self/consents", {
        method: "PUT",
        body: JSON.stringify({ purpose: p.key, granted: !p.granted }),
      });
      setD(r.purposes);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(undefined);
    }
  }
  return (
    <PortalSection title="My privacy choices">
      {err && (
        <p role="alert" className="mb-2 text-sm text-red-700">
          {err}
        </p>
      )}
      {!d && !err ? (
        <LoadingState />
      ) : (
        <ul className="divide-y divide-line border border-line">
          {d?.map((p) => (
            <li
              key={p.key}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
            >
              <div className="max-w-prose">
                <p className="font-medium">{p.label}</p>
                <p className="text-xs text-ink/60">{p.description}</p>
                <p className="mt-1 text-xs text-ink/50">
                  {p.explicit && p.changedAt
                    ? `Changed ${new Date(p.changedAt).toLocaleDateString("en-KE")}`
                    : "Default setting"}
                </p>
              </div>
              <button
                disabled={busy === p.key}
                onClick={() => toggle(p)}
                aria-pressed={p.granted}
                className="border border-line px-3 py-1 text-xs"
              >
                {p.granted ? "On — turn off" : "Off — turn on"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </PortalSection>
  );
}
