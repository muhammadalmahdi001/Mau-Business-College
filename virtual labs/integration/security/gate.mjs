// @ts-check
// INT-209: sign-in admission control. VBL hashes passwords on the CPU of one process (about 20 sign-ins a second on the build machine), so
// 300 people signing in at the same moment used to send 300 calls at once; those at the back of the pile outlived the 10 s upstream timeout, were
// reported as "VBL unavailable", and each timeout also marked VBL as down for everybody. The gate lets MAU_SIGNIN_CONCURRENCY calls run,
// queues the rest in order (up to MAU_SIGNIN_QUEUE), and the upstream timeout only starts when a call is actually sent. A burst is served
// in order and takes as long as VBL needs; only an overflowing queue is refused (503, retry shortly).
import { HttpError } from "../sso/sso.mjs";
export class Gate {
  /** @param {number} limit @param {number} maxQueue */
  constructor(limit, maxQueue) {
    this.limit = Math.max(1, limit);
    this.maxQueue = Math.max(0, maxQueue);
    this.active = 0;
    /** @type {Array<() => void>} */ this.q = [];
    this.stats = { admitted: 0, queued: 0, rejected: 0, max_wait_ms: 0, max_queue: 0 };
  }
  /** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
  async run(fn) {
    if (this.active >= this.limit) {
      if (this.q.length >= this.maxQueue) {
        this.stats.rejected++;
        throw new HttpError(503, "sign-in is busy; try again in a few seconds", {
          code: "signin_busy",
          retry_after_sec: 5,
        });
      }
      const t = Date.now();
      this.stats.queued++;
      await new Promise((ok) => {
        this.q.push(() => ok(undefined));
        this.stats.max_queue = Math.max(this.stats.max_queue, this.q.length);
      });
      this.stats.max_wait_ms = Math.max(this.stats.max_wait_ms, Date.now() - t);
    } else this.active++;
    this.stats.admitted++;
    try {
      return await fn();
    } finally {
      const next = this.q.shift();
      if (next) next();
      else this.active--;
    }
  }
  get queued() {
    return this.q.length;
  }
}
