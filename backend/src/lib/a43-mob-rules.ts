// A43 MOB — pure mobile/offline rules (no database): ETags, chunked uploads, offline pack planning, sync ordering and conflict resolution, media variants, deferred loading, PWA manifest, update decisions, evidence checks.
import { createHash } from "node:crypto";
export const etagOf = (v: unknown) =>
  `W/"${createHash("sha1").update(JSON.stringify(v)).digest("hex").slice(0, 16)}"`;
export const compact = <T extends Record<string, unknown>>(o: T, keep: (keyof T)[]) =>
  Object.fromEntries(
    keep.filter((k) => o[k] !== undefined && o[k] !== null).map((k) => [k, o[k]]),
  ) as Partial<T>;

/* ---------- MOB011/018 chunked, resumable uploads ---------- */
export const UPLOAD_LIMITS = {
  maxBytes: 200 * 1_048_576,
  minChunk: 64 * 1024,
  maxChunk: 5 * 1_048_576,
  ttlHours: 48,
};
export const UPLOAD_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "video/mp4",
  "video/quicktime",
  "audio/mpeg",
  "audio/mp4",
  "audio/webm",
  "application/pdf",
  "text/plain",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/zip",
];
export function uploadPlan(
  totalBytes: number,
  mimeType: string,
  chunkSize?: number,
): { ok: boolean; problems: string[]; chunkSize: number; chunks: number } {
  const p: string[] = [];
  if (!UPLOAD_TYPES.includes(mimeType)) p.push("That file type is not accepted.");
  if (totalBytes <= 0) p.push("The file is empty.");
  if (totalBytes > UPLOAD_LIMITS.maxBytes)
    p.push(`Files are limited to ${UPLOAD_LIMITS.maxBytes / 1_048_576} MB.`);
  const size = Math.min(
    Math.max(
      chunkSize ?? (totalBytes > 50 * 1_048_576 ? 2 * 1_048_576 : 512 * 1024),
      UPLOAD_LIMITS.minChunk,
    ),
    UPLOAD_LIMITS.maxChunk,
  );
  return {
    ok: p.length === 0,
    problems: p,
    chunkSize: size,
    chunks: Math.max(1, Math.ceil(totalBytes / size)),
  };
}
export const missingChunks = (received: number[], chunks: number) => {
  const have = new Set(received);
  const out: number[] = [];
  for (let i = 0; i < chunks; i++) if (!have.has(i)) out.push(i);
  return out;
};
export const chunkProblem = (
  index: number,
  chunks: number,
  length: number,
  chunkSize: number,
  totalBytes: number,
): string | null => {
  if (!Number.isInteger(index) || index < 0 || index >= chunks)
    return "That chunk number is outside the file.";
  const expected = index === chunks - 1 ? totalBytes - chunkSize * (chunks - 1) : chunkSize;
  return length === expected
    ? null
    : `Chunk ${index} should be ${expected} bytes but was ${length}.`;
};
export const resumeAdvice = (
  received: number[],
  chunks: number,
  expiresAt: Date,
  now = new Date(),
) => {
  const miss = missingChunks(received, chunks);
  return {
    complete: miss.length === 0,
    nextChunk: miss[0] ?? null,
    missing: miss.length,
    percent: Math.round(((chunks - miss.length) / chunks) * 100),
    expired: expiresAt <= now,
    retryAfterMs: 0,
  };
};
export const backoffMs = (attempt: number, base = 1000, cap = 60_000) =>
  Math.min(cap, base * 2 ** Math.min(attempt, 10)) + (attempt % 3) * 137;

/* ---------- MOB012 camera evidence ---------- */
export function evidenceProblems(
  e: {
    capturedAt: Date;
    mimeType: string;
    latitude?: number | null;
    longitude?: number | null;
    bytes: number;
  },
  now = new Date(),
): string[] {
  const p: string[] = [];
  if (!e.mimeType.startsWith("image/") && !e.mimeType.startsWith("video/"))
    p.push("Evidence must be a photo or a video.");
  if (e.capturedAt.getTime() > now.getTime() + 5 * 60_000)
    p.push("The capture time is in the future; check the phone's clock.");
  if (now.getTime() - e.capturedAt.getTime() > 14 * 86_400_000)
    p.push("This was captured over 14 days ago; capture it again or explain to your trainer.");
  if ((e.latitude == null) !== (e.longitude == null))
    p.push("Location needs both latitude and longitude.");
  if (e.latitude != null && (Math.abs(e.latitude) > 90 || Math.abs(e.longitude ?? 0) > 180))
    p.push("The location is not valid.");
  if (e.bytes > UPLOAD_LIMITS.maxBytes) p.push("The file is too large.");
  return p;
}

/* ---------- MOB014 offline pack ---------- */
export type PackItem = {
  id: string;
  kind: "lesson" | "resource" | "quiz" | "assignment";
  title: string;
  bytes: number;
  priority: number;
  updatedAt: Date;
  offlineOk: boolean;
};
export function planPack(items: PackItem[], budgetBytes: number) {
  const eligible = items
    .filter((i) => i.offlineOk)
    .sort((a, b) => a.priority - b.priority || a.bytes - b.bytes);
  const chosen: PackItem[] = [];
  let used = 0;
  const skipped: { id: string; title: string; reason: string }[] = items
    .filter((i) => !i.offlineOk)
    .map((i) => ({
      id: i.id,
      title: i.title,
      reason: "Needs an internet connection (live or interactive content).",
    }));
  for (const i of eligible) {
    if (used + i.bytes <= budgetBytes) {
      chosen.push(i);
      used += i.bytes;
    } else
      skipped.push({
        id: i.id,
        title: i.title,
        reason: "Not enough space in the download budget.",
      });
  }
  return { chosen, skipped, bytes: used, budgetBytes };
}
export function packDiff(old: { id: string; etag: string }[], now: { id: string; etag: string }[]) {
  const o = new Map(old.map((x) => [x.id, x.etag]));
  const n = new Map(now.map((x) => [x.id, x.etag]));
  return {
    add: now.filter((x) => !o.has(x.id)).map((x) => x.id),
    update: now.filter((x) => o.has(x.id) && o.get(x.id) !== x.etag).map((x) => x.id),
    remove: old.filter((x) => !n.has(x.id)).map((x) => x.id),
  };
}

/* ---------- MOB015/016/017 offline progress, sync, conflicts ---------- */
export type SyncOp = {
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
  clientAt: Date;
};
export const SYNC_KINDS = [
  "lesson_complete",
  "lesson_progress",
  "note_save",
  "quiz_answer",
  "bookmark",
  "assignment_draft",
] as const;
export function orderOps(ops: SyncOp[]): SyncOp[] {
  return [...ops].sort(
    (a, b) => a.clientAt.getTime() - b.clientAt.getTime() || a.opId.localeCompare(b.opId),
  );
}
export function opProblems(o: SyncOp, now = new Date()): string | null {
  if (!SYNC_KINDS.includes(o.kind)) return "Unknown action.";
  if (!o.opId || o.opId.length > 80) return "Missing action id.";
  if (!o.entityId) return "Missing item id.";
  if (o.clientAt.getTime() > now.getTime() + 10 * 60_000)
    return "The phone's clock is ahead; fix the time and sync again.";
  if (now.getTime() - o.clientAt.getTime() > 60 * 86_400_000)
    return "This action is more than 60 days old and was dropped.";
  return null;
}
export type Resolution = {
  winner: "client" | "server" | "merged";
  value: unknown;
  reason: string;
  conflict: boolean;
};
export function resolveConflict(
  kind: SyncOp["kind"],
  client: { value: unknown; at: Date },
  server: { value: unknown; at: Date | null },
): Resolution {
  if (!server.at)
    return {
      winner: "client",
      value: client.value,
      reason: "Nothing on the server yet.",
      conflict: false,
    };
  if (JSON.stringify(client.value) === JSON.stringify(server.value))
    return {
      winner: "server",
      value: server.value,
      reason: "Same on both sides.",
      conflict: false,
    };
  if (kind === "lesson_complete")
    return {
      winner: "merged",
      value: true,
      reason: "Completion is never undone by an older device.",
      conflict: false,
    };
  if (kind === "lesson_progress") {
    const c = Number(client.value),
      s = Number(server.value);
    return {
      winner: c >= s ? "client" : "server",
      value: Math.max(c, s),
      reason: "Progress only moves forward.",
      conflict: false,
    };
  }
  if (kind === "bookmark")
    return {
      winner: "merged",
      value: client.value,
      reason: "Bookmarks are added from both devices.",
      conflict: false,
    };
  if (kind === "note_save") {
    const a = String(server.value ?? ""),
      b = String(client.value ?? "");
    if (a.includes(b))
      return {
        winner: "server",
        value: a,
        reason: "The server note already contains this text.",
        conflict: false,
      };
    if (b.includes(a))
      return {
        winner: "client",
        value: b,
        reason: "Your note extends the saved one.",
        conflict: false,
      };
    return {
      winner: "merged",
      value: `${a}\n\n--- from your phone (${client.at.toISOString().slice(0, 16)}) ---\n${b}`,
      reason: "Both versions kept; please tidy the note.",
      conflict: true,
    };
  }
  if (kind === "quiz_answer" || kind === "assignment_draft")
    return client.at > server.at
      ? {
          winner: "client",
          value: client.value,
          reason: "Your phone's answer is newer.",
          conflict: true,
        }
      : {
          winner: "server",
          value: server.value,
          reason: "A newer answer was saved from another device.",
          conflict: true,
        };
  return { winner: "server", value: server.value, reason: "Server copy kept.", conflict: true };
}
export function mergeProgress(local: Record<string, number>, remote: Record<string, number>) {
  const out: Record<string, number> = { ...remote };
  for (const [k, v] of Object.entries(local)) out[k] = Math.max(out[k] ?? 0, v);
  return out;
}
export const syncSummary = (rs: { status: string }[]) => ({
  applied: rs.filter((r) => r.status === "applied").length,
  duplicates: rs.filter((r) => r.status === "duplicate").length,
  conflicts: rs.filter((r) => r.status === "conflict").length,
  rejected: rs.filter((r) => r.status === "rejected").length,
});

/* ---------- MOB019 interrupted assessments ---------- */
export function mergeAttempt(
  server: { answers: Record<string, unknown>; savedAt: Date; currentIndex: number } | null,
  local: { answers: Record<string, unknown>; savedAt: Date; currentIndex: number },
  locked: string[] = [],
) {
  if (!server)
    return {
      answers: local.answers,
      currentIndex: local.currentIndex,
      kept: [] as string[],
      conflicts: [] as string[],
    };
  const answers = { ...server.answers };
  const conflicts: string[] = [];
  for (const [q, v] of Object.entries(local.answers)) {
    if (locked.includes(q)) {
      conflicts.push(q);
      continue;
    }
    if (!(q in answers) || local.savedAt >= server.savedAt) answers[q] = v;
    else if (JSON.stringify(answers[q]) !== JSON.stringify(v)) conflicts.push(q);
  }
  return {
    answers,
    currentIndex: Math.max(server.currentIndex, local.currentIndex),
    kept: Object.keys(answers),
    conflicts,
  };
}
export function timeLeftAfterInterruption(
  endsAt: Date,
  lastSeen: Date,
  now: Date,
  pausePolicy: "keep_running" | "grace",
  graceSec = 120,
) {
  const real = Math.max(0, Math.floor((endsAt.getTime() - now.getTime()) / 1000));
  if (pausePolicy === "keep_running") return { remainingSeconds: real, credited: 0 };
  const gone = Math.max(0, Math.floor((now.getTime() - lastSeen.getTime()) / 1000));
  const credit = Math.min(graceSec, gone);
  return { remainingSeconds: real + credit, credited: credit };
}

/* ---------- MOB021/022 media optimisation and deferred loading ---------- */
export const WIDTHS = [240, 480, 720, 1080, 1440];
export function imageVariants(
  origW: number,
  origH: number,
  opts: { dpr?: number; saveData?: boolean; effective?: string } = {},
) {
  const cap =
    opts.saveData || opts.effective === "2g" || opts.effective === "slow-2g"
      ? 480
      : opts.effective === "3g"
        ? 720
        : 1440;
  const widths = WIDTHS.filter((w) => w <= Math.max(origW, 240) && w <= cap);
  const list = (widths.length ? widths : [240]).map((w) => ({
    width: w,
    height: Math.round((origH / origW) * w),
    format: "webp",
    quality: opts.saveData ? 55 : 72,
  }));
  const want = Math.min(cap, Math.ceil((opts.dpr ?? 1) * 360));
  const pick = list.find((v) => v.width >= want) ?? list[list.length - 1];
  return {
    variants: list,
    pick,
    srcset: list.map((v) => `{url}?w=${v.width} ${v.width}w`).join(", "),
    sizes: "(max-width: 600px) 100vw, 600px",
  };
}
export const estimateSavings = (origBytes: number, w: number, origW: number) => {
  const ratio = Math.min(1, (w * w) / (origW * origW));
  const est = Math.round(origBytes * ratio * 0.55);
  return {
    estimatedBytes: est,
    savedPercent: Math.max(0, Math.round((1 - est / origBytes) * 100)),
  };
};
export type MediaNode = {
  id: string;
  kind: "image" | "video" | "audio" | "iframe" | "document";
  bytes: number;
  aboveFold: boolean;
  position: number;
};
export function loadingPlan(nodes: MediaNode[], conn: { saveData?: boolean; effective?: string }) {
  const slow = conn.saveData || conn.effective === "2g" || conn.effective === "slow-2g";
  return nodes.map((n) => {
    const eager = n.aboveFold && n.kind === "image" && n.bytes < 400_000;
    const strategy = eager
      ? "eager"
      : n.kind === "video" || n.kind === "audio"
        ? slow
          ? "on_tap"
          : "lazy_metadata"
        : n.kind === "iframe"
          ? "on_tap"
          : "lazy";
    return {
      id: n.id,
      strategy,
      placeholder: n.kind === "image" ? "blur" : "poster",
      preloadMargin: strategy === "lazy" ? (slow ? 100 : 400) : 0,
      note:
        slow && n.bytes > 1_000_000
          ? "Large: ask before downloading on a slow connection."
          : undefined,
    };
  });
}

/* ---------- MOB023/024 PWA ---------- */
export function webManifest(o: {
  name: string;
  shortName: string;
  themeColor: string;
  backgroundColor: string;
  startUrl?: string;
  icons: { src: string; sizes: string; type: string; purpose?: string }[];
}) {
  return {
    name: o.name,
    short_name: o.shortName.slice(0, 12),
    start_url: o.startUrl ?? "/?source=pwa",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    theme_color: o.themeColor,
    background_color: o.backgroundColor,
    lang: "en",
    categories: ["education"],
    icons: o.icons,
    shortcuts: [
      { name: "My courses", url: "/student/courses" },
      { name: "Live classes", url: "/student/live" },
      { name: "Notifications", url: "/student/notifications" },
    ],
  };
}
export function manifestProblems(m: ReturnType<typeof webManifest>): string[] {
  const p: string[] = [];
  if (!m.name || !m.short_name) p.push("Name and short name are required.");
  if (!/^#[0-9a-f]{6}$/i.test(m.theme_color)) p.push("Theme colour must be like #0b3d91.");
  if (!m.icons.some((i) => i.sizes === "192x192")) p.push("Add a 192x192 icon.");
  if (!m.icons.some((i) => i.sizes === "512x512")) p.push("Add a 512x512 icon.");
  if (!m.icons.some((i) => i.purpose?.includes("maskable")))
    p.push("Add a maskable icon so Android does not crop it badly.");
  return p;
}
export function serviceWorkerSource(version: string, precache: string[]) {
  return `// MEASUR service worker ${version}\nconst V="measur-${version}",PRE=${JSON.stringify(precache)};\nself.addEventListener("install",e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(PRE)).then(()=>self.skipWaiting()))});\nself.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith("measur-")&&x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});\nself.addEventListener("message",e=>{if(e.data==="SKIP_WAITING")self.skipWaiting()});\nself.addEventListener("fetch",e=>{const u=new URL(e.request.url);if(e.request.method!=="GET"||u.pathname.startsWith("/api/"))return;e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request).then(res=>{if(res.ok&&u.origin===location.origin){const c=res.clone();caches.open(V).then(x=>x.put(e.request,c))}return res}).catch(()=>caches.match("/offline.html"))))});\n`;
}
const parts = (v: string) => v.split(".").map((x) => parseInt(x, 10) || 0);
export const compareVersions = (a: string, b: string) => {
  const x = parts(a),
    y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
};
export function updateDecision(
  installed: string,
  latest: { version: string; minSupported: string; forced: boolean; notes: string },
) {
  const behind = compareVersions(installed, latest.version) < 0;
  const unsupported = compareVersions(installed, latest.minSupported) < 0;
  return {
    updateAvailable: behind,
    mustUpdate: unsupported || (behind && latest.forced),
    latest: latest.version,
    notes: behind ? latest.notes : null,
    message: unsupported
      ? "This version is no longer supported. Update to continue."
      : behind
        ? latest.forced
          ? "An important update is required."
          : "A new version is ready."
        : "You have the latest version.",
  };
}

/* ---------- MOB008 notification feed ---------- */
export function groupNotifications<
  T extends { id: string; title: string; createdAt: Date; readAt: Date | null },
>(rows: T[], now = new Date()) {
  const day = (d: Date) => Math.floor((now.getTime() - d.getTime()) / 86_400_000);
  const bucket = (d: Date) =>
    day(d) <= 0 ? "Today" : day(d) === 1 ? "Yesterday" : day(d) < 7 ? "This week" : "Earlier";
  const groups = new Map<string, T[]>();
  for (const r of [...rows].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()))
    (
      groups.get(bucket(r.createdAt)) ??
      groups.set(bucket(r.createdAt), []).get(bucket(r.createdAt))!
    ).push(r);
  return [...groups.entries()].map(([label, items]) => ({
    label,
    unread: items.filter((i) => !i.readAt).length,
    items,
  }));
}
export function pushPayload(title: string, body: string, url: string) {
  return JSON.stringify({
    title: title.slice(0, 80),
    body: body.slice(0, 180),
    url,
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-72.png",
    tag: url,
  });
}
export function validPushSubscription(s: {
  endpoint: string;
  keys?: { p256dh?: string; auth?: string };
}): string | null {
  try {
    const u = new URL(s.endpoint);
    if (u.protocol !== "https:") return "Push endpoints must use https.";
  } catch {
    return "That push address is not valid.";
  }
  if (!s.keys?.p256dh || !s.keys?.auth) return "Missing push keys.";
  return null;
}
