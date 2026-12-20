import { ApiError, plainOf, post, request, type PlainError } from "./api";

/**
 * Evidence is saved on the device first, then sent in resumable pieces. Closing the tab, losing signal or a failed piece never loses the file:
 * the next attempt asks the server which byte ranges are missing and sends only those.
 */
export interface CommitMeta {
  title: string;
  criterionIds: string[];
  altText?: string;
  contribution?: string;
  collectedAt?: string;
  replaces?: string;
  reflection?: string;
}
export type UploadStatus = "saved" | "sending" | "paused" | "failed" | "done";
export interface PendingUpload {
  id: string;
  name: string;
  mime: string;
  size: number;
  meta: CommitMeta;
  status: UploadStatus;
  sentBytes: number;
  createdAt: string;
  error?: PlainError;
  evidenceId?: string;
  blob?: Blob;
  ownerId: string;
}

const DB = "poe-offline";
const STORE = "uploads";
const memory = new Map<string, PendingUpload>();
let dbp: Promise<IDBDatabase | null> | null = null;
function db(): Promise<IDBDatabase | null> {
  if (dbp) return dbp;
  dbp = new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
      r.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbp;
}
async function tx<T>(
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T | undefined> {
  const d = await db();
  if (!d) return undefined;
  return new Promise((ok) => {
    try {
      const r = fn(d.transaction(STORE, mode).objectStore(STORE));
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ok(undefined);
    } catch {
      ok(undefined);
    }
  });
}
async function put(u: PendingUpload) {
  memory.set(u.id, u);
  await tx("readwrite", (s) => s.put(u));
  emit();
}
async function remove(id: string) {
  memory.delete(id);
  await tx("readwrite", (s) => s.delete(id));
  emit();
}
export async function listPending(ownerId: string): Promise<PendingUpload[]> {
  const stored = ((await tx("readonly", (s) => s.getAll())) as PendingUpload[] | undefined) ?? [];
  for (const u of stored) if (!memory.has(u.id)) memory.set(u.id, u);
  return [...memory.values()]
    .filter((u) => u.ownerId === ownerId && u.status !== "done")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

const subs = new Set<() => void>();
function emit() {
  subs.forEach((f) => f());
}
export function subscribe(fn: () => void) {
  subs.add(fn);
  return () => {
    subs.delete(fn);
  };
}
export const snapshot = (ownerId: string) =>
  [...memory.values()]
    .filter((u) => u.ownerId === ownerId && u.status !== "done")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

const hex = (b: ArrayBuffer) =>
  [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
async function sha256(b: Blob): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", await b.arrayBuffer()));
}
const newId = () =>
  "u" +
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => x.toString(36).padStart(2, "0"))
    .join("")
    .slice(0, 20);

/** Saves the file and the details on this device and starts sending. Returns at once, so the person can carry on. */
export async function enqueue(
  ownerId: string,
  file: File | Blob,
  name: string,
  meta: CommitMeta,
): Promise<PendingUpload> {
  const u: PendingUpload = {
    id: newId(),
    ownerId,
    name,
    mime: (file as File).type || "application/octet-stream",
    size: file.size,
    meta,
    status: "saved",
    sentBytes: 0,
    createdAt: new Date().toISOString(),
    blob: file,
  };
  await put(u);
  void run(ownerId);
  return u;
}
export async function discard(id: string) {
  await remove(id);
}
export async function retry(ownerId: string, id: string) {
  const u = memory.get(id);
  if (!u) return;
  await put({ ...u, status: "saved", error: undefined });
  void run(ownerId);
}

type Range = { from: number; to: number };
let running = false;
/** Sends everything saved for this person, one file at a time, in order. Safe to call often: a second call while one is running does nothing. */
export async function run(ownerId: string): Promise<void> {
  if (running) return;
  running = true;
  try {
    await listPending(ownerId);
    for (const u of snapshot(ownerId).filter(
      (x) => x.status === "saved" || x.status === "paused" || x.status === "sending",
    )) {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        await put({ ...u, status: "paused" });
        break;
      }
      const ok = await sendOne(u);
      if (!ok) {
        if (typeof navigator !== "undefined" && navigator.onLine === false) break;
      }
    }
  } finally {
    running = false;
  }
}

async function sendOne(u0: PendingUpload): Promise<boolean> {
  let u: PendingUpload = { ...u0, status: "sending", error: undefined };
  await put(u);
  try {
    const blob = u.blob;
    if (!blob)
      throw new ApiError(0, {
        title: "This file is no longer on this device",
        why: "It was cleared from the browser’s storage.",
        next: "Add it again.",
        reference: "",
        code: "lost",
      });
    const started = await post<{ id: string; missing: Range[]; chunkSize: number }>(
      "/uploads/start",
      { id: u.id, filename: u.name, mime: u.mime, totalBytes: u.size },
    );
    let missing = started.missing;
    const chunk = started.chunkSize;
    let sent = u.size - missing.reduce((n, m) => n + (m.to - m.from), 0);
    u = { ...u, sentBytes: sent };
    await put(u);
    for (const m of missing) {
      for (let off = m.from; off < m.to; off += chunk) {
        const part = blob.slice(off, Math.min(off + chunk, m.to));
        const h = await sha256(part);
        await sendChunk(u.id, off, h, part);
        sent += part.size;
        u = { ...u, sentBytes: sent };
        await put(u);
      }
    }
    const fin = await post<{ complete: boolean; sha256?: string }>(`/uploads/${u.id}/finish`, {
      sha256: await sha256(blob),
    });
    if (!fin.complete)
      throw new ApiError(0, {
        title: "The file did not arrive in full",
        why: "Some of it went missing on the way.",
        next: "We will try again.",
        reference: "",
        code: "incomplete",
      });
    const res = await post<{
      ok: boolean;
      evidenceId?: string;
      problems?: Array<{ code: string; message: string }>;
    }>(`/uploads/${u.id}/commit`, { ...u.meta });
    if (!res.ok) {
      await put({
        ...u,
        status: "failed",
        error: {
          title: "We could not add this file",
          why: res.problems?.[0]?.message ?? "The file was not accepted.",
          next: "Check the file and add it again. A clear photo or a standard document works best.",
          reference: "",
          code: res.problems?.[0]?.code ?? "rejected",
        },
      });
      return false;
    }
    await put({ ...u, status: "done", evidenceId: res.evidenceId, blob: undefined });
    await remove(u.id);
    done.forEach((f) => f({ ...u, status: "done", evidenceId: res.evidenceId }));
    return true;
  } catch (e) {
    const off = e instanceof ApiError && e.offline;
    const retryable = off || (e instanceof ApiError && e.status >= 500);
    await put({
      ...u,
      status: retryable ? "paused" : "failed",
      error: retryable ? undefined : plainOf(e),
    });
    return false;
  }
}
async function sendChunk(id: string, offset: number, hash: string, part: Blob) {
  await request(`/api/poe/uploads/${id}/chunk`, {
    method: "PUT",
    raw: part,
    headers: {
      "X-Chunk-Offset": String(offset),
      "X-Chunk-Sha256": hash,
      "Content-Type": "application/octet-stream",
    },
    retries: 3,
  });
}
const done = new Set<(u: PendingUpload) => void>();
/** Called each time a saved item reaches the portfolio, so screens can refresh. */
export function onUploaded(fn: (u: PendingUpload) => void) {
  done.add(fn);
  return () => {
    done.delete(fn);
  };
}

/** Starts sending again whenever the connection returns. */
export function watchConnection(ownerId: string): () => void {
  const on = () => void run(ownerId);
  window.addEventListener("online", on);
  void run(ownerId);
  const t = window.setInterval(() => {
    if (navigator.onLine !== false) void run(ownerId);
  }, 30_000);
  return () => {
    window.removeEventListener("online", on);
    window.clearInterval(t);
  };
}
