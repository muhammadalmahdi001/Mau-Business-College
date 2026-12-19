// RGA (Replicated Growable Array) text CRDT. Operations commute, so replicas converge whatever order they arrive in
// (causal gaps are buffered). Ids are Lamport pairs [counter, site]; concurrent inserts at one spot order by id (higher first).
import { VErr } from "../util.mjs";
export const cmpId = (a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0);
const key = (id) => `${id[0]}@${id[1]}`;
export const validOp = (o) => {
  const okId = (i) =>
    Array.isArray(i) &&
    i.length === 2 &&
    Number.isInteger(i[0]) &&
    i[0] >= 1 &&
    i[0] < 2 ** 40 &&
    typeof i[1] === "string" &&
    i[1].length >= 1 &&
    i[1].length <= 64;
  if (!o || typeof o !== "object") return false;
  if (o.t === "i")
    return (
      okId(o.id) &&
      (o.after === null || okId(o.after)) &&
      typeof o.ch === "string" &&
      [...o.ch].length === 1
    );
  if (o.t === "d") return okId(o.id);
  return false;
};
export class Doc {
  constructor(site) {
    this.site = site;
    this.clock = 0;
    this.head = { id: [0, ""], ch: "", dead: false, next: null };
    this.idx = new Map();
    this.pending = [];
    this.count = 0;
    this.ops = 0;
  }
  #nodeAt(pos) {
    let n = this.head,
      seen = 0;
    if (pos === 0) return n;
    while (n.next) {
      n = n.next;
      if (!n.dead && ++seen === pos) return n;
    }
    throw new VErr(`position ${pos} is past the end of the document (length ${this.length})`);
  }
  get length() {
    let c = 0;
    for (let n = this.head.next; n; n = n.next) if (!n.dead) c++;
    return c;
  }
  text() {
    let s = "";
    for (let n = this.head.next; n; n = n.next) if (!n.dead) s += n.ch;
    return s;
  }
  // ---- local edits (return the ops to broadcast) ----
  insertAt(pos, str) {
    let prev = this.#nodeAt(pos);
    const out = [];
    for (const ch of str) {
      const op = {
        t: "i",
        id: [++this.clock, this.site],
        after: prev === this.head ? null : prev.id,
        ch,
      };
      out.push(op);
      this.#integrate(op);
      prev = this.idx.get(key(op.id));
    }
    return out;
  }
  deleteAt(pos, len) {
    const out = [];
    let cur = pos === 0 ? this.head : this.#nodeAt(pos),
      taken = 0;
    while (taken < len) {
      cur = cur.next;
      while (cur && cur.dead) cur = cur.next;
      if (!cur) throw new VErr(`delete range exceeds the document length ${this.length}`);
      cur.dead = true;
      this.count++;
      out.push({ t: "d", id: cur.id });
      taken++;
    }
    return out;
  }
  // ---- remote ops ----
  apply(op) {
    if (!validOp(op)) throw new VErr("malformed CRDT operation");
    const r = this.#try(op);
    if (r === "queued") this.pending.push(op);
    else {
      let progress = true;
      while (progress && this.pending.length) {
        progress = false;
        const rest = [];
        for (const p of this.pending) {
          const q = this.#try(p);
          if (q === "queued") rest.push(p);
          else progress = true;
        }
        this.pending = rest;
      }
    }
    return r;
  }
  #try(op) {
    if (op.t === "i") {
      if (this.idx.has(key(op.id))) return "duplicate";
      if (op.after && !this.idx.has(key(op.after))) return "queued";
      this.#integrate(op);
      return "applied";
    }
    const n = this.idx.get(key(op.id));
    if (!n) return "queued";
    if (n.dead) return "duplicate";
    n.dead = true;
    this.count++;
    this.ops++;
    return "applied";
  }
  #integrate(op) {
    const origin = op.after ? this.idx.get(key(op.after)) : this.head;
    let prev = origin;
    while (prev.next && cmpId(prev.next.id, op.id) > 0) prev = prev.next;
    const node = { id: op.id, ch: op.ch, dead: false, next: prev.next };
    prev.next = node;
    this.idx.set(key(op.id), node);
    this.clock = Math.max(this.clock, op.id[0]);
    this.ops++;
  }
  static replay(ops, site = "replica") {
    const d = new Doc(site);
    for (const o of ops) d.apply(o);
    return d;
  }
}
