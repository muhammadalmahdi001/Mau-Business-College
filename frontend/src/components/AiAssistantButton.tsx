import { getRole } from "../lib/api";

// Spandrel AI assistant. It runs as its own service so it stays reachable when this portal is down.
const SPANDREL_URL =
  (import.meta.env.VITE_SPANDREL_URL as string | undefined) || "https://spandrel.onrender.com";

// Spandrel sign-in is currently set up for the super administrator only. Add roles here once
// portal single sign-on for them is switched on in Spandrel.
const ROLES_WITH_ACCESS = new Set(["SUPER_ADMIN"]);

export default function AiAssistantButton() {
  const role = getRole();
  if (!role || !ROLES_WITH_ACCESS.has(role)) return null;
  return (
    <a
      href={`${SPANDREL_URL}/login.html`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Open the AI assistant in a new tab"
      className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full bg-navy px-4 py-3 text-sm font-semibold text-white shadow-lg hover:bg-navy-dark focus:outline-none focus:ring-2 focus:ring-offset-2"
    >
      <span aria-hidden="true">✨</span>
      AI Assistant
    </a>
  );
}
