// A43 MOB023/024 — "Install the app" and "A new version is ready" strips. Rendered once from main.tsx; they appear only when the browser offers an install or the server reports a newer version.
import { useEffect, useState } from "react";
import { canInstall, promptInstall } from "../lib/a43-client";

export default function A43Banners() {
  const [install, setInstall] = useState(canInstall());
  const [update, setUpdate] = useState<{
    mustUpdate: boolean;
    message: string;
    notes: string | null;
  } | null>(null);
  useEffect(() => {
    const a = () => setInstall(canInstall());
    const b = (e: Event) => setUpdate((e as CustomEvent).detail);
    window.addEventListener("measur:installable", a);
    window.addEventListener("measur:update", b);
    return () => {
      window.removeEventListener("measur:installable", a);
      window.removeEventListener("measur:update", b);
    };
  }, []);
  if (!install && !update) return null;
  return (
    <div
      role="region"
      aria-label="App notices"
      className="fixed inset-x-0 bottom-0 z-50 space-y-1 p-2 text-sm"
    >
      {install && (
        <div className="flex items-center justify-between gap-3 rounded border border-line bg-white p-3 shadow">
          <span>
            Install MAU Business College on your phone for faster access and offline lessons.
          </span>
          <button
            type="button"
            className="btn-primary"
            onClick={() => void promptInstall().then(() => setInstall(false))}
          >
            Install
          </button>
        </div>
      )}
      {update && (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 rounded border p-3 shadow ${update.mustUpdate ? "border-red-700 bg-red-50" : "border-line bg-white"}`}
        >
          <span>
            {update.message}
            {update.notes ? ` ${update.notes}` : ""}
          </span>
          <button type="button" className="btn-primary" onClick={() => location.reload()}>
            Reload
          </button>
        </div>
      )}
    </div>
  );
}
