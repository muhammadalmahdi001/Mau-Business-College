// A44 LIVE015 — whiteboard geometry: replay, undo, erase, hit testing, simplify. Pure code, no browser needed.
import test from "node:test";
import assert from "node:assert/strict";
import {
  replay,
  simplify,
  hitTest,
  toNorm,
  toPx,
  clamp01,
  type Pt,
} from "../../frontend/src/lib/whiteboard-geometry";

const stroke = (seq: number, userId: string, pts: Pt[]) => ({
  seq,
  userId,
  op: "stroke",
  payload: { points: pts, color: "#111827", size: 3 },
});
const group = (name: string, f: () => void) => {
  f();
  void name;
};
const it = (name: string, f: () => void) => test(name, f);
group("whiteboard replay", () => {
  it("draws strokes in order and clear wipes earlier items", () => {
    const items = replay([
      stroke(1, "a", [
        [0, 0],
        [1, 1],
      ]),
      stroke(2, "a", [
        [0.2, 0.2],
        [0.4, 0.4],
      ]),
      { seq: 3, op: "clear", payload: {}, userId: "h" },
      stroke(4, "b", [
        [0, 0.5],
        [1, 0.5],
      ]),
    ]);
    assert.deepEqual(
      items.map((i) => i.seq),
      [4],
    );
  });
  it("undo removes only that user's latest item", () => {
    const items = replay([
      stroke(1, "a", [
        [0, 0],
        [1, 1],
      ]),
      stroke(2, "b", [
        [0, 0],
        [1, 0],
      ]),
      stroke(3, "a", [
        [0, 1],
        [1, 1],
      ]),
      { seq: 4, op: "undo", payload: {}, userId: "a" },
    ]);
    assert.deepEqual(
      items.map((i) => i.seq),
      [1, 2],
    );
  });
  it("erase removes the target", () => {
    const items = replay([
      stroke(1, "a", [
        [0, 0],
        [1, 1],
      ]),
      { seq: 2, op: "erase", payload: { targetSeq: 1 }, userId: "a" },
    ]);
    assert.equal(items.length, 0);
  });
  it("clamps wild coordinates and limits sizes", () => {
    const [it0] = replay([
      {
        seq: 1,
        op: "stroke",
        payload: {
          points: [
            [-5, 9],
            [2, 2],
          ],
          size: 999,
        },
        userId: "a",
      },
    ]);
    assert.deepEqual(it0.kind === "stroke" && it0.points[0], [0, 1]);
    assert.equal(it0.kind === "stroke" && it0.size, 40);
  });
  it("ignores ops it does not understand", () => {
    assert.equal(
      replay([
        { seq: 1, op: "stroke", payload: { points: [] }, userId: "a" },
        { seq: 2, op: "mystery", payload: {}, userId: "a" },
      ]).length,
      0,
    );
  });
});
group("whiteboard helpers", () => {
  it("normalises and restores pixel positions", () => {
    const n = toNorm(640, 360, 1280, 720);
    assert.deepEqual(n, [0.5, 0.5]);
    assert.deepEqual(toPx(n, 1280, 720), [640, 360]);
    assert.equal(clamp01(NaN), 0);
  });
  it("simplify drops near-duplicates and caps length", () => {
    const pts: Pt[] = Array.from({ length: 2000 }, (_, i) => [i / 2000, 0.5] as Pt);
    const s = simplify(pts, 0.0001, 400);
    assert.ok(s.length <= 400);
    assert.deepEqual(s[0], pts[0]);
    assert.equal(
      simplify([
        [0, 0],
        [0.0001, 0],
        [1, 1],
      ] as Pt[]).length,
      2,
    );
  });
  it("hit testing finds the topmost item near the point", () => {
    const items = replay([
      stroke(1, "a", [
        [0, 0.5],
        [1, 0.5],
      ]),
      {
        seq: 2,
        op: "shape",
        payload: { shape: "rect", a: [0.2, 0.2], b: [0.6, 0.6] },
        userId: "a",
      },
    ]);
    assert.equal(hitTest(items, [0.4, 0.5]), 1);
    assert.equal(hitTest(items, [0.4, 0.2]), 2);
    assert.equal(hitTest(items, [0.9, 0.9]), null);
  });
});
