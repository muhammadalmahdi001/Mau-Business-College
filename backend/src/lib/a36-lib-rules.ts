// A36 LIB — pure rules for the library: identifiers, dates, citation config, course reading lists, progress, availability, grant expiry, approval, usefulness, alternatives, download and licence policy, recommendations, versions, CSV import/export, provider URLs and sign-on tickets. No database here.
import { createHmac, timingSafeEqual } from "node:crypto";
import { isValidIsbn, normaliseIsbn, normaliseDoi } from "./library-metadata.js";

const DAY = 86_400_000;
export const LIBRARY_STAFF = ["LIBRARIAN", "ICT_ADMIN", "SUPER_ADMIN"];

/* ---- LIB012/013 identifiers ---- */
export const isValidDoi = (raw: string) => /^10\.\d{4,9}\/[^\s]+$/.test(normaliseDoi(raw));
export const isValidHandle = (raw: string) =>
  /^(hdl:)?\d{2,12}(\.\d+)*\/[^\s]+$/i.test(raw.trim()) ||
  /^https?:\/\/hdl\.handle\.net\/\d+.*\/\S+$/i.test(raw.trim());
export const normaliseHandle = (raw: string) =>
  raw
    .trim()
    .replace(/^https?:\/\/hdl\.handle\.net\//i, "")
    .replace(/^hdl:/i, "");
export function identifierProblems(i: {
  isbn?: string | null;
  doi?: string | null;
  handle?: string | null;
}): string[] {
  const out: string[] = [];
  if (i.isbn && !isValidIsbn(i.isbn))
    out.push("That ISBN's check digit doesn't add up. Check each digit.");
  if (i.doi && !isValidDoi(i.doi)) out.push("A DOI looks like 10.1234/abc.567.");
  if (i.handle && !isValidHandle(i.handle)) out.push("A handle looks like 20.500/12345.");
  return out;
}
export function resolverLinks(i: {
  isbn?: string | null;
  doi?: string | null;
  handle?: string | null;
}) {
  return {
    ...(i.doi ? { doi: `https://doi.org/${normaliseDoi(i.doi)}` } : {}),
    ...(i.handle ? { handle: `https://hdl.handle.net/${normaliseHandle(i.handle)}` } : {}),
    ...(i.isbn ? { isbn: `https://openlibrary.org/isbn/${normaliseIsbn(i.isbn)}` } : {}),
  };
}
/** Identifiers that must be unique across the catalogue, canonicalised for comparison. */
export const canonicalIds = (i: {
  isbn?: string | null;
  doi?: string | null;
  handle?: string | null;
}) => ({
  isbn: i.isbn ? normaliseIsbn(i.isbn) : null,
  doi: i.doi ? normaliseDoi(i.doi).toLowerCase() : null,
  handle: i.handle ? normaliseHandle(i.handle).toLowerCase() : null,
});
export function editionProblem(
  edition: string | null | undefined,
  publicationDate: string | null | undefined,
  now: Date,
): string | null {
  if (edition && edition.length > 40) return "The edition can be at most 40 characters.";
  if (publicationDate) {
    const d = parsePublicationDate(publicationDate);
    if (!d) return "Publication date must be YYYY, YYYY-MM or YYYY-MM-DD.";
    if (d.getTime() > now.getTime() + 366 * DAY)
      return "Publication date is more than a year in the future.";
    if (d.getUTCFullYear() < 1400) return "Publication date is before 1400.";
  }
  return null;
}
export function parsePublicationDate(s: string): Date | null {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(s.trim());
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], m[2] ? +m[2] - 1 : 0, m[3] ? +m[3] : 1));
  return Number.isNaN(d.getTime()) ||
    (m[2] && (+m[2] < 1 || +m[2] > 12)) ||
    (m[3] && d.getUTCDate() !== +m[3])
    ? null
    : d;
}

/* ---- LIB015 citation config ---- */
export const STYLES = ["apa", "mla", "harvard"] as const;
export const styleProblem = (s: string) =>
  (STYLES as readonly string[]).includes(s) ? null : `Style must be one of: ${STYLES.join(", ")}.`;
export function pickStyle(
  configs: { scope: string; scopeId: string | null; style: string }[],
  courseId?: string | null,
  fallback = "apa",
): string {
  return (
    (courseId
      ? configs.find((c) => c.scope === "course" && c.scopeId === courseId)?.style
      : undefined) ??
    configs.find((c) => c.scope === "college")?.style ??
    fallback
  );
}

/* ---- LIB021/022/044/023 reading lists and progress ---- */
export const PRIORITIES = ["required", "recommended", "further"] as const;
export const priorityRank = (p: string) =>
  Math.max(0, (PRIORITIES as readonly string[]).indexOf(p));
export function listItemProblem(i: {
  priority: string;
  weekNo?: number | null;
  note?: string | null;
}): string | null {
  if (!(PRIORITIES as readonly string[]).includes(i.priority))
    return `Priority must be one of: ${PRIORITIES.join(", ")}.`;
  if (i.weekNo != null && (!Number.isInteger(i.weekNo) || i.weekNo < 1 || i.weekNo > 52))
    return "Week must be between 1 and 52.";
  if (i.note && i.note.length > 400) return "Keep the note under 400 characters.";
  return null;
}
export const MAX_LIST_ITEMS = 100;
export function publishProblem(items: { priority: string }[]): string | null {
  if (!items.length) return "Add at least one resource before publishing.";
  if (!items.some((i) => i.priority === "required")) return "Mark at least one item as required.";
  return null;
}
export const orderItems = <T extends { priority: string; weekNo: number | null; position: number }>(
  items: T[],
) =>
  [...items].sort(
    (a, b) =>
      priorityRank(a.priority) - priorityRank(b.priority) ||
      (a.weekNo ?? 99) - (b.weekNo ?? 99) ||
      a.position - b.position,
  );
export function progressUpdate(
  prev: {
    percent: number;
    status: string;
    startedAt: Date | null;
    completedAt: Date | null;
  } | null,
  input: { percent?: number; page?: number; totalPages?: number; done?: boolean },
  now: Date,
):
  | {
      percent: number;
      status: string;
      startedAt: Date | null;
      completedAt: Date | null;
      lastPage: number | null;
    }
  | string {
  let pct =
    input.percent ??
    (input.page && input.totalPages
      ? Math.round((input.page / input.totalPages) * 100)
      : (prev?.percent ?? 0));
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) return "Progress must be between 0 and 100.";
  if (input.page !== undefined && (!Number.isInteger(input.page) || input.page < 0))
    return "The page must be a whole number.";
  if (input.done) pct = 100;
  pct = Math.round(pct);
  const status = pct >= 100 ? "done" : pct > 0 ? "reading" : "not_started";
  return {
    percent: pct,
    status,
    startedAt: prev?.startedAt ?? (pct > 0 ? now : null),
    completedAt: status === "done" ? (prev?.completedAt ?? now) : null,
    lastPage: input.page ?? null,
  };
}
export function completionSummary(
  items: { resourceId: string; priority: string }[],
  progress: Map<string, number>,
) {
  const req = items.filter((i) => i.priority === "required");
  const done = (xs: typeof items) =>
    xs.filter((i) => (progress.get(i.resourceId) ?? 0) >= 100).length;
  return {
    total: items.length,
    done: done(items),
    required: req.length,
    requiredDone: done(req),
    percent: items.length ? Math.round((done(items) / items.length) * 100) : 0,
    requiredPercent: req.length ? Math.round((done(req) / req.length) * 100) : 100,
  };
}
export const behindOn = (
  items: { resourceId: string; priority: string; weekNo: number | null }[],
  progress: Map<string, number>,
  currentWeek: number,
) =>
  items.filter(
    (i) =>
      i.priority === "required" &&
      i.weekNo != null &&
      i.weekNo < currentWeek &&
      (progress.get(i.resourceId) ?? 0) < 100,
  );

/* ---- LIB024 availability ---- */
export function classifyProbe(
  status: number | null,
  error?: string | null,
): "available" | "unavailable" | "unknown" {
  if (status === null) return error ? "unavailable" : "unknown";
  if (status >= 200 && status < 400) return "available";
  if (status === 405 || status === 429 || status === 999) return "unknown";
  return "unavailable";
}
export const isProbeable = (url: string | null | undefined) =>
  !!url &&
  /^https?:\/\//i.test(url) &&
  !/^https?:\/\/(localhost|127\.|10\.|192\.168\.|169\.254\.|\[::1\])/i.test(url);
export const needsRecheck = (lastCheckedAt: Date | null, now: Date, hours = 24 * 7) =>
  !lastCheckedAt || now.getTime() - lastCheckedAt.getTime() > hours * 3_600_000;

/* ---- LIB026 grant expiry ---- */
export function expiryProblem(expiresAt: Date, now: Date): string | null {
  if (expiresAt <= now) return "The end date must be in the future.";
  if (expiresAt.getTime() - now.getTime() > 5 * 366 * DAY)
    return "Access can last at most five years.";
  return null;
}
export const expiryAction = (
  e: { expiresAt: Date; warnedAt: Date | null; revokedAt: Date | null },
  now: Date,
  warnDays = 7,
): "none" | "warn" | "revoke" =>
  e.revokedAt
    ? "none"
    : e.expiresAt <= now
      ? "revoke"
      : !e.warnedAt && e.expiresAt.getTime() - now.getTime() <= warnDays * DAY
        ? "warn"
        : "none";

/* ---- LIB028 broken reports ---- */
export const BROKEN_THRESHOLD = 3;
export const shouldMarkUnavailable = (openBrokenReports: number, current: string) =>
  openBrokenReports >= BROKEN_THRESHOLD && current !== "unavailable";
export const brokenDetailProblem = (d: string | undefined) =>
  d && d.length > 500 ? "Keep the detail under 500 characters." : null;

/* ---- LIB029 approval ---- */
export const APPROVAL = ["draft", "in_review", "approved", "rejected"] as const;
export function approvalTransition(from: string, to: string): string | null {
  const ok: Record<string, string[]> = {
    draft: ["in_review"],
    in_review: ["approved", "rejected"],
    rejected: ["in_review", "draft"],
    approved: ["in_review"],
  };
  return ok[from]?.includes(to) ? null : `A ${from} resource can't go to ${to}.`;
}
export const visibleToLearners = (status: string) => status === "approved";
export const APPROVERS = ["LIBRARIAN", "QA_OFFICER", "SUPER_ADMIN", "PRINCIPAL"];

/* ---- LIB030 usefulness ---- */
export function usefulnessBand(
  avg: number | null,
  responses: number,
  minResponses = 5,
): "not_enough_data" | "low" | "ok" | "high" {
  if (avg === null || responses < minResponses) return "not_enough_data";
  return avg < 2.5 ? "low" : avg >= 4 ? "high" : "ok";
}
export const lowRated = <T extends { avg: number | null; responses: number }>(
  xs: T[],
  minResponses = 5,
) =>
  xs
    .filter((x) => usefulnessBand(x.avg, x.responses, minResponses) === "low")
    .sort((a, b) => (a.avg ?? 0) - (b.avg ?? 0));

/* ---- LIB031 alternatives ---- */
export const ALT_KINDS = [
  "transcript",
  "captions",
  "audio",
  "large_print",
  "braille",
  "plain_text",
  "sign_language",
] as const;
export function alternativeProblem(a: {
  kind: string;
  url?: string | null;
  mediaAssetId?: string | null;
}): string | null {
  if (!(ALT_KINDS as readonly string[]).includes(a.kind))
    return `Kind must be one of: ${ALT_KINDS.join(", ")}.`;
  if (!a.url && !a.mediaAssetId) return "Give a link or an uploaded file for the alternative.";
  if (a.url && !/^https?:\/\//i.test(a.url)) return "The link must start with http:// or https://.";
  return null;
}
export const alternativesFor = <T extends { kind: string }>(needs: string[], alts: T[]) => {
  const want: Record<string, string[]> = {
    screen_reader: ["plain_text", "audio", "braille"],
    low_vision: ["large_print", "audio", "plain_text"],
    deaf: ["captions", "transcript", "sign_language"],
    hard_of_hearing: ["captions", "transcript"],
    dyslexia: ["audio", "plain_text", "large_print"],
  };
  const kinds = new Set(needs.flatMap((n) => want[n] ?? []));
  return alts.filter((a) => kinds.has(a.kind));
};

/* ---- LIB034/035 download and licence ---- */
export const DOWNLOAD_POLICIES = ["allowed", "view_only", "staff_only"] as const;
export const downloadPolicyProblem = (p: string) =>
  (DOWNLOAD_POLICIES as readonly string[]).includes(p)
    ? null
    : `Policy must be one of: ${DOWNLOAD_POLICIES.join(", ")}.`;
export const mayDownload = (policy: string, role: string) =>
  policy === "allowed" || (policy === "staff_only" && LIBRARY_STAFF.includes(role))
    ? true
    : policy === "view_only"
      ? LIBRARY_STAFF.includes(role)
      : false;
export function licenceProblem(
  l: { holder?: string | null; notice?: string | null; expiresAt?: Date | null },
  now: Date,
): string | null {
  if (l.notice && l.notice.length > 600) return "Keep the notice under 600 characters.";
  if (l.holder && l.holder.length > 150) return "The licence holder can be at most 150 characters.";
  if (l.expiresAt && l.expiresAt.getTime() < now.getTime() - 50 * 366 * DAY)
    return "That expiry date is far in the past.";
  return null;
}
export const licenceState = (expiresAt: Date | null, now: Date) =>
  !expiresAt
    ? "no_expiry"
    : expiresAt <= now
      ? "expired"
      : expiresAt.getTime() - now.getTime() <= 30 * DAY
        ? "expiring"
        : "valid";
export const noticeText = (
  m: { licenceHolder: string | null; licenceNotice: string | null; licenceExpiresAt: Date | null },
  now: Date,
) =>
  [
    m.licenceNotice,
    m.licenceHolder ? `Licensed from ${m.licenceHolder}.` : null,
    licenceState(m.licenceExpiresAt, now) === "expired" ? "This licence has expired." : null,
  ]
    .filter(Boolean)
    .join(" ") || null;

/* ---- LIB037 recommendations ---- */
export type RecInput = {
  onMyReadingList: boolean;
  priority?: string;
  mapsToMyOutcome: boolean;
  subjectMatches: boolean;
  avgRating: number | null;
  ratings: number;
  popularity: number;
  alreadyDone: boolean;
  bookmarked: boolean;
};
export function recommendationScore(i: RecInput): { score: number; reasons: string[] } {
  if (i.alreadyDone) return { score: -1, reasons: [] };
  let s = 0;
  const r: string[] = [];
  if (i.onMyReadingList) {
    s += i.priority === "required" ? 8 : 5;
    r.push(
      i.priority === "required"
        ? "Required on one of your courses"
        : "On a reading list for your course",
    );
  }
  if (i.mapsToMyOutcome) {
    s += 4;
    r.push("Supports a learning outcome you are working on");
  }
  if (i.subjectMatches) {
    s += 2;
    r.push("Matches a unit you take");
  }
  if (i.avgRating !== null && i.ratings >= 5 && i.avgRating >= 4) {
    s += 2;
    r.push("Rated useful by other learners");
  } else if (i.avgRating !== null && i.ratings >= 5 && i.avgRating < 2.5) s -= 3;
  s += Math.min(2, i.popularity / 25);
  if (i.bookmarked) s -= 1;
  return { score: Math.round(s * 10) / 10, reasons: r };
}

/* ---- LIB038 versions ---- */
export const VERSIONED_FIELDS = [
  "title",
  "author",
  "type",
  "subject",
  "fileUrl",
  "externalUrl",
  "licence",
  "content",
  "metadata",
] as const;
export function changedFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): string[] {
  return VERSIONED_FIELDS.filter(
    (f) => f in after && JSON.stringify(before[f] ?? null) !== JSON.stringify(after[f] ?? null),
  );
}
export const pickSnapshot = (r: Record<string, unknown>) =>
  Object.fromEntries(VERSIONED_FIELDS.map((f) => [f, r[f] ?? null]));
export const MAX_RESOURCE_VERSIONS = 30;

/* ---- LIB039 CSV ---- */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    q = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}
export const RESOURCE_COLS = [
  "title",
  "author",
  "type",
  "subject",
  "licence",
  "externalUrl",
  "isbn",
  "doi",
  "edition",
  "publicationDate",
  "year",
] as const;
export const TYPES = ["ebook", "journal", "oer", "video", "case_study", "government_doc"];
export function validateResourceRow(r: Record<string, string>, now: Date): string[] {
  const out: string[] = [];
  if (!r.title?.trim()) out.push("Title is missing.");
  if (!TYPES.includes((r.type ?? "").trim())) out.push(`Type must be one of: ${TYPES.join(", ")}.`);
  if (r.licence && !["open", "licensed", "restricted"].includes(r.licence.trim()))
    out.push("Licence must be open, licensed or restricted.");
  if (r.externalUrl && !/^https?:\/\//i.test(r.externalUrl.trim()))
    out.push("The link must start with http:// or https://.");
  out.push(...identifierProblems({ isbn: r.isbn?.trim() || null, doi: r.doi?.trim() || null }));
  const e = editionProblem(r.edition, r.publicationDate, now);
  if (e) out.push(e);
  return out;
}
export function parseResourceCsv(text: string, now: Date) {
  const rows = parseCsv(text);
  if (rows.length < 2)
    return {
      error: "The file needs a header row and at least one resource.",
      rows: [] as { line: number; data: Record<string, string>; errors: string[] }[],
    };
  const head = rows[0].map((h) => h.trim());
  const missing = ["title", "type"].filter((c) => !head.includes(c));
  if (missing.length) return { error: `Missing column(s): ${missing.join(", ")}.`, rows: [] };
  if (rows.length - 1 > 500) return { error: "At most 500 resources per file.", rows: [] };
  const seen = new Set<string>();
  return {
    error: null,
    rows: rows.slice(1).map((cells, i) => {
      const data: Record<string, string> = {};
      head.forEach((h, k) => {
        if ((RESOURCE_COLS as readonly string[]).includes(h)) data[h] = (cells[k] ?? "").trim();
      });
      const errors = validateResourceRow(data, now);
      const key = data.isbn
        ? "i:" + normaliseIsbn(data.isbn)
        : data.doi
          ? "d:" + normaliseDoi(data.doi).toLowerCase()
          : "t:" + (data.title + "|" + (data.author ?? "")).toLowerCase();
      if (seen.has(key)) errors.push("Repeated in this file.");
      seen.add(key);
      return { line: i + 2, data, errors };
    }),
  };
}
export const csvCell = (v: unknown) => {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (cols: readonly string[], rows: Record<string, unknown>[]) =>
  [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\n") + "\n";

/* ---- LIB045 outcome mapping ---- */
export const STRENGTHS = ["core", "supporting"] as const;
export const strengthProblem = (s: string) =>
  (STRENGTHS as readonly string[]).includes(s) ? null : "Strength must be core or supporting.";
export const outcomeCoverage = (
  outcomeIds: string[],
  maps: { outcomeId: string; strength: string }[],
) =>
  outcomeIds.map((id) => ({
    outcomeId: id,
    resources: maps.filter((m) => m.outcomeId === id).length,
    hasCore: maps.some((m) => m.outcomeId === id && m.strength === "core"),
  }));

/* ---- LIB040 subscriptions ---- */
export const SUB_KINDS = ["available_again", "new_in_subject"] as const;
export const subscriptionProblem = (s: {
  kind: string;
  resourceId?: string | null;
  subject?: string | null;
}) =>
  !(SUB_KINDS as readonly string[]).includes(s.kind)
    ? `Kind must be one of: ${SUB_KINDS.join(", ")}.`
    : s.kind === "available_again" && !s.resourceId
      ? "Choose the resource."
      : s.kind === "new_in_subject" && !s.subject?.trim()
        ? "Give the subject."
        : null;
export const MAX_SUBSCRIPTIONS = 30;

/* ---- LIB002/003/005/008/027 providers ---- */
export const PROVIDER_KINDS = [
  "book_metadata",
  "opds",
  "video_oembed",
  "licensed_db",
  "signon",
] as const;
export function providerProblem(p: { kind: string; baseUrl: string; name: string }): string | null {
  if (!(PROVIDER_KINDS as readonly string[]).includes(p.kind))
    return `Kind must be one of: ${PROVIDER_KINDS.join(", ")}.`;
  if (!/^https:\/\//i.test(p.baseUrl)) return "Provider addresses must start with https://.";
  if (!p.name.trim()) return "Give the provider a name.";
  return null;
}
export const openLibraryUrl = (isbn: string) =>
  `https://openlibrary.org/api/books?bibkeys=ISBN:${normaliseIsbn(isbn)}&format=json&jscmd=data`;
export function parseOpenLibrary(
  json: unknown,
  isbn: string,
): {
  title: string;
  author: string | null;
  publisher: string | null;
  publicationDate: string | null;
  pages: number | null;
} | null {
  const d = (json as Record<string, any> | null)?.[`ISBN:${normaliseIsbn(isbn)}`];
  if (!d?.title) return null;
  return {
    title: String(d.title),
    author: d.authors?.[0]?.name ?? null,
    publisher: d.publishers?.[0]?.name ?? null,
    publicationDate: typeof d.publish_date === "string" ? d.publish_date : null,
    pages: Number.isInteger(d.number_of_pages) ? d.number_of_pages : null,
  };
}
export function parseOpds(
  xml: string,
): { title: string; author: string | null; url: string | null; isbn: string | null }[] {
  const out = [];
  for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const e = m[1];
    const title = /<title[^>]*>([\s\S]*?)<\/title>/.exec(e)?.[1]?.trim();
    if (!title) continue;
    out.push({
      title: decodeXml(title),
      author: /<author>[\s\S]*?<name>([\s\S]*?)<\/name>/.exec(e)?.[1]?.trim() ?? null,
      url: /<link[^>]*href="(https?:[^"]+)"[^>]*\/?>/.exec(e)?.[1] ?? null,
      isbn: /urn:isbn:([0-9Xx-]+)/.exec(e)?.[1] ?? null,
    });
  }
  return out.slice(0, 200);
}
const decodeXml = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
export const oembedUrl = (base: string, videoUrl: string) =>
  `${base.replace(/\/+$/, "")}?url=${encodeURIComponent(videoUrl)}&format=json`;
export function parseOembed(
  json: unknown,
): {
  title: string;
  provider: string | null;
  durationMinutes: null;
  thumbnail: string | null;
} | null {
  const j = json as Record<string, unknown> | null;
  return j && typeof j.title === "string"
    ? {
        title: j.title,
        provider: typeof j.provider_name === "string" ? j.provider_name : null,
        durationMinutes: null,
        thumbnail: typeof j.thumbnail_url === "string" ? j.thumbnail_url : null,
      }
    : null;
}
export const proxyLaunchUrl = (proxyBase: string, target: string) =>
  `${proxyBase.replace(/\/+$/, "")}/login?url=${encodeURIComponent(target)}`;
export const signonTicket = (
  secret: string,
  userId: string,
  role: string,
  now: number,
  ttlSec = 300,
) => {
  const exp = Math.floor(now / 1000) + ttlSec;
  const body = Buffer.from(JSON.stringify({ u: userId, r: role, e: exp })).toString("base64url");
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
};
export function verifySignon(
  secret: string,
  ticket: string,
  now: number,
): { userId: string; role: string } | null {
  const [body, sig] = ticket.split(".");
  if (!body || !sig) return null;
  const exp = createHmac("sha256", secret).update(body).digest("base64url");
  if (sig.length !== exp.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(exp)))
    return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString());
    return p.e >= Math.floor(now / 1000) ? { userId: p.u, role: p.r } : null;
  } catch {
    return null;
  }
}
