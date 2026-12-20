import { t } from '../core/i18n.js';
// Materials tab: upload, version, choose who sees a file, open it, and present PDF or image pages to the whole class.
import { h, mount } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { fmtBytes, fmtDateTime } from '../core/format.js';
import { button, actionButton } from '../ui/button.js';
import { chip } from '../ui/chip.js';
import { toast } from '../ui/toast.js';
import { confirmDialog } from '../ui/modal.js';
import { empty } from '../ui/empty.js';
import { banner } from '../ui/banner.js';
import { bubble } from '../ui/misc.js';

import { lt } from '../learn/i18n.js';
// Slides and documents must be turned into pages before they can be shown to the class.
const CONVERTIBLE = ['pptx', 'ppt', 'odp', 'docx'];
const PRESENTABLE = ['pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp'];

export default function materials(c) {
  const S = `/api/v1/sessions/${c.sid}`;
  const list = h('div'),
    viewer = h('div'),
    progressBox = h('div');
  let items = [],
    pres = null;

  async function load() {
    items = (await c.api.get(`${S}/materials`)).materials;
    pres = await c.api.get(`${S}/presentation`).catch(() => null);
    draw();
    drawViewer();
  }

  async function upload(file, mid) {
    mount(progressBox, banner('info', lt('Uploading {a}…', { a: file.name }), null));
    try {
      await c.api.upload(mid ? `${S}/materials/${mid}/versions` : `${S}/materials`, file);
      toast(lt('File added.'), { tone: 'success' });
      mount(progressBox);
      load();
    } catch (e) {
      mount(progressBox, banner('problem', lt('The upload did not work'), e.plain));
    }
  }
  const pick = mid => {
    const i = h('input', { type: 'file' });
    i.onchange = () => i.files[0] && upload(i.files[0], mid);
    i.click();
  };

  function row(m) {
    const ext = (m.ext || '').toLowerCase();
    const canPresent = c.isStaff && PRESENTABLE.includes(ext) && m.status !== 'removed';
    return h(
      'li',
      {},
      bubble('file'),
      h(
        'div',
        { class: 'grow' },
        h('div', { class: 'title' }, m.title),
        h(
          'div',
          { class: 'sub' },
          lt('{a} · {b} · version {c}', { a: ext.toUpperCase(), b: fmtBytes(m.size), c: m.currentVersion }),
        ),
        c.isStaff && m.audience && m.audience !== 'all'
          ? h(
              'div',
              { class: 'sub' },
              lt('Shared with {a}', {
                a: Array.isArray(m.audience) ? m.audience.length + ' people' : m.audience,
              }),
            )
          : null,
      ),
      m.status === 'removed' ? chip(lt('Removed'), 'problem', 'x') : null,
      actionButton(
        'Open',
        async () => {
          const r = await c.api.post(`${S}/materials/${m.id}/link`);
          window.open(r.url, '_blank', 'noopener');
        },
        { small: true },
      ),
      canPresent
        ? actionButton(
            pres?.materialId === m.id ? 'Presenting' : 'Show to class',
            async () => {
              await c.api.post(`${S}/presentation/open`, { materialId: m.id });
              load();
            },
            { small: true, kind: 'primary', icon: 'screen' },
          )
        : null,
      c.isStaff && CONVERTIBLE.includes(ext) && m.status !== 'removed'
        ? actionButton(
            'Convert to pages',
            async () => {
              await c.api.post(`${S}/b10/presentation/convert`, { materialId: m.id });
              toast(lt('Converted. The pages can now be shown to the class.'), { tone: 'success' });
              load();
            },
            { small: true, icon: 'layout' },
          )
        : null,
      c.isStaff ? button(lt('New version'), { small: true, onclick: () => pick(m.id) }) : null,
      c.isStaff && m.status !== 'removed'
        ? button(lt('Hide from learners'), {
            small: true,
            onclick: async () => {
              await c.api.put(`${S}/materials/${m.id}/audience`, { audience: [] });
              load();
            },
          })
        : null,
      c.isStaff && m.status !== 'removed'
        ? button(lt('Share with everyone'), {
            small: true,
            onclick: async () => {
              await c.api.put(`${S}/materials/${m.id}/audience`, { all: true });
              load();
            },
          })
        : null,
      c.isStaff && m.status !== 'removed'
        ? button(lt('Remove'), {
            small: true,
            kind: 'danger-outline',
            onclick: async () => {
              if (
                await confirmDialog({
                  title: lt('Remove {a}?', { a: m.title }),
                  text: lt('Learners can no longer open it. Earlier versions are kept for the audit record.'),
                  confirmLabel: 'Remove file',
                  danger: true,
                })
              ) {
                await c.api.del(`${S}/materials/${m.id}`);
                load();
              }
            },
          })
        : null,
    );
  }

  function draw() {
    mount(
      list,
      items.length
        ? h('ul', { class: 'rows' }, items.map(row))
        : empty({
            icon: 'file',
            title: lt('No files yet'),
            text: c.isStaff
              ? lt('Add slides, worksheets or drawings for the class.')
              : lt('The trainer has not shared any files.'),
          }),
    );
  }

  async function drawViewer() {
    if (!pres?.materialId) {
      mount(viewer);
      return;
    }
    const m = items.find(x => x.id === pres.materialId);
    let link = null;
    try {
      link = await c.api.post(`${S}/materials/${pres.materialId}/link`);
    } catch {
      /* ignore */
    }
    const ext = (pres.ext || '').toLowerCase();
    const frame = link
      ? ext === 'pdf'
        ? h('iframe', { src: `${link.url}#page=${pres.page}`, title: pres.title || lt('Presented file') })
        : h('img', { src: link.url, alt: pres.title || lt('Presented file') })
      : h('p', { class: 'muted', style: { padding: '12px' } }, lt('The file could not be opened.'));
    mount(
      viewer,
      h(
        'div',
        { class: 'viewer' },
        h(
          'div',
          { class: 'viewer-bar' },
          h('strong', {}, lt('Presenting: {a}', { a: pres.title || m?.title || '' })),
          h('span', { class: 'spacer' }),
          ext === 'pdf' ? chip(lt('Page {a}', { a: pres.page }), 'info', 'file') : null,
          c.isStaff && ext === 'pdf'
            ? [
                button(lt('Previous page'), {
                  small: true,
                  icon: 'chevron-left',
                  onclick: () => c.api.post(`${S}/presentation/page`, { page: Math.max(1, pres.page - 1) }),
                }),
                button(lt('Next page'), {
                  small: true,
                  icon: 'chevron-right',
                  onclick: () => c.api.post(`${S}/presentation/page`, { page: pres.page + 1 }),
                }),
              ]
            : null,
          c.isStaff
            ? button(lt('Stop presenting'), {
                small: true,
                kind: 'danger-outline',
                onclick: () => c.api.post(`${S}/presentation/close`),
              })
            : null,
        ),
        frame,
      ),
    );
  }
  c.on('materials.changed', load);
  c.on('presentation.state', d => {
    pres = d.materialId ? { ...(pres || {}), ...d } : null;
    if (!pres) drawViewer();
    else load();
    if (!c.isStaff && d.materialId) c.badge('materials', 1);
  });
  const bar = c.isStaff
    ? h(
        'div',
        { class: 'row' },
        button(lt('Add a file'), { kind: 'primary', icon: 'upload', onclick: () => pick() }),
        h('span', { class: 'small muted' }, lt('PDF, images, Office files, text, CSV and ZIP up to 100 MB.')),
      )
    : null;
  return {
    id: 'materials',
    title: t('room.tab.files'),
    el: h('div', { class: 'stack' }, viewer, bar, progressBox, list),
    start: load,
    shown: load,
  };
}
