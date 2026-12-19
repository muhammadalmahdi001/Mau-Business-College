export default {
  id: 'compliance-register',
  order: 67,
  codes: {
    'LC-396': ['B', 'Personal-data categories and purposes published'],
    'LC-403': ['B', 'Processor/subprocessor register'],
    'LC-402': [
      'P',
      'Cross-border storage assessment record per deployment region',
      'Record only; legal assessment itself is manual',
    ],
  },
  init(ctx) {
    const cats = [
      {
        category: 'Identity (portal id, name, role)',
        purpose: 'Authentication and class authorisation',
        basis: 'Institutional task',
      },
      {
        category: 'Attendance events (join/leave timestamps)',
        purpose: 'Attendance records',
        basis: 'Institutional task',
      },
      {
        category: 'Chat, polls, quiz answers',
        purpose: 'Teaching and participation',
        basis: 'Institutional task',
      },
      {
        category: 'Audio/video recordings, captions',
        purpose: 'Revision and assessment evidence',
        basis: 'Institutional task; notice acknowledged (legal basis to be assessed, LC-399)',
      },
      {
        category: 'Connection quality metrics (no IPs)',
        purpose: 'Technical support',
        basis: 'Legitimate interest',
      },
      {
        category: 'Audit ledger events',
        purpose: 'Integrity and accountability',
        basis: 'Legal/legitimate interest',
      },
    ];
    const row =
      ctx.db.t('kv').get('compliance') ||
      ctx.db.t('kv').insert({
        id: 'compliance',
        v: {
          processors: [
            {
              name: 'MAU Business College (controller/host)',
              role: 'Hosts this subsystem',
              location: 'configured deployment',
            },
            {
              name: 'STUN server (stun.l.google.com default)',
              role: 'NAT traversal metadata only',
              location: 'external',
            },
          ],
          crossBorder: [],
        },
      });
    ctx.route('GET', '/api/v1/compliance/data-categories', { need: 'any' }, () => ({ categories: cats }));
    ctx.route('GET', '/api/v1/compliance/processors', { need: 'admin' }, () => row.v);
    ctx.route('PUT', '/api/v1/admin/compliance/processors', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { processors: 'arr:..30' });
      row.v.processors = b.processors;
      ctx.db.t('kv').update('compliance', { v: row.v });
      ctx.log.audit(r, 'compliance.processors.changed', { count: b.processors.length });
      return row.v;
    });
    ctx.route('POST', '/api/v1/admin/compliance/cross-border', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, {
        region: 'str:2..60',
        assessment: 'str:10..1000',
        approvedBy: 'str:2..100',
      });
      row.v.crossBorder.push({ ...b, at: Date.now(), recordedBy: r.user.id });
      ctx.db.t('kv').update('compliance', { v: row.v });
      ctx.log.audit(r, 'compliance.cross_border.recorded', { region: b.region });
      return row.v;
    });
  },
};
