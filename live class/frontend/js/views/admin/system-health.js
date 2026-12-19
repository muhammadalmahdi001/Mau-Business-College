// System health: is the system ready, how fast is it, how full is it, and is the data tidy?
// Five sub-tabs for the person who looks after the server. Column names are the ones the server really sends.
import { h } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { card } from '../../ui/misc.js';
import { button, actionButton } from '../../ui/button.js';
import { confirmDialog, formDialog } from '../../ui/modal.js';
import { chip } from '../../ui/chip.js';
import { lt } from '../../learn/i18n.js';
import { grid } from '../../tools/kit.js';
import {
  checkList,
  sectioned,
  tiles,
  note,
  level,
  whenAt,
  mb,
  kb,
  ms,
  mins,
  yesNo,
  save,
  live,
  row,
  warnNote,
  pc,
} from '../../tools/watch.js';

const okWord = ok => level(ok ? 'ok' : 'fail', ok ? lt('Pass') : lt('Fail'));
const confirmThen =
  (title, text, label, request, done, reload, danger = false) =>
  async () => {
    if (!(await confirmDialog({ title, text, confirmLabel: label, danger }))) return;
    await save(request, done, reload);
  };

// ---------- 1. Right now ----------
function rightNow() {
  const ready = live('/api/v1/b7/ops/readiness', (r, box) => {
    box.append(
      h(
        'div',
        { class: 'row-actions' },
        r.ready
          ? chip(lt('Ready for real use'), 'covered', 'check')
          : chip(lt('Not ready'), 'problem', 'alert'),
        h('span', { class: 'muted' }, r.verdict || ''),
      ),
    );
    box.append(
      tiles([
        [lt('Must fix'), r.fails],
        [lt('Worth a look'), r.warns],
        [lt('Checks'), (r.checks || []).length],
      ]),
    );
    box.append(
      grid(
        (r.checks || []).filter(c => c.level !== 'ok' && c.level !== 'pass'),
        [
          { label: lt('Result'), get: c => level(c.level) },
          { label: lt('Check'), get: c => c.check },
          { label: lt('Detail'), get: c => c.detail },
        ],
        { emptyText: lt('Every readiness check passes.') },
      ),
    );
  });
  const run = live('/api/v1/b8/ops/self-test', (r, box, reload) => {
    box.append(h('p', {}, r.summary || ''));
    box.append(
      grid(r.rows || [], [
        { label: lt('Result'), get: x => okWord(x.ok) },
        { label: lt('Check'), get: x => x.check },
        { label: lt('Detail'), get: x => x.detail },
      ]),
    );
    box.append(
      row(
        actionButton(
          lt('Run the self-test now'),
          () => save(() => api.post('/api/v1/b8/ops/self-test', {}), lt('Self-test finished'), reload),
          { kind: 'primary' },
        ),
        r.at ? h('span', { class: 'hint' }, lt('Last run {a}', { a: whenAt(r.at) })) : null,
      ),
    );
  });
  const runtime = live('/api/v1/b9/ops/runtime', (r, box) => {
    const x = r.result || {};
    box.append(
      tiles([
        [lt('Running for'), mins(x.uptimeMin)],
        [lt('Memory in use'), mb(x.rssMb)],
        [lt('Working memory'), mb(x.heapUsedMb)],
        [lt('Processor load'), x.load1 != null ? x.load1.toFixed(2) : '—', lt('{a} cores', { a: x.cpus })],
        [
          lt('Free disk'),
          x.dataDiskFreeGb != null ? `${x.dataDiskFreeGb} GB` : '—',
          lt('of {a} GB', { a: x.dataDiskTotalGb }),
        ],
        [lt('Mode'), x.env],
      ]),
    );
    box.append(note(lt('Node {a} on {b}, process {c}.', { a: x.node, b: x.platform, c: x.pid })));
  });
  const pressure = live('/api/v1/b10/ops/resources', (r, box) => {
    const x = r.result || {};
    box.append(
      tiles([
        [lt('Memory used'), pc(x.pct), `${mb(x.usedMb)} / ${mb(x.limitMb)}`],
        [lt('Request delay'), ms(x.lagMs)],
        [lt('Processor'), pc(x.cpuPct)],
        [lt('Requests refused to protect the system'), x.shedCount],
      ]),
    );
    if (x.shed)
      box.append(warnNote(lt('The system is turning some requests away to stay up: {a}', { a: x.why })));
    if (x.simulated) box.append(warnNote(lt('These numbers are from a rehearsal, not real pressure.')));
  });
  const degraded = live('/api/v1/b6/resilience/degraded', (r, box, reload) => {
    box.append(
      r.shedding
        ? warnNote(
            lt('The system is in protection mode and has turned away {a} requests.', { a: r.requestsShed }),
          )
        : note(lt('The system is running normally.')),
    );
    box.append(
      tiles([
        [lt('Turn away requests when delay passes'), ms(r.limits?.lagMs)],
        [lt('…or memory passes'), pc(r.limits?.heapPct)],
        [lt('Requests turned away'), r.requestsShed],
      ]),
    );
    box.append(
      button(lt('Change the limits'), {
        onclick: async () => {
          const v = await formDialog({
            title: lt('When should the system protect itself?'),
            text: lt(
              'If requests get slower than this, or memory fills past this, the system turns away low-priority requests so classes keep running.',
            ),
            fields: [
              {
                name: 'lagMs',
                label: lt('Delay in milliseconds'),
                type: 'number',
                value: r.limits?.lagMs,
                min: 50,
                max: 5000,
              },
              {
                name: 'heapPct',
                label: lt('Memory in percent'),
                type: 'number',
                value: r.limits?.heapPct,
                min: 50,
                max: 99,
              },
            ],
            submitLabel: lt('Save limits'),
          });
          if (v)
            await save(
              () =>
                api.put('/api/v1/b6/resilience/degraded', {
                  lagMs: Number(v.lagMs),
                  heapPct: Number(v.heapPct),
                }),
              lt('Limits saved'),
              reload,
            );
        },
      }),
    );
  });
  const flush = live('/api/v1/b6/resilience/flush', (r, box) => {
    box.append(
      r.failures
        ? warnNote(
            lt('Saving to disk failed {a} times. Last error: {b}', { a: r.failures, b: r.lastError || '—' }),
          )
        : note(lt('Everything is being saved to disk normally.')),
    );
    box.append(
      tiles([
        [lt('Last saved'), whenAt(r.lastOkAt)],
        [lt('Waiting to be saved'), yesNo(r.pending)],
        [lt('Failures'), r.failures],
      ]),
    );
    if (r.recoveryFile) box.append(note(lt('A recovery copy was written to {a}.', { a: r.recoveryFile })));
  });
  const policy = live('/api/v1/b6/resilience/policy', (r, box) => {
    box.append(
      grid(r.rows || [], [
        { label: lt('Depends on'), get: x => x.dependency },
        { label: lt('Working now'), get: x => okWord(x.ok) },
        { label: lt('If it fails'), get: x => x.onFailure },
        { label: lt('Detail'), get: x => x.detail },
      ]),
    );
  });
  const circuit = live('/api/v1/b5/platform/portal-circuit', (r, box) => {
    const open = r.state && r.state !== 'closed';
    box.append(
      h(
        'div',
        { class: 'row-actions' },
        open
          ? chip(lt('Portal calls paused'), 'problem', 'alert')
          : chip(lt('Portal reachable'), 'covered', 'check'),
        h('span', { class: 'muted' }, lt('State: {a}', { a: r.state })),
      ),
    );
    box.append(
      tiles([
        [lt('Failures in window'), r.failuresInWindow],
        [lt('Pause after'), r.threshold],
        [lt('Window'), lt('{a} min', { a: r.windowMin })],
        [lt('Opened'), whenAt(r.openedAt)],
        [lt('Last failure'), whenAt(r.lastFailureAt)],
      ]),
    );
    if (r.latestStored?.length)
      box.append(
        grid(r.latestStored, [
          { label: lt('When'), get: x => whenAt(x.at || x.ts) },
          { label: lt('What went wrong'), get: x => x.error || x.reason || x.detail },
        ]),
      );
  });
  return h(
    'div',
    { class: 'stack' },
    card(lt('Ready for real use?'), ready.el),
    card(lt('Self-test'), run.el),
    card(lt('This server'), runtime.el),
    card(lt('Pressure'), h('div', { class: 'stack' }, pressure.el, degraded.el)),
    card(lt('Saving to disk'), flush.el),
    card(lt('Things the system depends on'), policy.el),
    card(lt('College portal connection'), circuit.el),
  );
}

// ---------- 2. Speed and errors ----------
function speed() {
  const checks = [
    {
      id: 'routes',
      title: lt('How fast each page of the system answers'),
      why: lt(
        'p50 is the usual wait, p95 is how long the slowest 1 in 20 waits. Anything over a second is felt by people in class.',
      ),
      path: '/api/v1/b6/observe/routes',
      count: r => (r.rows || []).filter(x => x.p95 > 1000 || x.errPct > 2).length,
      countWord: n => lt('{a} slow or failing', { a: n }),
      cols: [
        { label: lt('Page'), get: r => r.route },
        { label: lt('Requests'), get: r => r.n },
        { label: lt('Usual wait'), get: r => ms(r.p50) },
        { label: lt('Slowest 1 in 20'), get: r => ms(r.p95) },
        { label: lt('Errors'), get: r => `${r.errPct}%` },
      ],
    },
    {
      id: 'slow',
      title: lt('The slowest single requests'),
      why: lt('The individual requests that took longest, with the id a developer can search for.'),
      path: '/api/v1/b6/observe/slow',
      count: r => (r.rows || []).filter(x => x.ms > 1000).length,
      cols: [
        { label: lt('Page'), get: r => r.route },
        { label: lt('Took'), get: r => ms(r.ms) },
        { label: lt('Answer'), get: r => r.status },
        { label: lt('Person'), get: r => r.user },
        { label: lt('Trace id'), get: r => r.trace },
      ],
      limit: 20,
    },
    {
      id: 'counters',
      title: lt('Busiest pages'),
      why: lt('Which pages are used most, and how many of those requests failed.'),
      path: '/api/v1/b7/ops/route-counters',
      filters: [{ name: 'hours', label: lt('Last (hours)'), value: 24, min: 1, max: 168 }],
      count: r => (r.rows || []).filter(x => x.e5 > 0).length,
      countWord: n => lt('{a} with server errors', { a: n }),
      cols: [
        { label: lt('Method'), get: r => r.method },
        { label: lt('Page'), get: r => r.route },
        { label: lt('Requests'), get: r => r.n },
        { label: lt('Refused (4xx)'), get: r => r.e4 },
        { label: lt('Server errors (5xx)'), get: r => r.e5 },
        { label: lt('Average'), get: r => ms(r.avgMs) },
        { label: lt('Longest'), get: r => ms(r.maxMs) },
      ],
    },
    {
      id: 'errors',
      title: lt('Errors, grouped'),
      why: lt('The same error counted once with how often it happened, so a flood becomes one line.'),
      path: '/api/v1/b6/observe/errors',
      cols: [
        { label: lt('Message'), get: r => r.message },
        { label: lt('Where'), get: r => r.where },
        { label: lt('Times'), get: r => r.count },
        { label: lt('First'), get: r => whenAt(r.first) },
        { label: lt('Last'), get: r => whenAt(r.last) },
      ],
      good: lt('No errors have been recorded.'),
    },
    {
      id: 'route-errors',
      title: lt('Pages that failed, from the audit record'),
      why: lt('Failures that were written to the audit record, so they survive a restart.'),
      path: '/api/v1/b5/platform/route-errors',
      cols: [
        { label: lt('Page'), get: r => r.route },
        { label: lt('Server errors'), get: r => r.e5xx },
        { label: lt('Refused'), get: r => r.e4xx },
        { label: lt('Most common'), get: r => r.top },
        { label: lt('Last'), get: r => whenAt(r.lastAt) },
      ],
      good: lt('No failures in the audit record.'),
    },
    {
      id: 'chatter',
      title: lt('Pages the browser asks for too often'),
      why: lt(
        'If every student’s browser asks for something many times a minute, the server and the phone data both suffer.',
      ),
      path: '/api/v1/b6/observe/chatter',
      filters: [
        { name: 'callsPerMin', label: lt('Calls a minute'), value: 6, min: 1, max: 60 },
        { name: 'kb', label: lt('Size (KB)'), value: 40, min: 1, max: 1000 },
      ],
      count: r => (r.rows || []).filter(x => x.over).length,
      cols: [
        { label: lt('Page'), get: r => r.route },
        { label: lt('Calls a minute, per person'), get: r => r.perMin },
        { label: lt('Average size'), get: r => kb(r.avgKb) },
        { label: lt('Too much'), get: r => (r.over ? lt('Yes') : '') },
        { label: lt('What to do'), get: r => r.suggestion },
      ],
    },
    {
      id: 'write-latency',
      title: lt('How long saving takes'),
      why: lt('Every change is written to disk. If this gets slow, everything feels slow.'),
      path: '/api/v1/b8/ops/write-latency',
      count: r => ((r.stats?.p95 || 0) > 200 ? 1 : 0),
      body: (r, el) =>
        el.append(
          tiles([
            [lt('Samples'), r.stats?.samples],
            [lt('Last'), ms(r.stats?.lastMs)],
            [lt('Usual'), ms(r.stats?.p50)],
            [lt('Slowest of the last 12'), ms(r.stats?.p95)],
          ]),
        ),
    },
    {
      id: 'rate',
      title: lt('People being slowed down for asking too much'),
      why: lt(
        'The system limits how often one person can ask. Many limits at once on one page can mean a stuck screen.',
      ),
      path: '/api/v1/b5/platform/ratelimit-pressure',
      body: (r, el) => {
        el.append(note(lt('Looking at the last {a} minutes.', { a: r.windowMin })));
        el.append(h('h3', {}, lt('Slowed down')));
        el.append(
          grid(
            r.limited || [],
            [
              { label: lt('Page'), get: x => x.path },
              { label: lt('Times'), get: x => x.count },
            ],
            { emptyText: lt('Nobody was slowed down.') },
          ),
        );
        el.append(h('h3', {}, lt('Failed sign-ins')));
        el.append(
          grid(
            r.failedLogins || [],
            [
              { label: lt('Account'), get: x => x.account || x.name || x.externalId },
              { label: lt('Times'), get: x => x.count },
            ],
            { emptyText: lt('No failed sign-ins.') },
          ),
        );
      },
      count: r => (r.limited || []).length,
    },
  ];
  const logs = h('div', { class: 'stack' });
  const levelSel = h(
    'select',
    { class: 'select', 'aria-label': lt('Level') },
    ['', 'error', 'warn', 'info'].map(v => h('option', { value: v }, v || lt('Any level'))),
  );
  const q = h('input', {
    class: 'input',
    type: 'search',
    placeholder: lt('Words to find'),
    'aria-label': lt('Words to find'),
  });
  const since = h('input', {
    class: 'input',
    type: 'number',
    value: 60,
    min: 1,
    max: 10080,
    'aria-label': lt('Minutes back'),
  });
  const search = async () => {
    const qs = new URLSearchParams({ sinceMin: since.value || 60, limit: 100 });
    if (levelSel.value) qs.set('level', levelSel.value);
    if (q.value.trim()) qs.set('q', q.value.trim());
    try {
      const r = await api.get('/api/v1/b7/ops/logs?' + qs);
      logs.replaceChildren(
        note(r.summary || ''),
        grid(
          r.lines || [],
          [
            { label: lt('Time'), get: x => whenAt(x.ts) },
            {
              label: lt('Level'),
              get: x => level(x.level === 'error' ? 'fail' : x.level === 'warn' ? 'watch' : 'ok', x.level),
            },
            { label: lt('Message'), get: x => x.msg },
            {
              label: lt('Detail'),
              get: x =>
                typeof x.meta === 'object' && x.meta ? JSON.stringify(x.meta).slice(0, 140) : x.meta || '',
            },
          ],
          { emptyText: lt('No log lines match.') },
        ),
      );
    } catch (e) {
      logs.replaceChildren(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
    }
  };
  const files = live('/api/v1/b6/observe/logs', (r, box) => {
    box.append(
      note(
        lt('Log files are kept in {a}. Each is cut at {b} and the newest {c} are kept.', {
          a: r.dir,
          b: mb(r.maxBytes / 1048576),
          c: r.keep,
        }),
      ),
    );
    box.append(
      grid(r.files || [], [
        { label: lt('File'), get: x => x.name },
        { label: lt('Size'), get: x => kb(x.bytes / 1024) },
      ]),
    );
  });
  return h(
    'div',
    { class: 'stack' },
    card(lt('Speed and errors'), checkList(checks, { open: ['routes'] }).el),
    card(
      lt('Search the logs'),
      h(
        'div',
        { class: 'stack' },
        h(
          'div',
          { class: 'row-actions' },
          levelSel,
          q,
          h(
            'label',
            { class: 'field inline' },
            h('span', { class: 'field-label' }, lt('Minutes back')),
            since,
          ),
          actionButton(lt('Search'), search, { kind: 'primary' }),
        ),
        logs,
      ),
    ),
    card(lt('Log files'), files.el),
  );
}

// ---------- 3. Space and growth ----------
function space() {
  const forecast = live('/api/v1/b8/ops/disk-forecast', (r, box) => {
    const x = r.result || {};
    if (!x.samples)
      box.append(note(lt('Not enough readings yet to forecast. Check again after a few days of use.')));
    box.append(
      tiles([
        [lt('Data now'), mb(x.dataMb)],
        [lt('Free on the disk'), x.freeGb != null ? `${x.freeGb} GB` : '—'],
        [lt('Readings'), x.samples],
        [lt('Enough space'), x.enough == null ? '—' : yesNo(x.enough)],
      ]),
    );
    if (x.enough === false)
      box.append(
        warnNote(
          lt('At the current speed of growth the disk will fill up. Add space or clear old recordings.'),
        ),
      );
  });
  const ledger = live('/api/v1/b7/ops/ledger-index', (r, box) => {
    box.append(
      tiles([
        [lt('Events indexed'), r.indexed],
        [lt('Classes'), r.sessions],
        [lt('Kinds of event'), r.types],
        [lt('Index size'), kb(r.bytes / 1024)],
      ]),
    );
  });
  const checks = [
    {
      id: 'areas',
      title: lt('What takes the disk space'),
      why: lt('Recordings, uploads, backups and the database, each as a share of the total.'),
      path: '/api/v1/b5/platform/disk-areas',
      count: () => 0,
      summary: r => lt('Total {a}.', { a: mb(r.totalMb) }),
      cols: [
        { label: lt('Area'), get: r => r.area },
        { label: lt('Size'), get: r => mb(r.mb) },
        { label: lt('Files'), get: r => r.files },
        { label: lt('Share'), get: r => `${r.sharePct}%` },
      ],
    },
    {
      id: 'sizes',
      title: lt('Size of each table of data'),
      why: lt(
        'The biggest tables first. The last column shows how much each grew since the previous reading.',
      ),
      path: '/api/v1/b5/platform/table-sizes',
      count: () => 0,
      summary: r => lt('All tables together: {a}.', { a: kb(r.totalKb) }),
      cols: [
        { label: lt('Table'), get: r => r.name },
        { label: lt('Rows'), get: r => r.rows },
        { label: lt('Size'), get: r => kb(r.kb) },
        { label: lt('Average row'), get: r => `${r.avgBytes} B` },
        {
          label: lt('Change'),
          get: r => (r.deltaKb == null ? '—' : `${r.deltaKb > 0 ? '+' : ''}${r.deltaKb} KB`),
        },
      ],
      limit: 30,
    },
    {
      id: 'growth',
      title: lt('Tables growing fastest'),
      why: lt('Compares today with the earlier reading and lists the tables that grew the most.'),
      path: '/api/v1/b8/ops/table-growth',
      filters: [
        { name: 'minRows', label: lt('Only tables with at least (rows)'), value: 100, min: 1, max: 1000000 },
      ],
      cols: [
        { label: lt('Table'), get: r => r.table },
        { label: lt('Before'), get: r => r.before },
        { label: lt('Now'), get: r => r.now },
        { label: lt('Added'), get: r => r.added },
        { label: lt('Growth'), get: r => `${r.pct}%` },
      ],
      good: lt('Nothing has grown unusually.'),
    },
    {
      id: 'kv',
      title: lt('Small settings and counters'),
      why: lt('Many small records that are stored under a common name. A very large one is worth a look.'),
      path: '/api/v1/b9/ops/kv-footprint',
      count: () => 0,
      cols: [
        { label: lt('Group'), get: r => r.prefix },
        { label: lt('Records'), get: r => r.keys },
        { label: lt('Size'), get: r => kb(r.kb) },
        { label: lt('Largest record'), get: r => r.largest },
        { label: lt('Its size'), get: r => kb(r.largestKb) },
      ],
    },
    {
      id: 'oversized',
      title: lt('Single records that are very large'),
      why: lt('One record that is far bigger than the rest makes every save slow.'),
      path: '/api/v1/b9/ops/oversized-rows',
      filters: [{ name: 'limitKb', label: lt('Larger than (KB)'), value: 50, min: 5, max: 10000 }],
      cols: [
        { label: lt('Table'), get: r => r.table },
        { label: lt('Record'), get: r => r.id },
        { label: lt('Size'), get: r => kb(r.kb) },
      ],
      good: lt('No record is unusually large.'),
    },
    {
      id: 'share',
      title: lt('Which table is the biggest part'),
      why: lt('A table that is most of the whole database is the first place to look when it grows.'),
      path: '/api/v1/b9/ops/table-share',
      count: () => 0,
      summary: r => r.summary,
      cols: [
        { label: lt('Table'), get: r => r.table },
        { label: lt('Rows'), get: r => r.rows },
        { label: lt('Size'), get: r => kb(r.kb) },
        { label: lt('Share'), get: r => `${r.sharePct}%` },
        { label: lt('Average row'), get: r => `${r.meanBytes} B` },
      ],
      limit: 25,
    },
    {
      id: 'memory',
      title: lt('Is memory slowly filling up?'),
      why: lt(
        'A steady rise in memory over hours means something is leaking and the server will need a restart.',
      ),
      path: '/api/v1/b8/ops/memory-trend',
      count: r => (r.rows || []).filter(x => x.mbPerHour > 5).length,
      cols: [
        { label: lt('Readings'), get: r => r.samples },
        { label: lt('Growth per hour'), get: r => `${r.mbPerHour} MB` },
        { label: lt('How sure'), get: r => r.r2 },
        { label: lt('Memory now'), get: r => mb(r.heapMb) },
      ],
      good: lt('Not enough readings yet, or memory is steady.'),
    },
    {
      id: 'resources',
      title: lt('Counts of things in the system'),
      why: lt('How many of each kind of thing exist right now.'),
      path: '/api/v1/b5/platform/resources',
      count: () => 0,
      summary: r => lt('The system has been running for {a}.', { a: mins(r.uptimeMin) }),
      cols: [
        { label: lt('Thing'), get: r => r.name },
        { label: lt('How many'), get: r => r.count },
      ],
    },
  ];
  return h(
    'div',
    { class: 'stack' },
    card(lt('Will the disk last?'), forecast.el),
    card(lt('Audit record index'), ledger.el),
    card(lt('Space and growth'), checkList(checks, { open: ['areas'] }).el),
  );
}

// ---------- 4. Tidy data ----------
function tidy() {
  const fix = (label, path, text, done) => (res, reload) =>
    row(
      button(label, {
        kind: 'danger-outline',
        onclick: confirmThen(label, text, label, () => api.post(path, {}), done, reload),
      }),
    );
  const checks = [
    {
      id: 'dangling',
      title: lt('Records that point at something that is gone'),
      why: lt(
        'A booking whose class was deleted, or a message whose person was removed. They are harmless but confuse reports.',
      ),
      path: '/api/v1/b8/ops/dangling',
      cols: [
        { label: lt('Table'), get: r => r.table },
        { label: lt('Field'), get: r => r.field },
        { label: lt('Missing in'), get: r => r.parent },
        { label: lt('Records'), get: r => r.orphans },
        { label: lt('Already marked'), get: r => r.marked },
      ],
      good: lt('Every record points at something that exists.'),
      tools: fix(
        lt('Mark them'),
        '/api/v1/b8/ops/dangling/mark',
        lt('They are marked, not deleted, so reports can leave them out.'),
        lt('Marked'),
      ),
    },
    {
      id: 'stale',
      title: lt('People still “in” a class that has ended'),
      why: lt('They block seats and show as present in reports.'),
      path: '/api/v1/b9/ops/stale-memberships',
      cols: [
        { label: lt('Class'), get: r => r.title },
        { label: lt('Class status'), get: r => r.status },
        { label: lt('Person'), get: r => r.name },
        { label: lt('Role'), get: r => r.role },
      ],
      good: lt('Nobody is stuck in a finished class.'),
      tools: fix(
        lt('Mark them as left'),
        '/api/v1/b9/ops/stale-memberships/fix',
        lt('Each person is marked as having left. Their attendance records are kept.'),
        lt('Marked as left'),
      ),
    },
    {
      id: 'dups',
      title: lt('Two accounts for one person'),
      why: lt(
        'The same email, phone or college ID on two accounts means someone will sign in to the wrong one.',
      ),
      path: '/api/v1/b9/ops/duplicate-identities',
      cols: [
        { label: lt('Kind'), get: r => r.kind },
        { label: lt('Shared value'), get: r => r.key },
        { label: lt('Accounts'), get: r => r.accounts },
      ],
      good: lt('Every account is for a different person.'),
    },
    {
      id: 'future',
      title: lt('Records dated in the future'),
      why: lt('A date ahead of the clock usually means a phone with the wrong time.'),
      path: '/api/v1/b9/ops/future-dated',
      filters: [{ name: 'toleranceMin', label: lt('Allow (minutes)'), value: 10, min: 0, max: 1440 }],
      cols: [
        { label: lt('Table'), get: r => r.table },
        { label: lt('Records'), get: r => r.rows },
        { label: lt('Field'), get: r => r.field },
        { label: lt('Furthest ahead'), get: r => mins(r.maxAheadMin) },
      ],
      good: lt('Nothing is dated in the future.'),
    },
    {
      id: 'ids',
      title: lt('Odd-looking identifiers'),
      why: lt('Identifiers all follow one pattern. An odd one was probably made by hand.'),
      path: '/api/v1/b9/ops/id-format',
      cols: [
        { label: lt('Table'), get: r => r.table },
        { label: lt('Odd'), get: r => r.odd },
        { label: lt('Out of'), get: r => r.of },
        { label: lt('Example'), get: r => r.example },
      ],
      good: lt('Every identifier looks normal.'),
    },
    {
      id: 'assets',
      title: lt('Program files that changed'),
      why: lt(
        'Compares the page files with the list saved at install time. A change you did not make is a warning.',
      ),
      path: '/api/v1/b8/ops/asset-integrity',
      cols: [
        { label: lt('File'), get: r => r.file },
        { label: lt('Change'), get: r => r.change },
      ],
      good: lt('Every page file is as installed.'),
      tools: fix(
        lt('Accept the current files'),
        '/api/v1/b8/ops/asset-integrity/accept',
        lt('Use this after you installed an update on purpose.'),
        lt('Current files accepted'),
      ),
    },
    {
      id: 'lint',
      title: lt('Settings that look wrong'),
      why: lt('Settings that are missing, empty or unsafe for the mode the system runs in.'),
      path: '/api/v1/b8/ops/config-lint',
      summary: r => lt('Mode: {a}.', { a: r.environment }),
      cols: [
        { label: lt('Level'), get: r => level(r.severity) },
        { label: lt('Setting'), get: r => r.key },
        { label: lt('Problem'), get: r => r.problem },
      ],
      good: lt('All settings look right.'),
    },
    {
      id: 'parity',
      title: lt('Test and real settings side by side'),
      why: lt('Differences between the development, staging and production setting files.'),
      path: '/api/v1/b6/observe/env-parity',
      count: r => (r.rows || []).filter(x => x.flag).length,
      cols: [
        { label: lt('Setting'), get: r => r.key },
        { label: lt('Development'), get: r => r.dev },
        { label: lt('Staging'), get: r => r.staging },
        { label: lt('Production'), get: r => r.production },
        { label: lt('Note'), get: r => r.flag },
      ],
    },
    {
      id: 'history',
      title: lt('Changes to automations'),
      why: lt(
        'Each time somebody changed an automation’s settings, with the option to put the old values back.',
      ),
      path: '/api/v1/b7/ops/config-history',
      body: (r, el, reload) => {
        if (!(r.rows || []).length) return el.append(note(lt('No automation settings have been changed.')));
        el.append(
          grid(r.rows, [
            { label: lt('When'), get: x => whenAt(x.ts) },
            { label: lt('Automation'), get: x => x.automation },
            { label: lt('By'), get: x => x.actor },
            { label: lt('What changed'), get: x => list(x.changed) },
            {
              label: '',
              get: x =>
                button(lt('Put the old values back'), {
                  small: true,
                  onclick: confirmThen(
                    lt('Put the old values back?'),
                    lt('The automation goes back to how it was before this change.'),
                    lt('Restore'),
                    () => api.post('/api/v1/b7/ops/config-history/rollback', { eventId: x.eventId }),
                    lt('Old values restored'),
                    reload,
                  ),
                }),
            },
          ]),
        );
      },
    },
    {
      id: 'flags',
      title: lt('Feature switches nobody has touched'),
      why: lt('A feature switched on for only part of the college for months is usually forgotten.'),
      path: '/api/v1/b8/ops/flag-staleness',
      filters: [{ name: 'days', label: lt('Unchanged for (days)'), value: 30, min: 1, max: 365 }],
      cols: [
        { label: lt('Feature'), get: r => r.flag },
        { label: lt('Switched on for'), get: r => `${r.percent}%` },
        { label: lt('Unchanged for'), get: r => lt('{a} days', { a: r.days }) },
        { label: lt('Suggestion'), get: r => r.advice },
      ],
      good: lt('Every feature switch has been looked at recently.'),
    },
    {
      id: 'drift',
      title: lt('Automations that are stuck or failing'),
      why: lt('An automation that has not run when it should, or keeps failing.'),
      path: '/api/v1/b8/ops/automation-drift',
      cols: [
        { label: lt('Automation'), get: r => r.id },
        { label: lt('Should run every'), get: r => lt('{a} min', { a: r.everyMin }) },
        { label: lt('Problem'), get: r => r.problem },
        { label: lt('Last error'), get: r => r.lastError },
      ],
      good: lt('Every automation is running as expected.'),
    },
    {
      id: 'load',
      title: lt('How busy the automations keep the server'),
      why: lt('The automations that run most often, and any that fail.'),
      path: '/api/v1/b9/ops/automation-load',
      count: r => (r.rows || []).filter(x => x.flag).length,
      summary: r => lt('About {a} runs an hour in total.', { a: r.runsPerHour }),
      cols: [
        { label: lt('Automation'), get: r => r.id },
        { label: lt('Every'), get: r => lt('{a} seconds', { a: r.everyS }) },
        { label: lt('Runs'), get: r => r.runs },
        { label: lt('Errors'), get: r => r.errors },
        { label: lt('Last took'), get: r => ms(r.lastMs) },
        { label: lt('Note'), get: r => r.flag },
      ],
      limit: 30,
    },
    {
      id: 'webhooks',
      title: lt('Messages to outside systems that did not arrive'),
      why: lt('Each is tried again with longer waits. After too many tries it is marked dead.'),
      path: '/api/v1/b8/ops/webhook-plan',
      count: r => r.dead || (r.rows || []).length,
      summary: r => lt('{a} waiting, {b} dead.', { a: r.total, b: r.dead }),
      cols: [
        { label: lt('Event'), get: r => r.type },
        { label: lt('Status'), get: r => r.status },
        { label: lt('Tries'), get: r => r.attempts },
        { label: lt('Next try in'), get: r => lt('{a} seconds', { a: r.nextInSec }) },
        { label: lt('Wait between tries'), get: r => lt('{a} seconds', { a: r.backoffSec }) },
      ],
      good: lt('Everything sent to outside systems arrived.'),
      tools: fix(
        lt('Try dead messages again'),
        '/api/v1/b8/ops/webhook-plan/requeue',
        lt('Each dead message is put back in the queue once more.'),
        lt('Put back in the queue'),
      ),
    },
    {
      id: 'portal-drift',
      title: lt('Has the college portal changed its answers?'),
      why: lt(
        'The system expects the portal to answer in a fixed shape. If the portal changes, student lists can quietly break.',
      ),
      path: '/api/v1/b8/ops/portal-drift',
      cols: [
        { label: lt('Call'), get: r => r.call },
        { label: lt('Field'), get: r => r.field },
        { label: lt('Change'), get: r => r.change },
        { label: lt('Was'), get: r => r.was },
        { label: lt('Now'), get: r => r.now },
      ],
      good: lt('The portal still answers in the expected shape.'),
      tools: fix(
        lt('Accept the new shape'),
        '/api/v1/b8/ops/portal-drift/accept',
        lt('Use this only after checking the portal change is intended.'),
        lt('New shape accepted'),
      ),
    },
    {
      id: 'route-diff',
      title: lt('Pages added or removed since the baseline'),
      why: lt('If a page appears that nobody planned, find out who added it.'),
      path: '/api/v1/b7/ops/route-diff',
      summary: r => r.summary,
      cols: [
        { label: lt('Change'), get: r => r.change },
        { label: lt('Page'), get: r => r.route },
        { label: lt('Detail'), get: r => r.detail },
      ],
      good: lt('The pages are exactly as at the baseline.'),
      tools: fix(
        lt('Save the current pages as the baseline'),
        '/api/v1/b7/ops/route-baseline',
        lt('From now on changes are measured against today’s pages.'),
        lt('Baseline saved'),
      ),
    },
    {
      id: 'connections',
      title: lt('Connections that look unhealthy'),
      why: lt('Live connections that are stuck, duplicated or very old.'),
      path: '/api/v1/b8/ops/connections',
      summary: r => lt('{a} connections in {b} classes.', { a: r.total, b: r.sessions }),
      cols: [
        { label: lt('Problem'), get: r => r.problem },
        { label: lt('Who'), get: r => r.who },
        { label: lt('Class'), get: r => r.class },
        { label: lt('Connections'), get: r => r.count },
      ],
      good: lt('Every live connection looks healthy.'),
    },
  ];
  return checkList(checks, { open: ['dangling', 'stale'] }).el;
}
const list = v => (Array.isArray(v) ? v.join(', ') : v);

// ---------- 5. Stops, restarts and drills ----------
function restarts() {
  const stops = live('/api/v1/b7/ops/shutdowns', (r, box) => {
    box.append(note(lt('This server’s process number is {a}.', { a: r.pid })));
    box.append(
      grid(
        r.history || [],
        [
          { label: lt('Noticed'), get: x => whenAt(x.at) },
          { label: lt('How it stopped'), get: x => (x.clean ? lt('Cleanly') : lt('Suddenly')) },
          { label: lt('Silent for'), get: x => mins((x.gapMs || 0) / 60000) },
          { label: lt('Audit record end ok'), get: x => yesNo(x.tailOk) },
        ],
        { emptyText: lt('The server has not stopped since it was installed.') },
      ),
    );
  });
  const owner = live('/api/v1/b10/ops/instance', (r, box) => {
    const x = r.result || {};
    box.append(
      tiles([
        [lt('Process'), x.pid],
        [lt('Started'), whenAt(x.startedAt)],
        [lt('Owner is alive'), yesNo(x.ownerAlive)],
      ]),
    );
    box.append(
      note(
        lt('Only one copy of the system may write to the data at a time. The lock file is {a}.', {
          a: x.lockFile,
        }),
      ),
    );
  });
  const deadline = live('/api/v1/b7/ops/deadline', (r, box) => {
    box.append(
      note(
        r.config?.enabled
          ? lt('A request that takes longer than {a} is stopped.', { a: ms(r.config.timeoutMs) })
          : lt('Long requests are not stopped.'),
      ),
    );
    box.append(tiles([[lt('Requests stopped'), r.timedOut]]));
    if (r.last?.length)
      box.append(
        grid(r.last, [
          { label: lt('When'), get: x => whenAt(x.at) },
          { label: lt('Page'), get: x => x.route || x.path },
          { label: lt('Waited'), get: x => ms(x.ms) },
        ]),
      );
  });
  const drills = [
    [
      '/api/v1/b10/ops/route-contract',
      lt('Test every page'),
      lt('Calls each page with an empty request and checks that it answers sensibly.'),
      false,
    ],
    [
      '/api/v1/b10/ops/load-drill',
      lt('Run the load drill'),
      lt('Sends many requests for a short time on a copy to see where it slows down.'),
      true,
    ],
    [
      '/api/v1/b10/ops/crash-drill',
      lt('Run the crash drill'),
      lt('Stops a copy suddenly and checks that nothing is lost when it starts again.'),
      true,
    ],
  ].map(([path, label, text, ask]) => {
    const out = h('div', { class: 'stack' });
    return card(
      label,
      h(
        'div',
        { class: 'stack' },
        note(text),
        actionButton(
          label,
          async () => {
            if (
              ask &&
              !(await confirmDialog({
                title: label + '?',
                text: lt('It works on a copy and takes a little while. Live classes are not affected.'),
                confirmLabel: lt('Run'),
              }))
            )
              return;
            const res = await save(() => api.post(path, {}), lt('Drill finished'));
            if (!res) return;
            const failed = (res.rows || []).filter(x => !/pass|ok/i.test(x.result)).length;
            out.replaceChildren(
              failed
                ? warnNote(lt('{a} checks did not pass.', { a: failed }))
                : note(lt('Every check passed.')),
              grid(res.rows || [], [
                { label: lt('Result'), get: x => level(/pass|ok/i.test(x.result) ? 'ok' : 'fail', x.result) },
                { label: lt('Check'), get: x => x.check },
                { label: lt('Expected'), get: x => x.expected },
                { label: lt('Found'), get: x => x.actual },
              ]),
            );
          },
          { kind: 'primary' },
        ),
        out,
      ),
    );
  });
  const failure = live('/api/v1/b6/resilience/failure-modes', (r, box) => {
    box.append(
      note(
        lt('A written guide to what happens when each part fails and what to do. It is saved as {a}.', {
          a: r.file,
        }),
      ),
    );
    box.append(h('pre', { class: 'plain-pre', tabindex: '0' }, r.markdown || ''));
  });
  return h(
    'div',
    { class: 'stack' },
    card(lt('When the server stopped'), stops.el),
    card(lt('Who owns the data'), owner.el),
    card(lt('Requests cut short'), deadline.el),
    ...drills,
    card(lt('What to do when something fails'), failure.el),
  );
}

export default async function systemHealth(ctx) {
  const { root } = ctx;
  root.append(note(lt('For the person who looks after the server. “Nothing found” means a check is clear.')));
  sectioned(
    root,
    ctx,
    [
      { id: 'now', label: lt('Right now'), build: () => rightNow() },
      { id: 'speed', label: lt('Speed and errors'), build: () => speed() },
      { id: 'space', label: lt('Space and growth'), build: () => space() },
      { id: 'tidy', label: lt('Tidy data'), build: () => tidy() },
      { id: 'restarts', label: lt('Restarts and drills'), build: () => restarts() },
    ],
    { label: lt('System health sections'), idPrefix: 'sys' },
  );
}
