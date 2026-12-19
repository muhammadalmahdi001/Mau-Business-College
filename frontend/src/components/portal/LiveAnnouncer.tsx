// A40 UX023 — reads new notifications aloud to screen-reader users: urgent ones (deadlines, exams, security) through an assertive live region, the rest politely. Polls /registry-ux40/announcements every minute and never repeats an item.
import { useEffect, useRef, useState } from "react";
import { apiFetch } from "../../lib/api";
import { getToken } from "../../lib/token-store";
type A = { id: string; politeness: "assertive" | "polite"; text: string };
export default function LiveAnnouncer() {
  const [polite, setPolite] = useState(""),
    [assertive, setAssertive] = useState(""),
    seen = useRef(new Set<string>());
  useEffect(() => {
    if (!getToken()) return;
    let first = true;
    const poll = () =>
      apiFetch<A[]>("/registry-ux40/announcements")
        .then((list) => {
          const fresh = list.filter((a) => !seen.current.has(a.id));
          fresh.forEach((a) => seen.current.add(a.id));
          if (first) {
            first = false;
            return;
          }
          const u = fresh.filter((a) => a.politeness === "assertive"),
            p = fresh.filter((a) => a.politeness === "polite");
          if (u.length) setAssertive(u.map((a) => a.text).join(" "));
          if (p.length) setPolite(p.map((a) => a.text).join(" "));
        })
        .catch(() => undefined);
    void poll();
    const id = window.setInterval(poll, 60_000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {polite}
      </div>
      <div className="sr-only" role="alert" aria-live="assertive" aria-atomic="true">
        {assertive}
      </div>
    </>
  );
}
