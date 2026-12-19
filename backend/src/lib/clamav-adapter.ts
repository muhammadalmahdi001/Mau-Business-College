// A36 FIL005 / SEC014 — ClamAV adapter. Speaks the clamd INSTREAM protocol over TCP (CLAMAV_HOST, CLAMAV_PORT default 3310). Not exercised here: no clamd server is available in the build sandbox.
import net from "node:net";
import { parseClamReply } from "./a36-fil-rules.js";
export const clamConfigured = () => !!process.env.CLAMAV_HOST?.trim();
export function clamScan(
  bytes: Buffer,
  timeoutMs = 30_000,
): Promise<ReturnType<typeof parseClamReply>> {
  return new Promise((resolve) => {
    const sock = net.connect({
      host: process.env.CLAMAV_HOST!.trim(),
      port: Number(process.env.CLAMAV_PORT ?? 3310),
    });
    let reply = "";
    let done = false;
    const finish = (v: ReturnType<typeof parseClamReply>) => {
      if (done) return;
      done = true;
      sock.destroy();
      resolve(v);
    };
    sock.setTimeout(timeoutMs, () =>
      finish({ verdict: "error", signature: null, detail: "The scanner timed out." }),
    );
    sock.on("error", (e) =>
      finish({ verdict: "error", signature: null, detail: `Scanner unreachable: ${e.message}` }),
    );
    sock.on("data", (d) => {
      reply += d.toString("latin1");
    });
    sock.on("end", () => finish(parseClamReply(reply)));
    sock.on("connect", () => {
      sock.write("zINSTREAM\0");
      for (let i = 0; i < bytes.length; i += 65_536) {
        const chunk = bytes.subarray(i, Math.min(bytes.length, i + 65_536));
        const len = Buffer.alloc(4);
        len.writeUInt32BE(chunk.length);
        sock.write(len);
        sock.write(chunk);
      }
      sock.write(Buffer.alloc(4));
    });
  });
}
