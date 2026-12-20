/**
 * The server's heartbeat. It runs one pass (scheduler tick, event delivery, job execution) at a fixed pace and never overlaps
 * itself: the old `setInterval(() => app.settle())` started a new pass every second even when the last one was still running,
 * so a slow pass (a large export, a slow webhook) piled up concurrent drains of the same queue and the same event cursors.
 * Stopping waits for the pass in flight, so a shutdown never cuts a job in half.
 */
export interface LoopStats {
  passes: number;
  failures: number;
  skippedOverlaps: number;
  lastDurationMs: number;
  lastError: string | null;
  lastPassAt: string | null;
  running: boolean;
}

export interface Loop {
  stats(): LoopStats;
  /** Runs one pass now (used by tests and by the shutdown flush). Returns false if a pass was already running. */
  trigger(): Promise<boolean>;
  /** Stops the timer and waits for the pass in flight to finish, up to `timeoutMs`. Resolves true if it finished in time. */
  stop(timeoutMs?: number): Promise<boolean>;
}

export function startLoop(
  pass: () => Promise<unknown>,
  opts: { intervalMs?: number; now?: () => Date; onError?: (e: unknown) => void } = {},
): Loop {
  const interval = Math.max(10, opts.intervalMs ?? 1000);
  const now = opts.now ?? (() => new Date());
  const st: LoopStats = {
    passes: 0,
    failures: 0,
    skippedOverlaps: 0,
    lastDurationMs: 0,
    lastError: null,
    lastPassAt: null,
    running: false,
  };
  let inflight: Promise<void> | null = null;
  let stopped = false;

  const run = async (): Promise<boolean> => {
    if (inflight) {
      st.skippedOverlaps++;
      return false;
    }
    st.running = true;
    const t0 = Date.now();
    inflight = (async () => {
      try {
        await pass();
      } catch (e: any) {
        st.failures++;
        st.lastError = String(e?.message ?? e).slice(0, 300);
        opts.onError?.(e);
      } finally {
        st.passes++;
        st.lastDurationMs = Date.now() - t0;
        st.lastPassAt = now().toISOString();
        st.running = false;
      }
    })();
    try {
      await inflight;
    } finally {
      inflight = null;
    }
    return true;
  };

  const timer = setInterval(() => {
    if (!stopped) void run();
  }, interval);
  timer.unref?.();
  return {
    stats: () => ({ ...st }),
    trigger: run,
    async stop(timeoutMs = 10_000) {
      stopped = true;
      clearInterval(timer);
      if (!inflight) return true;
      let timedOut = false;
      const guard = new Promise<void>((r) => {
        const t = setTimeout(() => {
          timedOut = true;
          r();
        }, timeoutMs);
        t.unref?.();
      });
      await Promise.race([inflight, guard]);
      return !timedOut;
    },
  };
}
