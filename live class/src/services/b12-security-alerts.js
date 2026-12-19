export default {
  id: 'security-alerts',
  order: 61,
  codes: {
    'LC-390': [
      'P',
      'Security-event alerting: repeated auth/authz failures raise alert records',
      'Alerts visible in admin API only; no pager/email delivery',
    ],
  },
  init(ctx) {
    const win = new Map();
    const bump = (kind, key) => {
      const k = kind + key;
      const a = (win.get(k) || []).filter(t => Date.now() - t < 300000);
      a.push(Date.now());
      win.set(k, a);
      if (a.length === 5) {
        ctx.db.t('alerts').insert({ kind, key, count: a.length, at: Date.now() });
        ctx.audit.append({ type: 'security.alert', payload: { kind, key } });
      }
    };
    ctx.bus.on('auth.failed', e => bump('auth_failed', e.ip));
    ctx.bus.on('authz.denied', e => bump('authz_denied', e.user || '?'));
    ctx.bus.on('ratelimit', e => bump('rate_limited', e.path));
    ctx.route('GET', '/api/v1/admin/alerts', { need: 'admin' }, () => ({
      alerts: ctx.db.t('alerts').all().slice(-100).reverse(),
    }));
  },
};
