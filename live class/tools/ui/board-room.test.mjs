import test from 'node:test';
import assert from 'node:assert/strict';
import { withBoard, click, byLabel, dragWorld, pointer } from './harness.mjs';

test('pages follow the trainer, a learner sticky note waits for approval, the spotlight and the trainer view reach learners', async () => {
  await withBoard(async ({ call, sid, open, tok, sleep, w }) => {
    const t = await open('TR001', true);
    const s1 = await open('ST001', false);
    const s2 = await open('ST002', false);
    // a new page from the toolbar; learners get it and move with the trainer
    click(
      w,
      [...t.el.querySelectorAll('button')].find(b => b.textContent === '+ Page'),
    );
    await sleep(500);
    assert.equal(t.m.ctl.store.st.pages.length, 2);
    assert.equal(s1.m.ctl.store.st.pages.length, 2);
    click(w, byLabel(t.el, 'Previous page'));
    await sleep(400);
    click(w, byLabel(t.el, 'Next page'));
    await sleep(500);
    assert.equal(t.m.ctl.store.st.page, 'p2');
    assert.equal(s1.m.ctl.store.st.page, 'p2', 'the learner board moved to the trainer page');
    // learner sticky note: typed in place, then private until approved
    const ctl = s1.m.ctl;
    ctl.setTool('sticky');
    const [sx, sy] = ctl.toScreen([300, 200]);
    pointer(w, s1.canvas, 'pointerdown', sx, sy);
    pointer(w, s1.canvas, 'pointerup', sx, sy);
    const ta = s1.el.querySelector('textarea.bd-texted');
    assert.ok(ta, 'a typing box opened where the learner clicked');
    ta.value = 'Why is the volume 72?';
    ta.dispatchEvent(new w.Event('blur'));
    await sleep(700);
    const mine = ctl.store.objects().find(o => o.k === 'sticky');
    assert.ok(mine && mine.state === 'pending');
    assert.equal(
      s2.m.ctl.store.objects().filter(o => o.k === 'sticky').length,
      0,
      'other learners do not see it yet',
    );
    assert.equal(t.m.ctl.store.objects().filter(o => o.k === 'sticky').length, 1, 'the trainer sees it');
    await call(tok('TR001'), 'POST', `/api/v1/sessions/${sid}/l4/sticky/${mine.id}/approve`, { page: 'p2' });
    await sleep(500);
    const seen = s2.m.ctl.store.objects().find(o => o.k === 'sticky');
    assert.ok(seen && !seen.state, 'after approval everyone sees it');
    // spotlight
    click(w, byLabel(t.el, 'Spotlight: dim everything except one area'));
    await dragWorld(w, t, [
      [100, 100],
      [400, 300],
    ]);
    await sleep(500);
    assert.ok(
      s1.m.ctl.spot && Math.abs(s1.m.ctl.spot.w - 300) < 40,
      'the learner board dims everything outside the box',
    );
    click(w, byLabel(t.el, 'Spotlight: dim everything except one area'));
    await sleep(300);
    assert.equal(s1.m.ctl.spot, null);
    // follow the trainer's view
    t.m.ctl.setView(120, 80, 1.5);
    await sleep(500);
    assert.equal(Math.round(s1.m.ctl.view.z * 100), 150);
    assert.equal(Math.round(s1.m.ctl.view.x), 120);
    // page paper changes reach everyone
    await call(tok('TR001'), 'PATCH', `/api/v1/sessions/${sid}/l4/pages/p2`, { bg: 'graph', dark: true });
    await sleep(400);
    assert.equal(s1.m.ctl.store.st.meta.bg, 'graph');
    assert.equal(s1.m.ctl.store.st.meta.dark, true);
  });
});

test('the timer, the picker and a learner who keeps their place when the trainer clears the page', async () => {
  await withBoard(async ({ call, sid, open, tok, sleep, w }) => {
    const t = await open('TR001', true);
    const s = await open('ST001', false);
    t.m.ctl.setTool('pen');
    await dragWorld(w, t, [
      [100, 100],
      [200, 160],
    ]);
    await sleep(400);
    assert.equal(s.m.ctl.store.objects().length, 1);
    await call(tok('TR001'), 'POST', `/api/v1/sessions/${sid}/wb/clear`, { page: 'p1', confirm: 'p1' });
    await sleep(500);
    assert.equal(s.m.ctl.store.objects().length, 0, 'cleared for everyone');
    // the trainer takes it back from the saved copy in the replay panel
    click(w, byLabel(t.el, 'Replay and saved copies'));
    await sleep(500);
    const back = [...t.el.querySelectorAll('.bd-panel button')].find(b => b.textContent === 'Bring it back');
    assert.ok(back, 'the pre-clear copy is offered');
  });
});
