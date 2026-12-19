// B3-003: automation monitor. Lists every autonomous service registered through ctx.kit.every, with last run / duration / errors; admin can run one now or pause it.
export default {
  id: 'automation-monitor',
  order: 102,
  group: 'core',
  codes: { 'B3-003': ['B', 'Automation monitor: status, run-now and pause for every autonomous service'] },
  ui: {
    scope: 'global',
    who: ['admin'],
    title: 'Automation monitor',
    summary:
      'The subsystem runs itself. This shows each automatic job, when it last ran and whether it failed.',
    automatic: false,
    actions: [
      {
        id: 'list',
        label: 'Status of all automations',
        method: 'GET',
        path: '/api/v1/b3/automations',
        fields: [],
        render: {
          type: 'table',
          rows: 'automations',
          cols: [
            { key: 'id', label: 'Automation' },
            { key: 'everyS', label: 'Every (s)' },
            { key: 'enabled', label: 'On', fmt: 'bool' },
            { key: 'lastRunAt', label: 'Last run', fmt: 'time' },
            { key: 'lastMs', label: 'ms' },
            { key: 'runs', label: 'Runs' },
            { key: 'errors', label: 'Errors' },
            { key: 'lastError', label: 'Last error' },
          ],
        },
      },
      {
        id: 'run',
        label: 'Run one now',
        method: 'POST',
        path: '/api/v1/b3/automations/:id/run',
        fields: [{ name: 'id', label: 'Automation id', type: 'text', in: 'path' }],
        render: { type: 'kv' },
      },
      {
        id: 'toggle',
        label: 'Pause / resume',
        method: 'POST',
        path: '/api/v1/b3/automations/:id/toggle',
        fields: [{ name: 'id', label: 'Automation id', type: 'text', in: 'path' }],
        render: { type: 'kv' },
      },
    ],
  },
  init(ctx) {
    const st = () =>
      ctx.db.t('kv').get('b3auto') || ctx.db.t('kv').insert({ id: 'b3auto', v: { disabled: [] } });
    ctx.kit.automationsReady = () => {
      for (const id of st().v.disabled) {
        const a = ctx.kit.automations.get(id);
        if (a) a.enabled = false;
      }
    };
    setTimeout(() => ctx.kit.automationsReady(), 0).unref?.();
    const view = a => ({
      id: a.id,
      title: a.title,
      everyS: Math.round(a.everyMs / 1000),
      enabled: a.enabled,
      lastRunAt: a.lastRunAt,
      lastMs: a.lastMs,
      runs: a.runs,
      errors: a.errors,
      lastError: a.lastError,
      lastResult: a.lastResult,
    });
    ctx.route('GET', '/api/v1/b3/automations', { need: 'admin' }, () => {
      ctx.kit.automationsReady();
      return {
        automations: [...ctx.kit.automations.values()].map(view).sort((a, b) => a.id.localeCompare(b.id)),
      };
    });
    ctx.route('POST', '/api/v1/b3/automations/:id/run', { need: 'admin' }, async r => {
      const a = ctx.kit.automations.get(r.params.id);
      if (!a) throw new ctx.HttpError(404, 'unknown_automation');
      const res = await a.run(true);
      ctx.log.audit(r, 'automation.run_manual', { id: a.id });
      return { id: a.id, result: res, status: view(a) };
    });
    ctx.route('POST', '/api/v1/b3/automations/:id/toggle', { need: 'admin' }, r => {
      const a = ctx.kit.automations.get(r.params.id);
      if (!a) throw new ctx.HttpError(404, 'unknown_automation');
      a.enabled = !a.enabled;
      const set = new Set(st().v.disabled);
      a.enabled ? set.delete(a.id) : set.add(a.id);
      ctx.db.t('kv').update('b3auto', { v: { disabled: [...set] } });
      ctx.log.audit(r, 'automation.toggled', { id: a.id, enabled: a.enabled });
      return { id: a.id, enabled: a.enabled };
    });
  },
};
