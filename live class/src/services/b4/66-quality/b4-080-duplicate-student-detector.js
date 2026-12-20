// B4-080: finds user accounts that are probably the same person created twice (same normalised name, different portal id).
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'duplicate-student-detector',
  code: 'B4-080',
  group: 'quality',
  order: 316,
  who: ['admin'],
  name: 'Duplicate-student detector: same normalised name under different portal ids',
  summary:
    'Groups active student accounts by name after removing case, accents, punctuation and word order, and lists groups with more than one portal id, with each account’s class memberships and attendance counts so a merge can be decided. Never merges anything itself.',
  actions: [
    get(
      'Find duplicates',
      '/api/v1/b4/quality/duplicate-students',
      tbl('groups', 'name|Name', 'ids|Portal ids|json', 'records|Attendance records'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const key = n =>
      String(n)
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z\s]/g, '')
        .split(/\s+/)
        .filter(Boolean)
        .sort()
        .join(' ');
    ctx.route('GET', '/api/v1/b4/quality/duplicate-students', { need: 'admin' }, r => {
      const g = new Map();
      for (const u of ctx.db.t('users').where(u => u.role === 'student' && u.active)) {
        const k = key(u.name);
        if (k) (g.get(k) || g.set(k, []).get(k)).push(u);
      }
      return {
        groups: [...g.values()]
          .filter(a => a.length > 1)
          .map(a => ({
            name: a[0].name,
            ids: a.map(u => u.externalId),
            records: a.map(u => ctx.db.t('attendance').count(x => x.userId === u.id)).join(' / '),
          })),
      };
    });
  },
});
