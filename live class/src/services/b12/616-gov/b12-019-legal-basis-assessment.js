// B12-019 (LC-399): a legal basis assessment for each personal-data category, as a workflow instead of a list of gaps. Options follow the Kenya Data Protection Act 2019 (consent, contract, legal obligation, vital interests, public interest or official authority, legitimate interest). A draft is written by one person and approved by a different administrator; legitimate interest needs a three-part balancing test; data about children needs the extra safeguard line; approval lasts a year, then the category shows as “review due”. The category list shown to users is updated from approved assessments.
import { multi, sget, act } from '../../../lib/b12.js';
const BASES = [
  'consent',
  'contract',
  'legal_obligation',
  'vital_interests',
  'public_interest',
  'legitimate_interest',
];
const YEAR = 365 * 86400000;
export default multi({
  id: 'legal-basis-assessment',
  code: 'B12-019',
  group: 'gov12',
  order: 6019,
  who: ['admin', 'auditor'],
  st: 'B',
  closes: {
    'LC-399': [
      'B',
      'Every personal-data category can carry a written legal basis assessment (Kenya DPA 2019 bases, balancing test, child-data safeguards) approved by a second administrator, valid for a year; unassessed or expired categories are listed. Whether the chosen basis is legally right is the college’s counsel’s decision',
    ],
  },
  name: 'Legal basis assessments with approval and yearly review',
  limit:
    'The system enforces the process (who drafts, who approves, what must be written, when it expires). Whether a basis is legally correct is for the college’s data protection officer or counsel.',
  summary:
    'For each category of personal data (identity, attendance, chat, recordings…) record which legal basis the college relies on and why. Legitimate interest requires the purpose, the necessity and the balance against the person’s rights. A different administrator approves; the approval lasts a year. The board shows which categories are assessed, awaiting approval, due for review, or not assessed at all, and the published list of categories shows the approved basis.',
  actions: [
    sget(
      'Assessment board',
      '/api/v1/b12/legal-basis',
      { type: 'table', path: 'board', columns: ['category', 'status', 'basis', 'validUntil'] },
      { who: ['admin', 'auditor'], auto: true },
    ),
    act(
      'draft',
      'Write an assessment',
      'POST',
      '/api/v1/b12/legal-basis',
      { type: 'kv' },
      {
        who: ['admin'],
        fields: [
          { name: 'category', type: 'text', label: 'Category (as listed)' },
          { name: 'basis', type: 'text', label: 'Basis' },
          { name: 'rationale', type: 'text', label: 'Why this basis applies' },
          { name: 'necessity', type: 'text', label: 'Why the processing is necessary (legitimate interest)' },
          {
            name: 'balance',
            type: 'text',
            label: 'Balance against the person’s rights (legitimate interest)',
          },
          { name: 'childSafeguards', type: 'text', label: 'Safeguards for children’s data (if any)' },
        ],
      },
    ),
    act(
      'approve',
      'Approve (different administrator)',
      'POST',
      '/api/v1/b12/legal-basis/:id/approve',
      { type: 'kv' },
      { who: ['admin'] },
    ),
    act(
      'reject',
      'Send back',
      'POST',
      '/api/v1/b12/legal-basis/:id/reject',
      { type: 'kv' },
      { who: ['admin'], fields: [{ name: 'note', type: 'text', label: 'What is missing' }] },
    ),
  ],
  routes(ctx) {
    const A = () => ctx.db.t('b12_legal_basis');
    const cats = () => ctx.db.t('kv');
    const catList = () => {
      const r = ctx.routeTable.find(x => x.method === 'GET' && x.p === '/api/v1/compliance/data-categories');
      return r.handler({ user: null }).categories;
    };
    const state = (a, now = Date.now()) =>
      !a
        ? 'not assessed'
        : a.status === 'approved'
          ? a.validUntil < now
            ? 'review due'
            : 'assessed'
          : a.status === 'draft'
            ? 'awaiting approval'
            : a.status === 'rejected'
              ? 'sent back'
              : a.status;
    const latest = (cat, onlyApproved) =>
      A()
        .where(x => x.category === cat && (!onlyApproved || x.status === 'approved'))
        .sort((a, b) => b.createdAt - a.createdAt)[0];
    const board = () =>
      catList().map(c => {
        const a = latest(c.category, false);
        const ap = latest(c.category, true);
        const shown = ap && (!a || a.status !== 'draft') ? ap : a;
        return {
          category: c.category,
          purpose: c.purpose,
          statedBasis: c.basis,
          status: state(shown),
          basis: shown?.basis || null,
          validUntil: shown?.validUntil || null,
          id: shown?.id || null,
          note: shown?.status === 'rejected' ? shown.note : null,
        };
      });
    const approvedBasis = cat => {
      const a = latest(cat, true);
      return a && a.validUntil > Date.now() ? a : null;
    };
    const wrap = ctx.routeTable.find(x => x.method === 'GET' && x.p === '/api/v1/compliance/data-categories');
    const orig = wrap.handler;
    wrap.handler = r => {
      const out = orig(r);
      return {
        categories: out.categories.map(c => {
          const a = approvedBasis(c.category);
          return a
            ? {
                ...c,
                basis: `${a.basis.replace(/_/g, ' ')} (assessed, valid until ${new Date(a.validUntil).toISOString().slice(0, 10)})`,
                assessed: true,
              }
            : { ...c, assessed: false };
        }),
      };
    };
    ctx.route('GET', '/api/v1/b12/legal-basis', { need: 'any', roles: ['admin', 'auditor'] }, () => {
      const b = board();
      return {
        board: b,
        summary: {
          categories: b.length,
          assessed: b.filter(x => x.status === 'assessed').length,
          awaiting: b.filter(x => x.status === 'awaiting approval').length,
          reviewDue: b.filter(x => x.status === 'review due').length,
          notAssessed: b.filter(x => x.status === 'not assessed').length,
        },
      };
    });
    ctx.route('POST', '/api/v1/b12/legal-basis', { need: 'admin', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        category: 'str:3..200',
        basis: 'str:3..40',
        rationale: 'str:20..1500',
        necessity: 'str:20..1000?',
        balance: 'str:20..1000?',
        childSafeguards: 'str:10..1000?',
      });
      if (!catList().some(c => c.category === b.category)) throw new ctx.HttpError(404, 'unknown_category');
      if (!BASES.includes(b.basis)) throw new ctx.HttpError(400, 'unknown_basis', { allowed: BASES });
      if (b.basis === 'legitimate_interest' && (!b.necessity || !b.balance))
        throw new ctx.HttpError(400, 'balancing_test_required', { need: ['necessity', 'balance'] });
      if (
        /record|chat|quiz|identity|attendance/i.test(b.category) &&
        !b.childSafeguards &&
        ctx.db
          .t('users')
          .all()
          .some(u => u.role === 'student' && u.minor)
      )
        throw new ctx.HttpError(400, 'child_safeguards_required');
      if (A().find(x => x.category === b.category && x.status === 'draft'))
        throw new ctx.HttpError(409, 'draft_already_open');
      const a = A().insert({ ...b, status: 'draft', draftedBy: r.user.id });
      ctx.log.audit(r, 'legal_basis.drafted', { category: b.category, basis: b.basis }, a.id);
      return { assessment: a };
    });
    ctx.route('POST', '/api/v1/b12/legal-basis/:id/approve', { need: 'admin' }, r => {
      const a = A().get(r.params.id);
      if (!a || a.status !== 'draft') throw new ctx.HttpError(404, 'no_draft');
      if (a.draftedBy === r.user.id) throw new ctx.HttpError(403, 'second_administrator_required');
      const x = A().update(a.id, {
        status: 'approved',
        approvedBy: r.user.id,
        approvedAt: Date.now(),
        validUntil: Date.now() + YEAR,
      });
      ctx.log.audit(r, 'legal_basis.approved', { category: a.category, basis: a.basis }, a.id);
      return { assessment: x };
    });
    ctx.route('POST', '/api/v1/b12/legal-basis/:id/reject', { need: 'admin' }, r => {
      const a = A().get(r.params.id);
      if (!a || a.status !== 'draft') throw new ctx.HttpError(404, 'no_draft');
      const b = ctx.validate(r.body, { note: 'str:5..300' });
      if (a.draftedBy === r.user.id) throw new ctx.HttpError(403, 'second_administrator_required');
      const x = A().update(a.id, { status: 'rejected', note: b.note, rejectedBy: r.user.id });
      ctx.log.audit(r, 'legal_basis.rejected', { category: a.category, note: b.note }, a.id);
      return { assessment: x };
    });
    ctx.b12 = Object.assign(ctx.b12 || {}, {
      legalBasis: {
        board,
        reviewScan: () => {
          let n = 0;
          for (const x of board())
            if (x.status === 'review due') {
              ctx.kit.alert({
                kind: 'legal_basis.review_due',
                severity: 'warning',
                audience: 'admins',
                key: 'b12-lb:' + x.category,
                ttlMs: 30 * 86400000,
                text: `The legal basis assessment for "${x.category}" has expired and needs review.`,
              });
              n++;
            }
          return n;
        },
      },
    });
    ctx.kit.every('b12-legal-basis-review', 24 * 3600000, () => ctx.b12.legalBasis.reviewScan(), {
      name: 'Legal basis review reminders',
    });
  },
});
