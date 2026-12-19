// Pages, history, library, export, personal settings, shortcut help and the command palette.
import * as V from './lib/vec.js';
import { SHORTCUTS } from './input.js';
import { BACKGROUNDS } from './manage-consts.js';
import { h } from '../../core/dom.js';
import { download } from '../../core/dom.js';
import { panel, field, numInput, select, textBtn, note } from './ui.js';
import { formDialog, confirmDialog } from '../../ui/modal.js';
import { sceneFromOps } from './lib/scene.js';
import { lt } from '../../learn/i18n.js';

const BG_NAMES = {
  plain: 'Plain',
  grid: 'Squares',
  graph: 'Graph paper',
  lined: 'Lined',
  dots: 'Dots',
  isodots: 'Isometric dots',
};

export function openPages(ctl) {
  const S = `/api/v1/sessions/${ctl.c.sid}/l4`;
  const P = panel(ctl, { id: 'pages', title: 'This page and all pages' });
  const st = ctl.store.st;
  const bg = select(
    BACKGROUNDS.map(b => [b, BG_NAMES[b]]),
    st.meta.bg,
    v => ctl.c.api.patch(`${S}/pages/${st.page}`, { bg: v }).catch(e => ctl.toast(e.plain, 'error')),
  );
  const dark = h('input', { type: 'checkbox', checked: !!st.meta.dark });
  dark.addEventListener('change', () =>
    ctl.c.api.patch(`${S}/pages/${st.page}`, { dark: dark.checked }).catch(e => ctl.toast(e.plain, 'error')),
  );
  const name = h('input', {
    class: 'bd-in',
    value: st.meta.name || '',
    placeholder: 'Page name',
    'aria-label': 'Page name',
  });
  name.addEventListener('change', () =>
    ctl.c.api
      .patch(`${S}/pages/${st.page}`, { name: name.value.slice(0, 60) })
      .catch(e => ctl.toast(e.plain, 'error')),
  );
  const ppu = numInput(st.meta.scale.ppu, { min: 1, max: 400, onInput: () => {} });
  const unit = select(
    [
      ['cm', 'centimetres'],
      ['mm', 'millimetres'],
      ['in', 'inches'],
      ['px', 'pixels'],
    ],
    st.meta.scale.unit,
    () => {},
  );
  const saveScale = textBtn('Set the scale', () =>
    ctl.c.api
      .patch(`${S}/pages/${st.page}`, { ppu: Number(ppu.value), unit: unit.value })
      .then(() => ctl.toast('Rulers and dimension lines now use this scale.', 'success'))
      .catch(e => ctl.toast(e.plain, 'error')),
  );
  const snap = numInput(st.meta.snap || 0, { min: 0, max: 200, step: 1 });
  const saveSnap = textBtn('Set grid snapping', () =>
    ctl.c.api
      .patch(`${S}/pages/${st.page}`, { snap: Number(snap.value) })
      .catch(e => ctl.toast(e.plain, 'error')),
  );
  const notes = h('textarea', {
    class: 'bd-in',
    rows: 4,
    placeholder: 'Private notes for you. Learners never receive these.',
    'aria-label': 'Private notes for this page',
  });
  notes.value = st.meta.notes || '';
  notes.addEventListener('change', () =>
    ctl.c.api
      .patch(`${S}/pages/${st.page}`, { notes: notes.value.slice(0, 4000) })
      .catch(e => ctl.toast(e.plain, 'error')),
  );
  const list = h('ol', { class: 'bd-pagelist' });
  const draw = () => {
    list.replaceChildren(
      ...ctl.store.st.pages.map((p, i) =>
        h(
          'li',
          { class: p.id === ctl.store.st.page ? 'on' : '' },
          h(
            'button',
            { type: 'button', class: 'bd-pgbtn', onclick: () => ctl.gotoPageId(p.id) },
            `${i + 1}. ${p.name || 'Page ' + (i + 1)}`,
            h('small', {}, ` ${p.count} object${p.count === 1 ? '' : 's'}`),
          ),
          textBtn('↑', () => move(i, -1), { title: 'Move up', disabled: i === 0 }),
          textBtn('↓', () => move(i, 1), {
            title: 'Move down',
            disabled: i === ctl.store.st.pages.length - 1,
          }),
          textBtn('Copy', () =>
            ctl.c.api
              .post(`${S}/pages`, { copyFrom: p.id, name: p.name ? p.name + ' (copy)' : undefined })
              .catch(e => ctl.toast(e.plain, 'error')),
          ),
          textBtn(
            'Delete',
            async () => {
              if (
                await confirmDialog({
                  title: lt('Delete this page?'),
                  text: 'The page is removed. A snapshot is kept in case you need it back.',
                  confirmLabel: 'Delete the page',
                  danger: true,
                })
              )
                ctl.c.api.del(`${S}/pages/${p.id}`).catch(e => ctl.toast(e.plain, 'error'));
            },
            { kind: 'danger' },
          ),
        ),
      ),
    );
  };
  const move = (i, d) => {
    const ids = ctl.store.st.pages.map(p => p.id);
    [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    ctl.c.api.post(`${S}/pages/reorder`, { order: ids }).catch(e => ctl.toast(e.plain, 'error'));
  };
  const un = ctl.store.subscribe(w => (w === 'load' || w === 'pages') && draw());
  ctl.on('pages', draw);
  void un;
  P.body.append(
    field('Page name', name),
    field('Paper', bg),
    h('label', { class: 'bd-check' }, dark, h('span', {}, 'Dark board (chalkboard)')),
    h(
      'div',
      { class: 'bd-row2' },
      field('One centimetre is how many pixels?', ppu),
      field('Unit', unit),
      saveScale,
    ),
    h('div', { class: 'bd-row2' }, field('Snap to a grid of (pixels, 0 = off)', snap), saveSnap),
    field('Private notes', notes),
    h('div', { class: 'bd-sub' }, 'All pages'),
    list,
    h(
      'div',
      { class: 'bd-row2' },
      textBtn(
        '+ New blank page',
        () => ctl.c.api.post(`${S}/pages`, {}).catch(e => ctl.toast(e.plain, 'error')),
        { kind: 'primary' },
      ),
      textBtn('+ New page like this one', () =>
        ctl.c.api.post(`${S}/pages`, { copyFrom: ctl.store.st.page }).catch(e => ctl.toast(e.plain, 'error')),
      ),
    ),
  );
  draw();
}

export function openHistory(ctl) {
  const S = `/api/v1/sessions/${ctl.c.sid}/l4`;
  const P = panel(ctl, { id: 'history', title: 'Replay this page', wide: true });
  const slider = h('input', {
    type: 'range',
    min: 0,
    max: 0,
    value: 0,
    class: 'bd-range',
    'aria-label': 'Moment in the lesson',
  });
  const info = h('div', { class: 'bd-hint', role: 'status' });
  let steps = [],
    saved = null;
  const show = async i => {
    try {
      const r = await ctl.c.api.get(`${S}/history/scene?page=${ctl.store.st.page}&i=${i}`);
      ctl.store.st.scene = {
        order: r.objects.map(o => o.id),
        map: Object.fromEntries(r.objects.map(o => [o.id, o])),
      };
      ctl.requestDraw();
      const s = steps[i - 1];
      info.textContent =
        i === 0
          ? 'The empty page.'
          : `Step ${i} of ${steps.length}: ${s?.kind || ''} at ${s?.ts ? new Date(s.ts).toLocaleTimeString() : ''}`;
    } catch (e) {
      info.textContent = e.plain || e.message;
    }
  };
  slider.addEventListener('input', () => show(Number(slider.value)));
  let playing = null;
  const play = textBtn('Play', () => {
    if (playing) {
      clearInterval(playing);
      playing = null;
      return (play.textContent = 'Play');
    }
    play.textContent = 'Pause';
    if (Number(slider.value) >= steps.length) slider.value = 0;
    playing = setInterval(() => {
      const next = Number(slider.value) + 1;
      if (next > steps.length) {
        clearInterval(playing);
        playing = null;
        play.textContent = 'Play';
        return;
      }
      slider.value = next;
      show(next);
    }, 350);
  });
  const restore = textBtn(
    'Put this moment on a new page',
    async () => {
      try {
        await ctl.c.api.post(`${S}/history/restore`, {
          page: ctl.store.st.page,
          upto: Number(slider.value),
          name: 'Earlier moment',
        });
        ctl.toast('Saved as a new page.', 'success');
      } catch (e) {
        ctl.toast(e.plain, 'error');
      }
    },
    { kind: 'primary' },
  );
  const close = () => {
    clearInterval(playing);
    if (saved) {
      // leave the replay: show the real board again
      ctl.store.load(ctl.store.st.page).catch(() => {});
    }
  };
  P.el.querySelector('.bd-x').addEventListener('click', close);
  (async () => {
    try {
      const r = await ctl.c.api.get(`${S}/history?page=${ctl.store.st.page}`);
      steps = r.steps;
      slider.max = steps.length;
      slider.value = steps.length;
      saved = true;
      info.textContent = steps.length
        ? `${steps.length} steps. Drag to go back in time.`
        : 'Nothing has been drawn on this page yet.';
    } catch (e) {
      info.textContent = e.plain;
    }
  })();
  const snaps = h('div', { class: 'bd-snaps' });
  (async () => {
    try {
      const r = await ctl.c.api.get(`${S}/snapshots`);
      snaps.replaceChildren(
        h('div', { class: 'bd-sub' }, 'Saved copies (before a clear, a delete or a restore)'),
        ...(r.snapshots.length
          ? r.snapshots.map(s =>
              h(
                'div',
                { class: 'bd-trow' },
                h(
                  'span',
                  {},
                  `${s.reason.replace('_', ' ')} · ${s.page} · ${s.objects} objects · ${new Date(s.ts).toLocaleTimeString()}`,
                ),
                textBtn('Bring it back', async () => {
                  if (
                    await confirmDialog({
                      title: lt('Bring this copy back?'),
                      text: 'It replaces the page. The page as it is now is saved first so you can undo this.',
                      confirmLabel: 'Bring it back',
                    })
                  )
                    ctl.c.api
                      .post(`${S}/snapshots/${s.id}/restore`, {})
                      .then(() => ctl.toast('Restored.', 'success'))
                      .catch(e => ctl.toast(e.plain, 'error'));
                }),
              ),
            )
          : [h('p', { class: 'bd-hint' }, 'No saved copies yet.')]),
      );
    } catch {
      /* optional */
    }
  })();
  P.body.append(
    slider,
    info,
    h('div', { class: 'bd-row2' }, play, restore),
    snaps,
    note('While you replay, the board shows the past. Close this panel to return to the live board.'),
  );
  void V;
  void sceneFromOps;
}

export function openLibrary(ctl) {
  const P = panel(ctl, { id: 'library', title: 'My saved diagrams and pages', wide: true });
  const list = h('div', { class: 'bd-lib' });
  const load = async () => {
    try {
      const r = await ctl.c.api.get('/api/v1/l4/library');
      list.replaceChildren(
        ...(r.items.length
          ? r.items.map(it =>
              h(
                'div',
                { class: 'bd-trow' },
                h('strong', {}, it.name),
                h('small', {}, `${it.kind === 'page' ? 'whole page' : 'selection'} · ${it.count} objects`),
                textBtn(
                  'Put on this page',
                  async () => {
                    try {
                      const c = ctl.viewCentre();
                      await ctl.c.api.post(`/api/v1/sessions/${ctl.c.sid}/l4/library/${it.id}/insert`, {
                        page: ctl.store.st.page,
                        x: c[0],
                        y: c[1],
                      });
                      await ctl.store.load(ctl.store.st.page);
                    } catch (e) {
                      ctl.toast(e.plain, 'error');
                    }
                  },
                  { kind: 'primary' },
                ),
                textBtn('Delete', async () => {
                  await ctl.c.api.del(`/api/v1/l4/library/${it.id}`).catch(e => ctl.toast(e.plain, 'error'));
                  load();
                }),
              ),
            )
          : [
              h(
                'p',
                { class: 'bd-hint' },
                'Nothing saved yet. Select what you drew and use “Save for later”, or save the whole page below.',
              ),
            ]),
      );
    } catch (e) {
      list.textContent = e.plain || e.message;
    }
  };
  P.body.append(
    textBtn(
      'Save this whole page for later',
      async () => {
        const v = await formDialog({
          title: 'Save this page',
          fields: [{ name: 'name', label: 'Name', required: true }],
          submitLabel: 'Save',
        });
        if (!v) return;
        try {
          await ctl.c.api.post(`/api/v1/sessions/${ctl.c.sid}/l4/library`, {
            name: v.name,
            page: ctl.store.st.page,
          });
          load();
        } catch (e) {
          ctl.toast(e.plain, 'error');
        }
      },
      { kind: 'primary' },
    ),
    list,
  );
  load();
}
export async function saveSelectionToLibrary(ctl) {
  const ids = [...ctl.selection];
  if (!ids.length) return;
  const v = await formDialog({
    title: 'Save for later',
    fields: [{ name: 'name', label: 'Name', required: true }],
    submitLabel: 'Save',
  });
  if (!v) return;
  try {
    await ctl.c.api.post(`/api/v1/sessions/${ctl.c.sid}/l4/library`, {
      name: v.name,
      page: ctl.store.st.page,
      ids,
    });
    ctl.toast('Saved. Find it under “My saved”.', 'success');
  } catch (e) {
    ctl.toast(e.plain, 'error');
  }
}

export function openExport(ctl) {
  const S = `/api/v1/sessions/${ctl.c.sid}/l4`;
  const P = panel(ctl, { id: 'export', title: 'Take the board home' });
  const get = async (fmt, page) => {
    try {
      const blob = await ctl.c.api.blob(`${S}/export?format=${fmt}&page=${page}`);
      const a = h('a', { href: URL.createObjectURL(blob), download: `board-${page}.${fmt}` });
      document.body.append(a);
      a.click();
      setTimeout(() => {
        URL.revokeObjectURL(a.href);
        a.remove();
      }, 1000);
    } catch (e) {
      ctl.toast(e.plain || 'Could not make the file.', 'error');
    }
  };
  const png = textBtn('This page as a picture (PNG)', () => {
    const cv = ctl.exportCanvas();
    cv.toBlob(b => {
      const a = h('a', { href: URL.createObjectURL(b), download: `board-${ctl.store.st.page}.png` });
      document.body.append(a);
      a.click();
      setTimeout(() => (URL.revokeObjectURL(a.href), a.remove()), 1000);
    });
  });
  const allow = h('input', { type: 'checkbox', checked: true });
  allow.addEventListener('change', () =>
    ctl.c.api.put(`${S}/export/allow`, { learners: allow.checked }).catch(e => ctl.toast(e.plain, 'error')),
  );
  P.body.append(
    h(
      'div',
      { class: 'bd-col' },
      textBtn('All pages as a PDF (print-ready)', () => get('pdf', 'all'), { kind: 'primary' }),
      textBtn('This page as a PDF', () => get('pdf', ctl.store.st.page)),
      png,
      textBtn('This page as an SVG (editable picture)', () => get('svg', ctl.store.st.page)),
    ),
    ctl.c.isStaff
      ? h('label', { class: 'bd-check' }, allow, h('span', {}, 'Learners may download the board'))
      : null,
    ctl.c.isStaff
      ? h(
          'div',
          { class: 'bd-row2' },
          textBtn('What I said, with times (text)', async () => {
            try {
              const t = await ctl.c.api.text(`${S}/dictation.txt`);
              download('board-dictation.txt', t, 'text/plain');
            } catch (e) {
              ctl.toast(e.plain, 'error');
            }
          }),
        )
      : null,
    note('PDF and SVG keep lines sharp at any size. Trainer notes are never included.'),
  );
}

export function openSettings(ctl) {
  const P = panel(ctl, { id: 'settings', title: 'My board settings' });
  const p = ctl.prefs;
  const tg = (key, label) => {
    const i = h('input', { type: 'checkbox', checked: !!p[key] });
    i.addEventListener('change', () => ctl.savePrefs({ [key]: i.checked }));
    return h('label', { class: 'bd-check' }, i, h('span', {}, lt(label)));
  };
  const stab = h('input', {
    type: 'range',
    min: 0,
    max: 0.9,
    step: 0.05,
    value: p.stabiliser,
    class: 'bd-range',
    'aria-label': 'Pen steadiness',
  });
  stab.addEventListener('change', () => ctl.savePrefs({ stabiliser: Number(stab.value) }));
  const grid = numInput(p.grid || 0, {
    min: 0,
    max: 200,
    step: 1,
    onInput: i => i.value !== '' && ctl.savePrefs({ grid: Number(i.value) }),
  });
  P.body.append(
    field('Pen steadiness (higher = smoother lines)', stab),
    tg('snap', 'Hold still at the end of a stroke to turn it into a clean shape'),
    tg('palm', 'Ignore my hand resting on the screen when I use a pen'),
    tg('leftHanded', 'Left-handed: put the toolbar on the right'),
    tg('highContrast', 'High contrast board (dark)'),
    field('My own snapping grid (pixels, 0 = off)', grid),
    field(
      'Language I speak to the board',
      select(
        [
          ['en', 'English'],
          ['sw', 'Kiswahili'],
        ],
        p.voiceLang,
        v => ctl.savePrefs({ voiceLang: v }),
      ),
    ),
    note('These follow you to every class.'),
  );
}

export function openHelp(ctl) {
  const P = panel(ctl, { id: 'help', title: 'Shortcuts and tips', wide: true });
  P.body.append(
    h(
      'table',
      { class: 'bd-mt' },
      h(
        'tbody',
        {},
        SHORTCUTS.map(([k, d]) => h('tr', {}, h('th', { scope: 'row' }, h('kbd', {}, k)), h('td', {}, d))),
      ),
    ),
    h(
      'ul',
      { class: 'bd-tips' },
      h('li', {}, 'Draw a figure by hand, select it, press “Make accurate”, and type the real measurements.'),
      h(
        'li',
        {},
        'Hold the pen still for half a second at the end of a stroke: it becomes a clean line, circle, box or triangle.',
      ),
      h('li', {}, 'Put a ruler on the board and draw along its edge for a perfectly straight line.'),
      h(
        'li',
        {},
        'Press the microphone and just teach: your words are written, and “formula x squared plus one” writes maths.',
      ),
      h('li', {}, 'Two fingers move and zoom the board. Space + drag does the same with a mouse.'),
    ),
  );
}

// A search box for every tool and action ("cube", "graph", "undo", "next page" ...).
export function openPalette(ctl, actions) {
  const P = panel(ctl, { id: 'palette', title: 'Find a tool or action', side: 'centre' });
  const q = h('input', {
    class: 'bd-in',
    placeholder: 'Type: cube, graph, undo, timer, export …',
    'aria-label': 'Find a tool or action',
  });
  const list = h('div', { class: 'bd-pal', role: 'listbox' });
  let sel = 0,
    shown = [];
  const draw = () => {
    const t = q.value.trim().toLowerCase();
    shown = actions
      .filter(a => !t || (a.label + ' ' + (a.words || '')).toLowerCase().includes(t))
      .slice(0, 12);
    sel = Math.min(sel, Math.max(0, shown.length - 1));
    list.replaceChildren(
      ...shown.map((a, i) => {
        const b = h(
          'button',
          {
            type: 'button',
            role: 'option',
            class: i === sel ? 'on' : '',
            'aria-selected': String(i === sel),
          },
          a.label,
          a.key ? h('kbd', {}, a.key) : null,
        );
        b.addEventListener('click', () => run(a));
        return b;
      }),
    );
  };
  const run = a => {
    P.close();
    a.run();
  };
  q.addEventListener('input', () => ((sel = 0), draw()));
  q.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') e.preventDefault(), (sel = Math.min(shown.length - 1, sel + 1)), draw();
    else if (e.key === 'ArrowUp') e.preventDefault(), (sel = Math.max(0, sel - 1)), draw();
    else if (e.key === 'Enter' && shown[sel]) run(shown[sel]);
  });
  P.body.append(q, list);
  draw();
  q.focus();
}
