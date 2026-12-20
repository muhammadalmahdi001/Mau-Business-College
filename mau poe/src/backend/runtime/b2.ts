import { createHash, createHmac, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, statSync } from "node:fs";
import { open, rename, unlink } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

/**
 * Backblaze B2 through its S3-compatible API, with no third-party dependency (AWS Signature Version 4 is implemented here and checked
 * against AWS's published test vectors and against botocore in the test suite).
 *
 * What it does: upload a file (one request, or multipart for big files such as video), download an object to a file, ask for an object's
 * size, delete, list. Every request is retried with back-off on network errors, 408/429 and 5xx (B2 answers 503 when it is busy);
 * a failed multipart upload is aborted so no half-finished parts keep costing storage. Nothing here knows about evidence: the blob store
 * hands it files that are already encrypted, so Backblaze only ever sees ciphertext.
 */
export interface B2Config {
  keyId: string;
  applicationKey: string;
  bucket: string;
  /** e.g. us-west-004. Used for the endpoint https://s3.<region>.backblazeb2.com and for the signature. */
  region: string;
  /** Overrides the endpoint (tests, private gateways). Must include the scheme. */
  endpoint?: string;
  /** Folder-like prefix inside the bucket, e.g. "poe/". */
  prefix?: string;
  /** Files at or above this size are uploaded in parts. */
  multipartThresholdBytes?: number;
  partSizeBytes?: number;
  maxAttempts?: number;
  baseDelayMs?: number;
  requestTimeoutMs?: number;
  /** Clock for the signature (tests). */
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
}

export interface RemoteObjects {
  readonly kind: string;
  putFile(key: string, file: string): Promise<{ size: number }>;
  head(key: string): Promise<{ size: number } | null>;
  getToFile(key: string, dest: string): Promise<{ size: number }>;
  delete(key: string): Promise<void>;
  list(prefix: string, max?: number): Promise<Array<{ key: string; size: number }>>;
  /** A cheap, side-effect-free call used by health checks; throws a descriptive error if the bucket or keys are wrong. */
  ping(): Promise<{ ok: true; latencyMs: number }>;
}

export class B2Error extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "B2Error";
  }
}

const sha256hex = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");
const hmac = (k: Uint8Array | string, d: string) => createHmac("sha256", k).update(d).digest();
export const EMPTY_SHA256 = sha256hex("");

/** RFC 3986 percent-encoding as AWS wants it (unreserved characters stay, everything else is %XX). */
export const awsEncode = (s: string, keepSlash = false) =>
  [...Buffer.from(s, "utf8")]
    .map((c) => {
      const ch = String.fromCharCode(c);
      return /[A-Za-z0-9\-._~]/.test(ch) || (keepSlash && ch === "/")
        ? ch
        : "%" + c.toString(16).toUpperCase().padStart(2, "0");
    })
    .join("");

export interface SignInput {
  method: string;
  host: string;
  path: string;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  payloadSha256: string;
  region: string;
  service?: string;
  keyId: string;
  secret: string;
  date: Date;
}
export interface Signed {
  headers: Record<string, string>;
  canonicalRequest: string;
  stringToSign: string;
  signature: string;
}

/** AWS Signature Version 4. `path` must already be the exact path that will be sent (encode it with awsEncode(.., true)). */
export function signV4(i: SignInput): Signed {
  const service = i.service ?? "s3";
  const iso = i.date.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const day = iso.slice(0, 8);
  const h: Record<string, string> = {
    host: i.host,
    "x-amz-content-sha256": i.payloadSha256,
    "x-amz-date": iso,
  };
  for (const [k, v] of Object.entries(i.headers ?? {}))
    h[k.toLowerCase()] = v.trim().replace(/\s+/g, " ");
  const names = Object.keys(h).sort();
  const canonHeaders = names.map((n) => `${n}:${h[n]}\n`).join("");
  const signedHeaders = names.join(";");
  const q = Object.entries(i.query ?? {})
    .map(([k, v]) => [awsEncode(k), awsEncode(v)] as const)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const canonicalRequest = [i.method, i.path, q, canonHeaders, signedHeaders, i.payloadSha256].join(
    "\n",
  );
  const scope = `${day}/${i.region}/${service}/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", iso, scope, sha256hex(canonicalRequest)].join("\n");
  const kSigning = hmac(
    hmac(hmac(hmac("AWS4" + i.secret, day), i.region), service),
    "aws4_request",
  );
  const signature = createHmac("sha256", kSigning).update(stringToSign).digest("hex");
  return {
    headers: {
      ...h,
      authorization: `AWS4-HMAC-SHA256 Credential=${i.keyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
    canonicalRequest,
    stringToSign,
    signature,
  };
}

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);
const xmlTag = (xml: string, tag: string) => {
  const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml);
  return m ? m[1] : undefined;
};
const xmlAll = (xml: string, tag: string) =>
  [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g"))].map((m) => m[1]);
const unxml = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

interface Resp {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}
const errFrom = (r: Resp, what: string): B2Error => {
  const text = r.body.toString("utf8");
  const code = xmlTag(text, "Code") ?? `HTTP_${r.status}`;
  const msg = unxml(xmlTag(text, "Message") ?? "").slice(0, 200);
  return new B2Error(
    `${what}: ${code}${msg ? ` - ${msg}` : ""} (HTTP ${r.status})`,
    r.status,
    code,
    RETRYABLE_STATUS.has(r.status) || code === "SlowDown" || code === "RequestTimeout",
  );
};

export class B2Client implements RemoteObjects {
  readonly kind = "backblaze-b2";
  private readonly url: URL;
  private readonly cfg: Required<
    Pick<
      B2Config,
      | "multipartThresholdBytes"
      | "partSizeBytes"
      | "maxAttempts"
      | "baseDelayMs"
      | "requestTimeoutMs"
    >
  > &
    B2Config;
  private readonly now: () => Date;
  private readonly sleep: (ms: number) => Promise<void>;
  /** Counters for /metrics. */
  readonly stats = {
    requests: 0,
    retries: 0,
    failures: 0,
    bytesUp: 0,
    bytesDown: 0,
    multipartUploads: 0,
  };

  constructor(cfg: B2Config) {
    if (!cfg.keyId || !cfg.applicationKey || !cfg.bucket)
      throw new Error("B2 needs a key id, an application key and a bucket name");
    this.cfg = {
      multipartThresholdBytes: 64 * 1024 * 1024,
      partSizeBytes: 32 * 1024 * 1024,
      maxAttempts: 5,
      baseDelayMs: 400,
      requestTimeoutMs: 120_000,
      ...cfg,
    };
    if (this.cfg.partSizeBytes < 5 * 1024 * 1024 && !cfg.endpoint?.startsWith("http://"))
      throw new Error("B2 part size must be at least 5 MiB");
    this.url = new URL(cfg.endpoint ?? `https://s3.${cfg.region}.backblazeb2.com`);
    this.now = cfg.now ?? (() => new Date());
    this.sleep = cfg.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  private objectKey(key: string) {
    return `${this.cfg.prefix ?? ""}${key}`.replace(/^\/+/, "");
  }
  private pathFor(key?: string) {
    return (
      "/" +
      awsEncode(this.cfg.bucket) +
      (key === undefined ? "" : "/" + awsEncode(this.objectKey(key), true))
    );
  }

  /** One signed HTTP exchange. `body` may be a Buffer or a function returning a fresh stream (so a retry can start over). */
  private async once(
    method: string,
    path: string,
    query: Record<string, string>,
    body: Buffer | (() => Readable) | undefined,
    payloadSha256: string,
    length: number,
    extra: Record<string, string> = {},
    sink?: string,
  ): Promise<Resp> {
    const signed = signV4({
      method,
      host: this.url.host,
      path,
      query,
      headers: extra,
      payloadSha256,
      region: this.cfg.region,
      keyId: this.cfg.keyId,
      secret: this.cfg.applicationKey,
      date: this.now(),
    });
    const qs = Object.entries(query)
      .map(([k, v]) => `${awsEncode(k)}=${awsEncode(v)}`)
      .sort()
      .join("&");
    const headers = { ...signed.headers } as Record<string, string | number>;
    delete headers.host;
    if (body !== undefined || method === "PUT" || method === "POST")
      headers["content-length"] = length;
    const lib = this.url.protocol === "http:" ? http : https;
    this.stats.requests++;
    return new Promise<Resp>((resolve, reject) => {
      const req = lib.request(
        {
          protocol: this.url.protocol,
          hostname: this.url.hostname,
          port: this.url.port || undefined,
          method,
          path: path + (qs ? `?${qs}` : ""),
          headers,
          timeout: this.cfg.requestTimeoutMs,
        },
        (res) => {
          const status = res.statusCode ?? 0;
          if (sink && status >= 200 && status < 300) {
            // stream a good download straight to disk
            const out = createWriteStream(sink);
            let n = 0;
            res.on("data", (c: Buffer) => {
              n += c.length;
            });
            pipeline(res, out).then(() => {
              this.stats.bytesDown += n;
              resolve({ status, headers: res.headers, body: Buffer.alloc(0) });
            }, reject);
            return;
          }
          const parts: Buffer[] = [];
          res.on("data", (c: Buffer) => parts.push(c));
          res.on("end", () =>
            resolve({ status, headers: res.headers, body: Buffer.concat(parts) }),
          );
          res.on("error", reject);
        },
      );
      req.on("timeout", () => req.destroy(new Error("request timed out")));
      req.on("error", reject);
      if (body === undefined) req.end();
      else if (Buffer.isBuffer(body)) {
        this.stats.bytesUp += body.length;
        req.end(body);
      } else {
        const s = body();
        s.on("error", (e) => req.destroy(e));
        s.on("data", (c: Buffer) => {
          this.stats.bytesUp += c.length;
        });
        s.pipe(req);
      }
    });
  }

  /** Runs `once` with retries. 404 on HEAD/GET is returned to the caller (not an error). */
  private async call(
    what: string,
    method: string,
    path: string,
    query: Record<string, string>,
    body: Buffer | (() => Readable) | undefined,
    payloadSha256: string,
    length: number,
    extra: Record<string, string> = {},
    opts: { sink?: string; okStatuses?: number[] } = {},
  ): Promise<Resp> {
    let last: unknown;
    for (let attempt = 1; attempt <= this.cfg.maxAttempts; attempt++) {
      try {
        const r = await this.once(
          method,
          path,
          query,
          body,
          payloadSha256,
          length,
          extra,
          opts.sink,
        );
        if ((r.status >= 200 && r.status < 300) || opts.okStatuses?.includes(r.status)) return r;
        const e = errFrom(r, what);
        if (!e.retryable) {
          this.stats.failures++;
          throw e;
        }
        last = e;
      } catch (e: any) {
        if (e instanceof B2Error && !e.retryable) throw e;
        last =
          e instanceof B2Error
            ? e
            : new B2Error(
                `${what}: network error: ${String(e?.message ?? e).slice(0, 160)}`,
                0,
                "NETWORK",
                true,
              );
      }
      if (attempt < this.cfg.maxAttempts) {
        this.stats.retries++;
        await this.sleep(
          Math.min(20_000, this.cfg.baseDelayMs * 2 ** (attempt - 1)) * (0.75 + Math.random() / 2),
        );
      }
    }
    this.stats.failures++;
    throw last as Error;
  }

  async ping() {
    const t = Date.now();
    await this.call(
      "ping",
      "GET",
      this.pathFor(),
      { "list-type": "2", "max-keys": "1", prefix: this.cfg.prefix ?? "" },
      undefined,
      EMPTY_SHA256,
      0,
    );
    return { ok: true as const, latencyMs: Date.now() - t };
  }

  async head(key: string) {
    const r = await this.call(
      `check ${key}`,
      "HEAD",
      this.pathFor(key),
      {},
      undefined,
      EMPTY_SHA256,
      0,
      {},
      { okStatuses: [404] },
    );
    return r.status === 404 ? null : { size: Number(r.headers["content-length"] ?? -1) };
  }

  async delete(key: string) {
    await this.call(
      `delete ${key}`,
      "DELETE",
      this.pathFor(key),
      {},
      undefined,
      EMPTY_SHA256,
      0,
      {},
      { okStatuses: [404] },
    );
  }

  async list(prefix: string, max = 1000) {
    const out: Array<{ key: string; size: number }> = [];
    let token: string | undefined;
    const full = this.objectKey(prefix);
    do {
      const q: Record<string, string> = {
        "list-type": "2",
        prefix: full,
        "max-keys": String(Math.min(1000, max - out.length)),
      };
      if (token) q["continuation-token"] = token;
      const r = await this.call(
        "list objects",
        "GET",
        this.pathFor(),
        q,
        undefined,
        EMPTY_SHA256,
        0,
      );
      const xml = r.body.toString("utf8");
      for (const c of xmlAll(xml, "Contents")) {
        const k = unxml(xmlTag(c, "Key") ?? "");
        out.push({
          key: k.slice((this.cfg.prefix ?? "").length),
          size: Number(xmlTag(c, "Size") ?? 0),
        });
      }
      token =
        xmlTag(xml, "IsTruncated") === "true"
          ? unxml(xmlTag(xml, "NextContinuationToken") ?? "") || undefined
          : undefined;
    } while (token && out.length < max);
    return out;
  }

  private async fileSha256(file: string, start = 0, end?: number): Promise<string> {
    const h = createHash("sha256");
    for await (const c of createReadStream(file, {
      start,
      end: end === undefined ? undefined : end - 1,
    }))
      h.update(c as Buffer);
    return h.digest("hex");
  }

  async putFile(key: string, file: string) {
    const size = statSync(file).size;
    const path = this.pathFor(key);
    if (size < this.cfg.multipartThresholdBytes) {
      const digest = await this.fileSha256(file);
      await this.call(
        `upload ${key}`,
        "PUT",
        path,
        {},
        () => createReadStream(file),
        digest,
        size,
        { "content-type": "application/octet-stream" },
      );
      // Never trust "200 OK" alone: ask the bucket what it now holds.
      const h = await this.head(key);
      if (!h || h.size !== size)
        throw new B2Error(
          `upload ${key}: the bucket reports ${h ? h.size : "no"} bytes after upload, expected ${size}`,
          0,
          "SIZE_MISMATCH",
          false,
        );
      return { size };
    }
    this.stats.multipartUploads++;
    const init = await this.call(
      `start multipart ${key}`,
      "POST",
      path,
      { uploads: "" },
      undefined,
      EMPTY_SHA256,
      0,
      { "content-type": "application/octet-stream" },
    );
    const uploadId = xmlTag(init.body.toString("utf8"), "UploadId");
    if (!uploadId)
      throw new B2Error(
        "multipart start: no UploadId in the answer",
        init.status,
        "BAD_RESPONSE",
        false,
      );
    try {
      const etags: string[] = [];
      const ps = this.cfg.partSizeBytes;
      const n = Math.ceil(size / ps);
      for (let p = 0; p < n; p++) {
        const start = p * ps;
        const end = Math.min(size, start + ps);
        const digest = await this.fileSha256(file, start, end);
        const r = await this.call(
          `upload part ${p + 1}/${n} of ${key}`,
          "PUT",
          path,
          { partNumber: String(p + 1), uploadId },
          () => createReadStream(file, { start, end: end - 1 }),
          digest,
          end - start,
        );
        const etag = r.headers.etag;
        if (!etag)
          throw new B2Error(
            `part ${p + 1} came back without an ETag`,
            r.status,
            "BAD_RESPONSE",
            false,
          );
        etags.push(String(etag));
      }
      const xml = `<CompleteMultipartUpload>${etags.map((e, i) => `<Part><PartNumber>${i + 1}</PartNumber><ETag>${e.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}</ETag></Part>`).join("")}</CompleteMultipartUpload>`;
      const buf = Buffer.from(xml);
      const done = await this.call(
        `finish multipart ${key}`,
        "POST",
        path,
        { uploadId },
        buf,
        sha256hex(buf),
        buf.length,
        { "content-type": "application/xml" },
      );
      if (/<Error>/.test(done.body.toString("utf8")))
        throw new B2Error(
          `finish multipart ${key}: ${unxml(xmlTag(done.body.toString("utf8"), "Message") ?? "refused")}`,
          done.status,
          xmlTag(done.body.toString("utf8"), "Code") ?? "COMPLETE_FAILED",
          false,
        );
      const h = await this.head(key);
      if (!h || h.size !== size)
        throw new B2Error(
          `upload ${key}: the bucket reports ${h ? h.size : "no"} bytes after multipart upload, expected ${size}`,
          0,
          "SIZE_MISMATCH",
          false,
        );
      return { size };
    } catch (e) {
      try {
        await this.call(
          `abort multipart ${key}`,
          "DELETE",
          path,
          { uploadId },
          undefined,
          EMPTY_SHA256,
          0,
          {},
          { okStatuses: [404] },
        );
      } catch {
        /* nothing more can be done; a lifecycle rule cleans stray parts */
      }
      throw e;
    }
  }

  async getToFile(key: string, dest: string) {
    const tmp = `${dest}.dl-${randomBytes(5).toString("hex")}`;
    try {
      const r = await this.call(
        `download ${key}`,
        "GET",
        this.pathFor(key),
        {},
        undefined,
        EMPTY_SHA256,
        0,
        {},
        { sink: tmp },
      );
      const want = Number(r.headers["content-length"] ?? -1);
      const fh = await open(tmp, "r");
      const got = (await fh.stat()).size;
      await fh.close();
      if (want >= 0 && want !== got)
        throw new B2Error(
          `download ${key}: received ${got} of ${want} bytes`,
          0,
          "SHORT_READ",
          true,
        );
      await rename(tmp, dest);
      return { size: got };
    } catch (e) {
      try {
        await unlink(tmp);
      } catch {
        /* not created */
      }
      throw e;
    }
  }
}

/** Reads the B2 settings from the environment. Returns null when B2 is not configured, or a list of problems when it is half-configured. */
export function b2ConfigFromEnv(
  env: Record<string, string | undefined>,
  prod: boolean,
): { config: B2Config | null; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const t = (n: string) => env[n]?.trim() || undefined;
  const mode = (t("POE_STORAGE") ?? (t("POE_B2_BUCKET") ? "b2" : "local")).toLowerCase();
  if (mode !== "b2" && mode !== "local")
    errors.push(`POE_STORAGE must be "local" or "b2" (got "${mode}")`);
  if (mode !== "b2") {
    if (prod)
      warnings.push(
        'POE_STORAGE is "local": evidence files live only on this server\'s disk. Set POE_STORAGE=b2 and the POE_B2_* variables to store them in Backblaze B2',
      );
    return { config: null, errors, warnings };
  }
  const need = ["POE_B2_KEY_ID", "POE_B2_APPLICATION_KEY", "POE_B2_BUCKET"];
  for (const n of need) if (!t(n)) errors.push(`${n} is required when POE_STORAGE=b2`);
  const endpoint = t("POE_B2_ENDPOINT");
  let region = t("POE_B2_REGION");
  if (endpoint) {
    try {
      const u = new URL(endpoint);
      if (prod && u.protocol !== "https:")
        errors.push("POE_B2_ENDPOINT must use https in production");
      if (!region) {
        const m = /^s3\.([a-z0-9-]+)\.backblazeb2\.com$/.exec(u.host);
        region = m?.[1];
      }
    } catch {
      errors.push(`POE_B2_ENDPOINT "${endpoint}" is not a valid URL`);
    }
  }
  if (!region)
    errors.push(
      'POE_B2_REGION is required (for example us-west-004; it is the part between "s3." and ".backblazeb2.com" in your bucket\'s endpoint)',
    );
  else if (!/^[a-z0-9-]{3,30}$/.test(region))
    errors.push(`POE_B2_REGION "${region}" does not look like a region name such as us-west-004`);
  const bucket = t("POE_B2_BUCKET");
  if (bucket && !/^[A-Za-z0-9][A-Za-z0-9-.]{4,62}[A-Za-z0-9]$/.test(bucket))
    errors.push(`POE_B2_BUCKET "${bucket}" is not a valid bucket name`);
  let prefix = t("POE_B2_PREFIX") ?? "poe/";
  if (prefix.startsWith("/")) errors.push('POE_B2_PREFIX must not start with "/"');
  if (prefix && !prefix.endsWith("/")) prefix += "/";
  if (errors.length) return { config: null, errors, warnings };
  return {
    config: {
      keyId: t("POE_B2_KEY_ID")!,
      applicationKey: t("POE_B2_APPLICATION_KEY")!,
      bucket: bucket!,
      region: region!,
      endpoint,
      prefix,
    },
    errors,
    warnings,
  };
}
