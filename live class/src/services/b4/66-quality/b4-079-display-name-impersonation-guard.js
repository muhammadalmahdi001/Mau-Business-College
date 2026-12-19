// B4-079: spots display names in a class that imitate staff names (near-identical spelling, look-alike characters, hidden characters).
import { svc, get, tbl, lib } from '../../../lib/b4.js';
export default svc({
  id: 'display-name-impersonation-guard',
  code: 'B4-079',
  group: 'quality',
  order: 315,
  scope: 'session',
  who: ['staff'],
  name: 'Display-name impersonation guard: names imitating the trainer or each other',
  summary:
    'Normalises names (case, accents, look-alike characters such as 0/o and 1/l, zero-width characters) and flags students whose name is within edit distance 1 of a staff name or of another student’s name, or that contains hidden characters. Names are a screen aid only; identity comes from login.',
  actions: [
    get(
      'Check names',
      '/api/v1/sessions/:sid/b4/name-check',
      tbl('findings', 'name|Display name', 'kind|Kind', 'resembles|Resembles'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    const HID = /[\u200b-\u200f\u2060\ufeff\u202a-\u202e]/;
    const norm = s =>
      String(s)
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(HID, '')
        .toLowerCase()
        .replace(/0/g, 'o')
        .replace(/[1|!]/g, 'l')
        .replace(/5/g, 's')
        .replace(/[^a-z\s]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    ctx.route('GET', '/api/v1/sessions/:sid/b4/name-check', { need: 'staff' }, r => {
      const ms = ctx.kit.membersOf(r.session.id);
      const staff = ms.filter(m => ['lead', 'co', 'assessor'].includes(m.role));
      const st = ms.filter(m => m.role === 'student');
      const f = [];
      for (const s of st) {
        const n = norm(s.displayName);
        if (HID.test(s.displayName))
          f.push({ name: s.displayName.replace(HID, '⍰'), kind: 'hidden characters', resembles: '—' });
        for (const t of staff)
          if (n.length >= 4 && D.lev(n, norm(t.displayName)) <= 1)
            f.push({ name: s.displayName, kind: 'imitates staff', resembles: t.displayName });
      }
      for (const [a, b] of D.pairs(st)) {
        const x = norm(a.displayName),
          y = norm(b.displayName);
        if (x.length >= 5 && D.lev(x, y) <= 1 && a.displayName !== b.displayName)
          f.push({
            name: a.displayName,
            kind: 'near-identical to another student',
            resembles: b.displayName,
          });
      }
      return { findings: f };
    });
  },
});
