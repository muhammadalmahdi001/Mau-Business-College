// Class desk, "Materials": who has opened what, when each file will appear for students, replacing a file with a better
// version, whether PDFs can be read by a screen reader, how long each file is, what students can already see before
// the class opens, and what the class thought of the lesson.
import { h, clear } from '../../core/dom.js';
import { card } from '../../ui/misc.js';
import { button, actionButton } from '../../ui/button.js';
import { selectField, textField, dateTimeField, segmented } from '../../ui/field.js';
import { chip } from '../../ui/chip.js';
import { confirmDialog } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { panel, group, stack, figures, verdict, bar, rowsTable, percent, dayTime, plain } from './kit.js';

const size = n =>
  n == null
    ? '—'
    : n > 1048576
      ? `${Math.round(n / 104857.6) / 10} MB`
      : n > 1024
        ? `${Math.round(n / 102.4) / 10} KB`
        : `${n} B`;
const STATE = {
  waiting: lt('Waiting'),
  released: lt('Released'),
  cancelled: lt('Cancelled'),
  failed: lt('Could not release'),
};
const STATE_TONE = { waiting: 'waiting', released: 'covered', cancelled: 'neutral', failed: 'problem' };
const PDF_WORDS = {
  'no text found': lt('Pictures only: a screen reader will read nothing'),
  'could not be analysed': lt('Could not be read'),
};

export default function materials(c) {
  const S = `/api/v1/sessions/${c.sid}`;
  const list = () => c.api.get(`${S}/materials`).then(r => r.materials.filter(m => m.status !== 'removed'));

  // A material picker above a screen; build(material) returns { el, stop }.
  const withMaterial = (build, { emptyText = lt('There are no materials in this class yet.') } = {}) => {
    const top = h('div', { class: 'stack' });
    const body = h('div', { class: 'stack' });
    let inner = null;
    const mount = m => {
      inner?.stop?.();
      clear(body);
      inner = build(m, remount);
      body.append(inner.el);
    };
    let all = [];
    const remount = async id => {
      all = await list();
      mount(all.find(x => x.id === id) || all[0]);
    };
    list()
      .then(ms => {
        all = ms;
        if (!ms.length)
          return void top.append(verdict('info', emptyText, lt('Upload files from the Materials tab.')));
        const pick = selectField(
          lt('File'),
          ms.map(m => ({ value: m.id, label: `${m.title} (${lt('version {a}', { a: m.currentVersion })})` })),
          { value: ms[0].id, onchange: id => mount(all.find(x => x.id === id)) },
        );
        top.append(pick.el);
        mount(ms[0]);
      })
      .catch(e => top.append(h('p', { class: 'error', role: 'alert' }, plain(e))));
    return { el: h('div', { class: 'stack' }, top, body), stop: () => inner?.stop?.() };
  };

  // ---- Reach
  const reach = () =>
    panel(c, {
      title: lt('Who has opened the files'),
      why: lt('For each published file, how many students have opened it at least once.'),
      path: `${S}/b7/material-reach`,
      every: 60,
      draw(r, box) {
        box.append(
          r.materials.length
            ? verdict(r.notOpenedAny.length ? 'warn' : 'ok', r.summary)
            : verdict('info', lt('No file has been published.')),
          ...r.materials.map(m =>
            bar(m.title, m.reachPct, {
              text: lt('{a} opened{b}', {
                a: m.opened,
                b: m.lastOpen ? ', ' + lt('last {a}', { a: dayTime(m.lastOpen) }) : '',
              }),
              tone: m.reachPct < 30 ? 'warn' : 'ok',
            }),
          ),
          r.notOpenedAny.length
            ? h(
                'details',
                {},
                h('summary', {}, lt('Students who have opened nothing ({a})', { a: r.notOpenedAny.length })),
                h('p', {}, r.notOpenedAny.join(', ')),
              )
            : null,
        );
      },
    });

  // ---- Release timing
  const releases = () => {
    const wrap = h('div', { class: 'stack' });
    const log = panel(c, {
      title: lt('Release schedule'),
      why: lt('Files set to appear for students later.'),
      path: `${S}/b7/material-releases`,
      every: 30,
      draw(r, box, reload) {
        box.append(
          rowsTable(
            r.rows,
            [
              { label: lt('File'), get: x => x.title },
              { label: lt('Appears'), get: x => dayTime(x.releaseAt) },
              {
                label: lt('State'),
                get: x =>
                  chip(
                    STATE[x.state] || x.state,
                    STATE_TONE[x.state] || 'neutral',
                    x.state === 'released' ? 'check' : 'clock',
                  ),
              },
              { label: lt('Set by'), get: x => x.by },
              {
                label: '',
                get: x =>
                  x.state === 'waiting'
                    ? actionButton(
                        lt('Cancel'),
                        async () => {
                          await c.api.del(`${S}/b7/materials/${x.materialId}/schedule`);
                          toast(lt('Release cancelled.'));
                          reload();
                        },
                        { small: true },
                      )
                    : '',
              },
            ],
            { emptyText: lt('Nothing is scheduled.') },
          ),
        );
      },
    });
    const maker = withMaterial(m => {
      const how = segmented(
        [
          { value: 'in', label: lt('After a while') },
          { value: 'at', label: lt('At a time') },
        ],
        { value: 'in', label: lt('When') },
      );
      const minutes = textField(lt('Minutes from now'), { type: 'number', value: '30', min: 1, max: 43200 });
      const at = dateTimeField(lt('Date and time'));
      const sync = () => {
        minutes.el.hidden = how.value() !== 'in';
        at.el.hidden = how.value() !== 'at';
      };
      how.el.addEventListener('click', () => setTimeout(sync));
      sync();
      return {
        el: card(
          lt('Show “{a}” to students later', { a: m.title }),
          h(
            'div',
            { class: 'stack' },
            h(
              'p',
              { class: 'muted' },
              lt(
                'The file stays hidden until then. Setting a new time replaces an earlier one for the same file.',
              ),
            ),
            how.el,
            minutes.el,
            at.el,
            actionButton(
              lt('Set the release'),
              async () => {
                const body =
                  how.value() === 'in'
                    ? { inMinutes: Number(minutes.value()) }
                    : { at: at.timestamp() ? new Date(at.timestamp()).toISOString() : '' };
                if (how.value() === 'at' && !body.at)
                  return toast(lt('Choose the date and time.'), { tone: 'error' });
                try {
                  await c.api.post(`${S}/b7/materials/${m.id}/schedule`, body);
                  toast(lt('Release set.'));
                  log.reload();
                } catch (e) {
                  toast(
                    e.message === 'release_time_must_be_future'
                      ? lt('Choose a time in the future.')
                      : plain(e),
                    { tone: 'error' },
                  );
                }
              },
              { kind: 'primary' },
            ),
          ),
        ),
        stop() {},
      };
    });
    wrap.append(maker.el, log.el);
    return { el: wrap, stop: () => (log.stop(), maker.stop()) };
  };

  // ---- Replace a file
  const versions = () =>
    withMaterial(m => {
      const file = h('input', { type: 'file', 'aria-label': lt('Choose the new file') });
      const body = h('div', { class: 'stack' });
      const draw = mat =>
        clear(body).append(
          rowsTable([...(mat.versions || [])].reverse(), [
            { label: lt('Version'), get: v => v.v, align: 'end' },
            { label: lt('File name'), get: v => v.name },
            { label: lt('Size'), get: v => size(v.size), align: 'end' },
            { label: lt('Added'), get: v => dayTime(v.at) },
            {
              label: lt('Now showing'),
              get: v => (v.v === mat.currentVersion ? chip(lt('Current'), 'covered', 'check') : ''),
            },
          ]),
        );
      draw(m);
      return {
        el: h(
          'div',
          { class: 'stack' },
          card(lt('Versions of “{a}”', { a: m.title }), body, { headingLevel: 'h3' }),
          card(
            lt('Replace with a new version'),
            h(
              'div',
              { class: 'stack' },
              h(
                'p',
                { class: 'muted' },
                lt('Students always get the newest version. Older versions are kept in the list above.'),
              ),
              file,
              actionButton(
                lt('Upload the new version'),
                async () => {
                  const f = file.files?.[0];
                  if (!f) return toast(lt('Choose a file first.'), { tone: 'error' });
                  const ok = await confirmDialog({
                    title: lt('Replace “{a}”?', { a: m.title }),
                    text: lt(
                      'The new file is checked first and then shown to students instead of the old one.',
                    ),
                    confirmLabel: lt('Upload'),
                  });
                  if (!ok) return;
                  try {
                    const r = await c.api.upload(`${S}/materials/${m.id}/versions`, f, {}, 'POST');
                    toast(lt('Version {a} uploaded.', { a: r.material.currentVersion }));
                    draw(r.material);
                  } catch (e) {
                    toast(
                      e.status === 413
                        ? lt('That file is too big.')
                        : e.status === 415
                          ? lt('That kind of file is not allowed.')
                          : plain(e),
                      { tone: 'error' },
                    );
                  }
                },
                { kind: 'primary' },
              ),
            ),
          ),
        ),
        stop() {},
      };
    });

  // ---- Readability checks
  const pdf = () =>
    panel(c, {
      title: lt('Can PDFs be read by a screen reader?'),
      why: lt('A PDF made only of pictures of pages cannot be read aloud and cannot be searched.'),
      path: `${S}/b7/pdf-check`,
      draw(r, box) {
        const bad = r.rows.filter(x => x.verdict !== 'ok' && !/^text/i.test(x.verdict));
        box.append(
          r.rows.length
            ? verdict(
                bad.length ? 'warn' : 'ok',
                bad.length
                  ? lt('{a} PDF(s) may be a problem for some students.', { a: bad.length })
                  : lt('Every PDF has readable text.'),
              )
            : verdict('info', lt('This class has no PDF.')),
          rowsTable(r.rows, [
            { label: lt('File'), get: x => x.title },
            { label: lt('Pages'), get: x => x.pages, align: 'end' },
            { label: lt('Pictures'), get: x => x.imageObjects, align: 'end' },
            { label: lt('Readable text'), get: x => x.textStreams, align: 'end' },
            { label: lt('Verdict'), get: x => PDF_WORDS[x.verdict] || x.verdict },
          ]),
        );
      },
    });

  const length = () =>
    withMaterial(m =>
      panel(c, {
        title: lt('How long is “{a}”?', { a: m.title }),
        why: lt('Page count, and a fingerprint that shows the file students see is the file you uploaded.'),
        path: `${S}/b6/materials/${m.id}/pages`,
        missing: lt('Pages cannot be counted for this kind of file.'),
        draw(r, box) {
          box.append(
            figures([
              { label: lt('Kind'), value: r.kind },
              { label: lt('Pages'), value: r.pages ?? '—' },
              { label: lt('Version'), value: r.version },
            ]),
          );
        },
      }),
    );

  const checks = () => stack(pdf(), length());

  // ---- Before the class
  const early = () =>
    panel(c, {
      title: lt('What students can read before the class'),
      why: lt('Files students can already open before the class starts.'),
      path: `${S}/b11/prejoin-materials`,
      draw(r, box) {
        box.append(
          verdict('info', lt('Opens {a}.', { a: dayTime(r.result.opensAt) })),
          rowsTable(
            r.result.rows,
            [
              { label: lt('File'), get: x => x.title },
              { label: lt('Kind'), get: x => String(x.ext || '').toUpperCase() },
              { label: lt('Size'), get: x => size(x.size), align: 'end' },
              { label: lt('Version'), get: x => x.version, align: 'end' },
            ],
            { emptyText: lt('Nothing is available before the class.') },
          ),
        );
      },
    });

  // ---- What the class thought
  const feedback = () =>
    panel(c, {
      title: lt('What students thought of the lesson'),
      why: lt(
        'Anonymous ratings from 1 to 5. Nothing is shown until at least 3 students have answered, so nobody can be identified.',
      ),
      path: `${S}/b3/feedback-analysis`,
      draw(r, box) {
        if (r.note)
          return box.append(verdict('info', lt('{a} response(s) so far.', { a: r.responses }), r.note));
        const dims = Object.entries(r).filter(([, v]) => v && typeof v === 'object' && v.avg != null);
        box.append(
          h('p', {}, lt('{a} response(s).', { a: r.responses })),
          ...dims.map(([k, v]) =>
            bar(k.replace(/([A-Z])/g, ' $1').toLowerCase(), v.avg, {
              max: 5,
              text: `${v.avg} / 5, ${v.low}`,
              tone: v.avg < 3 ? 'warn' : 'ok',
            }),
          ),
          r.themes?.length
            ? h('p', {}, lt('Words that came up: {a}', { a: r.themes.map(t => t.term || t).join(', ') }))
            : null,
        );
      },
    });

  return group(
    [
      { id: 'reach', label: lt('Reach'), build: () => stack(reach(), early()) },
      { id: 'release', label: lt('Release later'), build: releases },
      { id: 'versions', label: lt('New version'), build: versions },
      { id: 'checks', label: lt('Readability'), build: checks },
      { id: 'feedback', label: lt('Student feedback'), build: () => stack(feedback()) },
    ],
    { label: lt('Materials'), prefix: 'desk-mat' },
  );
}
