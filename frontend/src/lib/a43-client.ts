// A43 MOB — browser side of the mobile features: an offline action queue (IndexedDB) that syncs when the connection returns, resumable chunked uploads, bandwidth probe, install prompt and app-update check.
// Needs a real browser to run; the server rules behind it are unit-tested (backend/tests/a43-mob-rules.test.ts).
import { apiFetch } from "./api";
import { getToken } from "./token-store";
const API_BASE = "/api";

const DB = "measur-a43";
const STORE = "ops";
const DEVICE_KEY = "measur_device_id";
export const deviceId = () => {
  let d = localStorage.getItem(DEVICE_KEY);
  if (!d) {
    d = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY, d);
  }
  return d;
};
const open = () =>
  new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "opId" });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
const tx = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => {
  const db = await open();
  return new Promise<T>((res, rej) => {
    const t = db.transaction(STORE, mode);
    const rq = f(t.objectStore(STORE));
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
};

export type QueuedOp = {
  opId: string;
  kind:
    | "lesson_complete"
    | "lesson_progress"
    | "note_save"
    | "quiz_answer"
    | "bookmark"
    | "assignment_draft";
  entityId: string;
  payload: Record<string, unknown>;
  at: string;
};
/** Records an action locally first; it is sent now if online, otherwise on the next sync. */
export async function enqueue(
  kind: QueuedOp["kind"],
  entityId: string,
  payload: Record<string, unknown> = {},
) {
  const op: QueuedOp = {
    opId: `${deviceId()}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    kind,
    entityId,
    payload,
    at: new Date().toISOString(),
  };
  await tx("readwrite", (s) => s.put(op));
  if (navigator.onLine) void flush();
  return op.opId;
}
export const pendingCount = () => tx<number>("readonly", (s) => s.count());
let flushing = false;
export async function flush(): Promise<{ sent: number; conflicts: number } | null> {
  if (flushing || !navigator.onLine) return null;
  flushing = true;
  try {
    const ops = await tx<QueuedOp[]>("readonly", (s) => s.getAll());
    if (!ops.length) return { sent: 0, conflicts: 0 };
    for (let i = 0; i < ops.length; i += 200) {
      const batch = ops.slice(i, i + 200);
      const r = await apiFetch<{
        results: { opId: string; status: string }[];
        summary: { conflicts: number };
      }>("/registry-mob43/sync", {
        method: "POST",
        body: JSON.stringify({ deviceId: deviceId(), ops: batch }),
      });
      for (const x of r.results) await tx("readwrite", (s) => s.delete(x.opId));
      window.dispatchEvent(new CustomEvent("measur:synced", { detail: r.summary }));
    }
    return { sent: ops.length, conflicts: 0 };
  } catch {
    return null;
  } finally {
    flushing = false;
  }
}

/** Resumable chunked upload: if the connection drops, calling it again with the same file continues from the first missing chunk. */
export async function uploadFile(
  file: File,
  opts: { purpose?: string; onProgress?: (pct: number) => void } = {},
): Promise<string> {
  const key = `a43up:${file.name}:${file.size}:${file.lastModified}`;
  let uploadId = localStorage.getItem(key);
  let chunkSize = 512 * 1024;
  let chunks = 0;
  let next = 0;
  if (uploadId) {
    try {
      const r = await apiFetch<{
        complete: boolean;
        nextChunk: number | null;
        chunkSize: number;
        chunks: number;
        restartNeeded: boolean;
      }>(`/registry-mob43/uploads/${uploadId}/resume`);
      if (r.restartNeeded) uploadId = null;
      else {
        chunkSize = r.chunkSize;
        chunks = r.chunks;
        next = r.nextChunk ?? chunks;
      }
    } catch {
      uploadId = null;
    }
  }
  if (!uploadId) {
    const s = await apiFetch<{ uploadId: string; chunkSize: number; chunks: number }>(
      "/registry-mob43/uploads",
      {
        method: "POST",
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type || "application/octet-stream",
          totalBytes: file.size,
          purpose: opts.purpose,
        }),
      },
    );
    uploadId = s.uploadId;
    chunkSize = s.chunkSize;
    chunks = s.chunks;
    next = 0;
    localStorage.setItem(key, uploadId);
  }
  const token = getToken();
  for (let i = next; i < chunks; i++) {
    const blob = file.slice(i * chunkSize, Math.min(file.size, (i + 1) * chunkSize));
    let attempt = 0;
    for (;;) {
      try {
        const res = await fetch(`${API_BASE}/registry-mob43/uploads/${uploadId}/chunks/${i}`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/octet-stream",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: blob,
        });
        if (!res.ok && res.status < 500)
          throw new Error((await res.json().catch(() => ({}))).message ?? "Upload failed.");
        if (res.ok) break;
        throw new Error("retry");
      } catch (e) {
        if ((e as Error).message !== "retry" && navigator.onLine) throw e;
        if (++attempt > 6)
          throw new Error(
            "The connection is too weak. Your upload is saved; try again to continue.",
          );
        await new Promise((r) => setTimeout(r, Math.min(30_000, 1000 * 2 ** attempt)));
      }
    }
    opts.onProgress?.(Math.round(((i + 1) / chunks) * 100));
  }
  const done = await apiFetch<{ assetId: string }>(`/registry-mob43/uploads/${uploadId}/complete`, {
    method: "POST",
  });
  localStorage.removeItem(key);
  return done.assetId;
}

/** Downloads a course's offline pack (lessons within the byte budget) into IndexedDB and tells the server what this device holds. */
const PACKS = "packs";
const openPacks = () =>
  new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open(`${DB}-packs`, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(PACKS, { keyPath: "id" });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
export async function downloadPack(
  courseId: string,
  budgetMb = 150,
  onProgress?: (done: number, total: number) => void,
) {
  const m = await apiFetch<{
    items: { id: string; etag: string; bytes: number; title: string }[];
    diff: { add: string[]; update: string[]; remove: string[] };
  }>(
    `/registry-mob43/offline/courses/${courseId}/manifest?deviceId=${deviceId()}&budgetMb=${budgetMb}`,
  );
  const db = await openPacks();
  const todo = m.items.filter((i) => m.diff.add.includes(i.id) || m.diff.update.includes(i.id));
  let n = 0;
  for (const it of todo) {
    const l = await apiFetch<{
      id: string;
      title: string;
      html: string | null;
      mediaUrl: string | null;
      etag: string;
    }>(`/registry-mob43/offline/lessons/${it.id}`);
    await new Promise<void>((res, rej) => {
      const t = db.transaction(PACKS, "readwrite");
      t.objectStore(PACKS).put({ ...l, courseId });
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error);
    });
    onProgress?.(++n, todo.length);
  }
  for (const id of m.diff.remove)
    await new Promise<void>((res) => {
      const t = db.transaction(PACKS, "readwrite");
      t.objectStore(PACKS).delete(id);
      t.oncomplete = () => res();
    });
  await apiFetch(`/registry-mob43/offline/courses/${courseId}/confirm`, {
    method: "POST",
    body: JSON.stringify({
      deviceId: deviceId(),
      items: m.items.map((i) => ({ id: i.id, etag: i.etag, bytes: i.bytes })),
    }),
  });
  return {
    downloaded: todo.length,
    kept: m.items.length - todo.length,
    removed: m.diff.remove.length,
  };
}
export async function offlineLesson(id: string) {
  const db = await openPacks();
  return new Promise<{ id: string; title: string; html: string | null } | undefined>((res) => {
    const r = db.transaction(PACKS).objectStore(PACKS).get(id);
    r.onsuccess = () => res(r.result);
    r.onerror = () => res(undefined);
  });
}

/** Rough download speed in kbps from a small known file; used to choose low-bandwidth modes. */
export async function probeBandwidthKbps(url = "/favicon.ico"): Promise<number | null> {
  try {
    const t0 = performance.now();
    const r = await fetch(`${url}?probe=${Date.now()}`, { cache: "no-store" });
    const b = await r.blob();
    const s = (performance.now() - t0) / 1000;
    return s > 0 ? Math.round((b.size * 8) / 1000 / s) : null;
  } catch {
    return null;
  }
}
export const connectionHints = () => {
  const c = (
    navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } }
  ).connection;
  return {
    saveData: !!c?.saveData,
    effective: c?.effectiveType,
    dpr: window.devicePixelRatio || 1,
  };
};

/* Install prompt (Add to Home screen) and update check */
let deferred:
  | (Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> })
  | null = null;
export const canInstall = () => !!deferred;
export async function promptInstall() {
  if (!deferred) return "unavailable";
  await deferred.prompt();
  const c = await deferred.userChoice;
  deferred = null;
  return c.outcome;
}
export const APP_VERSION =
  (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_APP_VERSION ?? "1.0.0";
export async function checkForUpdate() {
  try {
    const r = await fetch(
      `${API_BASE}/registry-mob43/app/version?installed=${encodeURIComponent(APP_VERSION)}`,
    );
    return (await r.json()) as {
      updateAvailable: boolean;
      mustUpdate: boolean;
      latest: string;
      notes: string | null;
      message: string;
    };
  } catch {
    return null;
  }
}

/** Call once at start-up. */
export function startA43Client() {
  window.addEventListener("online", () => {
    void flush();
  });
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as never;
    window.dispatchEvent(new Event("measur:installable"));
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
  });
  void flush();
  void checkForUpdate().then((u) => {
    if (u?.updateAvailable) window.dispatchEvent(new CustomEvent("measur:update", { detail: u }));
  });
}
