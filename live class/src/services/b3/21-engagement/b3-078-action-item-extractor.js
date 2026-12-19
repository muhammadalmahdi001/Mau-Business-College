// B3-078: finds homework/deadline statements in trainer chat and shared notes using verb + date patterns, with the sentence as evidence; staff confirm before relying on them.
import { text } from '../../../core/kit.js';
const VERB =
  /\b(homework|assignment|submit|hand in|due|deadline|read|prepare|bring|complete|finish|practi[sc]e|revise|research|write|upload)\b/i;
const WHEN =
  /\b(today|tonight|tomorrow|next (?:class|week|lesson|session|monday|tuesday|wednesday|thursday|friday)|on (?:mon|tues|wednes|thurs|fri)day|by (?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:mon|tues|wednes|thurs|fri|satur|sun)day|\d{1,2}[\/.-]\d{1,2}(?:[\/.-]\d{2,4})?|\d{1,2}(?:st|nd|rd|th)? (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*)\b/i;
export default {
  id: 'action-item-extractor',
  order: 144.2,
  group: 'engagement',
  codes: {
    'B3-078': [
      'B',
      'Action-item extractor: homework/deadline sentences with due hints from trainer chat and notes',
    ],
  },
  ui: {
    scope: 'session',
    who: ['staff', 'student'],
    title: 'Homework & deadlines',
    summary:
      'Pattern-based (task verb + optional date phrase). Shows the exact sentence it found; it can miss unusual wording, so check it. Students see it after class.',
    actions: [
      {
        id: 'run',
        label: 'Find action items',
        method: 'GET',
        path: '/api/v1/sessions/:sid/action-items',
        fields: [],
        auto: true,
        render: {
          type: 'table',
          rows: 'items',
          cols: [
            { key: 'text', label: 'Sentence' },
            { key: 'due', label: 'Due hint' },
            { key: 'source', label: 'Found in' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/action-items', { need: 'access' }, r => {
      const staff = ctx.kit.isStaffRel(r.access.relation) || r.access.relation === 'assessor';
      if (!staff && r.session.status !== 'ended') throw new ctx.HttpError(409, 'available_after_class');
      const sid = r.session.id;
      const src = [];
      for (const c of ctx.db
        .t('chat')
        .where(
          c =>
            c.sessionId === sid &&
            !c.deleted &&
            ['lead', 'co', 'admin'].includes(c.role) &&
            c.kind !== 'private',
        ))
        for (const s of text.sentences(c.text)) src.push([s, 'trainer chat']);
      const n = ctx.db.t('sstate').get(sid + ':sharednotes')?.v.text;
      if (n)
        for (const s of n.split(/\n|(?<=[.!?])\s+/))
          if (s.trim().length > 4) src.push([s.trim(), 'shared notes']);
      const seen = new Set();
      return {
        items: src
          .filter(([s]) => VERB.test(s) && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()))
          .map(([s, from]) => ({ text: s, due: WHEN.exec(s)?.[0] || null, source: from })),
      };
    });
  },
};
