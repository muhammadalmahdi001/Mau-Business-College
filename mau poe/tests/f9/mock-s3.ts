import http from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { signV4, awsEncode } from "../../src/backend/runtime/b2";

/** A small in-memory S3 server for tests. It VERIFIES the AWS Signature V4 on every request and supports PUT, GET, HEAD, DELETE, list-v2 and multipart. */
export interface MockS3 {
  url: string;
  objects: Map<string, Buffer>;
  calls: string[];
  failNext: Array<{ status: number; times: number; method?: string }>;
  uploads: Map<string, Map<number, Buffer>>;
  badSignatures: number;
  close(): Promise<void>;
}
export async function startMockS3(o: {
  keyId: string;
  secret: string;
  region: string;
  bucket: string;
}): Promise<MockS3> {
  const m: MockS3 = {
    url: "",
    objects: new Map(),
    calls: [],
    failNext: [],
    uploads: new Map(),
    badSignatures: 0,
    close: async () => {},
  };
  const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
  const xmlErr = (res: http.ServerResponse, status: number, code: string, msg: string) => {
    res.writeHead(status, { "content-type": "application/xml" });
    res.end(`<?xml version="1.0"?><Error><Code>${code}</Code><Message>${msg}</Message></Error>`);
  };
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const u = new URL(req.url!, "http://x");
      const method = req.method!;
      m.calls.push(`${method} ${u.pathname}${u.search}`);
      // signature check
      const auth = String(req.headers.authorization ?? "");
      const dateH = String(req.headers["x-amz-date"] ?? "");
      const declared = String(req.headers["x-amz-content-sha256"] ?? "");
      const date = new Date(
        dateH.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, "$1-$2-$3T$4:$5:$6Z"),
      );
      const q: Record<string, string> = {};
      for (const [k, v] of u.searchParams) q[k] = v;
      const extra: Record<string, string> = {};
      const ct = req.headers["content-type"];
      if (ct && /content-type/.test(auth.split("SignedHeaders=")[1] ?? ""))
        extra["content-type"] = String(ct);
      const expect = signV4({
        method,
        host: req.headers.host!,
        path: u.pathname,
        query: q,
        headers: extra,
        payloadSha256: declared,
        region: o.region,
        keyId: o.keyId,
        secret: o.secret,
        date,
      });
      if (auth !== expect.headers.authorization || (body.length && declared !== sha(body))) {
        m.badSignatures++;
        return xmlErr(res, 403, "SignatureDoesNotMatch", "bad signature or payload hash");
      }
      const f = m.failNext.find((x) => x.times > 0 && (!x.method || x.method === method));
      if (f) {
        f.times--;
        return xmlErr(
          res,
          f.status,
          f.status === 503 ? "ServiceUnavailable" : "InternalError",
          "injected failure",
        );
      }
      const prefix = `/${awsEncode(o.bucket)}`;
      if (!u.pathname.startsWith(prefix)) return xmlErr(res, 404, "NoSuchBucket", "no bucket");
      const key = decodeURIComponent(u.pathname.slice(prefix.length + 1));
      if (!key) {
        // list
        const pre = u.searchParams.get("prefix") ?? "";
        const rows = [...m.objects]
          .filter(([k]) => k.startsWith(pre))
          .sort(([a], [b]) => (a < b ? -1 : 1));
        res.writeHead(200, { "content-type": "application/xml" });
        return void res.end(
          `<ListBucketResult><IsTruncated>false</IsTruncated>${rows.map(([k, v]) => `<Contents><Key>${k}</Key><Size>${v.length}</Size></Contents>`).join("")}</ListBucketResult>`,
        );
      }
      if (method === "PUT" && u.searchParams.has("uploadId")) {
        const up = m.uploads.get(u.searchParams.get("uploadId")!);
        if (!up) return xmlErr(res, 404, "NoSuchUpload", "no upload");
        const n = Number(u.searchParams.get("partNumber"));
        up.set(n, body);
        res.writeHead(200, { etag: `"${sha(body).slice(0, 32)}"` });
        return void res.end();
      }
      if (method === "PUT") {
        m.objects.set(key, body);
        res.writeHead(200, { etag: `"${sha(body).slice(0, 32)}"` });
        return void res.end();
      }
      if (method === "POST" && u.searchParams.has("uploads")) {
        const id = randomBytes(6).toString("hex");
        m.uploads.set(id, new Map());
        res.writeHead(200);
        return void res.end(
          `<InitiateMultipartUploadResult><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`,
        );
      }
      if (method === "POST" && u.searchParams.has("uploadId")) {
        const up = m.uploads.get(u.searchParams.get("uploadId")!);
        if (!up) return xmlErr(res, 404, "NoSuchUpload", "no upload");
        const order = [
          ...body.toString().matchAll(/<PartNumber>(\d+)<\/PartNumber><ETag>([^<]*)<\/ETag>/g),
        ].map((x) => Number(x[1]));
        if (!order.length || order.some((n) => !up.has(n)))
          return xmlErr(res, 400, "InvalidPart", "missing part");
        m.objects.set(key, Buffer.concat(order.map((n) => up.get(n)!)));
        m.uploads.delete(u.searchParams.get("uploadId")!);
        res.writeHead(200);
        return void res.end("<CompleteMultipartUploadResult/>");
      }
      if (method === "DELETE" && u.searchParams.has("uploadId")) {
        m.uploads.delete(u.searchParams.get("uploadId")!);
        res.writeHead(204);
        return void res.end();
      }
      if (method === "DELETE") {
        m.objects.delete(key);
        res.writeHead(204);
        return void res.end();
      }
      const obj = m.objects.get(key);
      if (!obj) return xmlErr(res, 404, "NoSuchKey", "not found");
      if (method === "HEAD") {
        res.writeHead(200, { "content-length": obj.length });
        return void res.end();
      }
      if (method === "GET") {
        res.writeHead(200, { "content-length": obj.length });
        return void res.end(obj);
      }
      xmlErr(res, 405, "MethodNotAllowed", "nope");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  m.url = `http://127.0.0.1:${(server.address() as any).port}`;
  m.close = () =>
    new Promise((r) => {
      server.closeAllConnections?.();
      server.close(() => r());
    });
  return m;
}
