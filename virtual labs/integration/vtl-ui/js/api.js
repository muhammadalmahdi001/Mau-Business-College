// The only door to the lab's API. The gateway allows just these calls; anything else is refused there as well.
import { getToken, endSession } from "./session.js";
const BASE = "/vtl/api/v1";
export class ApiError extends Error {
  constructor(message, status, retryAfter) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}
const plain = (status, msg, retry) => {
  if (status === 401) return "Your session has ended. Sign in again from the platform home.";
  if (status === 403) return "Your role cannot open this.";
  if (status === 429)
    return `You are going a little fast. Try again in ${retry || "a few"} seconds.`;
  if (status === 502 || status === 503 || status === 504)
    return "The Technology Lab cannot be reached right now. Try again in a moment.";
  return msg || "Something went wrong. Try again.";
};
async function call(path, { method = "GET", body } = {}) {
  const t = getToken();
  let r;
  try {
    r = await fetch(BASE + path, {
      method,
      headers: {
        ...(t ? { Authorization: `Bearer ${t}` } : {}),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError("You appear to be offline. Check your connection and try again.", 0);
  }
  let j = null;
  try {
    j = await r.json();
  } catch {
    /* not JSON */
  }
  if (!r.ok) {
    if (r.status === 401) {
      endSession();
      document.dispatchEvent(new CustomEvent("vtl:expired"));
    }
    throw new ApiError(
      plain(r.status, j?.error, r.headers.get("Retry-After")),
      r.status,
      r.headers.get("Retry-After"),
    );
  }
  return j;
}
export const listServices = () => call("/services");
export const runService = (id, input) =>
  call(`/services/${encodeURIComponent(id)}/run`, { method: "POST", body: { input } });
export const listWork = () => call("/workspace");
export const lastWork = async (id) => {
  try {
    return await call(`/workspace/${encodeURIComponent(id)}`);
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
};
