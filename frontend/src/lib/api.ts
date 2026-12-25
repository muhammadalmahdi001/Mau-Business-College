import { useEffect, useState } from "react";
import { friendlyError } from "./api-errors";
import { tokenExpired } from "./session";
import { getToken, clearToken, refreshToken } from "./token-store";

export { tokenExpired };

const API_BASE = "/api";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** Drops the token and returns to sign-in, telling the user why. */
export function endSession(reason: "expired" | "revoked" | "signed-out" = "signed-out") {
  clearToken();
  void import("./offline-sync").then((m) => m.clearOfflineData()).catch(() => undefined); // A30 MOB013 — downloaded lessons must not outlive the session
  try {
    localStorage.removeItem("kvbdtc_a11y");
  } catch {
    /* ignore */
  } // A10 — saved accessibility look must not carry over to the next person on a shared device
  window.location.href = reason === "signed-out" ? "/login" : `/login?reason=${reason}`;
}

/** Records the sign-out server-side (audit; "all" also ends every other device), then clears the token. */
export async function signOut(everywhere = false) {
  const token = getToken();
  if (token && !tokenExpired(token)) {
    await fetch(`${API_BASE}/auth/${everywhere ? "logout-all" : "logout"}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => undefined);
  }
  endSession("signed-out");
}

function sessionLost(status: number, code: unknown, hadToken: boolean, path: string) {
  // Only a 401 on an authenticated call means the session is gone; a wrong password on /auth/login is not.
  if (status === 401 && hadToken && !path.startsWith("/auth/login"))
    endSession(code === "SESSION_REVOKED" ? "revoked" : "expired");
}

let stepUpToken: { value: string; until: number } | null = null;
let stepUpAsk: Promise<string | null> | null = null;

/** IAM-022 — a risky action asks the person to prove it is them (authenticator code, or password if they have no authenticator). */
function askStepUp(method: "code" | "password"): Promise<string | null> {
  stepUpAsk ??= new Promise<string | null>((resolve) => {
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, css = "", text = "") => {
      const e = document.createElement(tag);
      if (css) e.style.cssText = css;
      if (text) e.textContent = text;
      return e;
    };
    const overlay = el(
      "div",
      "position:fixed;inset:0;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;z-index:9999",
    );
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "su-t");
    const form = el(
      "form",
      "background:#fff;color:#111;padding:20px;max-width:380px;width:92%;border:1px solid #999",
    );
    const title = el("h2", "font-weight:600;margin:0 0 6px", "Confirm it is you");
    title.id = "su-t";
    const hint = el(
      "p",
      "font-size:14px;margin:0 0 10px",
      method === "code"
        ? "Enter the 6-digit code from your authenticator app."
        : "Enter your password.",
    );
    const label = el(
      "label",
      "display:block;font-size:14px;font-weight:500",
      method === "code" ? "Authenticator code" : "Password",
    );
    label.htmlFor = "su-i";
    const input = el(
      "input",
      "display:block;width:100%;border:1px solid #666;padding:10px;min-height:44px;margin:4px 0",
    );
    input.id = "su-i";
    input.autocomplete = "off";
    input.type = method === "code" ? "text" : "password";
    const err = el("p", "color:#b00;font-size:14px;min-height:18px;margin:0");
    err.setAttribute("role", "alert");
    const row = el("div", "display:flex;gap:8px;justify-content:flex-end;margin-top:8px");
    const cancel = el("button", "min-height:44px;padding:0 14px;border:1px solid #666", "Cancel");
    cancel.type = "button";
    const ok = el("button", "min-height:44px;padding:0 14px;background:#111;color:#fff", "Confirm");
    ok.type = "submit";
    row.append(cancel, ok);
    form.append(title, hint, label, input, err, row);
    overlay.append(form);
    document.body.appendChild(overlay);
    const done = (v: string | null) => {
      overlay.remove();
      resolve(v);
    };
    input.focus();
    cancel.onclick = () => done(null);
    form.onsubmit = async (e) => {
      e.preventDefault();
      const r = await fetch(`${API_BASE}/registry-b12/step-up`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify({ secret: input.value }),
      }).catch(() => null);
      const j = r ? await r.json().catch(() => ({})) : {};
      if (r?.ok && j.stepUpToken) {
        stepUpToken = { value: j.stepUpToken, until: Date.now() + 290_000 };
        done(j.stepUpToken);
      } else err.textContent = j.message ?? "That did not work. Try again.";
    };
  }).finally(() => {
    stepUpAsk = null;
  });
  return stepUpAsk;
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
  retried = false,
): Promise<T> {
  const token = getToken();
  const su: Record<string, string> =
    stepUpToken && stepUpToken.until > Date.now() ? { "X-Step-Up": stepUpToken.value } : {};
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...su,
      ...(init.headers as Record<string, string> | undefined),
    },
  }).catch(() => {
    throw new ApiError(friendlyError(0), 0);
  }); // A21 UX007: offline / server down

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    // IAM-024 — the short-lived token ran out: get a new one with the cookie and try once more
    if (
      res.status === 401 &&
      token &&
      !retried &&
      !path.startsWith("/auth/") &&
      body.code !== "SESSION_REVOKED" &&
      (await refreshToken())
    )
      return apiFetch<T>(path, init, true);
    if (res.status === 403 && body.code === "STEP_UP_REQUIRED" && !retried) {
      const t = await askStepUp(body.method === "code" ? "code" : "password");
      if (t)
        return apiFetch<T>(
          path,
          {
            ...init,
            headers: { ...(init.headers as Record<string, string> | undefined), "X-Step-Up": t },
          },
          true,
        );
      throw new ApiError("That needs you to confirm it is you.", 403);
    }
    sessionLost(res.status, body.code, !!token, path);
    throw new ApiError(friendlyError(res.status, body), res.status);
  }

  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

// EX039 — a couple of report endpoints return a raw CSV/HTML file rather
// than JSON (Content-Disposition: attachment for the CSV, an inline HTML
// page for the results slip). apiFetch() always parses JSON, so it can't be
// reused here — this is the equivalent for a file response, still sending
// the same Bearer token apiFetch does (this app has no cookie session, so a
// plain <a href> to an authenticated route would 401).
export async function apiFetchBlob(path: string): Promise<{ blob: Blob; filename: string | null }> {
  const token = getToken();
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(friendlyError(res.status, body), res.status);
  }
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const match = /filename="([^"]+)"/.exec(disposition);
  return { blob: await res.blob(), filename: match?.[1] ?? null };
}

// Triggers a browser download/open for a blob fetched via apiFetchBlob — a
// CSV downloads, anything else (the results-slip HTML) opens in a new tab.
export function openOrDownloadBlob(blob: Blob, filename: string | null) {
  const url = URL.createObjectURL(blob);
  if (filename) {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// SP002 — real personalized name for the PortalShell header, shared across
// every portal instead of each page hardcoding a placeholder. Cached at
// module level (one fetch per page load, not one per page component) with a
// single in-flight promise so mounting several portal pages in quick
// succession doesn't fire duplicate requests.
export type CurrentUserSummary = { name: string; role: string; department: string | null };
let whoAmICache: CurrentUserSummary | null = null;
let whoAmIInFlight: Promise<CurrentUserSummary> | null = null;

export function useCurrentUserSummary(): CurrentUserSummary {
  const [summary, setSummary] = useState<CurrentUserSummary>(
    whoAmICache ?? { name: "", role: "", department: null },
  );

  useEffect(() => {
    if (whoAmICache) {
      setSummary(whoAmICache);
      return;
    }
    if (!whoAmIInFlight) {
      whoAmIInFlight = apiFetch<CurrentUserSummary>("/me/whoami").catch(() => ({
        name: "User",
        role: "",
        department: null,
      }));
    }
    let cancelled = false;
    whoAmIInFlight.then((result) => {
      whoAmICache = result;
      if (!cancelled) setSummary(result);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return summary;
}

export function useCurrentUserName(): string {
  return useCurrentUserSummary().name;
}

export function getRole(): string | null {
  const token = getToken();
  if (!token) return null;
  try {
    const payload = JSON.parse(atob(token.split(".")[1]));
    return payload.role ?? null;
  } catch {
    return null;
  }
}

// TP007 — upload a lesson media file (video/audio/image/document) with progress.
// The file is sent as the raw request body (see backend routes/media.ts).
export type UploadedMedia = {
  id: string;
  kind: string;
  mimeType: string;
  name: string;
  sizeBytes: number;
  url: string;
  courseId: string | null;
};

const MIME_BY_EXT: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  ogv: "video/ogg",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  oga: "audio/ogg",
  opus: "audio/ogg",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  pdf: "application/pdf",
  zip: "application/zip",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  doc: "application/msword",
  ppt: "application/vnd.ms-powerpoint",
  xls: "application/vnd.ms-excel",
};

export function uploadMedia(
  file: File,
  courseId: string | null,
  onProgress?: (percent: number) => void,
  purpose?: "support",
): Promise<UploadedMedia> {
  // A38 SUP009: purpose "support" lets a learner upload a small supporting file
  return new Promise((resolve, reject) => {
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    const mime = file.type || MIME_BY_EXT[ext] || "application/octet-stream";
    const token = getToken();
    const xhr = new XMLHttpRequest();
    xhr.open(
      "POST",
      `${API_BASE}/media/upload${courseId ? `?courseId=${encodeURIComponent(courseId)}` : purpose ? `?purpose=${purpose}` : ""}`,
    ); // A26: no course = compliance evidence
    xhr.setRequestHeader("Content-Type", mime);
    xhr.setRequestHeader("X-File-Name", encodeURIComponent(file.name));
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.upload.onprogress = (ev) => {
      if (onProgress && ev.lengthComputable) onProgress(Math.round((ev.loaded / ev.total) * 100));
    };
    xhr.onerror = () =>
      reject(
        new ApiError("Network error while uploading. Check your connection and try again.", 0),
      );
    xhr.onload = () => {
      let body: { message?: string } & Partial<UploadedMedia> = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* non-JSON error body (e.g. a proxy limit page) */
      }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(body as UploadedMedia);
      const fallback =
        xhr.status === 413 ? "That file is too large." : `Upload failed (${xhr.status}).`;
      reject(new ApiError(body.message ?? fallback, xhr.status));
    };
    xhr.send(file);
  });
}

// LMS022 — same raw-body XHR upload pattern as uploadMedia, pointed at the
// SCORM route instead. Zips can be large, so this reports progress too.
export function uploadScormPackage(
  file: File,
  lessonId: string,
  onProgress?: (percent: number) => void,
): Promise<{ id: string; launchUrl: string; manifestTitle: string | null }> {
  return new Promise((resolve, reject) => {
    const token = getToken();
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_BASE}/scorm/upload?lessonId=${encodeURIComponent(lessonId)}`);
    xhr.setRequestHeader("Content-Type", "application/zip");
    xhr.setRequestHeader("X-File-Name", encodeURIComponent(file.name));
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.upload.onprogress = (ev) => {
      if (onProgress && ev.lengthComputable) onProgress(Math.round((ev.loaded / ev.total) * 100));
    };
    xhr.onerror = () =>
      reject(
        new ApiError("Network error while uploading. Check your connection and try again.", 0),
      );
    xhr.onload = () => {
      let body: any = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* non-JSON error body */
      }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(body);
      reject(new ApiError(body.message ?? `Upload failed (${xhr.status}).`, xhr.status));
    };
    xhr.send(file);
  });
}

// Batch 70 — KFX-048: send one of these per user action (not per retry) so a double click or retry cannot create two records.
export function newIdempotencyKey(): string {
  const c = globalThis.crypto;
  return c?.randomUUID
    ? c.randomUUID()
    : `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

// Batch 77 — ASG009-016: upload one file of student work for an assignment (raw body, same convention as uploadMedia).
export type AssignmentFile = {
  id: string;
  name: string;
  sizeBytes: number;
  kind: string;
  mimeType: string;
};
export function uploadAssignmentFile(
  assignmentId: string,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<AssignmentFile> {
  return uploadRaw(`/assignments/${encodeURIComponent(assignmentId)}/files`, file, onProgress);
}

// A10 STU033 — practical evidence files for a competency submission (raw body, same convention).
export function uploadEvidenceFile(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<AssignmentFile> {
  return uploadRaw("/competency/evidence/files", file, onProgress);
}
// A23 (PORT004): portfolio evidence uses the same upload endpoint; the open-link route checks the portfolio item instead.
export const uploadPortfolioFile = uploadEvidenceFile;
export async function openPortfolioFile(assetId: string) {
  const f = await apiFetch<{ url: string }>(`/portfolio-review/files/${assetId}/url`);
  window.open(f.url, "_blank", "noopener");
}
export async function openEvidenceFile(assetId: string) {
  const f = await apiFetch<{ url: string }>(`/competency/evidence/files/${assetId}/url`);
  window.open(f.url, "_blank", "noopener");
}

export function uploadFileTo(
  path: string,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<AssignmentFile> {
  return uploadRaw(path, file, onProgress);
}
function uploadRaw(
  path: string,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<AssignmentFile> {
  return new Promise((resolve, reject) => {
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    const mime = file.type || MIME_BY_EXT[ext] || "application/octet-stream";
    const token = getToken();
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_BASE}${path}`);
    xhr.setRequestHeader("Content-Type", mime);
    xhr.setRequestHeader("X-File-Name", encodeURIComponent(file.name));
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.upload.onprogress = (ev) => {
      if (onProgress && ev.lengthComputable) onProgress(Math.round((ev.loaded / ev.total) * 100));
    };
    xhr.onerror = () =>
      reject(
        new ApiError("Network error while uploading. Check your connection and try again.", 0),
      );
    xhr.onload = () => {
      let body: { message?: string } & Partial<AssignmentFile> = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* proxy page */
      }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(body as AssignmentFile);
      reject(new ApiError(body.message ?? `Upload failed (${xhr.status}).`, xhr.status));
    };
    xhr.send(file);
  });
}

// Batch 77 — open a short-lived link to a stored file (submission, feedback, attachment) in a new tab.
export async function openStoredFile(assetId: string) {
  const f = await apiFetch<{ url: string }>(`/assignments/files/${assetId}/url`);
  window.open(f.url, "_blank", "noopener");
}

export async function downloadFrom(path: string, fallbackName: string) {
  const { blob, filename } = await apiFetchBlob(path);
  openOrDownloadBlob(blob, filename ?? fallbackName);
}

export const dateTimeLocalToIso = (v: string) => (v ? new Date(v).toISOString() : null);
export const isoToDateTimeLocal = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
