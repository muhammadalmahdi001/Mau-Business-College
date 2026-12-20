import test from 'node:test';
import assert from 'node:assert/strict';
import { withBoard, drag } from './harness.mjs';

test('the board opens, a trainer draws with the pen, and the stroke is on the server', async () => {
  await withBoard(async ({ call, sid, open, tok, sleep }) => {
    const t = await open('TR001', true);
    assert.ok(t.canvas, 'canvas exists');
    const w = t.canvas.ownerDocument.defaultView;
    // the view fits the 960x540 frame in a 1000x600 canvas: screen = world * z + offset
    await drag(w, t.canvas, [
      [100, 100],
      [150, 120],
      [200, 110],
      [260, 160],
    ]);
    await sleep(300);
    const r = await call(tok('TR001'), 'GET', `/api/v1/sessions/${sid}/l4/board`);
    assert.equal(r.j.objects.length, 1);
    assert.equal(r.j.objects[0].k, 'stroke');
  });
});
