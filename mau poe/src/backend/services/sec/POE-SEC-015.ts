import { defineService, ensure, needRt } from "../../core/service";
import { scanBytes, type ScanResult } from "../../core/scan";
import { C } from "../../runtime/collections";

/**
 * Scans an upload (given as bytes, or as the key of a stored blob that is streamed through the scanner in bounded memory)
 * and records the verdict. The built-in engine is structural + signature based; a production host adds clamd through the
 * same record format. A file is never marked clean because the scan was skipped: an unavailable engine yields `error`.
 */
export default defineService<
  { filename: string; mime?: string; bytes?: Uint8Array; blobKey?: string; maxScanBytes?: number },
  ScanResult & { scanId: string; scannedBytes: number; truncated: boolean }
>(
  {
    code: "POE-SEC-015",
    name: "Scan uploads for malware using an appropriate configured service",
    roles: [
      "system_admin",
      "student",
      "trainer",
      "internal_assessor",
      "programme_coordinator",
      "qa_officer",
      "attachment_supervisor",
      "employer_rep",
    ],
  },
  async ({ filename, mime, bytes, blobKey, maxScanBytes = 64 * 1024 * 1024 }, ctx) => {
    ensure(!!bytes !== !!blobKey, "give either bytes or blobKey");
    let data = bytes;
    let truncated = false;
    if (blobKey) {
      const rt = needRt(ctx);
      const parts: Uint8Array[] = [];
      let n = 0;
      for await (const c of rt.blobs.read(blobKey)) {
        parts.push(c);
        n += c.length;
        if (n >= maxScanBytes) {
          truncated = true;
          break;
        }
      }
      data = new Uint8Array(Buffer.concat(parts));
    }
    const r = scanBytes(data!, filename, mime);
    const scanId = `S-${Buffer.from(data!.subarray(0, 16)).toString("hex")}-${data!.length}`;
    if (truncated)
      r.findings.push({
        id: "scan.truncated",
        severity: "warn",
        message: `only the first ${maxScanBytes} bytes were scanned`,
      });
    if (ctx.rt)
      ctx.rt.store.put(C.scan, scanId, {
        at: ctx.now().toISOString(),
        filename,
        verdict: r.verdict,
        findings: r.findings.map((f) => f.id),
      });
    return {
      ...r,
      verdict: truncated && r.verdict === "clean" ? "suspicious" : r.verdict,
      scanId,
      scannedBytes: data!.length,
      truncated,
    };
  },
);
