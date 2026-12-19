// B7-073: the minutes of a class — date, who attended, polls and their results, questions and answers — written as a real Word document.
import { svc, get, zipBuild, xmlEsc, nairobi } from '../../../lib/b7.js';
const p = (t, b) =>
  `<w:p><w:r>${b ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${xmlEsc(t)}</w:t></w:r></w:p>`;
export default svc({
  id: 'minutes-docx',
  code: 'B7-073',
  group: 'reports7',
  order: 921,
  scope: 'session',
  who: ['teaching'],
  name: 'Class minutes (Word): attendance, polls with results, and questions with answers as a .docx',
  summary:
    'Writes a .docx (WordprocessingML in a ZIP): class title, date and time in Nairobi, trainer, attendance counts and names present, each poll with its option counts, and each answered question with the answer. Opens in Word, LibreOffice and Google Docs. Only facts held by the system are included; discussion content is not invented.',
  actions: [
    get(
      'Download minutes',
      '/api/v1/sessions/:sid/b7/minutes.docx',
      { type: 'download', file: 'minutes.docx' },
      { who: ['teaching'] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b7/minutes.docx', { need: 'teaching' }, r => {
      const s = r.session,
        T = n => ctx.db.t(n);
      const when = nairobi(s.actualStart || s.plannedStart)
        .toISOString()
        .slice(0, 16)
        .replace('T', ' ');
      const att = T('attendance').where(a => a.sessionId === s.id);
      const present = att.filter(a => ctx.kit.ATTENDED.includes(ctx.kit.statusOf(a)));
      const body = [
        p('Class minutes', true),
        p(r.cls.title),
        p('Date: ' + when + ' (Nairobi)'),
        p('Lead trainer: ' + ctx.kit.userName(ctx.kit.leadIdOf(s))),
        p(''),
        p(`Attendance: ${present.length} of ${att.length} students present`, true),
        p(present.map(a => ctx.kit.userName(a.userId)).join(', ') || 'No attendance recorded'),
      ];
      const polls = T('polls').where(x => x.sessionId === s.id);
      body.push(p(''), p('Polls', true));
      if (!polls.length) body.push(p('None.'));
      for (const pl of polls) {
        const rs = T('poll_responses').where(x => x.pollId === pl.id);
        body.push(p(pl.title + ` (${rs.length} responses)`));
        for (const o of pl.options || [])
          body.push(
            p(
              `  ${o.text}: ${rs.filter(x => (x.choices || []).includes(o.id)).length}${(pl.correct || []).includes(o.id) ? ' (correct)' : ''}`,
            ),
          );
      }
      const qs = T('questions').where(x => x.sessionId === s.id && x.status === 'answered');
      body.push(p(''), p('Questions answered', true));
      if (!qs.length) body.push(p('None.'));
      for (const q of qs) {
        body.push(p('Q: ' + q.text));
        body.push(p('A: ' + (q.answer || '(answered live)')));
      }
      const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>`;
      const files = [
        {
          name: '[Content_Types].xml',
          data: '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
        },
        {
          name: '_rels/.rels',
          data: '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
        },
        { name: 'word/document.xml', data: doc },
      ];
      ctx.log.audit(r, 'b7.minutes.downloaded', {}, s.id);
      return {
        __raw: {
          status: 200,
          body: zipBuild(files),
          headers: {
            'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'content-disposition': `attachment; filename="minutes-${s.id}.docx"`,
          },
        },
      };
    });
  },
});
