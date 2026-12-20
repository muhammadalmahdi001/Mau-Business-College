import { createHash } from "node:crypto";
import { topicMatches } from "../core/topics";
import type { DomainEvent, EventBus, Store } from "./types";

const COL = "bus.events";
const CUR = "bus.cursors";
const META = "bus.meta";

export { topicMatches };

/**
 * Durable, ordered, at-least-once event bus. Every event is written to the store first (so a crash never loses it);
 * each named subscriber has a persisted cursor and only advances after its handler succeeded. A handler that throws
 * is retried on the next drain, up to `maxHandlerFailures`, after which the event is skipped for that subscriber and
 * recorded in `bus.deadLetters` (a poisoned event must not block the stream forever).
 */
export class StoreEventBus implements EventBus {
  private subs = new Map<
    string,
    { pattern: string; handler: (e: DomainEvent) => void | Promise<void> }
  >();
  private draining: Promise<number> | null = null;
  constructor(
    private store: Store,
    private now: () => Date,
    private maxHandlerFailures = 5,
  ) {}

  publish<T>(
    type: string,
    data: T,
    meta: { actor?: string; entity?: { kind: string; id: string } } = {},
  ): DomainEvent<T> {
    if (!/^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/.test(type))
      throw new Error(`event type must look like 'portfolio.submitted' (got '${type}')`);
    const seq = this.store.nextSeq("bus.seq");
    const at = this.now().toISOString();
    const e: DomainEvent<T> = {
      seq,
      id: createHash("sha256").update(`${seq}|${type}|${at}`).digest("hex").slice(0, 16),
      at,
      type,
      actor: meta.actor ?? "system",
      entity: meta.entity,
      data,
    };
    this.store.put(COL, String(seq).padStart(12, "0"), e);
    return e;
  }

  subscribe(
    name: string,
    pattern: string,
    handler: (e: DomainEvent) => void | Promise<void>,
  ): () => void {
    this.subs.set(name, { pattern, handler });
    if (this.store.version(CUR, name) === 0)
      this.store.put(CUR, name, { seq: this.lastSeq(), failures: {} }); // new subscribers see only future events
    return () => {
      this.subs.delete(name);
    };
  }

  /**
   * Events after `seq`, oldest first. Events are keyed by their zero-padded sequence number, so this reads exactly the keys it
   * returns instead of parsing the whole collection (the SSE stream and every drain call it, so a full scan made each call
   * slower as the history grew). Sequence numbers removed by retention are skipped, and the scan never starts below the floor.
   */
  since(seq: number, limit = 500): DomainEvent[] {
    const out: DomainEvent[] = [];
    const last = this.lastSeq();
    for (let s = Math.max(seq, this.floor()) + 1; s <= last && out.length < limit; s++) {
      const e = this.store.get<DomainEvent>(COL, String(s).padStart(12, "0"));
      if (e) out.push(e);
    }
    return out;
  }
  /** The highest sequence number ever issued (the counter, not a scan). */
  lastSeq(): number {
    return this.store.counters()["bus.seq"] ?? 0;
  }
  /** Sequence numbers at or below this have been pruned and will never be delivered again. */
  floor(): number {
    return this.store.get<{ floor: number }>(META, "floor")?.floor ?? 0;
  }

  /**
   * Removes delivered history: events at or below `beforeSeq`, but never anything a subscriber has not yet consumed, so retention
   * cannot lose an event that is still waiting for a handler. Returns how many events were removed.
   */
  prune(beforeSeq: number): number {
    const slowest = [...this.store.list<{ seq: number }>(CUR)].reduce(
      (m, c) => Math.min(m, c.doc.seq),
      Number.POSITIVE_INFINITY,
    );
    const cutoff = Math.min(
      beforeSeq,
      Number.isFinite(slowest) ? slowest : beforeSeq,
      this.lastSeq(),
    );
    const from = this.floor();
    if (cutoff <= from) return 0;
    let removed = 0;
    for (let s = from + 1; s <= cutoff; s++) {
      if (this.store.delete(COL, String(s).padStart(12, "0"))) removed++;
    }
    this.store.put(META, "floor", { floor: cutoff });
    return removed;
  }

  drain(): Promise<number> {
    if (this.draining) return this.draining;
    this.draining = this.run().finally(() => {
      this.draining = null;
    });
    return this.draining;
  }

  private async run(): Promise<number> {
    let delivered = 0;
    for (const [name, sub] of this.subs) {
      const cur = this.store.get<{ seq: number; failures: Record<string, number> }>(CUR, name) ?? {
        seq: 0,
        failures: {},
      };
      for (const e of this.since(cur.seq, 1000)) {
        if (topicMatches(sub.pattern, e.type)) {
          try {
            await sub.handler(e);
            delivered++;
          } catch (err: any) {
            const n = (cur.failures[e.seq] ?? 0) + 1;
            cur.failures[e.seq] = n;
            if (n < this.maxHandlerFailures) {
              this.store.put(CUR, name, cur);
              break;
            } // stop here, retry this event next drain
            this.store.put("bus.deadLetters", `${name}:${e.seq}`, {
              subscriber: name,
              event: e,
              error: String(err?.message ?? err),
              at: this.now().toISOString(),
            });
            delete cur.failures[e.seq];
          }
        }
        cur.seq = e.seq;
        this.store.put(CUR, name, cur);
      }
    }
    return delivered;
  }
}
