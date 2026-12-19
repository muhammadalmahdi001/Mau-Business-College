// B6-057: from the features switched on in this deployment, works out whether a data-protection impact assessment is required and which questions it must answer.
import { svc, get, tbl } from '../../../lib/b6.js';
export default svc({
  id: 'dpia-screener',
  code: 'B6-057',
  group: 'privacy6',
  order: 694,
  who: ['admin', 'auditor'],
  name: 'DPIA screener: impact-assessment trigger check from the features actually enabled',
  closes: {
    'LC-405': [
      'B',
      'Impact-assessment need is derived from live configuration, with the questions to answer',
    ],
  },
  summary:
    'Looks at what is switched on: recording, live captions, attention (focus) tracking, connection telemetry, minors among users, systematic monitoring. Each trigger that applies adds the questions the assessment must answer. Two or more triggers means an assessment is required.',
  actions: [
    get(
      'Screening',
      '/api/v1/b6/privacy/dpia',
      tbl(
        'rows',
        'trigger|Trigger',
        'applies|Applies|bool',
        'evidence|Evidence',
        'question|Question to answer',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b6/privacy/dpia', { need: 'any', roles: ['admin', 'auditor'] }, () => {
      const T = n => ctx.db.t(n);
      const t = (trigger, applies, evidence, question) => ({
        trigger,
        applies: !!applies,
        evidence,
        question,
      });
      const rows = [
        t(
          'Recording of people',
          T('recordings').count() > 0 && ctx.sysconf.recordingEnabled !== false,
          `${T('recordings').count()} recordings`,
          'Is recording necessary and proportionate for each class type, and how long is it kept?',
        ),
        t(
          'Captions / transcripts',
          T('captions').count() + T('b3_caption_lines').count() > 0,
          `${T('captions').count()} transcript tracks`,
          'Who may read transcripts, and are they treated like recordings?',
        ),
        t(
          'Attention tracking',
          T('b3_focus').count?.() > 0 || ctx.flag?.('focusTracking') === true,
          'focus-loss reports',
          'Is monitoring student attention justified, and have students been told?',
        ),
        t(
          'Connection telemetry',
          T('quality').count() > 0,
          `${T('quality').count()} quality samples`,
          'Is telemetry limited to what is needed for support, and for how long is it kept?',
        ),
        t(
          'Systematic monitoring of attendance',
          T('attendance').count() > 0,
          `${T('attendance').count()} attendance rows`,
          'Is the attendance basis (institutional task) documented and are corrections auditable?',
        ),
        t(
          'Possible minors',
          T('users').count(u => u.role === 'student' && (u.age || 99) < 18) > 0,
          'users under 18',
          'Are guardian arrangements and age-appropriate notices in place?',
        ),
        t(
          'Cross-border processing',
          !!(process.env.LC_TURN_URL || process.env.LC_SMTP_HOST),
          'external TURN or SMTP configured',
          'Have external hosts been assessed (see the outbound endpoint audit)?',
        ),
      ];
      const n = rows.filter(x => x.applies).length;
      return {
        rows,
        triggers: n,
        assessmentRequired: n >= 2,
        rule: 'Two or more triggers → assessment required.',
      };
    });
  },
});
