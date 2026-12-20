// B3-117: English/Swahili string catalog served to the client (smart-tools console labels, alerts, status words) with per-user language preference and English fallback for any missing key.
export const CAT = {
  en: {
    'tools.title': 'Smart tools',
    'alert.new': 'New alert',
    'status.present': 'Present',
    'status.late': 'Late',
    'status.absent': 'Absent',
    'status.excused': 'Excused',
    'status.pending_review': 'Pending review',
    'class.starting_soon': 'Class starting soon',
    'class.ending_soon': 'Class ending soon',
    'class.break': 'Break time',
    'common.run': 'Run',
    'common.download': 'Download',
    'common.save': 'Save',
    'common.cancel': 'Cancel',
    'exam.on': 'Exam conditions: chat and reactions are off',
    'attendance.rate': 'Attendance rate',
    'report.weekly': 'Weekly report',
  },
  sw: {
    'tools.title': 'Zana mahiri',
    'alert.new': 'Tahadhari mpya',
    'status.present': 'Yupo',
    'status.late': 'Amechelewa',
    'status.absent': 'Hayupo',
    'status.excused': 'Ameruhusiwa',
    'status.pending_review': 'Inasubiri ukaguzi',
    'class.starting_soon': 'Darasa linaanza hivi karibuni',
    'class.ending_soon': 'Darasa linakaribia kuisha',
    'class.break': 'Wakati wa mapumziko',
    'common.run': 'Endesha',
    'common.download': 'Pakua',
    'common.save': 'Hifadhi',
    'common.cancel': 'Ghairi',
    'exam.on': 'Hali ya mtihani: gumzo na hisia zimezimwa',
    'attendance.rate': 'Kiwango cha mahudhurio',
    'report.weekly': 'Ripoti ya wiki',
  },
};
export default {
  id: 'i18n-catalog',
  order: 180,
  group: 'comms',
  codes: {
    'B3-117': [
      'P',
      'i18n catalog: English/Swahili strings, per-user language, English fallback',
      'catalog and API exist; only the Smart-tools shell and status words consume it so far, the rest of the UI is still English-only',
    ],
  },
  ui: {
    scope: 'global',
    who: ['student', 'trainer', 'admin'],
    title: 'Language',
    summary:
      'Choose English or Kiswahili for the Smart-tools screens. Missing words fall back to English. The older class screens are not translated yet.',
    actions: [
      {
        id: 'get',
        label: 'My language',
        method: 'GET',
        path: '/api/v1/b3/i18n/me',
        fields: [],
        auto: true,
        render: { type: 'kv' },
      },
      {
        id: 'set',
        label: 'Set language',
        method: 'PUT',
        path: '/api/v1/b3/i18n/me',
        fields: [
          {
            name: 'lang',
            label: 'Language',
            type: 'select',
            options: [
              { value: 'en', label: 'English' },
              { value: 'sw', label: 'Kiswahili' },
            ],
          },
        ],
        render: { type: 'kv' },
      },
    ],
  },
  init(ctx) {
    const KV = () => ctx.db.t('kv');
    const get = uid => KV().get('b3lang:' + uid)?.v || 'en';
    ctx.b3.i18n = {
      t: (key, lang = 'en') => CAT[lang]?.[key] ?? CAT.en[key] ?? key,
      langOf: get,
      langs: Object.keys(CAT),
    };
    ctx.route('GET', '/api/v1/b3/i18n/me', { need: 'any' }, r => {
      const lang = get(r.user.id);
      return { lang, available: Object.keys(CAT).join(', '), strings: { ...CAT.en, ...CAT[lang] } };
    });
    ctx.route('PUT', '/api/v1/b3/i18n/me', { need: 'any' }, r => {
      const b = ctx.validate(r.body, { lang: 'enum:en|sw' });
      const k = 'b3lang:' + r.user.id;
      KV().get(k) ? KV().update(k, { v: b.lang }) : KV().insert({ id: k, v: b.lang });
      return { lang: b.lang };
    });
    ctx.route('GET', '/api/v1/b3/i18n/:lang', { public: true }, r => {
      if (!CAT[r.params.lang]) throw new ctx.HttpError(404, 'unknown_language');
      return { lang: r.params.lang, strings: { ...CAT.en, ...CAT[r.params.lang] } };
    });
  },
};
