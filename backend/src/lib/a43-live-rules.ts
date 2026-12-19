// A43 LIVE — pure live-class rules (no database): recurrence, calendar (ICS), polls, breakouts, chat moderation, file policy, provider join tokens, signed webhooks, participation, late join, captions, access, security, recordings, feedback, incidents, whiteboard.
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

/* ---------- LIVE028 recurrence ---------- */
export type Recurrence = {
  freq: "daily" | "weekly" | "monthly";
  intervalN: number;
  byDay: number[];
  untilAt?: Date | null;
  countN?: number | null;
  exceptions: string[];
};
export function expandRecurrence(
  r: Recurrence,
  first: Date,
  from: Date,
  to: Date,
  max = 120,
): Date[] {
  const out: Date[] = [];
  const ex = new Set(r.exceptions);
  const step = Math.max(1, r.intervalN);
  let produced = 0;
  let guard = 0;
  const emit = (d: Date) => {
    if (r.untilAt && d > r.untilAt) return false;
    if (r.countN && produced >= r.countN) return false;
    produced++;
    if (d >= from && d <= to && !ex.has(d.toISOString().slice(0, 10))) out.push(d);
    return out.length < max;
  };
  if (r.freq === "daily") {
    for (
      let d = new Date(first);
      d <= to && guard++ < 4000;
      d = new Date(d.getTime() + step * 86_400_000)
    )
      if (!emit(d)) break;
    return out;
  }
  if (r.freq === "monthly") {
    const dom = first.getUTCDate();
    for (let k = 0; guard++ < 240; k += step) {
      const d = new Date(
        Date.UTC(
          first.getUTCFullYear(),
          first.getUTCMonth() + k,
          dom,
          first.getUTCHours(),
          first.getUTCMinutes(),
        ),
      );
      if (d.getUTCDate() !== dom) continue;
      if (d > to) break;
      if (!emit(d)) break;
    }
    return out;
  }
  const days = r.byDay.length ? [...r.byDay].sort() : [first.getUTCDay()];
  const weekStart = new Date(first.getTime() - first.getUTCDay() * 86_400_000);
  for (let w = 0; guard++ < 600; w += step) {
    let stop = false;
    for (const dow of days) {
      const d = new Date(weekStart.getTime() + (w * 7 + dow) * 86_400_000);
      d.setUTCHours(first.getUTCHours(), first.getUTCMinutes(), 0, 0);
      if (d < first) continue;
      if (d > to) {
        stop = true;
        break;
      }
      if (!emit(d)) {
        stop = true;
        break;
      }
    }
    if (stop) break;
  }
  return out;
}
export function recurrenceProblems(r: Recurrence): string[] {
  const p: string[] = [];
  if (r.intervalN < 1 || r.intervalN > 12) p.push("Repeat every 1 to 12 periods.");
  if (r.freq === "weekly" && r.byDay.some((d) => d < 0 || d > 6))
    p.push("Days must be 0 (Sunday) to 6 (Saturday).");
  if (!r.untilAt && !r.countN)
    p.push("Say when the series ends (an end date or a number of classes).");
  if (r.countN && (r.countN < 1 || r.countN > 150)) p.push("A series has 1 to 150 classes.");
  return p;
}

/* ---------- LIVE029 ICS ---------- */
const esc = (s: string) =>
  s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const fold = (line: string) => {
  const out: string[] = [];
  let s = line;
  while (Buffer.byteLength(s) > 74) {
    let cut = 74;
    while (Buffer.byteLength(s.slice(0, cut)) > 74) cut--;
    out.push(s.slice(0, cut));
    s = " " + s.slice(cut);
  }
  out.push(s);
  return out.join("\r\n");
};
const stamp = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
export type IcsEvent = {
  uid: string;
  title: string;
  start: Date;
  minutes: number;
  description?: string;
  location?: string;
  url?: string;
  cancelled?: boolean;
  alarmMinutes?: number;
};
export function buildIcs(events: IcsEvent[], name = "Live classes", now = new Date()): string {
  const L = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//MEASUR LMS//Live classes//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(name)}`,
  ];
  for (const e of events) {
    L.push(
      "BEGIN:VEVENT",
      `UID:${e.uid}@measur`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART:${stamp(e.start)}`,
      `DTEND:${stamp(new Date(e.start.getTime() + e.minutes * 60_000))}`,
      `SUMMARY:${esc(e.title)}`,
    );
    if (e.description) L.push(`DESCRIPTION:${esc(e.description)}`);
    if (e.location) L.push(`LOCATION:${esc(e.location)}`);
    if (e.url) L.push(`URL:${e.url}`);
    L.push(`STATUS:${e.cancelled ? "CANCELLED" : "CONFIRMED"}`);
    if (!e.cancelled)
      L.push(
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        `DESCRIPTION:${esc(e.title)}`,
        `TRIGGER:-PT${e.alarmMinutes ?? 15}M`,
        "END:VALARM",
      );
    L.push("END:VEVENT");
  }
  L.push("END:VCALENDAR");
  return L.map(fold).join("\r\n") + "\r\n";
}
export const googleCalendarLink = (e: IcsEvent) =>
  `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(e.title)}&dates=${stamp(e.start)}/${stamp(new Date(e.start.getTime() + e.minutes * 60_000))}&details=${encodeURIComponent(e.description ?? "")}&location=${encodeURIComponent(e.location ?? "")}`;

/* ---------- LIVE014 polls ---------- */
export function tallyPoll(
  options: string[],
  votes: { userId: string; optionIndex: number }[],
  correctIndex: number | null,
  anonymous: boolean,
) {
  const counts = options.map(() => 0);
  for (const v of votes)
    if (v.optionIndex >= 0 && v.optionIndex < options.length) counts[v.optionIndex]++;
  const total = counts.reduce((a, b) => a + b, 0);
  return {
    total,
    results: options.map((label, i) => ({
      label,
      votes: counts[i],
      percent: total ? Math.round((counts[i] / total) * 100) : 0,
      correct: correctIndex === i,
    })),
    correctPercent:
      correctIndex != null && total ? Math.round((counts[correctIndex] / total) * 100) : null,
    voters: anonymous ? undefined : votes.map((v) => v.userId),
  };
}
export function pollProblems(
  question: string,
  options: string[],
  kind: string,
  correctIndex?: number | null,
): string[] {
  const p: string[] = [];
  if (question.trim().length < 3) p.push("Write the question.");
  if (options.length < 2 || options.length > 8) p.push("A poll has 2 to 8 options.");
  if (new Set(options.map((o) => o.trim().toLowerCase())).size !== options.length)
    p.push("Options must be different.");
  if (
    kind === "quiz" &&
    (correctIndex == null || correctIndex < 0 || correctIndex >= options.length)
  )
    p.push("A live quiz needs one correct option.");
  return p;
}

/* ---------- LIVE013 breakouts ---------- */
export function seededRandom(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 0xffffffff;
  };
}
export function assignBreakouts(
  userIds: string[],
  rooms: number,
  strategy: "even" | "random",
  capacity = 8,
  seed = 1,
): string[][] {
  if (rooms < 1) throw new Error("Make at least one room.");
  if (rooms * capacity < userIds.length)
    throw new Error(`${rooms} room(s) of ${capacity} cannot hold ${userIds.length} people.`);
  const ids = [...userIds];
  if (strategy === "random") {
    const rnd = seededRandom(seed);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
  }
  const out: string[][] = Array.from({ length: rooms }, () => []);
  ids.forEach((id, i) => out[i % rooms].push(id));
  return out;
}
export const moveToRoom = (rooms: string[][], userId: string, to: number, capacity: number) => {
  if (to < 0 || to >= rooms.length) throw new Error("No such room.");
  if (rooms[to].length >= capacity && !rooms[to].includes(userId))
    throw new Error("That room is full.");
  return rooms.map((r, i) =>
    i === to ? [...new Set([...r, userId])] : r.filter((x) => x !== userId),
  );
};

/* ---------- LIVE010 chat moderation ---------- */
export type ChatPolicy = {
  slowModeMs: number;
  maxLength: number;
  blocked: string[];
  mutedUserIds: string[];
  maxLinksPerMessage: number;
};
export function moderateChat(
  body: string,
  userId: string,
  lastMessageAt: Date | null,
  role: string,
  policy: ChatPolicy,
  now = new Date(),
): { ok: boolean; reason?: string; flagged: boolean; text: string } {
  const text = body.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim();
  const staff = role !== "STUDENT";
  if (!text) return { ok: false, reason: "Write a message.", flagged: false, text };
  if (policy.mutedUserIds.includes(userId))
    return { ok: false, reason: "You have been muted by the host.", flagged: false, text };
  if (text.length > policy.maxLength)
    return {
      ok: false,
      reason: `Messages are limited to ${policy.maxLength} characters.`,
      flagged: false,
      text,
    };
  if (!staff && lastMessageAt && now.getTime() - lastMessageAt.getTime() < policy.slowModeMs)
    return {
      ok: false,
      reason: `Slow mode: wait ${Math.ceil((policy.slowModeMs - (now.getTime() - lastMessageAt.getTime())) / 1000)}s.`,
      flagged: false,
      text,
    };
  const links = (text.match(/https?:\/\//g) ?? []).length;
  if (!staff && links > policy.maxLinksPerMessage)
    return { ok: false, reason: "Too many links in one message.", flagged: false, text };
  const hit = policy.blocked.find((w) =>
    new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text),
  );
  return {
    ok: true,
    flagged: !!hit,
    text: hit ? text.replace(new RegExp(`\\b${hit}\\b`, "gi"), "•".repeat(hit.length)) : text,
  };
}

/* ---------- LIVE016 file sharing ---------- */
export const LIVE_FILE_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "text/plain",
  "text/csv",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/zip",
];
export function liveFileProblems(
  f: { mimeType: string; sizeBytes: number; name: string },
  maxMb = 25,
): string[] {
  const p: string[] = [];
  if (!LIVE_FILE_TYPES.includes(f.mimeType)) p.push("That file type cannot be shared in a class.");
  if (f.sizeBytes > maxMb * 1_048_576) p.push(`Files are limited to ${maxMb} MB.`);
  if (/\.(exe|bat|cmd|sh|js|msi|scr|vbs|jar)$/i.test(f.name))
    p.push("Executable files are blocked.");
  return p;
}

/* ---------- LIVE007/008/009 provider tokens, signed webhooks ---------- */
const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64url");
export function signJwtHS256(payload: Record<string, unknown>, secret: string): string {
  const h = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" })),
    p = b64u(JSON.stringify(payload));
  return `${h}.${p}.${createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url")}`;
}
export function verifyJwtHS256(
  token: string,
  secret: string,
  now = Date.now(),
): Record<string, unknown> | null {
  const [h, p, s] = token.split(".");
  if (!h || !p || !s) return null;
  const want = createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url");
  if (want.length !== s.length || !timingSafeEqual(Buffer.from(want), Buffer.from(s))) return null;
  const body = JSON.parse(Buffer.from(p, "base64url").toString()) as { exp?: number };
  if (body.exp && body.exp * 1000 < now) return null;
  return body as Record<string, unknown>;
}
export type JoinInput = {
  provider: string;
  baseUrl: string;
  room: string;
  displayName: string;
  userId: string;
  moderator: boolean;
  secret?: string;
  appId?: string;
  audioOnly?: boolean;
  startMuted?: boolean;
  screenShare?: boolean;
  now?: number;
};
export function providerJoin(i: JoinInput): {
  url: string;
  token?: string;
  config: Record<string, unknown>;
} {
  const room = i.room.replace(/[^\w-]/g, "-");
  const now = Math.floor((i.now ?? Date.now()) / 1000);
  if (i.provider === "jitsi") {
    const base = i.baseUrl.replace(/\/$/, "");
    const token = i.secret
      ? signJwtHS256(
          {
            aud: "jitsi",
            iss: i.appId ?? "measur",
            sub: new URL(base).hostname,
            room,
            exp: now + 4 * 3600,
            nbf: now - 10,
            context: { user: { id: i.userId, name: i.displayName, moderator: i.moderator } },
          },
          i.secret,
        )
      : undefined;
    const cfg = [
      `config.startWithAudioMuted=${i.startMuted ?? true}`,
      `config.startWithVideoMuted=${i.audioOnly ? "true" : "false"}`,
      `config.startAudioOnly=${!!i.audioOnly}`,
      `config.disableDeepLinking=true`,
      `userInfo.displayName="${encodeURIComponent(i.displayName)}"`,
      ...(i.screenShare === false
        ? [`config.toolbarButtons=["microphone","camera","chat","raisehand","tileview","hangup"]`]
        : []),
    ].join("&");
    return {
      url: `${base}/${room}${token ? `?jwt=${token}` : ""}#${cfg}`,
      token,
      config: {
        audioOnly: !!i.audioOnly,
        startMuted: i.startMuted ?? true,
        screenShare: i.screenShare !== false,
      },
    };
  }
  if (i.provider === "generic")
    return {
      url: `${i.baseUrl.replace(/\/$/, "")}/${encodeURIComponent(room)}?name=${encodeURIComponent(i.displayName)}${i.audioOnly ? "&audio=1" : ""}`,
      config: { audioOnly: !!i.audioOnly },
    };
  throw new Error(
    `Provider "${i.provider}" has no join builder; use the room link set on the session.`,
  );
}
export function signWebhook(body: string, secret: string, ts = Math.floor(Date.now() / 1000)) {
  return {
    timestamp: ts,
    signature: `v1=${createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex")}`,
  };
}
export function verifyWebhook(
  body: string,
  secret: string,
  timestamp: number,
  signature: string,
  now = Math.floor(Date.now() / 1000),
  toleranceSec = 300,
): boolean {
  if (Math.abs(now - timestamp) > toleranceSec) return false;
  const want = signWebhook(body, secret, timestamp).signature;
  return (
    want.length === signature.length && timingSafeEqual(Buffer.from(want), Buffer.from(signature))
  );
}
export const PROVIDER_FEATURES: Record<string, string[]> = {
  jitsi: ["video", "audio", "screen", "chat", "breakout", "whiteboard", "captions", "recording"],
  generic: ["video", "audio"],
  bbb: ["video", "audio", "screen", "chat", "breakout", "whiteboard", "polls", "recording"],
  zoom: [
    "video",
    "audio",
    "screen",
    "chat",
    "breakout",
    "whiteboard",
    "polls",
    "captions",
    "recording",
  ],
};
export const providerSupports = (provider: string, feature: string, enabled: string[] = []) =>
  (PROVIDER_FEATURES[provider] ?? []).includes(feature) &&
  (!enabled.length || enabled.includes(feature));

/* ---------- LIVE022/023 participation, late join ---------- */
export type LiveEvent = { userId: string; kind: string; at: Date };
export function lateJoin(startAt: Date, joinedAt: Date, graceMin = 5) {
  const m = Math.round((joinedAt.getTime() - startAt.getTime()) / 60_000);
  return {
    minutesLate: Math.max(0, m),
    status: m <= graceMin ? "on_time" : m <= 15 ? "late" : "very_late",
  } as const;
}
export function participation(startAt: Date, endAt: Date, events: LiveEvent[]) {
  const total = Math.max(1, (endAt.getTime() - startAt.getTime()) / 60_000);
  const by = new Map<string, LiveEvent[]>();
  for (const e of events) (by.get(e.userId) ?? by.set(e.userId, []).get(e.userId)!).push(e);
  return [...by.entries()].map(([userId, ev]) => {
    ev.sort((a, b) => a.at.getTime() - b.at.getTime());
    let inMs = 0,
      open: Date | null = null,
      joins = 0;
    for (const e of ev) {
      if (e.kind === "join") {
        if (!open) {
          open = e.at;
          joins++;
        }
      } else if (e.kind === "leave" && open) {
        inMs +=
          Math.min(e.at.getTime(), endAt.getTime()) - Math.max(open.getTime(), startAt.getTime());
        open = null;
      }
    }
    if (open) inMs += endAt.getTime() - Math.max(open.getTime(), startAt.getTime());
    const minutes = Math.max(0, Math.round(inMs / 60_000));
    const first = ev.find((e) => e.kind === "join");
    const c = (k: string) => ev.filter((e) => e.kind === k).length;
    const presence = Math.min(100, Math.round((minutes / total) * 100));
    const interactions = c("chat") + c("poll") + c("hand") + c("reaction");
    return {
      userId,
      minutes,
      presencePct: presence,
      joins,
      reconnects: Math.max(0, joins - 1),
      late: first ? lateJoin(startAt, first.at) : null,
      interactions,
      engagement: Math.min(100, Math.round(presence * 0.7 + Math.min(30, interactions * 5))),
      attended: presence >= 50,
    };
  });
}
export const sessionSummary = (rows: ReturnType<typeof participation>, invited: number) => ({
  invited,
  joined: rows.length,
  attended: rows.filter((r) => r.attended).length,
  attendanceRate: invited ? Math.round((rows.filter((r) => r.attended).length / invited) * 100) : 0,
  avgPresence: rows.length
    ? Math.round(rows.reduce((s, r) => s + r.presencePct, 0) / rows.length)
    : 0,
  late: rows.filter((r) => r.late && r.late.status !== "on_time").length,
  lowEngagement: rows.filter((r) => r.engagement < 30).map((r) => r.userId),
});

/* ---------- LIVE031/032 captions and transcript ---------- */
const ts = (ms: number, sep: string) => {
  const h = Math.floor(ms / 3_600_000),
    m = Math.floor((ms % 3_600_000) / 60_000),
    s = Math.floor((ms % 60_000) / 1000),
    x = ms % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}${sep}${String(x).padStart(3, "0")}`;
};
export type Cap = { startMs: number; endMs: number; text: string; speaker?: string | null };
export const toWebVtt = (c: Cap[]) =>
  "WEBVTT\n\n" +
  c
    .map(
      (x, i) =>
        `${i + 1}\n${ts(x.startMs, ".")} --> ${ts(x.endMs, ".")}\n${x.speaker ? `<v ${x.speaker}>` : ""}${x.text}`,
    )
    .join("\n\n") +
  "\n";
export const toSrt = (c: Cap[]) =>
  c
    .map(
      (x, i) =>
        `${i + 1}\n${ts(x.startMs, ",")} --> ${ts(x.endMs, ",")}\n${x.speaker ? x.speaker + ": " : ""}${x.text}`,
    )
    .join("\n\n") + "\n";
export function captionProblems(c: Cap[]): string[] {
  const p: string[] = [];
  c.forEach((x, i) => {
    if (x.endMs <= x.startMs) p.push(`Line ${i + 1} ends before it starts.`);
    if (i && x.startMs < c[i - 1].endMs - 50) p.push(`Line ${i + 1} overlaps the previous line.`);
    if (x.text.length > 84) p.push(`Line ${i + 1} is over 84 characters; split it.`);
    if (x.endMs - x.startMs > 7000) p.push(`Line ${i + 1} stays on screen over 7 seconds.`);
  });
  return p;
}
export function transcriptText(c: Cap[], names: Record<string, string> = {}) {
  const out: string[] = [];
  let last = "";
  for (const x of c) {
    const who = x.speaker ? (names[x.speaker] ?? x.speaker) : "";
    if (who && who !== last) {
      out.push(`\n${who}:`);
      last = who;
    }
    out.push(x.text);
  }
  return out.join(" ").replace(/\n /g, "\n").trim();
}
export function parseVtt(src: string): Cap[] {
  const out: Cap[] = [];
  const t = (s: string) => {
    const m = /(\d+):(\d{2}):(\d{2})[.,](\d{3})/.exec(s);
    return m ? ((+m[1] * 60 + +m[2]) * 60 + +m[3]) * 1000 + +m[4] : NaN;
  };
  for (const block of src.replace(/\r/g, "").split(/\n\n+/)) {
    const lines = block.split("\n").filter(Boolean);
    const i = lines.findIndex((l) => l.includes("-->"));
    if (i < 0) continue;
    const [a, b] = lines[i].split("-->");
    const text = lines
      .slice(i + 1)
      .join(" ")
      .replace(/<\/?v[^>]*>/g, "")
      .trim();
    const startMs = t(a),
      endMs = t(b);
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && text) out.push({ startMs, endMs, text });
  }
  return out;
}

/* ---------- LIVE030/033 accessibility + low bandwidth ---------- */
export type AccessPref = {
  captions: boolean;
  highContrast: boolean;
  largeText: boolean;
  reducedMotion: boolean;
  audioOnly: boolean;
  maxVideoKbps: number;
  slidesOnly: boolean;
};
export function clientConfig(p: AccessPref, measuredKbps?: number) {
  const kbps = p.maxVideoKbps || 0;
  const auto = measuredKbps != null;
  const eff =
    auto && measuredKbps! < 250
      ? "audio_only"
      : auto && measuredKbps! < 600
        ? "low_video"
        : "normal";
  const mode = p.audioOnly || p.slidesOnly ? (p.slidesOnly ? "slides_only" : "audio_only") : eff;
  return {
    mode,
    video: mode === "normal" || mode === "low_video",
    maxVideoKbps:
      mode === "low_video" ? Math.min(kbps || 300, 300) : mode === "normal" ? kbps || 0 : 0,
    resolution: mode === "low_video" ? "240p" : mode === "normal" ? "auto" : "off",
    frameRate: mode === "low_video" ? 10 : 24,
    captions: p.captions || mode !== "normal",
    theme: { highContrast: p.highContrast, largeText: p.largeText, reducedMotion: p.reducedMotion },
    tips:
      mode === "normal"
        ? []
        : [
            "Audio and chat continue to work.",
            "Captions and slides are kept on.",
            "Recordings are available afterwards.",
          ],
  };
}

/* ---------- LIVE037/038/020 security, downloads, expiry ---------- */
export function hashPasscode(p: string, salt = randomBytes(8).toString("hex")) {
  return `${salt}:${scryptSync(p, salt, 32).toString("hex")}`;
}
export function verifyPasscode(p: string, stored: string) {
  const [salt, h] = stored.split(":");
  if (!salt || !h) return false;
  const x = scryptSync(p, salt, 32);
  const y = Buffer.from(h, "hex");
  return x.length === y.length && timingSafeEqual(x, y);
}
export type SecuritySettings = {
  passcodeHash: string | null;
  waitingRoom: boolean;
  enrolledOnly: boolean;
  allowedEmailDomains: string[];
  maxParticipants: number;
  locked: boolean;
};
export function joinDecision(
  s: SecuritySettings,
  who: { enrolled: boolean; staff: boolean; email: string; passcode?: string },
  currentCount: number,
): { allow: boolean; wait?: boolean; reason?: string } {
  if (who.staff) return { allow: true };
  if (s.locked) return { allow: false, reason: "The host has locked this class." };
  if (s.enrolledOnly && !who.enrolled) {
    const dom = who.email.split("@")[1]?.toLowerCase() ?? "";
    if (!s.allowedEmailDomains.map((d) => d.toLowerCase()).includes(dom))
      return { allow: false, reason: "Only enrolled learners can join this class." };
  }
  if (s.passcodeHash && !(who.passcode && verifyPasscode(who.passcode, s.passcodeHash)))
    return { allow: false, reason: "The class passcode is wrong." };
  if (currentCount >= s.maxParticipants)
    return { allow: false, reason: `The class is full (${s.maxParticipants}).` };
  if (s.waitingRoom)
    return { allow: false, wait: true, reason: "Waiting for the host to let you in." };
  return { allow: true };
}
export function securityProblems(s: {
  maxParticipants: number;
  recordingExpiryDays?: number | null;
  allowedEmailDomains: string[];
}): string[] {
  const p: string[] = [];
  if (s.maxParticipants < 2 || s.maxParticipants > 70) p.push("A class holds 2 to 70 people.");
  if (s.recordingExpiryDays != null && (s.recordingExpiryDays < 1 || s.recordingExpiryDays > 3650))
    p.push("Recording expiry is 1 to 3650 days.");
  if (s.allowedEmailDomains.some((d) => !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(d)))
    p.push("An allowed domain looks wrong.");
  return p;
}
export const recordingExpiresAt = (publishedAt: Date, days: number | null) =>
  days ? new Date(publishedAt.getTime() + days * 86_400_000) : null;
export function recordingAccess(
  r: { publishedAt: Date | null; expiresAt: Date | null; access: string; download: string },
  who: { role: string; enrolled: boolean },
  now = new Date(),
) {
  const staff = who.role !== "STUDENT";
  if (!r.publishedAt) return { view: staff, download: false, reason: "Not published yet." };
  if (r.expiresAt && r.expiresAt <= now && !staff)
    return { view: false, download: false, reason: "This recording has expired." };
  if (!staff && !who.enrolled)
    return { view: false, download: false, reason: "Only enrolled learners can watch." };
  if (r.access === "staff_only" && !staff)
    return { view: false, download: false, reason: "Staff only." };
  const dl = r.download === "all" ? true : r.download === "staff" ? staff : false;
  return {
    view: true,
    download: dl,
    reason: dl
      ? undefined
      : "Downloading is turned off for this recording; you can watch it online.",
    watermark: !staff,
  };
}

/* ---------- LIVE034 feedback, LIVE035 incidents ---------- */
export const FEEDBACK_QUESTIONS = [
  { key: "audio", label: "Audio quality" },
  { key: "video", label: "Video and screen sharing" },
  { key: "content", label: "Usefulness of the content" },
  { key: "pace", label: "Pace of the class" },
  { key: "interaction", label: "Chance to take part" },
] as const;
export function feedbackProblems(ratings: Record<string, number>): string[] {
  const p: string[] = [];
  for (const q of FEEDBACK_QUESTIONS) {
    const v = ratings[q.key];
    if (v === undefined) p.push(`Rate: ${q.label}.`);
    else if (!Number.isInteger(v) || v < 1 || v > 5) p.push(`${q.label} must be 1 to 5.`);
  }
  return p;
}
export function feedbackSummary(
  rows: { ratings: Record<string, number>; comment?: string | null }[],
) {
  const avg = (k: string) => {
    const v = rows.map((r) => r.ratings[k]).filter((x) => typeof x === "number");
    return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null;
  };
  const per = FEEDBACK_QUESTIONS.map((q) => ({ key: q.key, label: q.label, average: avg(q.key) }));
  const low = per.filter((p) => p.average != null && p.average < 3.5);
  return {
    responses: rows.length,
    per,
    concerns: low.map((l) => l.label),
    comments: rows
      .map((r) => r.comment)
      .filter((c): c is string => !!c)
      .slice(0, 50),
  };
}
export const INCIDENT_CATEGORIES = [
  "technical",
  "abuse",
  "disruption",
  "privacy",
  "safety",
  "academic_integrity",
  "other",
] as const;
export function incidentRouting(category: string, severity: string) {
  const roles =
    category === "safety" || severity === "critical"
      ? ["PRINCIPAL", "SUPER_ADMIN"]
      : category === "privacy"
        ? ["ICT_ADMIN", "SUPER_ADMIN"]
        : category === "abuse" || category === "academic_integrity"
          ? ["DEPARTMENT_HEAD", "PRINCIPAL"]
          : category === "technical"
            ? ["ICT_ADMIN"]
            : ["PROGRAMME_COORDINATOR"];
  const slaHours =
    severity === "critical" ? 4 : severity === "high" ? 24 : severity === "medium" ? 72 : 168;
  return { notifyRoles: roles, slaHours };
}

/* ---------- LIVE015 whiteboard ---------- */
export type BoardOp = {
  op: "stroke" | "shape" | "text" | "erase" | "clear" | "undo";
  payload: Record<string, unknown>;
  userId: string;
  seq: number;
};
export function boardOpProblems(o: { op: string; payload: Record<string, unknown> }): string[] {
  const p: string[] = [];
  if (!["stroke", "shape", "text", "erase", "clear", "undo"].includes(o.op))
    return ["Unknown whiteboard action."];
  if (o.op === "stroke") {
    const pts = o.payload.points as number[][] | undefined;
    if (!Array.isArray(pts) || pts.length < 2 || pts.length > 2000)
      p.push("A stroke needs 2 to 2000 points.");
  }
  if (o.op === "text" && String(o.payload.text ?? "").length > 500)
    p.push("Text is limited to 500 characters.");
  if (o.op === "shape" && !["rect", "ellipse", "line", "arrow"].includes(String(o.payload.shape)))
    p.push("Shape must be rect, ellipse, line or arrow.");
  return p;
}
export function reduceBoard(ops: BoardOp[]) {
  let items: { id: number; userId: string; op: string; payload: Record<string, unknown> }[] = [];
  const undone = new Set<number>();
  for (const o of [...ops].sort((a, b) => a.seq - b.seq)) {
    if (o.op === "clear") items = [];
    else if (o.op === "undo") {
      const mine = [...items].reverse().find((i) => i.userId === o.userId && !undone.has(i.id));
      if (mine) undone.add(mine.id);
    } else if (o.op === "erase") {
      const id = Number(o.payload.targetSeq);
      items = items.filter((i) => i.id !== id);
    } else items.push({ id: o.seq, userId: o.userId, op: o.op, payload: o.payload });
  }
  return items.filter((i) => !undone.has(i.id));
}

/* ---------- LIVE024 cancellation text ---------- */
export const cancellationMessage = (
  title: string,
  startAt: Date,
  reason: string,
  makeUp?: Date | null,
) => ({
  title: `Cancelled: ${title}`.slice(0, 120),
  body: `The live class "${title}" on ${startAt.toISOString().slice(0, 16).replace("T", " ")} UTC is cancelled. Reason: ${reason}.${makeUp ? ` A make-up class is planned for ${makeUp.toISOString().slice(0, 16).replace("T", " ")} UTC.` : " A new date will be announced."}`,
});
