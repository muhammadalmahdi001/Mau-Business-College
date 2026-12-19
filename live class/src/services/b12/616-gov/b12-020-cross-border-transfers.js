// B12-020 (LC-402): cross-border transfer assessments as a workflow. Every outside service that receives personal data (the processors and the outbound hosts the system really uses) gets an assessment: the country it runs in, the safeguard relied on under the Kenya Data Protection Act 2019 (adequacy, binding contract clauses, binding corporate rules, consent, necessity for a contract), evidence reference, residual risk and an expiry. A different administrator approves. The board lists hosts with no approved assessment so nothing is forgotten.
import { multi, sget, act } from '../../../lib/b12.js';
const SAFE = [
  'adequacy_decision',
  'contract_clauses',
  'binding_corporate_rules',
  'explicit_consent',
  'contract_necessity',
  'none_data_stays_in_kenya',
];
const MONTHS = 12;
export default multi({
  id: 'cross-border-transfers',
  code: 'B12-020',
  group: 'gov12',
  order: 6020,
  who: ['admin', 'auditor'],
  st: 'B',
  closes: {
    'LC-402': [
      'B',
      'Cross-border transfer assessment workflow: per outside service and country, safeguard under the Kenya DPA 2019, evidence, residual risk, second-administrator approval and a one-year expiry; hosts that really receive data and lack an approved assessment are listed. The legal conclusion itself stays with the college’s counsel',
    ],
  },
  name: 'Cross-border transfer assessments',
  limit:
    'The workflow forces an assessment to exist, be evidenced, be approved by a second person and be renewed. Whether the safeguard is legally sufficient is for the college’s counsel.',
  summary:
    'Lists every outside host the system uses for personal data (student portal, email, STUN/TURN, SMS and WhatsApp providers, storage) with its country and whether an approved, unexpired transfer assessment covers it. Write an assessment (country, safeguard, evidence, risk), a second administrator approves it, and it expires after twelve months. Hosts in Kenya need only a note that the data stays there.',
  actions: [
    sget(
      'Transfers',
      '/api/v1/b12/transfers',
      { type: 'table', path: 'board', columns: ['host', 'purpose', 'country', 'status', 'validUntil'] },
      { who: ['admin', 'auditor'], auto: true },
    ),
    act(
      'draft',
      'Write a transfer assessment',
      'POST',
      '/api/v1/b12/transfers',
      { type: 'kv' },
      {
        who: ['admin'],
        fields: [
          { name: 'host', type: 'text', label: 'Host name' },
          { name: 'country', type: 'text', label: 'Country where it runs' },
          { name: 'safeguard', type: 'text', label: 'Safeguard' },
          { name: 'evidence', type: 'text', label: 'Evidence (contract clause, certificate, link)' },
          { name: 'risk', type: 'text', label: 'Residual risk and mitigation' },
        ],
      },
    ),
    act(
      'approve',
      'Approve (different administrator)',
      'POST',
      '/api/v1/b12/transfers/:id/approve',
      { type: 'kv' },
      { who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const A = () => ctx.db.t('b12_transfers');
    const hostOf = u => {
      try {
        u = String(u).replace(/^(stuns?|turns?):/i, '');
        return new URL(/^[a-z]+:\/\//i.test(u) ? u : 'x://' + u).hostname.toLowerCase();
      } catch {
        return null;
      }
    };
    const hosts = () => {
      const m = new Map();
      const add = (host, purpose) => {
        if (host && !m.has(host)) m.set(host, purpose);
      };
      add(hostOf(process.env.LC_PORTAL_URL), 'Student portal');
      add(hostOf(process.env.LC_SMTP_HOST), 'E-mail');
      add(hostOf(process.env.LC_STUN || 'stun:stun.l.google.com:19302'), 'STUN (connection set-up)');
      add(hostOf(process.env.LC_TURN_URL), 'TURN relay');
      add(hostOf(process.env.LC_SFU_URL), 'Media server');
      add(hostOf(process.env.LC_S3_ENDPOINT), 'Recording storage');
      add(hostOf(process.env.LC_PG_URL), 'Database');
      const ch = ctx.kit.cfg('extra-channels', { sms: {}, whatsapp: {} }).get();
      if (ch.sms?.approved) add(hostOf(ch.sms.baseUrl), 'SMS provider');
      if (ch.whatsapp?.approved) add(hostOf(ch.whatsapp.baseUrl), 'WhatsApp provider');
      const lms = ctx.kit.cfg('lms-links', { origins: [] }).get();
      for (const o of lms.origins) add(hostOf(o), 'College LMS (links only)');
      for (const p of ctx.db.t('kv').get('compliance')?.v.processors || [])
        if (p.host) add(hostOf(p.host), p.name || 'Processor');
      for (const a of A().all()) add(a.host, a.purpose || 'Recorded assessment');
      return m;
    };
    const local = h => !h || h === 'localhost' || h === '127.0.0.1' || h === '::1' || h.endsWith('.ke');
    const cur = h =>
      A()
        .where(x => x.host === h)
        .sort((a, b) => b.createdAt - a.createdAt)[0];
    const board = () =>
      [...hosts()].map(([host, purpose]) => {
        const a = cur(host);
        const kenya = local(host);
        const status =
          a?.status === 'approved'
            ? a.validUntil < Date.now()
              ? 'expired'
              : 'approved'
            : a?.status === 'draft'
              ? 'awaiting approval'
              : kenya
                ? 'in Kenya / local (note only)'
                : 'NO ASSESSMENT';
        return {
          host,
          purpose,
          country: a?.country || (kenya ? 'Kenya / local' : 'unknown'),
          status,
          safeguard: a?.safeguard || null,
          validUntil: a?.validUntil || null,
          id: a?.id || null,
        };
      });
    ctx.route('GET', '/api/v1/b12/transfers', { need: 'any', roles: ['admin', 'auditor'] }, () => {
      const b = board();
      return {
        board: b,
        missing: b.filter(x => x.status === 'NO ASSESSMENT' || x.status === 'expired').map(x => x.host),
        summary: {
          hosts: b.length,
          approved: b.filter(x => x.status === 'approved').length,
          missing: b.filter(x => x.status === 'NO ASSESSMENT').length,
          expired: b.filter(x => x.status === 'expired').length,
        },
      };
    });
    ctx.route('POST', '/api/v1/b12/transfers', { need: 'admin', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        host: 'str:3..200',
        country: 'str:2..60',
        safeguard: 'str:3..40',
        evidence: 'str:10..500',
        risk: 'str:10..800',
        purpose: 'str:2..100?',
      });
      const host = hostOf(b.host);
      if (!host) throw new ctx.HttpError(400, 'bad_host');
      if (!SAFE.includes(b.safeguard)) throw new ctx.HttpError(400, 'unknown_safeguard', { allowed: SAFE });
      if (b.safeguard === 'none_data_stays_in_kenya' && !local(host) && !/^kenya$/i.test(b.country))
        throw new ctx.HttpError(400, 'safeguard_contradicts_country');
      if (A().find(x => x.host === host && x.status === 'draft'))
        throw new ctx.HttpError(409, 'draft_already_open');
      const a = A().insert({
        host,
        country: b.country,
        safeguard: b.safeguard,
        evidence: b.evidence,
        risk: b.risk,
        purpose: b.purpose || hosts().get(host) || null,
        status: 'draft',
        draftedBy: r.user.id,
      });
      ctx.log.audit(r, 'transfer.drafted', { host, country: b.country, safeguard: b.safeguard }, a.id);
      return { assessment: a };
    });
    ctx.route('POST', '/api/v1/b12/transfers/:id/approve', { need: 'admin' }, r => {
      const a = A().get(r.params.id);
      if (!a || a.status !== 'draft') throw new ctx.HttpError(404, 'no_draft');
      if (a.draftedBy === r.user.id) throw new ctx.HttpError(403, 'second_administrator_required');
      const x = A().update(a.id, {
        status: 'approved',
        approvedBy: r.user.id,
        approvedAt: Date.now(),
        validUntil: Date.now() + MONTHS * 30.44 * 86400000,
      });
      ctx.log.audit(r, 'transfer.approved', { host: a.host, country: a.country }, a.id);
      return { assessment: x };
    });
    ctx.b12 = Object.assign(ctx.b12 || {}, { transfers: { board, hosts: () => [...hosts().keys()] } });
    ctx.kit.every(
      'b12-transfer-review',
      24 * 3600000,
      () => {
        const miss = board().filter(x => x.status === 'NO ASSESSMENT' || x.status === 'expired');
        if (miss.length)
          ctx.kit.alert({
            kind: 'transfer.assessment.missing',
            severity: 'warning',
            audience: 'admins',
            key: 'b12-xborder',
            ttlMs: 7 * 86400000,
            text: `${miss.length} outside host(s) have no valid transfer assessment: ${miss
              .slice(0, 4)
              .map(x => x.host)
              .join(', ')}`,
          });
      },
      { name: 'Transfer assessment review' },
    );
  },
});
