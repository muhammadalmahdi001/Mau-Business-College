// A40 UX016 — a one-off "start here" card shown on first sign-in, with the guide for the person's role; dismissing it is remembered on the server.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiFetch } from "../../lib/api";
type P = { show: boolean; guide: { href: string; label: string } };
export default function OnboardingPrompt() {
  const [p, setP] = useState<P | null>(null);
  useEffect(() => {
    apiFetch<P>("/registry-ux40/onboarding-prompt")
      .then(setP)
      .catch(() => undefined);
  }, []);
  if (!p?.show) return null;
  const hide = () => {
    setP(null);
    apiFetch("/registry-ux40/onboarding-prompt/dismiss", { method: "POST" }).catch(() => undefined);
  };
  return (
    <aside
      aria-label="Getting started"
      className="mb-4 flex items-center justify-between gap-3 rounded-sm border border-navy/30 bg-navy/5 p-3 text-sm"
    >
      <p>
        Welcome.{" "}
        <Link to={p.guide.href} className="underline">
          {p.guide.label}
        </Link>{" "}
        to find your way around.
      </p>
      <button type="button" onClick={hide} className="text-xs underline">
        Dismiss
      </button>
    </aside>
  );
}
