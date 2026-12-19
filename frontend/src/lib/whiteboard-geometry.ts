// A44 LIVE015 — pure geometry for the live whiteboard canvas. Coordinates are stored as 0..1 fractions of the board so every screen size draws the same picture. No DOM here, so it can be tested without a browser.
export type Pt = [number, number];
export type BoardItem =
  | { seq: number; kind: "stroke"; points: Pt[]; color: string; size: number }
  | {
      seq: number;
      kind: "shape";
      shape: "line" | "rect" | "ellipse" | "arrow";
      a: Pt;
      b: Pt;
      color: string;
      size: number;
    }
  | { seq: number; kind: "text"; at: Pt; text: string; color: string; size: number };
export const clamp01 = (n: number) => Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0));
export const toNorm = (x: number, y: number, w: number, h: number): Pt => [
  clamp01(x / Math.max(w, 1)),
  clamp01(y / Math.max(h, 1)),
];
export const toPx = (p: Pt, w: number, h: number): Pt => [p[0] * w, p[1] * h];
/** Drops points closer than `minDist` (fraction of board) and caps the stroke length so a payload stays small. */
export function simplify(points: Pt[], minDist = 0.002, maxPoints = 400): Pt[] {
  if (points.length <= 2) return points;
  const out: Pt[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const l = out[out.length - 1];
    if (Math.hypot(points[i][0] - l[0], points[i][1] - l[1]) >= minDist) out.push(points[i]);
  }
  out.push(points[points.length - 1]);
  if (out.length <= maxPoints) return out;
  const step = out.length / maxPoints;
  return Array.from(
    { length: maxPoints },
    (_, i) => out[Math.min(out.length - 1, Math.floor(i * step))],
  );
}
export const distToSegment = (p: Pt, a: Pt, b: Pt) => {
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
};
/** Finds the topmost item within `radius` of a point, for the eraser. */
export function hitTest(items: BoardItem[], p: Pt, radius = 0.02): number | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === "stroke") {
      for (let k = 1; k < it.points.length; k++)
        if (distToSegment(p, it.points[k - 1], it.points[k]) <= radius) return it.seq;
      if (
        it.points.length === 1 &&
        Math.hypot(p[0] - it.points[0][0], p[1] - it.points[0][1]) <= radius
      )
        return it.seq;
    } else if (it.kind === "shape") {
      const [a, b] = [it.a, it.b];
      if (it.shape === "rect" || it.shape === "ellipse") {
        const x0 = Math.min(a[0], b[0]),
          x1 = Math.max(a[0], b[0]),
          y0 = Math.min(a[1], b[1]),
          y1 = Math.max(a[1], b[1]);
        const edge = [
          [x0, y0, x1, y0],
          [x1, y0, x1, y1],
          [x1, y1, x0, y1],
          [x0, y1, x0, y0],
        ].some(([ax, ay, bx, by]) => distToSegment(p, [ax, ay], [bx, by]) <= radius);
        if (edge) return it.seq;
      } else if (distToSegment(p, a, b) <= radius) return it.seq;
    } else if (
      Math.abs(p[0] - it.at[0]) <= it.text.length * 0.008 + radius &&
      Math.abs(p[1] - it.at[1]) <= 0.03 + radius
    )
      return it.seq;
  }
  return null;
}
/** Turns the server's ordered operations into the items to draw: erased targets disappear, clear wipes everything before it. */
export function replay(
  ops: { seq: number; op: string; payload: any; userId?: string }[],
): BoardItem[] {
  let items: (BoardItem & { userId?: string })[] = [];
  const undone = new Set<number>();
  for (const o of [...ops].sort((a, b) => a.seq - b.seq)) {
    const p = o.payload ?? {};
    if (o.op === "clear") items = [];
    else if (o.op === "erase") items = items.filter((i) => i.seq !== Number(p.targetSeq));
    else if (o.op === "undo") {
      const mine = [...items].reverse().find((i) => i.userId === o.userId && !undone.has(i.seq));
      if (mine) undone.add(mine.seq);
    } else if (o.op === "stroke" && Array.isArray(p.points) && p.points.length)
      items.push({
        userId: o.userId,
        seq: o.seq,
        kind: "stroke",
        points: p.points.map((q: Pt) => [clamp01(q[0]), clamp01(q[1])] as Pt),
        color: String(p.color ?? "#111827"),
        size: Math.min(40, Math.max(1, Number(p.size ?? 3))),
      });
    else if (o.op === "shape" && p.a && p.b)
      items.push({
        userId: o.userId,
        seq: o.seq,
        kind: "shape",
        shape: p.shape ?? "line",
        a: p.a,
        b: p.b,
        color: String(p.color ?? "#111827"),
        size: Math.min(40, Math.max(1, Number(p.size ?? 3))),
      });
    else if (o.op === "text" && p.at && typeof p.text === "string")
      items.push({
        userId: o.userId,
        seq: o.seq,
        kind: "text",
        at: p.at,
        text: p.text.slice(0, 200),
        color: String(p.color ?? "#111827"),
        size: Math.min(72, Math.max(10, Number(p.size ?? 18))),
      });
  }
  return items
    .filter((i) => !undone.has(i.seq))
    .map(({ userId: _u, ...rest }) => rest as BoardItem);
}
export const arrowHead = (a: Pt, b: Pt, len = 0.02): [Pt, Pt] => {
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  return [
    [b[0] - len * Math.cos(ang - 0.5), b[1] - len * Math.sin(ang - 0.5)],
    [b[0] - len * Math.cos(ang + 0.5), b[1] - len * Math.sin(ang + 0.5)],
  ];
};
export const COLORS = ["#111827", "#dc2626", "#2563eb", "#16a34a", "#d97706", "#7c3aed", "#ffffff"];
