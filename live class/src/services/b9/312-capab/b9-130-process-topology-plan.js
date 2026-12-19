// B9-130: the running parts of the system, what each one writes, and the safe order to split them into separate processes (LC-535).
import { rpt } from '../../../lib/b9.js';
export default rpt({
  id: 'process-topology-plan',
  code: 'B9-130',
  group: 'cap9',
  order: 2130,
  who: ['admin'],
  path: '/api/v1/b9/cap/process-topology',
  closes: {
    'LC-535': [
      'P',
      'Current single-process layout, its writers and background jobs are listed and a split plan is generated from the live registrations; the split itself is not performed',
    ],
  },
  name: 'Process topology plan: what runs where today and how to split it safely',
  summary:
    'Counts what the single running process hosts, taken from the live registrations: web routes by area, background timers, job handlers, automations and the number of tables it owns, and lists which of them write the shared store, the ledger or recording files. The plan lines say which parts are safe to move first (read-only reports, the job worker) and which must stay together (everything that writes the store, because the store is one in-memory file).',
  cols: [
    { key: 'part', label: 'Part' },
    { key: 'count', label: 'Count' },
    { key: 'writes', label: 'Writes' },
    { key: 'plan', label: 'Split plan' },
  ],
  run(ctx) {
    const rt = ctx.routeTable;
    const area = re => rt.filter(x => re.test(x.p)).length;
    const wr = rt.filter(x => x.method !== 'GET').length,
      rd = rt.length - wr;
    const rows = [
      {
        part: 'Read-only HTTP routes',
        count: rd,
        writes: 'nothing',
        plan: 'Move first: serve from a replica of the store once one exists',
      },
      {
        part: 'Write HTTP routes',
        count: wr,
        writes: 'store, ledger',
        plan: 'Keep in the primary process; all store writes must stay together',
      },
      {
        part: 'Recording upload routes',
        count: area(/recording/),
        writes: 'recording files',
        plan: 'Move to an edge uploader using signed tickets (B9-128), then only metadata touches the store',
      },
      {
        part: 'Background timers',
        count: ctx.timers.length,
        writes: 'store',
        plan: 'Group timers by what they write before moving any',
      },
      {
        part: 'Automations',
        count: ctx.kit.automations.size,
        writes: 'store, notifications',
        plan: 'Reports-only automations can run in a worker; alerting ones need the store',
      },
      {
        part: 'Job handlers (mail, exports)',
        count: Object.keys(ctx.jobs).length ? 1 : 0,
        writes: 'store (job rows)',
        plan: 'Move to a worker process once jobs read and write through an API instead of the file',
      },
      {
        part: 'Store tables',
        count: Object.keys(ctx.db.tables).length,
        writes: 'one JSON file',
        plan: 'Single writer. Splitting processes needs a database server first',
      },
      {
        part: 'Ledger',
        count: 1,
        writes: 'ledger file with hash chain',
        plan: 'Separate process only with a single-writer queue in front; witness copy already off-host capable',
      },
    ];
    return {
      rows,
      summary: `One process hosts ${rt.length} route(s), ${ctx.timers.length} timer(s) and ${Object.keys(ctx.db.tables).length} table(s).`,
    };
  },
});
