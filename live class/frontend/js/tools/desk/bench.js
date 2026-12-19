// Class desk, "Maths bench": work something out before putting it on the board. Measures of a solid or flat shape with the
// working shown step by step, a line of best fit through a few points, a spoken formula turned into written maths, and a
// check that functions will draw. None of this changes the board; it is a place to try values and see the answer first.
import { h, clear } from '../../core/dom.js';
import { card } from '../../ui/misc.js';
import { actionButton } from '../../ui/button.js';
import { textField, textArea, selectField, segmented } from '../../ui/field.js';
import { lt } from '../../learn/i18n.js';
import { group, figures, verdict, rowsTable, plain } from './kit.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...kids) => {
  const el = document.createElementNS(NS, tag);
  Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
  kids.flat().forEach(k => k != null && el.append(k));
  return el;
};
const num = v => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 1000) / 1000 : v);

export default function bench(c) {
  const S = `/api/v1/sessions/${c.sid}/l4`;

  // ---- Shapes and measures
  const shapes = () => {
    const out = h('div', { class: 'stack', 'aria-live': 'polite' });
    const body = h('div', { class: 'stack' });
    let cat = null;
    let kind = 'solid';
    let fields = [];
    const unit = selectField(
      lt('Unit'),
      ['cm', 'mm', 'm', 'in', 'ft', 'km'].map(u => ({ value: u, label: u })),
      { value: 'cm' },
    );
    const which = h('div', { class: 'stack' });

    const drawFields = () => {
      const list = kind === 'solid' ? cat.solids : cat.planes;
      const pick = selectField(
        lt('Shape'),
        list.map(s => ({ value: s.id, label: s.sw ? `${s.name} (${s.sw})` : s.name })),
        { value: list[0].id, onchange: () => drawDims(list) },
      );
      clear(which).append(pick.el, h('div', { class: 'grid-3', id: 'bench-dims' }));
      which.pick = pick;
      drawDims(list);
    };
    const drawDims = list => {
      const s = list.find(x => x.id === which.pick.value());
      fields = s.params.map(p => ({
        p,
        f: textField(p.hint ? `${p.label} (${p.hint})` : p.label, {
          type: 'number',
          value: String(p.def),
          min: p.min,
          step: 'any',
        }),
      }));
      const grid = which.querySelector('#bench-dims');
      clear(grid).append(...fields.map(x => x.f.el));
    };
    const kindPick = segmented(
      [
        { value: 'solid', label: lt('Solid shape') },
        { value: 'plane', label: lt('Flat shape') },
      ],
      {
        value: 'solid',
        label: lt('Kind of shape'),
        onchange: v => {
          kind = v;
          if (cat) drawFields();
        },
      },
    );
    const run = async () => {
      clear(out);
      const dims = Object.fromEntries(fields.map(x => [x.p.key, Number(x.f.value())]));
      try {
        const r = await c.api.post(`${S}/geometry/preview`, {
          kind,
          shape: which.pick.value(),
          dims,
          unit: unit.value(),
        });
        if (!r.ok) return void out.append(verdict('bad', r.error));
        out.append(
          rowsTable(r.measures, [
            { label: lt('What'), get: m => m.label },
            { label: lt('How it is worked out'), get: m => m.working },
            { label: lt('Answer'), get: m => `${num(m.value)} ${m.unit}`, align: 'end' },
          ]),
        );
      } catch (e) {
        out.append(h('p', { class: 'error', role: 'alert' }, plain(e)));
      }
    };
    c.api
      .get(`${S}/geometry/catalogue`)
      .then(r => {
        cat = r;
        drawFields();
      })
      .catch(e => clear(which).append(h('p', { class: 'error', role: 'alert' }, plain(e))));
    body.append(
      card(
        lt('Measures of a shape'),
        h(
          'div',
          { class: 'stack' },
          h(
            'p',
            { class: 'muted' },
            lt(
              'Choose a shape and its sizes. You get volume, area and other measures with every step of the working shown, ready to explain.',
            ),
          ),
          kindPick.el,
          which,
          unit.el,
          actionButton(lt('Work it out'), run, { kind: 'primary' }),
          out,
        ),
      ),
    );
    return { el: body, stop() {} };
  };

  // ---- Line of best fit
  const fit = () => {
    const pts = textArea(lt('Points, one per line as x, y'), {
      rows: 6,
      value: '1, 2\n2, 4.1\n3, 5.9\n4, 8.2',
      hint: lt('From 2 to 50 points. Use a dot for decimals.'),
    });
    const out = h('div', { class: 'stack', 'aria-live': 'polite' });
    const parse = () =>
      pts
        .value()
        .split(/\n+/)
        .map(l =>
          l
            .trim()
            .split(/[,\s;]+/)
            .map(Number),
        )
        .filter(a => a.length >= 2 && a.every(Number.isFinite))
        .map(a => [a[0], a[1]]);
    const read = r =>
      Math.abs(r) >= 0.9
        ? lt('a very strong straight-line pattern')
        : Math.abs(r) >= 0.7
          ? lt('a clear straight-line pattern')
          : Math.abs(r) >= 0.4
            ? lt('only a weak pattern')
            : lt('almost no straight-line pattern');
    const plot = (p, m, cc) => {
      const W = 360,
        H = 220,
        pad = 28;
      const xs = p.map(a => a[0]),
        ys = p.map(a => a[1]);
      const x0 = Math.min(...xs),
        x1 = Math.max(...xs),
        y0 = Math.min(...ys, m * x0 + cc),
        y1 = Math.max(...ys, m * x1 + cc);
      const sx = x => pad + ((x - x0) / (x1 - x0 || 1)) * (W - 2 * pad);
      const sy = y => H - pad - ((y - y0) / (y1 - y0 || 1)) * (H - 2 * pad);
      return svg(
        'svg',
        {
          viewBox: `0 0 ${W} ${H}`,
          role: 'img',
          'aria-label': lt('Points with the line of best fit'),
          style: 'width:100%;max-width:420px;border:1px solid var(--line);border-radius:8px',
        },
        svg('line', {
          x1: pad,
          y1: H - pad,
          x2: W - pad,
          y2: H - pad,
          stroke: 'currentColor',
          'stroke-opacity': '.4',
        }),
        svg('line', {
          x1: pad,
          y1: pad,
          x2: pad,
          y2: H - pad,
          stroke: 'currentColor',
          'stroke-opacity': '.4',
        }),
        svg('line', {
          x1: sx(x0),
          y1: sy(m * x0 + cc),
          x2: sx(x1),
          y2: sy(m * x1 + cc),
          stroke: 'var(--green)',
          'stroke-width': 2,
        }),
        ...p.map(a =>
          svg('circle', {
            cx: sx(a[0]),
            cy: sy(a[1]),
            r: 4,
            fill: 'var(--amber)',
            stroke: 'currentColor',
            'stroke-width': 1,
          }),
        ),
      );
    };
    return {
      el: card(
        lt('Line of best fit'),
        h(
          'div',
          { class: 'stack' },
          pts.el,
          actionButton(
            lt('Find the line'),
            async () => {
              clear(out);
              const p = parse();
              if (p.length < 2)
                return void out.append(
                  h(
                    'p',
                    { class: 'error', role: 'alert' },
                    lt('Give at least two points, each as two numbers.'),
                  ),
                );
              try {
                const r = await c.api.post(`${S}/math/fit`, { pts: p });
                const sign = r.c < 0 ? '−' : '+';
                out.append(
                  verdict(
                    'ok',
                    lt('y = {a}x {b} {c}', { a: num(r.m), b: sign, c: Math.abs(num(r.c)) }),
                    lt('The points show {a} (correlation {b}).', { a: read(r.r), b: num(r.r) }),
                  ),
                  figures([
                    { label: lt('Slope'), value: num(r.m) },
                    { label: lt('Where it crosses the y axis'), value: num(r.c) },
                    { label: lt('Correlation'), value: num(r.r) },
                  ]),
                  plot(p, r.m, r.c),
                );
              } catch (e) {
                out.append(
                  h(
                    'p',
                    { class: 'error', role: 'alert' },
                    e.message === 'points_invalid'
                      ? lt('Those points cannot give a line. Use different x values.')
                      : plain(e),
                  ),
                );
              }
            },
            { kind: 'primary' },
          ),
          out,
        ),
      ),
      stop() {},
    };
  };

  // ---- Spoken formula
  const formula = () => {
    const say = textField(lt('Say or type it'), {
      placeholder: lt('For example: x squared plus 3 x minus 4 equals zero'),
      maxlength: 400,
    });
    const lang = segmented(
      [
        { value: 'en', label: 'English' },
        { value: 'sw', label: 'Kiswahili' },
      ],
      { value: 'en', label: lt('Language spoken') },
    );
    const out = h('div', { class: 'stack', 'aria-live': 'polite' });
    return {
      el: card(
        lt('Turn words into a formula'),
        h(
          'div',
          { class: 'stack' },
          h(
            'p',
            { class: 'muted' },
            lt(
              'Type what you would say aloud. It is turned into written maths so you can check it before it goes on the board.',
            ),
          ),
          say.el,
          lang.el,
          actionButton(
            lt('Write it as maths'),
            async () => {
              clear(out);
              try {
                const r = await c.api.post(`${S}/math/formula`, { spoken: say.value(), lang: lang.value() });
                out.append(
                  verdict('ok', lt('Written as:')),
                  h('pre', { class: 'readable', tabindex: '0', style: { overflowX: 'auto' } }, r.src),
                  h(
                    'p',
                    { class: 'muted small' },
                    lt('It will take about {a} by {b} on the board.', { a: r.width, b: r.height }),
                  ),
                );
              } catch (e) {
                out.append(
                  h(
                    'p',
                    { class: 'error', role: 'alert' },
                    e.message === 'no_maths_heard'
                      ? lt('No maths could be found in that. Try saying the numbers and operations.')
                      : e.message === 'nothing_to_read'
                        ? lt('Type something first.')
                        : plain(e),
                  ),
                );
              }
            },
            { kind: 'primary' },
          ),
          out,
        ),
      ),
      stop() {},
    };
  };

  // ---- Will the graph draw?
  const graphs = () => {
    const fns = textArea(lt('Functions, one per line'), {
      rows: 4,
      value: 'x^2 - 4\n2*x',
      hint: lt('Use x as the variable. For example: sin(x), x^3 - x, 1/x.'),
    });
    const lo = textField(lt('x from'), { type: 'number', value: '-5' });
    const hi = textField(lt('x to'), { type: 'number', value: '5' });
    const out = h('div', { class: 'stack', 'aria-live': 'polite' });
    return {
      el: card(
        lt('Will these graphs draw?'),
        h(
          'div',
          { class: 'stack' },
          h(
            'p',
            { class: 'muted' },
            lt('Checks each function before it goes on the board, so a typing slip is caught here.'),
          ),
          fns.el,
          h('div', { class: 'grid-2' }, lo.el, hi.el),
          actionButton(
            lt('Check them'),
            async () => {
              clear(out);
              const list = fns
                .value()
                .split(/\n+/)
                .map(x => x.trim())
                .filter(Boolean);
              if (!list.length)
                return void out.append(
                  h('p', { class: 'error', role: 'alert' }, lt('Write at least one function.')),
                );
              try {
                const r = await c.api.post(`${S}/math/graph-check`, {
                  fns: list,
                  xmin: Number(lo.value()),
                  xmax: Number(hi.value()),
                });
                out.append(
                  rowsTable(
                    list.map((f, i) => ({ f, e: r.errors[i] })),
                    [
                      { label: lt('Function'), get: x => h('code', {}, x.f) },
                      {
                        label: lt('Result'),
                        get: x => (x.e ? lt('Will not draw: {a}', { a: x.e }) : lt('Will draw')),
                      },
                    ],
                  ),
                );
              } catch (e) {
                out.append(h('p', { class: 'error', role: 'alert' }, plain(e)));
              }
            },
            { kind: 'primary' },
          ),
          out,
        ),
      ),
      stop() {},
    };
  };

  return group(
    [
      { id: 'shapes', label: lt('Shapes'), build: shapes },
      { id: 'fit', label: lt('Best-fit line'), build: fit },
      { id: 'formula', label: lt('Spoken formula'), build: formula },
      { id: 'graphs', label: lt('Graph check'), build: graphs },
    ],
    { label: lt('Maths bench'), prefix: 'bench' },
  );
}
