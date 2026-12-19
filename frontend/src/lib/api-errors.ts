// A21 (UX007, UX015) — one place that turns a failed response into a sentence a person can act on. Pure; no DOM, no imports.
export type ErrorBody = { message?: unknown; error?: unknown; errors?: unknown } | null | undefined;

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** The server's own explanation wins ({message}, or the older {error}); otherwise a plain fallback by status that says what to do next. */
export function friendlyError(status: number, body?: ErrorBody): string {
  const own = text(body?.message) ?? text(body?.error);
  if (own) return own;
  if (status === 0) return "Can't reach the server. Check your connection and try again.";
  if (status === 401) return "Your session has ended. Sign in again to continue.";
  if (status === 403)
    return "You don't have permission to do this. If you think you should, ask an administrator to check your role.";
  if (status === 404) return "We couldn't find that. It may have been removed or moved.";
  if (status === 409)
    return "That conflicts with the current state. Reload the page and try again.";
  if (status === 413) return "That file is too large to upload.";
  if (status === 422 || status === 400)
    return "Some of what you entered isn't valid. Check the form and try again.";
  if (status === 429) return "Too many requests. Wait a minute and try again.";
  if (status >= 500)
    return "Something went wrong on our side. Try again in a moment; if it keeps happening, tell your administrator.";
  return `Request failed (${status}). Try again.`;
}
