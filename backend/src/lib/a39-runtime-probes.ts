// A39 PERF023/026 — tiny runtime helpers with no database: an HTTP availability probe and a process resource sampler. Kept separate so they can be run and tested for real.
import fs from "node:fs";
export async function probeUrl(
  url: string,
  timeoutMs = 5000,
  f: typeof fetch = fetch,
): Promise<{ ok: boolean; statusCode: number | null; latencyMs: number; error: string | null }> {
  const t0 = Date.now();
  try {
    const r = await f(url, {
      method: "GET",
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "manual",
    });
    return {
      ok: r.status >= 200 && r.status < 400,
      statusCode: r.status,
      latencyMs: Date.now() - t0,
      error: null,
    };
  } catch (e) {
    return {
      ok: false,
      statusCode: null,
      latencyMs: Date.now() - t0,
      error: ((e as Error).name === "TimeoutError" ? "Timed out" : (e as Error).message).slice(
        0,
        200,
      ),
    };
  }
}
export const eventLoopLagMs = (): Promise<number> =>
  new Promise((resolve) => {
    const t0 = process.hrtime.bigint();
    setImmediate(() => resolve(Math.round(Number(process.hrtime.bigint() - t0) / 1e6)));
  });
export async function sampleProcess(diskPath = process.cwd()) {
  const m = process.memoryUsage();
  let heapLimitMb = 0;
  try {
    heapLimitMb = Math.round(
      (await import("node:v8")).getHeapStatistics().heap_size_limit / 1048576,
    );
  } catch {
    /* unknown */
  }
  let diskUsedPct: number | null = null;
  try {
    const s = fs.statfsSync(diskPath);
    diskUsedPct = s.blocks ? Math.round(((s.blocks - s.bavail) / s.blocks) * 1000) / 10 : null;
  } catch {
    /* statfs unavailable */
  }
  return {
    heapUsedMb: Math.round(m.heapUsed / 1048576),
    heapLimitMb,
    rssMb: Math.round(m.rss / 1048576),
    eventLoopLagMs: await eventLoopLagMs(),
    diskUsedPct,
  };
}
export const diskCapacity = (p: string) => {
  try {
    const s = fs.statfsSync(p);
    return { totalBytes: s.blocks * s.bsize, freeBytes: s.bavail * s.bsize };
  } catch {
    return null;
  }
};
