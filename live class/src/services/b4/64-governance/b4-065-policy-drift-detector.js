// B4-065: finds classes whose policy settings differ from the system defaults, per setting.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'policy-drift-detector',
  code: 'B4-065',
  group: 'governance',
  order: 295,
  who: ['admin', 'auditor'],
  name: 'Policy drift detector: classes deviating from default policy values',
  summary:
    'Compares each class’s policy with the defaults that a blank policy resolves to and lists every differing setting with its value and the default, plus a count of classes per setting. Deviations are sometimes intended; this shows which ones exist.',
  actions: [
    get(
      'Find drift',
      '/api/v1/b4/governance/policy-drift',
      tbl('settings', 'setting|Setting', 'default|Default|json', 'classes|Classes deviating'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b4/governance/policy-drift',
      { need: 'any', roles: ['admin', 'auditor'] },
      r => {
        const def = ctx.classes.sanitizePolicy({});
        const by = new Map();
        const rows = [];
        for (const c of ctx.db.t('classes').all())
          for (const [k, v] of Object.entries(c.policy || {}))
            if (JSON.stringify(v) !== JSON.stringify(def[k])) {
              by.set(k, (by.get(k) || 0) + 1);
              rows.push({ klass: c.title, setting: k, value: v, default: def[k] });
            }
        return {
          settings: [...by]
            .map(([setting, classes]) => ({ setting, default: def[setting], classes }))
            .sort((a, c) => c.classes - a.classes),
          details: rows.slice(0, 300),
          totalClasses: ctx.db.t('classes').count(),
        };
      },
    );
  },
});
