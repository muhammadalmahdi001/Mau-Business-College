// A64 MOB — helpers the mobile and offline panels share: this device's id, a local outbox of offline progress, a resumable chunked upload,
// and small pickers. Real routes used here: GET /me/courses, POST /registry-mob43/uploads, PUT /registry-mob43/uploads/:id/chunks/:index,
// POST /registry-mob43/uploads/:id/complete, GET /registry-mob43/uploads/:id/resume.
import { useMemo, useState } from "react";
import { apiFetch } from "../../../lib/api";
import { useGet } from "../ui51";
import { asArr, num, rec, str, type Rec } from "../ui57";
import { Choose1, type Opt } from "../ui61";
import { M43 } from "./mob43Routes";
import { getToken } from "../../../lib/token-store";

const DEVICE_KEY = "a64-device-id";
const OUTBOX_KEY = "a64-offline-outbox";

function randomId(len = 24): string {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, len);
}

/** A steady name for this browser, so the server can tell this device from the learner's phone. */
export function deviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = `web-${randomId(20)}`;
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return `web-session-${randomId(12)}`;
  }
}

export const platformName = () => {
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) return "android";
  if (/iphone|ipad|ipod/i.test(ua)) return "ios";
  return "web";
};

export type OutboxEvent = {
  opId: string;
  lessonId: string;
  kind: "lesson_complete" | "lesson_progress";
  percent?: number;
  at: string;
};

export function readOutbox(): OutboxEvent[] {
  try {
    const raw = JSON.parse(localStorage.getItem(OUTBOX_KEY) ?? "[]");
    return Array.isArray(raw) ? (raw as OutboxEvent[]) : [];
  } catch {
    return [];
  }
}

export function writeOutbox(events: OutboxEvent[]) {
  try {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(events.slice(-500)));
  } catch {
    /* storage full or blocked: the events simply stay unsent */
  }
}

export function queueProgress(lessonId: string, kind: OutboxEvent["kind"], percent?: number) {
  const events = readOutbox();
  events.push({
    opId: `op-${randomId(16)}`,
    lessonId,
    kind,
    ...(percent === undefined ? {} : { percent }),
    at: new Date().toISOString(),
  });
  writeOutbox(events);
}

export function useOutbox() {
  const [events, setEvents] = useState<OutboxEvent[]>(() => readOutbox());
  const save = (next: OutboxEvent[]) => {
    writeOutbox(next);
    setEvents(next);
  };
  return { events, save, refresh: () => setEvents(readOutbox()) };
}

export function useCourseChoices() {
  const q = useGet<unknown>("/me/courses");
  const options: Opt[] = useMemo(
    () =>
      asArr<Rec>(q.data).map((c) => ({
        id: str(c.courseId ?? c.id),
        label: str(c.title, "Course"),
      })),
    [q.data],
  );
  return { options, busy: q.busy, err: q.err };
}

export function CoursePicker({
  value,
  onChange,
  label = "Which course?",
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
}) {
  const c = useCourseChoices();
  return (
    <Choose1
      label={label}
      value={value}
      onChange={onChange}
      options={c.options}
      none={
        c.busy
          ? "Loading your courses…"
          : c.options.length
            ? "Choose a course…"
            : "You are not enrolled in a course"
      }
      wide
    />
  );
}

export async function sha256Hex(file: Blob): Promise<string> {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export type UploadProgress = { sent: number; total: number; note: string };

async function putChunk(uploadId: string, index: number, chunk: Blob): Promise<void> {
  const token = getToken();
  const res = await fetch(`/api${M43.putUploadsChunks(uploadId, String(index))}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/octet-stream",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: chunk,
  });
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as Rec;
    throw new Error(str(j.message) || `Part ${index + 1} was not accepted (${res.status}).`);
  }
}

/** Sends a file in pieces so a dropped connection can pick up where it stopped. Returns the finished upload record. */
export async function sendInPieces(
  file: File,
  purpose: string,
  onProgress: (p: UploadProgress) => void,
  resumeId?: string,
): Promise<Rec> {
  const hash = await sha256Hex(file).catch(() => "");
  let id = resumeId ?? "";
  let chunkSize = 512 * 1024;
  let have = new Set<number>();
  if (resumeId) {
    const r = rec(await apiFetch<unknown>(M43.getUploadsResume(resumeId)));
    chunkSize = num(r.chunkSize ?? r.chunkBytes, chunkSize);
    have = new Set(asArr<unknown>(r.receivedChunks ?? r.received).map((x) => Number(x)));
  } else {
    const started = rec(
      await apiFetch<unknown>(M43.postUploads, {
        method: "POST",
        body: JSON.stringify({
          fileName: file.name.slice(0, 200),
          mimeType: (file.type || "application/octet-stream").slice(0, 120),
          totalBytes: Math.max(1, file.size),
          chunkSize,
          purpose: purpose.slice(0, 30),
          ...(hash ? { sha256: hash } : {}),
        }),
      }),
    );
    id = str(started.uploadId ?? started.id);
    chunkSize = num(started.chunkSize ?? started.chunkBytes, chunkSize);
    if (!id) throw new Error("The server did not start an upload.");
  }
  const total = Math.max(1, Math.ceil(file.size / chunkSize));
  for (let i = 0; i < total; i++) {
    if (have.has(i)) {
      onProgress({ sent: i + 1, total, note: "Skipping a part that is already there" });
      continue;
    }
    let tries = 0;
    for (;;) {
      try {
        await putChunk(id, i, file.slice(i * chunkSize, Math.min(file.size, (i + 1) * chunkSize)));
        break;
      } catch (e) {
        tries += 1;
        if (tries >= 3) throw e;
        onProgress({ sent: i, total, note: `Part ${i + 1} failed, trying again (${tries}/3)…` });
        await new Promise((r) => setTimeout(r, 600 * tries));
      }
    }
    onProgress({ sent: i + 1, total, note: `Sent part ${i + 1} of ${total}` });
  }
  const done = rec(await apiFetch<unknown>(M43.postUploadsComplete(id), { method: "POST" }));
  return { ...done, uploadId: id };
}

export const sizeText = (n: number) =>
  n >= 1_048_576
    ? `${(n / 1_048_576).toFixed(1)} MB`
    : n >= 1024
      ? `${Math.round(n / 1024)} KB`
      : `${n} bytes`;

export function Picker<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { id: T; label: string }[];
}) {
  return (
    <Choose1
      label={label}
      value={value}
      onChange={(v) => onChange(v as T)}
      options={options}
      none="Choose…"
    />
  );
}

export const listFrom = (d: unknown, ...keys: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...keys);
