export default {
  id: 'log-redaction',
  order: 0.2,
  codes: {
    'LC-394': ['B', 'Secrets and tokens redacted from structured logs'],
    'LC-395': ['P', 'Structured JSON logs with data minimisation', 'No PII review done'],
    'LC-548': ['P', 'Structured application logs', 'No log shipping'],
  },
  init(ctx) {
    const re = /(authorization|token|secret|password|cookie)/i;
    const scrub = v =>
      v && typeof v === 'object'
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, re.test(k) ? '[redacted]' : scrub(x)]))
        : v;
    const out = (level, msg, x) =>
      console.log(JSON.stringify({ ts: new Date().toISOString(), level, msg, ...scrub(x) }));
    ctx.log.error = (m, x) => out('error', m, x);
    ctx.log.info = (m, x) => {
      if (process.env.LC_LOG === 'info') out('info', m, x);
    };
    ctx.log.scrub = scrub;
  },
};
