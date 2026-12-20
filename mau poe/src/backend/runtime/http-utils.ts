import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { gzipSync } from "node:zlib";
import { PoeError } from "../core/service";
import { isIpv4 } from "./config";

/* ------------------------------------------------------------------------------------------------
 * Transport helpers shared by the HTTP server: who is really calling, which browser origins may call,
 * which headers every response carries, how request bodies are read, and how static files are served.
 * ---------------------------------------------------------------------------------------------- */

/** Strips the IPv6 wrapper Node puts around IPv4 peers (::ffff:10.0.0.1 → 10.0.0.1). */
export function normaliseIp(raw: string | undefined | null): string {
  let ip = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (!ip) return "unknown";
  if (ip.startsWith("::ffff:") && isIpv4(ip.slice(7))) ip = ip.slice(7);
  return ip.toLowerCase();
}

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((n, p) => (n << 8) + Number(p), 0) >>> 0;
}

/** True when `ip` equals an entry or falls inside an IPv4 CIDR entry. */
export function ipMatches(ip: string, entries: string[]): boolean {
  const addr = normaliseIp(ip);
  for (const e of entries) {
    if (!e.includes("/")) {
      if (normaliseIp(e) === addr) return true;
      continue;
    }
    const [base, bitsRaw] = e.split("/");
    const bits = Number(bitsRaw);
    if (!isIpv4(base) || !isIpv4(addr)) continue;
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    if ((ipv4ToInt(addr) & mask) === (ipv4ToInt(base) & mask)) return true;
  }
  return false;
}

/**
 * The address of the caller. `X-Forwarded-For` is only believed when the direct peer is a configured reverse proxy, and then the
 * chain is read from the right: the first address that is not itself a trusted proxy is the client. Believing the header from
 * anyone (as the first version did) lets a caller rotate a fake address on every request and walk around the rate limit and the
 * sign-in throttle completely.
 */
export function clientIp(
  peer: string | undefined,
  forwardedFor: string | string[] | undefined,
  trusted: string[],
): string {
  const direct = normaliseIp(peer);
  if (!trusted.length || !ipMatches(direct, trusted)) return direct;
  const chain = String(Array.isArray(forwardedFor) ? forwardedFor.join(",") : (forwardedFor ?? ""))
    .split(",")
    .map((s) => normaliseIp(s))
    .filter((s) => s && s !== "unknown");
  for (let i = chain.length - 1; i >= 0; i--) if (!ipMatches(chain[i], trusted)) return chain[i];
  return chain[0] ?? direct;
}

/* ------------------------------------------------------------------ CORS */

export interface CorsDecision {
  allowed: boolean;
  headers: Record<string, string>;
}
/** Browsers on the main portal's origin may call the API with the Authorization header; no cookies are ever used, so credentials are not enabled. */
export function corsFor(
  origin: string | undefined,
  allowed: string[],
  method: string,
  selfHost?: string,
): CorsDecision {
  if (!origin) return { allowed: true, headers: {} };
  // Browsers attach Origin to same-origin POSTs too. A page served by this very server is never "cross-origin", so it needs no CORS headers and must not be refused.
  if (selfHost) {
    try {
      if (new URL(origin).host.toLowerCase() === selfHost.toLowerCase())
        return { allowed: true, headers: {} };
    } catch {
      /* not a URL: fall through to the list */
    }
  }
  const ok = allowed.includes("*") || allowed.includes(origin);
  if (!ok) return { allowed: false, headers: { Vary: "Origin" } };
  const h: Record<string, string> = {
    "Access-Control-Allow-Origin": allowed.includes("*") ? "*" : origin,
    Vary: "Origin",
    "Access-Control-Expose-Headers": "X-Request-Id, Retry-After",
  };
  if (method === "OPTIONS")
    Object.assign(h, {
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers":
        "Authorization, Content-Type, Idempotency-Key, X-Chunk-Offset, X-Chunk-Sha256, Last-Event-ID",
      "Access-Control-Max-Age": "600",
    });
  return { allowed: true, headers: h };
}

/* ------------------------------------------------------------------ security headers */

export function securityHeaders(o: { hsts: boolean; html?: boolean }): Record<string, string> {
  const h: Record<string, string> = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-site",
    "Permissions-Policy": "camera=(self), microphone=(self), geolocation=(), payment=()",
    "X-Frame-Options": "DENY",
  };
  if (o.hsts) h["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
  if (o.html)
    h["Content-Security-Policy"] =
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'";
  return h;
}

/* ------------------------------------------------------------------ request ids */

const REQ_ID = /^[A-Za-z0-9_.:-]{8,64}$/;
/** Keeps a caller-supplied id when it is safe to log, otherwise makes one, so one request can be followed through the proxy and these logs. */
export function requestId(req: IncomingMessage, make: () => string): string {
  const h = req.headers["x-request-id"];
  return typeof h === "string" && REQ_ID.test(h) ? h : make();
}

/* ------------------------------------------------------------------ bodies */

/**
 * Reads a body up to `limit` bytes. Past the limit it stops reading and rejects with 413 WITHOUT destroying the socket, so the
 * server can still answer the client with a proper JSON error (destroying it made the browser see a dropped connection and
 * show "you are offline"). The rest of the upload is discarded as it arrives.
 */
export function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise<Buffer>((ok, bad) => {
    const declared = Number(req.headers["content-length"]);
    if (Number.isFinite(declared) && declared > limit) {
      req.resume();
      return bad(
        new PoeError(
          "PAYLOAD_TOO_LARGE",
          `request body is larger than the ${limit} byte limit`,
          413,
        ),
      );
    }
    const parts: Buffer[] = [];
    let n = 0;
    let over = false;
    req.on("data", (c: Buffer) => {
      n += c.length;
      if (over) return;
      if (n > limit) {
        over = true;
        parts.length = 0;
        return;
      }
      parts.push(c);
    });
    req.on("end", () =>
      over
        ? bad(
            new PoeError(
              "PAYLOAD_TOO_LARGE",
              `request body is larger than the ${limit} byte limit`,
              413,
            ),
          )
        : ok(Buffer.concat(parts)),
    );
    req.on("error", bad);
  });
}

/** Parses a JSON body, treating an empty body as `null`. Malformed JSON is a 400, not a server error. */
export function parseJson(buf: Buffer): unknown {
  const text = buf.toString("utf8");
  if (!text.trim()) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new PoeError("BAD_JSON", "request body is not valid JSON", 400);
  }
}

/* ------------------------------------------------------------------ static files */

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".map": "application/json",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};
const COMPRESSIBLE = new Set([
  ".html",
  ".js",
  ".mjs",
  ".css",
  ".json",
  ".svg",
  ".map",
  ".txt",
  ".webmanifest",
]);
const MAX_CACHED_BYTES = 8 * 1024 * 1024;

interface CachedFile {
  body: Buffer;
  gzip: Buffer | null;
  etag: string;
  mime: string;
  mtimeMs: number;
  immutable: boolean;
}

/**
 * Serves the built app from memory. The first version read every file from disk on every request, sent no validators and marked
 * even content-hashed font files `no-cache`, so each page view re-downloaded the whole app. Files under /assets/ carry a content
 * hash in their name and are cached for a year; everything else is revalidated with an ETag (a 304 costs no body). Text files are
 * gzip-compressed once. A changed file on disk is noticed through its modification time.
 */
export class StaticServer {
  private cache = new Map<string, CachedFile>();
  constructor(
    private root: string,
    private hsts = false,
  ) {
    this.root = resolve(root);
  }

  /** Resolves a request path to a file inside the root; null means not found or outside the root (path traversal). */
  locate(urlPath: string): string | null {
    let rel: string;
    try {
      rel = decodeURIComponent(urlPath);
    } catch {
      return null;
    }
    if (rel.includes("\0")) return null;
    rel = rel === "/" ? "index.html" : normalize(rel).replace(/^([/\\])+/, "");
    const file = resolve(this.root, rel);
    if (!(file === this.root || file.startsWith(this.root + sep))) return null;
    return existsSync(file) && statSync(file).isFile() ? file : null;
  }

  private load(file: string): CachedFile {
    const st = statSync(file);
    const hit = this.cache.get(file);
    if (hit && hit.mtimeMs === st.mtimeMs) return hit;
    const body = readFileSync(file);
    const ext = extname(file).toLowerCase();
    const entry: CachedFile = {
      body,
      gzip: COMPRESSIBLE.has(ext) && body.length > 1024 ? gzipSync(body) : null,
      etag: `"${createHash("sha256").update(body).digest("base64url").slice(0, 22)}"`,
      mime: MIME[ext] ?? "application/octet-stream",
      mtimeMs: st.mtimeMs,
      immutable: /[\\/]assets[\\/]/.test(file),
    };
    if (body.length <= MAX_CACHED_BYTES) {
      if (this.cache.size > 400) this.cache.clear();
      this.cache.set(file, entry);
    }
    return entry;
  }

  /** Writes the response. Returns the status it sent. Unknown extensionless paths fall back to index.html so client-side routes work on reload. */
  serve(
    req: IncomingMessage,
    res: ServerResponse,
    urlPath: string,
    extra: Record<string, string> = {},
  ): number {
    let file = this.locate(urlPath);
    if (!file) {
      const hasExt = extname(urlPath) !== "";
      const idx = join(this.root, "index.html");
      if (hasExt || !existsSync(idx)) {
        res.writeHead(404, {
          "Content-Type": "text/plain; charset=utf-8",
          ...securityHeaders({ hsts: this.hsts }),
          ...extra,
        });
        res.end("not found");
        return 404;
      }
      file = idx;
    }
    const f = this.load(file);
    const isHtml = f.mime.startsWith("text/html");
    const headers: Record<string, string> = {
      "Content-Type": f.mime,
      ETag: f.etag,
      "Cache-Control": f.immutable ? "public, max-age=31536000, immutable" : "no-cache",
      Vary: "Accept-Encoding",
      ...securityHeaders({ hsts: this.hsts, html: isHtml }),
      ...extra,
    };
    if (req.headers["if-none-match"] === f.etag) {
      res.writeHead(304, headers);
      res.end();
      return 304;
    }
    const wantsGzip = f.gzip && /\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""));
    const body = wantsGzip ? f.gzip! : f.body;
    if (wantsGzip) headers["Content-Encoding"] = "gzip";
    headers["Content-Length"] = String(body.length);
    res.writeHead(200, headers);
    res.end(req.method === "HEAD" ? undefined : body);
    return 200;
  }
}
