// The report library: every report the college can run, with a plain title, what it is for, the questions to ask first,
// and the columns it returns. Written by hand from the server's own report definitions; the library screen draws from it.
export const GROUPS = {
  leaders: {
    title: 'Leadership',
    lede: 'For the principal and heads of department: how the term is going and whether we meet our obligations.',
  },
  registry: {
    title: 'Registry and attendance',
    lede: 'For the registry office and class teachers: who came, who did not, and who needs a call.',
  },
  trainers: {
    title: 'Teaching and quizzes',
    lede: 'For trainers: which questions worked, which students need help, and where quizzes need fixing.',
  },
  quality: {
    title: 'Data you can trust',
    lede: 'For the person who checks the records: things that look wrong or suspicious.',
  },
  cohort: {
    title: 'Student patterns',
    lede: 'For class teachers and heads of department: patterns across a cohort over the term.',
  },
  live: { title: 'Live teaching', lede: 'For trainers: how live classes went, and what to prepare.' },
  evidence: {
    title: 'Evidence for auditors',
    lede: 'For accreditors and auditors: proof that classes happened and data was handled properly.',
  },
};

export const REPORTS = [
  {
    group: 'leaders',
    path: '/api/v1/b3/reports/term-summary',
    title: 'How the term went',
    why: 'For each cohort: classes held and cancelled, hours delivered against planned, attendance and recordings made.',
    cols: [
      {
        key: 'cohortId',
        label: 'Cohort',
      },
      {
        key: 'held',
        label: 'Held',
      },
      {
        key: 'cancelled',
        label: 'Cancelled',
      },
      {
        key: 'hoursDelivered',
        label: 'Hours delivered',
      },
      {
        key: 'hoursPlanned',
        label: 'Hours planned',
      },
      {
        key: 'deliveryPct',
        label: 'Delivery %',
      },
      {
        key: 'attendancePct',
        label: 'Attendance %',
      },
      {
        key: 'recordings',
        label: 'Recordings',
      },
    ],
    fields: [
      {
        name: 'from',
        label: 'From',
        kind: 'date',
        required: true,
        value: null,
      },
      {
        name: 'to',
        label: 'To',
        kind: 'date',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'leaders',
    path: '/api/v1/b3/reports/kpi-series',
    title: 'Week by week: the main figures',
    why: 'Attendance, punctuality, class size and quiz results for each week, so a trend is visible.',
    cols: [
      {
        key: 'week',
        label: 'Week',
      },
      {
        key: 'classes',
        label: 'Classes',
      },
      {
        key: 'attendancePct',
        label: 'Attendance %',
      },
      {
        key: 'onTimePct',
        label: 'On-time %',
      },
      {
        key: 'avgAdmitted',
        label: 'Avg admitted',
      },
      {
        key: 'quizAvg',
        label: 'Quiz avg %',
      },
    ],
    fields: [
      {
        name: 'weeks',
        label: 'Weeks back',
        kind: 'number',
        required: false,
        value: 12,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'leaders',
    path: '/api/v1/b4/reports/week-diff',
    title: 'This week compared with last week',
    why: 'The figures that moved most since last week.',
    cols: [
      {
        key: 'metric',
        label: 'Metric',
      },
      {
        key: 'thisWeek',
        label: 'This week',
      },
      {
        key: 'lastWeek',
        label: 'Last week',
      },
      {
        key: 'change',
        label: 'Change',
      },
      {
        key: 'mover',
        label: 'Notable',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'leaders',
    path: '/api/v1/b5/reports/enrolment-funnel',
    title: 'Where students drop away',
    why: 'From enrolled to attending to passing, and the step where most are lost.',
    cols: [
      {
        key: 'cohortId',
        label: 'Cohort',
      },
      {
        key: 'enrolled',
        label: 'Enrolled',
      },
      {
        key: 'attended1',
        label: 'Attended ≥1',
      },
      {
        key: 'half',
        label: '≥50%',
      },
      {
        key: 'eighty',
        label: '≥80%',
      },
      {
        key: 'quiz',
        label: 'Took a quiz',
      },
      {
        key: 'biggestDrop',
        label: 'Biggest drop',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'leaders',
    path: '/api/v1/b4/reports/accreditation',
    title: 'Does a cohort meet the accreditation rules?',
    why: 'Hours delivered, attendance, quizzes, recordings and feedback against the thresholds an accreditor asks for.',
    cols: [
      {
        key: 'criterion',
        label: 'Criterion',
      },
      {
        key: 'value',
        label: 'Value',
      },
      {
        key: 'threshold',
        label: 'Threshold',
      },
      {
        key: 'pass',
        label: 'Pass',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'hoursPct',
        label: 'Min delivered hours %',
        kind: 'number',
        required: false,
        value: 90,
      },
      {
        name: 'attendancePct',
        label: 'Min mean attendance %',
        kind: 'number',
        required: false,
        value: 75,
      },
      {
        name: 'quizzes',
        label: 'Min closed quizzes',
        kind: 'number',
        required: false,
        value: 2,
      },
      {
        name: 'recordingPct',
        label: 'Min classes recorded %',
        kind: 'number',
        required: false,
        value: 80,
      },
      {
        name: 'feedbackPct',
        label: 'Min feedback response %',
        kind: 'number',
        required: false,
        value: 50,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'leaders',
    path: '/api/v1/b3/reports/trainer-scorecard',
    title: 'Trainer scorecard',
    why: 'How each trainer did: starting on time, attendance, clarity, pace and quiz results.',
    cols: [
      {
        key: 'name',
        label: 'Trainer',
      },
      {
        key: 'classes',
        label: 'Classes',
      },
      {
        key: 'onTimePct',
        label: 'Started on time %',
      },
      {
        key: 'attendancePct',
        label: 'Attendance %',
      },
      {
        key: 'clarity',
        label: 'Clarity',
      },
      {
        key: 'pace',
        label: 'Pace',
      },
      {
        key: 'quizAvg',
        label: 'Quiz avg %',
      },
      {
        key: 'subs',
        label: 'Substituted',
      },
    ],
    fields: [
      {
        name: 'days',
        label: 'Window (days)',
        kind: 'number',
        required: false,
        value: 90,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'leaders',
    path: '/api/v1/b5/reports/trainer-hours',
    title: 'Trainer hours for payment',
    why: 'Hours taught, hours as a substitute and cancelled classes for each trainer.',
    cols: [
      {
        key: 'name',
        label: 'Trainer',
      },
      {
        key: 'classes',
        label: 'Classes led',
      },
      {
        key: 'hours',
        label: 'Hours taught',
      },
      {
        key: 'subHours',
        label: 'Hours as substitute',
      },
      {
        key: 'cancelled',
        label: 'Cancelled',
      },
    ],
    fields: [
      {
        name: 'days',
        label: 'Last N days',
        kind: 'number',
        required: false,
        value: 30,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'leaders',
    path: '/api/v1/b8/reports/timesheet',
    title: 'Trainer timesheet for a month',
    why: 'Hours delivered against hours planned, per trainer, for the payroll office.',
    cols: [
      {
        key: 'trainer',
        label: 'Trainer',
      },
      {
        key: 'classes',
        label: 'Classes',
      },
      {
        key: 'actualHours',
        label: 'Delivered h',
      },
      {
        key: 'plannedHours',
        label: 'Planned h',
      },
      {
        key: 'diffHours',
        label: 'Difference h',
      },
    ],
    fields: [
      {
        name: 'month',
        label: 'Month (YYYY-MM)',
        kind: 'month',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [
      {
        label: 'Download as spreadsheet (CSV)',
        path: '/api/v1/b8/reports/timesheet.csv',
        file: 'timesheet.csv',
      },
    ],
  },
  {
    group: 'leaders',
    path: '/api/v1/b5/reports/participant-hours',
    title: 'Learning hours delivered each day',
    why: 'Class hours and student-hours per day, and the largest class.',
    cols: [
      {
        key: 'day',
        label: 'Day',
      },
      {
        key: 'classes',
        label: 'Classes',
      },
      {
        key: 'classHours',
        label: 'Class hours',
      },
      {
        key: 'participantHours',
        label: 'Participant-hours',
      },
      {
        key: 'peak',
        label: 'Largest class',
      },
    ],
    fields: [
      {
        name: 'days',
        label: 'Last N days',
        kind: 'number',
        required: false,
        value: 30,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'leaders',
    path: '/api/v1/b5/reports/feedback-themes',
    title: 'What students say in feedback',
    why: 'Comments grouped into themes with how common each is.',
    cols: [
      {
        key: 'theme',
        label: 'Theme',
      },
      {
        key: 'count',
        label: 'Comments',
      },
      {
        key: 'sharePct',
        label: 'Share %',
      },
      {
        key: 'example',
        label: 'Example',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'leaders',
    path: '/api/v1/b4/reports/corrections',
    title: 'Who decides on attendance corrections',
    why: 'How many decisions each person made and how quickly, to spot someone approving everything.',
    cols: [
      {
        key: 'name',
        label: 'Decider',
      },
      {
        key: 'decisions',
        label: 'Decisions',
      },
      {
        key: 'approvedPct',
        label: 'Approved',
      },
      {
        key: 'medianHours',
        label: 'Median hours to decide',
      },
      {
        key: 'outlier',
        label: 'Outlier',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'leaders',
    path: '/api/v1/b8/reports/closing',
    title: 'Closing report for a cohort',
    why: 'One page that closes a cohort: delivery, attendance, results and evidence.',
    cols: [],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'from',
        label: 'From (YYYY-MM-DD)',
        kind: 'date',
        required: true,
        value: null,
      },
      {
        name: 'to',
        label: 'To (YYYY-MM-DD)',
        kind: 'date',
        required: true,
        value: null,
      },
    ],
    type: 'kv',
    downloads: [],
  },
  {
    group: 'registry',
    path: '/api/v1/b9/reports/cohort-roll',
    title: 'Class list with attendance and marks',
    why: 'One line per student: attendance, absences, lateness, quiz mean and last seen.',
    cols: [
      {
        key: 'student',
        label: 'Student',
      },
      {
        key: 'counted',
        label: 'Counted',
      },
      {
        key: 'attendedPct',
        label: 'Attended %',
      },
      {
        key: 'absent',
        label: 'Absent',
      },
      {
        key: 'late',
        label: 'Late',
      },
      {
        key: 'quizMean',
        label: 'Quiz mean %',
      },
      {
        key: 'last',
        label: 'Last attended',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [
      {
        label: 'Download as spreadsheet (CSV)',
        path: '/api/v1/b9/reports/cohort-roll.csv',
        file: 'cohort-roll.csv',
      },
    ],
  },
  {
    group: 'registry',
    path: '/api/v1/b5/reports/attendance-grid',
    title: 'Attendance by week',
    why: 'A grid of weeks attended per student.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'weeks',
        label: 'Weeks (attended/counted)',
      },
      {
        key: 'total',
        label: 'Total',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'registry',
    path: '/api/v1/b4/reports/contact-hours',
    title: 'Contact hours per student',
    why: 'Hours scheduled and hours attended, with the percentage, for each student.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'scheduledH',
        label: 'Scheduled (h)',
      },
      {
        key: 'attendedH',
        label: 'Attended (h)',
      },
      {
        key: 'pct',
        label: 'Attended',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'registry',
    path: '/api/v1/b9/reports/unit-attendance',
    title: 'Attendance by unit',
    why: 'Attendance for each unit within each cohort.',
    cols: [
      {
        key: 'cohortId',
        label: 'Cohort',
      },
      {
        key: 'unitId',
        label: 'Unit',
      },
      {
        key: 'classes',
        label: 'Classes',
      },
      {
        key: 'records',
        label: 'Counted records',
      },
      {
        key: 'attendedPct',
        label: 'Attended %',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [
      {
        label: 'Download as spreadsheet (CSV)',
        path: '/api/v1/b9/reports/unit-attendance.csv',
        file: 'unit-attendance.csv',
      },
    ],
  },
  {
    group: 'registry',
    path: '/api/v1/b9/attend/monthly-mix',
    title: 'Attendance month by month',
    why: 'Share present, late, left early, excused and absent each month.',
    cols: [
      {
        key: 'month',
        label: 'Month',
      },
      {
        key: 'records',
        label: 'Records',
      },
      {
        key: 'presentPct',
        label: 'Present (%)',
      },
      {
        key: 'latePct',
        label: 'Late (%)',
      },
      {
        key: 'leftPct',
        label: 'Left early (%)',
      },
      {
        key: 'excusedPct',
        label: 'Excused (%)',
      },
      {
        key: 'absentPct',
        label: 'Absent (%)',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'registry',
    path: '/api/v1/b3/attendance/eligibility',
    title: 'Who may sit the exam',
    why: 'Attendance now, what each student must still attend, and whether they can still qualify.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'pct',
        label: 'Now',
      },
      {
        key: 'needMore',
        label: 'Must attend of remaining',
      },
      {
        key: 'bestPct',
        label: 'Best case',
      },
      {
        key: 'state',
        label: 'State',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'registry',
    path: '/api/v1/b3/attendance/punctuality',
    title: 'Punctuality by student',
    why: 'How late each student usually is.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'attended',
        label: 'Attended',
      },
      {
        key: 'meanLate',
        label: 'Mean late (min)',
      },
      {
        key: 'medianLate',
        label: 'Median',
      },
      {
        key: 'p90Late',
        label: 'P90',
      },
      {
        key: 'onTimePct',
        label: 'On time',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'registry',
    path: '/api/v1/b3/attendance/streaks',
    title: 'Attendance streaks',
    why: 'Current and longest runs of attended classes.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'current',
        label: 'Current',
      },
      {
        key: 'longest',
        label: 'Longest',
      },
      {
        key: 'classes',
        label: 'Classes counted',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'registry',
    path: '/api/v1/b3/attendance/dropout-risk',
    title: 'Students at risk of dropping out',
    why: 'A risk score with the factors that make it up.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'risk',
        label: 'Risk',
      },
      {
        key: 'band',
        label: 'Band',
      },
      {
        key: 'factors',
        label: 'Factor contributions',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'registry',
    path: '/api/v1/b9/attend/never-attended',
    title: 'Students who never came',
    why: 'Enrolled students with no attended class at all.',
    cols: [
      {
        key: 'student',
        label: 'Student',
      },
      {
        key: 'counted',
        label: 'Counted classes',
      },
      {
        key: 'records',
        label: 'Records',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'minClasses',
        label: 'After at least N classes',
        kind: 'number',
        required: false,
        value: 3,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'registry',
    path: '/api/v1/b9/attend/first-class-noshows',
    title: 'Missed the first class',
    why: 'Students who missed the opening class and whether they came later.',
    cols: [
      {
        key: 'student',
        label: 'Student',
      },
      {
        key: 'firstStatus',
        label: 'Opening class',
      },
      {
        key: 'laterAttended',
        label: 'Later classes attended',
      },
      {
        key: 'cameFirstOn',
        label: 'First attended',
      },
      {
        key: 'verdict',
        label: 'Verdict',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'registry',
    path: '/api/v1/b9/attend/last-seen',
    title: 'Students not seen for a while',
    why: 'The last class each student attended, and how many classes since.',
    cols: [
      {
        key: 'student',
        label: 'Student',
      },
      {
        key: 'lastSeen',
        label: 'Last attended',
      },
      {
        key: 'daysAgo',
        label: 'Days ago',
      },
      {
        key: 'classesSince',
        label: 'Classes since',
      },
      {
        key: 'flag',
        label: 'Flag',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'days',
        label: 'Unseen for (days)',
        kind: 'number',
        required: false,
        value: 14,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'registry',
    path: '/api/v1/b9/attend/perfect',
    title: 'Perfect attendance',
    why: 'Students who attended every counted class.',
    cols: [
      {
        key: 'student',
        label: 'Student',
      },
      {
        key: 'attended',
        label: 'Attended',
      },
      {
        key: 'excused',
        label: 'Excused',
      },
      {
        key: 'lates',
        label: 'Late arrivals',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'minClasses',
        label: 'Minimum classes',
        kind: 'number',
        required: false,
        value: 5,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'registry',
    path: '/api/v1/b9/attend/weekday-absences',
    title: 'Absent on the same weekday',
    why: 'Students who are absent mostly on one day of the week.',
    cols: [
      {
        key: 'student',
        label: 'Student',
      },
      {
        key: 'day',
        label: 'Weekday',
      },
      {
        key: 'onDay',
        label: 'Absences that day',
      },
      {
        key: 'absences',
        label: 'All absences',
      },
      {
        key: 'sharePct',
        label: 'Share (%)',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'registry',
    path: '/api/v1/b9/attend/excuse-follow-through',
    title: 'Did excused students come back?',
    why: 'Whether students returned after an excused absence.',
    cols: [
      {
        key: 'student',
        label: 'Student',
      },
      {
        key: 'excusedOn',
        label: 'Excused on',
      },
      {
        key: 'classesSince',
        label: 'Classes since',
      },
      {
        key: 'attendedSince',
        label: 'Attended since',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'next',
        label: 'Next N classes',
        kind: 'number',
        required: false,
        value: 2,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'registry',
    path: '/api/v1/b8/attend/excusal-backlog',
    title: 'Excuses waiting for a decision',
    why: 'Excuse requests that have waited too long.',
    cols: [
      {
        key: 'student',
        label: 'Student',
      },
      {
        key: 'kind',
        label: 'Kind',
      },
      {
        key: 'ageH',
        label: 'Waiting (h)',
      },
      {
        key: 'problem',
        label: 'Problem',
      },
    ],
    fields: [
      {
        name: 'slaHours',
        label: 'SLA (hours)',
        kind: 'number',
        required: false,
        value: 48,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'registry',
    path: '/api/v1/b9/attend/incident-excusals',
    title: 'Absences caused by a technical fault',
    why: 'Proposed corrections where the student was cut off by a disconnection.',
    cols: [
      {
        key: 'student',
        label: 'Student',
      },
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'status',
        label: 'Now',
      },
      {
        key: 'gapMin',
        label: 'Gap (min)',
      },
      {
        key: 'disconnects',
        label: 'Disconnects',
      },
      {
        key: 'incidents',
        label: 'Incidents',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'registry',
    path: '/api/v1/b8/attend/catch-up-plan',
    title: 'Catch-up plan',
    why: 'What each student missed, with replay length, files and quizzes to do.',
    cols: [
      {
        key: 'title',
        label: 'Missed class',
      },
      {
        key: 'date',
        label: 'Held',
      },
      {
        key: 'replayMin',
        label: 'Replay min',
      },
      {
        key: 'files',
        label: 'Files',
      },
      {
        key: 'quizzes',
        label: 'Quizzes to do',
      },
      {
        key: 'studyMin',
        label: 'Study min',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'studentId',
        label: 'Student (staff)',
        kind: 'student',
        required: false,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'registry',
    path: '/api/v1/b8/attend/roll-reconcile',
    title: 'Does the class list match the roll?',
    why: 'Classes where the register is missing students or has extra rows.',
    cols: [
      {
        key: 'date',
        label: 'Class',
      },
      {
        key: 'missing',
        label: 'Missing rows',
      },
      {
        key: 'extra',
        label: 'Extra rows',
      },
      {
        key: 'missingNames',
        label: 'Missing students',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'last',
        label: 'Last N classes',
        kind: 'number',
        required: false,
        value: 10,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'registry',
    path: '/api/v1/b9/reports/late-arrivals',
    title: 'Late arrivals',
    why: 'Each late arrival with the minutes late and minutes connected.',
    cols: [
      {
        key: 'date',
        label: 'Date',
      },
      {
        key: 'student',
        label: 'Student',
      },
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'lateMin',
        label: 'Minutes late',
      },
      {
        key: 'attendedMin',
        label: 'Connected min',
      },
    ],
    fields: [
      {
        name: 'sinceDays',
        label: 'Look back (days)',
        kind: 'number',
        required: false,
        value: 60,
      },
      {
        name: 'minLate',
        label: 'Min minutes late',
        kind: 'number',
        required: false,
        value: 5,
      },
    ],
    type: 'table',
    downloads: [
      {
        label: 'Download as spreadsheet (CSV)',
        path: '/api/v1/b9/reports/late-arrivals.csv',
        file: 'late-arrivals.csv',
      },
    ],
  },
  {
    group: 'registry',
    path: '/api/v1/b8/reports/late-starts',
    title: 'Classes that started late',
    why: 'Classes that began late, who led them and why.',
    cols: [
      {
        key: 'date',
        label: 'Date',
      },
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'trainer',
        label: 'Lead',
      },
      {
        key: 'lateMin',
        label: 'Minutes late',
      },
      {
        key: 'reason',
        label: 'Reason',
      },
    ],
    fields: [
      {
        name: 'from',
        label: 'From (YYYY-MM-DD)',
        kind: 'date',
        required: true,
        value: null,
      },
      {
        name: 'to',
        label: 'To (YYYY-MM-DD)',
        kind: 'date',
        required: true,
        value: null,
      },
      {
        name: 'minutes',
        label: 'Later than (min)',
        kind: 'number',
        required: false,
        value: 5,
      },
    ],
    type: 'table',
    downloads: [
      {
        label: 'Download as spreadsheet (CSV)',
        path: '/api/v1/b8/reports/late-starts.csv',
        file: 'late-starts.csv',
      },
    ],
  },
  {
    group: 'registry',
    path: '/api/v1/b8/attend/lateness-notices',
    title: 'Letters about repeated lateness',
    why: 'Students who were late several times in a recent window.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'late',
        label: 'Late in window',
      },
      {
        key: 'sha256',
        label: 'SHA-256',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'k',
        label: 'Late at least',
        kind: 'number',
        required: false,
        value: 3,
      },
      {
        name: 'n',
        label: 'Of the last',
        kind: 'number',
        required: false,
        value: 5,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'registry',
    path: '/api/v1/b9/reports/absence-notices',
    title: 'Letters about repeated absence',
    why: 'A preview of the letters to students with several absences.',
    cols: [],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'minAbsences',
        label: 'At least N absences',
        kind: 'number',
        required: false,
        value: 3,
      },
    ],
    type: 'kv',
    downloads: [],
  },
  {
    group: 'registry',
    path: '/api/v1/b9/reports/teaching-log',
    title: 'Teaching log',
    why: 'Each class with planned and actual minutes, who attended and who substituted.',
    cols: [
      {
        key: 'date',
        label: 'Date',
      },
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'cohortId',
        label: 'Cohort',
      },
      {
        key: 'planned',
        label: 'Planned min',
      },
      {
        key: 'actual',
        label: 'Actual min',
      },
      {
        key: 'attended',
        label: 'Attended',
      },
      {
        key: 'sub',
        label: 'Substitute',
      },
    ],
    fields: [
      {
        name: 'sinceDays',
        label: 'Look back (days)',
        kind: 'number',
        required: false,
        value: 90,
      },
    ],
    type: 'table',
    downloads: [
      {
        label: 'Download as spreadsheet (CSV)',
        path: '/api/v1/b9/reports/teaching-log.csv',
        file: 'teaching-log.csv',
      },
    ],
  },
  {
    group: 'trainers',
    path: '/api/v1/b9/reports/quiz-items',
    title: 'How each quiz question did',
    why: 'Share correct, blank and the most chosen wrong answer for every question.',
    cols: [
      {
        key: 'n',
        label: '#',
      },
      {
        key: 'text',
        label: 'Question',
      },
      {
        key: 'answers',
        label: 'Answers',
      },
      {
        key: 'correctPct',
        label: 'Correct %',
      },
      {
        key: 'blankPct',
        label: 'Blank %',
      },
      {
        key: 'topWrong',
        label: 'Top wrong option',
      },
    ],
    fields: [
      {
        name: 'quizId',
        label: 'Quiz id',
        kind: 'quiz',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [
      {
        label: 'Download as spreadsheet (CSV)',
        path: '/api/v1/b9/reports/quiz-items.csv',
        file: 'quiz-items.csv',
      },
    ],
  },
  {
    group: 'trainers',
    path: '/api/v1/b9/reports/quiz-matrix',
    title: 'Quiz results by student',
    why: 'Quizzes taken and mean score for each student.',
    cols: [
      {
        key: 'student',
        label: 'Student',
      },
      {
        key: 'quizzes',
        label: 'Quizzes taken',
      },
      {
        key: 'mean',
        label: 'Mean %',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [
      {
        label: 'Download as spreadsheet (CSV)',
        path: '/api/v1/b9/reports/quiz-matrix.csv',
        file: 'quiz-matrix.csv',
      },
    ],
  },
  {
    group: 'trainers',
    path: '/api/v1/b9/assess/most-missed',
    title: 'Questions most students got wrong',
    why: 'The hardest questions across quizzes. Worth re-teaching.',
    cols: [
      {
        key: 'text',
        label: 'Question',
      },
      {
        key: 'answers',
        label: 'Answers',
      },
      {
        key: 'wrongPct',
        label: 'Wrong (%)',
      },
      {
        key: 'quizzes',
        label: 'Quizzes',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'top',
        label: 'How many',
        kind: 'number',
        required: false,
        value: 10,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'trainers',
    path: '/api/v1/b9/assess/blanks',
    title: 'Questions left blank',
    why: 'Questions many students skipped.',
    cols: [
      {
        key: 'position',
        label: '#',
      },
      {
        key: 'text',
        label: 'Question',
      },
      {
        key: 'blanks',
        label: 'Blank',
      },
      {
        key: 'blankPct',
        label: 'Blank (%)',
      },
    ],
    fields: [
      {
        name: 'quizId',
        label: 'Quiz id',
        kind: 'quiz',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'trainers',
    path: '/api/v1/b9/assess/lint',
    title: 'Quiz questions that need fixing',
    why: 'Questions with a problem: no right answer, duplicate options, too short.',
    cols: [
      {
        key: 'position',
        label: '#',
      },
      {
        key: 'text',
        label: 'Question',
      },
      {
        key: 'problem',
        label: 'Problem',
      },
    ],
    fields: [
      {
        name: 'quizId',
        label: 'Quiz id',
        kind: 'quiz',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'trainers',
    path: '/api/v1/b9/assess/mean-ladder',
    title: 'Quiz averages over time',
    why: 'Whether results are going up or down quiz by quiz.',
    cols: [
      {
        key: 'title',
        label: 'Quiz',
      },
      {
        key: 'at',
        label: 'Date',
      },
      {
        key: 'attempts',
        label: 'Attempts',
      },
      {
        key: 'meanPct',
        label: 'Mean (%)',
      },
      {
        key: 'change',
        label: 'Change',
      },
      {
        key: 'flag',
        label: 'Flag',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'drop',
        label: 'Mark drops over (points)',
        kind: 'number',
        required: false,
        value: 10,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'trainers',
    path: '/api/v1/b9/assess/unit-pass-rates',
    title: 'Pass rate per unit',
    why: 'The share of attempts that passed, by unit.',
    cols: [
      {
        key: 'unitId',
        label: 'Unit',
      },
      {
        key: 'attempts',
        label: 'Attempts',
      },
      {
        key: 'students',
        label: 'Students',
      },
      {
        key: 'passPct',
        label: 'Pass (%)',
      },
    ],
    fields: [
      {
        name: 'passMark',
        label: 'Pass mark (%)',
        kind: 'number',
        required: false,
        value: 50,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'trainers',
    path: '/api/v1/b9/assess/missed-quizzes',
    title: 'Students who skipped quizzes',
    why: 'Students who missed two or more quizzes.',
    cols: [
      {
        key: 'student',
        label: 'Student',
      },
      {
        key: 'missed',
        label: 'Missed',
      },
      {
        key: 'of',
        label: 'Of quizzes',
      },
      {
        key: 'titles',
        label: 'Quizzes',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'minMisses',
        label: 'At least N misses',
        kind: 'number',
        required: false,
        value: 2,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'trainers',
    path: '/api/v1/b9/assess/bottom-quartile',
    title: 'Students always near the bottom',
    why: 'Students in the bottom quarter on several quizzes.',
    cols: [
      {
        key: 'student',
        label: 'Student',
      },
      {
        key: 'bottomTimes',
        label: 'Bottom quartile',
      },
      {
        key: 'quizzes',
        label: 'Quizzes sat',
      },
      {
        key: 'meanPct',
        label: 'Mean (%)',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'minTimes',
        label: 'At least N quizzes',
        kind: 'number',
        required: false,
        value: 2,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'trainers',
    path: '/api/v1/b9/assess/consistency',
    title: 'Students with very uneven results',
    why: 'Students whose scores swing widely.',
    cols: [
      {
        key: 'student',
        label: 'Student',
      },
      {
        key: 'quizzes',
        label: 'Quizzes',
      },
      {
        key: 'meanPct',
        label: 'Mean (%)',
      },
      {
        key: 'sd',
        label: 'SD',
      },
      {
        key: 'range',
        label: 'Range',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'minSd',
        label: 'Show SD above',
        kind: 'number',
        required: false,
        value: 20,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'trainers',
    path: '/api/v1/b9/assess/z-scores',
    title: 'How students compare with the class',
    why: 'Each student’s results against the class average, quiz by quiz.',
    cols: [
      {
        key: 'student',
        label: 'Student',
      },
      {
        key: 'quizzes',
        label: 'Quizzes',
      },
      {
        key: 'meanZ',
        label: 'Mean z',
      },
      {
        key: 'bestZ',
        label: 'Best z',
      },
      {
        key: 'worstZ',
        label: 'Worst z',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'minQuizzes',
        label: 'Minimum quizzes',
        kind: 'number',
        required: false,
        value: 2,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'trainers',
    path: '/api/v1/b9/assess/time-tightness',
    title: 'Quizzes where time is too short',
    why: 'Quizzes where many students run to the limit.',
    cols: [
      {
        key: 'title',
        label: 'Quiz',
      },
      {
        key: 'limitMin',
        label: 'Limit (min)',
      },
      {
        key: 'attempts',
        label: 'Attempts',
      },
      {
        key: 'nearLimitPct',
        label: 'Over 90% used (%)',
      },
      {
        key: 'medianUsedPct',
        label: 'Median used (%)',
      },
    ],
    fields: [
      {
        name: 'share',
        label: 'Flag when share over (%)',
        kind: 'number',
        required: false,
        value: 40,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'trainers',
    path: '/api/v1/b9/assess/ceiling-floor',
    title: 'Quizzes too easy or too hard',
    why: 'Quizzes where many got full marks or zero.',
    cols: [
      {
        key: 'title',
        label: 'Quiz',
      },
      {
        key: 'attempts',
        label: 'Attempts',
      },
      {
        key: 'fullPct',
        label: 'Full marks (%)',
      },
      {
        key: 'zeroPct',
        label: 'Zero (%)',
      },
      {
        key: 'verdict',
        label: 'Verdict',
      },
    ],
    fields: [
      {
        name: 'ceilingPct',
        label: 'Ceiling share (%)',
        kind: 'number',
        required: false,
        value: 40,
      },
      {
        name: 'floorPct',
        label: 'Floor share (%)',
        kind: 'number',
        required: false,
        value: 25,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'trainers',
    path: '/api/v1/b5/assessment/difficulty-band',
    title: 'Is each quiz at the right level?',
    why: 'Mean score and the share at both ends, with a verdict.',
    cols: [
      {
        key: 'quiz',
        label: 'Quiz',
      },
      {
        key: 'n',
        label: 'Attempts',
      },
      {
        key: 'mean',
        label: 'Mean %',
      },
      {
        key: 'perfect',
        label: '100% share %',
      },
      {
        key: 'low',
        label: 'Under 30% share %',
      },
      {
        key: 'verdict',
        label: 'Verdict',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'lo',
        label: 'Band low %',
        kind: 'number',
        required: false,
        value: 55,
      },
      {
        name: 'hi',
        label: 'Band high %',
        kind: 'number',
        required: false,
        value: 85,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'trainers',
    path: '/api/v1/b5/assessment/retake-candidates',
    title: 'Who should retake',
    why: 'Students below the pass mark or who never attempted.',
    cols: [
      {
        key: 'quiz',
        label: 'Quiz',
      },
      {
        key: 'below',
        label: 'Below pass',
      },
      {
        key: 'missing',
        label: 'Attended, no attempt',
      },
      {
        key: 'total',
        label: 'Retake group',
      },
      {
        key: 'names',
        label: 'Names',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'pass',
        label: 'Pass mark %',
        kind: 'number',
        required: false,
        value: 50,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'trainers',
    path: '/api/v1/b5/assessment/time-on-task',
    title: 'How long students take',
    why: 'Usual time per quiz, and rushed or stalled attempts.',
    cols: [
      {
        key: 'quiz',
        label: 'Quiz',
      },
      {
        key: 'n',
        label: 'Attempts',
      },
      {
        key: 'p25',
        label: 'P25 (min)',
      },
      {
        key: 'median',
        label: 'Median (min)',
      },
      {
        key: 'p75',
        label: 'P75 (min)',
      },
      {
        key: 'rushed',
        label: 'Rushed',
      },
      {
        key: 'stalled',
        label: 'Stalled',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'trainers',
    path: '/api/v1/b3/assess/gain',
    title: 'Learning gain',
    why: 'How much each student improved between the first and latest quiz.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'quizzes',
        label: 'Quizzes',
      },
      {
        key: 'pre',
        label: 'First %',
      },
      {
        key: 'post',
        label: 'Latest %',
      },
      {
        key: 'gain',
        label: 'Normalised gain',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'trainers',
    path: '/api/v1/b8/assess/growth-index',
    title: 'Growth over the term',
    why: 'First three against last three quizzes for each student.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'quizzes',
        label: 'Quizzes',
      },
      {
        key: 'first3',
        label: 'First 3 mean %',
      },
      {
        key: 'last3',
        label: 'Last 3 mean %',
      },
      {
        key: 'gain',
        label: 'Gain (pts)',
      },
      {
        key: 'z',
        label: 'Growth index',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'trainers',
    path: '/api/v1/b8/assess/percentile',
    title: 'Rank in the class',
    why: 'Each student’s score, rank and percentile for one quiz.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'pct',
        label: 'Score %',
      },
      {
        key: 'rank',
        label: 'Dense rank',
      },
      {
        key: 'percentile',
        label: 'Percentile',
      },
    ],
    fields: [
      {
        name: 'quizId',
        label: 'Quiz id',
        kind: 'quiz',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'trainers',
    path: '/api/v1/b8/assess/grade-scale',
    title: 'Grades for a quiz',
    why: 'The grade each student gets on a scale you choose.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'pct',
        label: '%',
      },
      {
        key: 'grade',
        label: 'Grade',
      },
    ],
    fields: [
      {
        name: 'quizId',
        label: 'Quiz id',
        kind: 'quiz',
        required: true,
        value: null,
      },
      {
        name: 'scale',
        label: 'Scale JSON (optional)',
        kind: 'text',
        required: false,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'trainers',
    path: '/api/v1/b8/assess/retake-eligibility',
    title: 'May this student retake?',
    why: 'Who is allowed another attempt under your rules.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'best',
        label: 'Best %',
      },
      {
        key: 'attempts',
        label: 'Attempts',
      },
      {
        key: 'eligible',
        label: 'Eligible',
      },
      {
        key: 'reason',
        label: 'Reason',
      },
    ],
    fields: [
      {
        name: 'quizId',
        label: 'Quiz id',
        kind: 'quiz',
        required: true,
        value: null,
      },
      {
        name: 'passPct',
        label: 'Pass %',
        kind: 'number',
        required: false,
        value: 50,
      },
      {
        name: 'maxAttempts',
        label: 'Max attempts',
        kind: 'number',
        required: false,
        value: 2,
      },
      {
        name: 'cooldownHours',
        label: 'Cooldown (h)',
        kind: 'number',
        required: false,
        value: 24,
      },
      {
        name: 'windowDays',
        label: 'Window (days)',
        kind: 'number',
        required: false,
        value: 30,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'trainers',
    path: '/api/v1/b8/assess/retire-items',
    title: 'Questions to retire',
    why: 'Questions that do not tell strong from weak students.',
    cols: [
      {
        key: 'quiz',
        label: 'Quiz',
      },
      {
        key: 'text',
        label: 'Question',
      },
      {
        key: 'p',
        label: 'Share correct',
      },
      {
        key: 'disc',
        label: 'Discrimination',
      },
      {
        key: 'reason',
        label: 'Reason',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort (optional)',
        kind: 'cohort',
        required: false,
        value: null,
      },
      {
        name: 'minN',
        label: 'Min attempts',
        kind: 'number',
        required: false,
        value: 8,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'trainers',
    path: '/api/v1/b4/assessment/load',
    title: 'Too many quizzes in a week',
    why: 'Weeks where students face more quizzes than the limit.',
    cols: [
      {
        key: 'week',
        label: 'ISO week',
      },
      {
        key: 'quizzes',
        label: 'Quizzes',
      },
      {
        key: 'over',
        label: 'Over limit',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'limit',
        label: 'Max quizzes per week',
        kind: 'number',
        required: false,
        value: 3,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'trainers',
    path: '/api/v1/b4/assessment/item-reuse',
    title: 'Questions used in more than one quiz',
    why: 'Questions students may have seen before.',
    cols: [
      {
        key: 'text',
        label: 'Question',
      },
      {
        key: 'quizzes',
        label: 'Quizzes',
      },
      {
        key: 'earlierTakers',
        label: 'Students who saw it earlier',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: false,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'quality',
    path: '/api/v1/b5/assessment/rapid-guess',
    title: 'Answering too fast to read',
    why: 'Students who answered faster than they could read.',
    cols: [
      {
        key: 'quiz',
        label: 'Quiz',
      },
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'secPerQ',
        label: 'Sec per question',
      },
      {
        key: 'pct',
        label: 'Score %',
      },
      {
        key: 'chancePct',
        label: 'Chance %',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'sec',
        label: 'Seconds per question under',
        kind: 'number',
        required: false,
        value: 4,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'quality',
    path: '/api/v1/b5/assessment/straight-lining',
    title: 'Always choosing the same position',
    why: 'Students who pick the same answer position again and again.',
    cols: [
      {
        key: 'quiz',
        label: 'Quiz',
      },
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'position',
        label: 'Favourite position',
      },
      {
        key: 'share',
        label: 'Share %',
      },
      {
        key: 'answered',
        label: 'Answered',
      },
      {
        key: 'pct',
        label: 'Score %',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'th',
        label: 'Flag at ≥ %',
        kind: 'number',
        required: false,
        value: 80,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'quality',
    path: '/api/v1/b9/assess/late-submissions',
    title: 'Quizzes handed in at the last second',
    why: 'Submissions very close to the deadline.',
    cols: [
      {
        key: 'student',
        label: 'Student',
      },
      {
        key: 'title',
        label: 'Quiz',
      },
      {
        key: 'kind',
        label: 'Kind',
      },
      {
        key: 'secondsFromDeadline',
        label: 'Seconds from deadline',
      },
    ],
    fields: [
      {
        name: 'windowSec',
        label: 'Last-seconds window (s)',
        kind: 'number',
        required: false,
        value: 10,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'quality',
    path: '/api/v1/b8/assess/rush-answers',
    title: 'Quiz finished suspiciously fast',
    why: 'Attempts much shorter than the limit with high scores.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'seconds',
        label: 'Seconds taken',
      },
      {
        key: 'pct',
        label: 'Score %',
      },
      {
        key: 'threshold',
        label: 'Threshold (s)',
      },
    ],
    fields: [
      {
        name: 'quizId',
        label: 'Quiz id',
        kind: 'quiz',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'quality',
    path: '/api/v1/b3/attendance/shared-signatures',
    title: 'Two accounts that look like one person',
    why: 'Pairs of accounts that attend together with the same device signature.',
    cols: [
      {
        key: 'a',
        label: 'Account A',
      },
      {
        key: 'b',
        label: 'Account B',
      },
      {
        key: 'together',
        label: 'Classes with shared signature',
      },
      {
        key: 'bothAttended',
        label: 'Classes both attended',
      },
      {
        key: 'ratio',
        label: 'Ratio',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'minClasses',
        label: 'Minimum classes together',
        kind: 'number',
        required: true,
        value: 3,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'quality',
    path: '/api/v1/b8/attend/account-sharing',
    title: 'Accounts used from a second device',
    why: 'Students detected on two devices in the same class.',
    cols: [
      {
        key: 'student',
        label: 'Student',
      },
      {
        key: 'classes',
        label: 'Classes with 2nd device',
      },
      {
        key: 'events',
        label: 'Detections',
      },
    ],
    fields: [
      {
        name: 'minClasses',
        label: 'Min classes',
        kind: 'number',
        required: false,
        value: 3,
      },
      {
        name: 'days',
        label: 'Look back (days)',
        kind: 'number',
        required: false,
        value: 30,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'quality',
    path: '/api/v1/b9/attend/thin-presence',
    title: 'Marked present but barely connected',
    why: 'Students counted as present who were connected for a small share of the class.',
    cols: [
      {
        key: 'student',
        label: 'Student',
      },
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'status',
        label: 'Status',
      },
      {
        key: 'sharePct',
        label: 'Connected (%)',
      },
      {
        key: 'attendedMin',
        label: 'Minutes',
      },
    ],
    fields: [
      {
        name: 'minSharePct',
        label: 'Flag below (%)',
        kind: 'number',
        required: false,
        value: 60,
      },
      {
        name: 'sinceDays',
        label: 'Look back (days)',
        kind: 'number',
        required: false,
        value: 60,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'quality',
    path: '/api/v1/b9/attend/overrides',
    title: 'Attendance changed by hand',
    why: 'Records where the official status differs from what was measured.',
    cols: [
      {
        key: 'student',
        label: 'Student',
      },
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'from',
        label: 'Measured',
      },
      {
        key: 'to',
        label: 'Official',
      },
    ],
    fields: [
      {
        name: 'sinceDays',
        label: 'Look back (days)',
        kind: 'number',
        required: false,
        value: 90,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'quality',
    path: '/api/v1/b4/quality/duplicate-sessions',
    title: 'Classes booked twice',
    why: 'Two classes with the same title and almost the same time.',
    cols: [
      {
        key: 'a',
        label: 'Session A',
      },
      {
        key: 'b',
        label: 'Session B',
      },
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'at',
        label: 'Planned',
      },
      {
        key: 'gapMin',
        label: 'Gap (min)',
      },
      {
        key: 'reason',
        label: 'Why',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'quality',
    path: '/api/v1/b4/quality/duplicate-students',
    title: 'Students entered twice',
    why: 'The same name with more than one portal id.',
    cols: [
      {
        key: 'name',
        label: 'Name',
      },
      {
        key: 'ids',
        label: 'Portal ids',
      },
      {
        key: 'records',
        label: 'Attendance records',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'quality',
    path: '/api/v1/b4/quality/attendance-integrity',
    title: 'Attendance that breaks the rules',
    why: 'Attendance records that contradict each other.',
    cols: [
      {
        key: 'klass',
        label: 'Class',
      },
      {
        key: 'student',
        label: 'Student',
      },
      {
        key: 'status',
        label: 'Status',
      },
      {
        key: 'rule',
        label: 'Rule',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'quality',
    path: '/api/v1/b4/quality/timestamps',
    title: 'Classes with impossible times',
    why: 'Classes that end before they start, or similar.',
    cols: [
      {
        key: 'id',
        label: 'Session',
      },
      {
        key: 'klass',
        label: 'Class',
      },
      {
        key: 'status',
        label: 'Status',
      },
      {
        key: 'rule',
        label: 'Rule',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'quality',
    path: '/api/v1/b4/quality/orphans',
    title: 'Records with no class or no person',
    why: 'Attendance and similar records that point at something that no longer exists.',
    cols: [
      {
        key: 'table',
        label: 'Table',
      },
      {
        key: 'rows',
        label: 'Rows',
      },
      {
        key: 'missingSession',
        label: 'Missing session',
      },
      {
        key: 'missingUser',
        label: 'Missing user',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'quality',
    path: '/api/v1/b4/quality/roster-drift',
    title: 'Class lists that changed mid-term',
    why: 'People added or removed from a cohort during the term.',
    cols: [
      {
        key: 'name',
        label: 'Person',
      },
      {
        key: 'kind',
        label: 'Kind',
      },
      {
        key: 'classes',
        label: 'Classes',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'quality',
    path: '/api/v1/b5/quality/missing-attendance',
    title: 'Students who joined but have no record',
    why: 'Students who were in the class but have no attendance row.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'at',
        label: 'Date',
      },
      {
        key: 'joined',
        label: 'Joined students',
      },
      {
        key: 'withRecord',
        label: 'With record',
      },
      {
        key: 'missing',
        label: 'Missing',
      },
      {
        key: 'names',
        label: 'Who',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'quality',
    path: '/api/v1/b5/quality/recording-length',
    title: 'Recordings shorter than the class',
    why: 'Recordings that are much shorter than the class they belong to.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'classMin',
        label: 'Class min',
      },
      {
        key: 'recMin',
        label: 'Recording min',
      },
      {
        key: 'ratio',
        label: 'Ratio',
      },
      {
        key: 'state',
        label: 'State',
      },
      {
        key: 'missing',
        label: 'Missing chunks',
      },
    ],
    fields: [
      {
        name: 'tol',
        label: 'Tolerance %',
        kind: 'number',
        required: false,
        value: 30,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'quality',
    path: '/api/v1/b5/quality/attempt-integrity',
    title: 'Quiz attempts that do not add up',
    why: 'Attempts with missing or contradictory answers.',
    cols: [
      {
        key: 'quiz',
        label: 'Quiz',
      },
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'problem',
        label: 'Problem',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'quality',
    path: '/api/v1/b5/quality/chat-timestamps',
    title: 'Chat messages with wrong times',
    why: 'Messages dated before or after the class.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'name',
        label: 'Sender',
      },
      {
        key: 'kind',
        label: 'Problem',
      },
      {
        key: 'offMin',
        label: 'Minutes off',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'quality',
    path: '/api/v1/b5/quality/duplicate-poll-responses',
    title: 'Poll answered twice',
    why: 'People who have more than one answer to the same poll.',
    cols: [
      {
        key: 'poll',
        label: 'Poll',
      },
      {
        key: 'name',
        label: 'Person',
      },
      {
        key: 'copies',
        label: 'Copies',
      },
      {
        key: 'scoresDiffer',
        label: 'Scores differ',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'quality',
    path: '/api/v1/b5/quality/duplicate-notifications',
    title: 'The same notification twice',
    why: 'Duplicate notifications to one person.',
    cols: [
      {
        key: 'type',
        label: 'Type',
      },
      {
        key: 'name',
        label: 'Recipient',
      },
      {
        key: 'title',
        label: 'Title',
      },
      {
        key: 'copies',
        label: 'Copies',
      },
      {
        key: 'spanSec',
        label: 'Span (s)',
      },
    ],
    fields: [
      {
        name: 'windowMin',
        label: 'Window (min)',
        kind: 'number',
        required: false,
        value: 10,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'quality',
    path: '/api/v1/b5/quality/feedback',
    title: 'Feedback that looks wrong',
    why: 'Feedback with missing ratings or duplicate entries.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'problem',
        label: 'Problem',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'quality',
    path: '/api/v1/b5/quality/substitution',
    title: 'Substitutions that do not make sense',
    why: 'A substitute who is not a trainer, or a class with no one leading it.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'at',
        label: 'Planned',
      },
      {
        key: 'substitute',
        label: 'Substitute',
      },
      {
        key: 'problem',
        label: 'Problem',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'quality',
    path: '/api/v1/b5/quality/policy-sanity',
    title: 'Class settings that contradict each other',
    why: 'For example recording off but replay on.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'cohortId',
        label: 'Cohort',
      },
      {
        key: 'problem',
        label: 'Problem',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'quality',
    path: '/api/v1/b5/quality/member-attendance',
    title: 'Time connected against status',
    why: 'Students whose status disagrees with their connected minutes.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'minutes',
        label: 'Attended min',
      },
      {
        key: 'status',
        label: 'Status',
      },
      {
        key: 'state',
        label: 'Record state',
      },
    ],
    fields: [
      {
        name: 'min',
        label: 'Min minutes',
        kind: 'number',
        required: false,
        value: 10,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b4/learners/attendance-quiz',
    title: 'Do students who attend do better in quizzes?',
    why: 'Attendance and quiz percentage side by side for each student.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'attPct',
        label: 'Attendance %',
      },
      {
        key: 'quizPct',
        label: 'Quiz %',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b4/learners/volatility',
    title: 'Students who come and go',
    why: 'How often each student flips between present and absent.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'counted',
        label: 'Classes',
      },
      {
        key: 'flips',
        label: 'Flips',
      },
      {
        key: 'flipRate',
        label: 'Flip rate',
      },
      {
        key: 'label',
        label: 'Pattern',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b4/learners/comebacks',
    title: 'Students who stopped, and who came back',
    why: 'Runs of absences and whether each student returned.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'kind',
        label: 'Status',
      },
      {
        key: 'absentRun',
        label: 'Absences in a row',
      },
      {
        key: 'returnedOn',
        label: 'Returned on',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'k',
        label: 'Minimum absences in a row',
        kind: 'number',
        required: false,
        value: 3,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b4/learners/silent',
    title: 'Present but silent',
    why: 'Students who attend but do not answer, ask or chat.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'attended',
        label: 'Classes attended',
      },
      {
        key: 'interactions',
        label: 'Interactions',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'window',
        label: 'Look at last N classes',
        kind: 'number',
        required: false,
        value: 6,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b4/learners/shared-absence',
    title: 'Students who are absent together',
    why: 'Groups of students who often miss the same classes.',
    cols: [
      {
        key: 'members',
        label: 'Students',
      },
      {
        key: 'size',
        label: 'Size',
      },
      {
        key: 'meanLift',
        label: 'Mean lift',
      },
      {
        key: 'jointAbsences',
        label: 'Joint absences',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'minLift',
        label: 'Minimum lift',
        kind: 'number',
        required: false,
        value: 2,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b4/learners/size-participation',
    title: 'Does class size change participation?',
    why: 'Interactions per attendee for small and large classes.',
    cols: [
      {
        key: 'bucket',
        label: 'Attendees',
      },
      {
        key: 'classes',
        label: 'Classes',
      },
      {
        key: 'perAttendee',
        label: 'Interactions / attendee',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: false,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b4/learners/overruns',
    title: 'Classes that run over',
    why: 'Mean overrun by class and how often it passes five minutes.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'lead',
        label: 'Lead',
      },
      {
        key: 'classes',
        label: 'Classes',
      },
      {
        key: 'meanOverrunMin',
        label: 'Mean overrun (min)',
      },
      {
        key: 'overPct',
        label: 'Over 5 min',
      },
      {
        key: 'shortPct',
        label: 'Short 5 min',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: false,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b4/learners/timeline',
    title: 'One cohort, class by class',
    why: 'When, status, lateness, interactions and quiz result for each class.',
    cols: [
      {
        key: 'at',
        label: 'When',
      },
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'status',
        label: 'Status',
      },
      {
        key: 'lateMin',
        label: 'Late (min)',
      },
      {
        key: 'interactions',
        label: 'Interactions',
      },
      {
        key: 'quizPct',
        label: 'Quiz %',
      },
      {
        key: 'markers',
        label: 'Markers',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'studentId',
        label: 'Student (staff only)',
        kind: 'student',
        required: false,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b4/learners/benchmark',
    title: 'How each student compares on four measures',
    why: 'Attendance, punctuality, quizzes and participation as percentiles.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'attendance',
        label: 'Attendance pct',
      },
      {
        key: 'punctuality',
        label: 'Punctuality pct',
      },
      {
        key: 'quiz',
        label: 'Quiz pct',
      },
      {
        key: 'participation',
        label: 'Participation pct',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b4/learners/quiz-pacing',
    title: 'Do students rush or run out of time?',
    why: 'Time used per quiz against score.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'quizzes',
        label: 'Quizzes',
      },
      {
        key: 'meanRatio',
        label: 'Mean time ratio',
      },
      {
        key: 'meanScorePct',
        label: 'Mean score',
      },
      {
        key: 'profile',
        label: 'Profile',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b4/learners/lateness-trend',
    title: 'Getting later or earlier?',
    why: 'The direction of each student’s arrival time.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'classes',
        label: 'Classes',
      },
      {
        key: 'meanLate',
        label: 'Mean late (min)',
      },
      {
        key: 'slope',
        label: 'Slope (min/class)',
      },
      {
        key: 'trend',
        label: 'Trend',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b4/learners/holiday-bridge',
    title: 'Attendance around holidays',
    why: 'Attendance on days before or after a holiday against other days.',
    cols: [
      {
        key: 'group',
        label: 'Classes',
      },
      {
        key: 'classes',
        label: 'Count',
      },
      {
        key: 'records',
        label: 'Records',
      },
      {
        key: 'ratePct',
        label: 'Attendance',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: false,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b4/learners/quiz-trend',
    title: 'Quiz results going up or down',
    why: 'Each student’s first and latest result and the direction.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'quizzes',
        label: 'Quizzes',
      },
      {
        key: 'firstPct',
        label: 'First %',
      },
      {
        key: 'lastPct',
        label: 'Latest %',
      },
      {
        key: 'slope',
        label: 'Slope (pts/quiz)',
      },
      {
        key: 'trend',
        label: 'Trend',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b4/learners/trainer-effect',
    title: 'Attendance by lead trainer',
    why: 'Each lead trainer’s attendance compared with the baseline, with the margin of error.',
    cols: [
      {
        key: 'name',
        label: 'Lead',
      },
      {
        key: 'classes',
        label: 'Classes',
      },
      {
        key: 'records',
        label: 'Records',
      },
      {
        key: 'ratePct',
        label: 'Attendance',
      },
      {
        key: 'diffPoints',
        label: 'Vs baseline (pts)',
      },
      {
        key: 'halfWidth',
        label: '±95% (pts)',
      },
      {
        key: 'reading',
        label: 'Reading',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b4/learners/quality-link',
    title: 'Does a poor class lower the next one?',
    why: 'The share of poor ratings and the attendance of the class after.',
    cols: [
      {
        key: 'title',
        label: 'Class N',
      },
      {
        key: 'poorPct',
        label: 'Poor-tier share',
      },
      {
        key: 'nextRatePct',
        label: 'Next class attendance',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b5/learners/wilson',
    title: 'How sure are we about each attendance rate?',
    why: 'Each student’s rate with a low and high estimate, and whether they are clearly above or below the target.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'attended',
        label: 'Attended',
      },
      {
        key: 'counted',
        label: 'Counted',
      },
      {
        key: 'pct',
        label: 'Rate %',
      },
      {
        key: 'lo',
        label: 'Low %',
      },
      {
        key: 'hi',
        label: 'High %',
      },
      {
        key: 'verdict',
        label: 'Verdict',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'target',
        label: 'Target %',
        kind: 'number',
        required: false,
        value: 75,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b5/learners/absence-runs',
    title: 'Long runs of absence',
    why: 'Current and longest absence run for each student.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'current',
        label: 'Current run',
      },
      {
        key: 'longest',
        label: 'Longest run',
      },
      {
        key: 'absent',
        label: 'Total absent',
      },
      {
        key: 'flag',
        label: 'Flag',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'min',
        label: 'Flag when current run ≥',
        kind: 'number',
        required: false,
        value: 3,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b5/learners/early-dropout',
    title: 'Stopped coming early',
    why: 'Students who attended the first classes and then stopped.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'firstK',
        label: 'Attended in first K',
      },
      {
        key: 'later',
        label: 'Attended later',
      },
      {
        key: 'class',
        label: 'Class',
      },
      {
        key: 'kind',
        label: 'Kind',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'k',
        label: 'First K classes',
        kind: 'number',
        required: false,
        value: 3,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b5/learners/early-leavers',
    title: 'Students who leave early',
    why: 'How often and how early each student leaves.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'times',
        label: 'Early exits',
      },
      {
        key: 'avgMin',
        label: 'Avg min early',
      },
      {
        key: 'maxMin',
        label: 'Worst min early',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b5/learners/quiz-outliers',
    title: 'Unusually high or low quiz results',
    why: 'Results far from the class average.',
    cols: [
      {
        key: 'quiz',
        label: 'Quiz',
      },
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'pct',
        label: 'Score %',
      },
      {
        key: 'z',
        label: 'z-score',
      },
      {
        key: 'dir',
        label: 'Direction',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'z',
        label: 'Threshold |z|',
        kind: 'number',
        required: false,
        value: 1.5,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b5/learners/markov',
    title: 'After a miss, do they come back?',
    why: 'The chance of attending after attending or after missing.',
    cols: [
      {
        key: 'from',
        label: 'After',
      },
      {
        key: 'n',
        label: 'Pairs',
      },
      {
        key: 'next_attend',
        label: 'Attends next %',
      },
      {
        key: 'next_absent',
        label: 'Misses next %',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b5/learners/excused-share',
    title: 'Many excuses',
    why: 'Students whose absences are mostly excused.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'excused',
        label: 'Excused',
      },
      {
        key: 'total',
        label: 'Recorded',
      },
      {
        key: 'pct',
        label: 'Excused %',
      },
      {
        key: 'flag',
        label: 'Flag',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'th',
        label: 'Flag at ≥ %',
        kind: 'number',
        required: false,
        value: 30,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b5/learners/late-streaks',
    title: 'Late again and again',
    why: 'Current and longest runs of late arrivals.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'current',
        label: 'Current streak',
      },
      {
        key: 'longest',
        label: 'Longest streak',
      },
      {
        key: 'lates',
        label: 'Total late',
      },
      {
        key: 'flag',
        label: 'Flag',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b5/learners/quiz-gap',
    title: 'Attended but skipped the quiz',
    why: 'Students who were in class but did not submit the quiz.',
    cols: [
      {
        key: 'quiz',
        label: 'Quiz',
      },
      {
        key: 'attended',
        label: 'Attended',
      },
      {
        key: 'submitted',
        label: 'Submitted',
      },
      {
        key: 'skipped',
        label: 'Skipped',
      },
      {
        key: 'rate',
        label: 'Completion %',
      },
      {
        key: 'names',
        label: 'Skipped by',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'cohort',
    path: '/api/v1/b5/learners/interaction-rate',
    title: 'Interactions per hour',
    why: 'How much each student takes part per hour attended.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'hours',
        label: 'Hours attended',
      },
      {
        key: 'interactions',
        label: 'Interactions',
      },
      {
        key: 'perHour',
        label: 'Per hour',
      },
      {
        key: 'quiet',
        label: 'Quiet',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b8/live/turnout',
    title: 'How many came to live classes',
    why: 'Admitted against the roster, with arrivals per five minutes.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'admitted',
        label: 'Admitted',
      },
      {
        key: 'roster',
        label: 'Roster',
      },
      {
        key: 'turnoutPct',
        label: 'Turnout %',
      },
      {
        key: 'state',
        label: 'State',
      },
      {
        key: 'curve',
        label: 'Arrivals per 5 min',
      },
    ],
    fields: [
      {
        name: 'graceMin',
        label: 'Grace (min)',
        kind: 'number',
        required: false,
        value: 10,
      },
      {
        name: 'lowPct',
        label: 'Low mark %',
        kind: 'number',
        required: false,
        value: 50,
      },
      {
        name: 'highPct',
        label: 'High mark %',
        kind: 'number',
        required: false,
        value: 90,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b8/live/agenda-drift',
    title: 'Classes behind their agenda',
    why: 'How fast each class is moving against the plan.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'pace',
        label: 'Pace (× plan)',
      },
      {
        key: 'projectedEnd',
        label: 'Projected end',
      },
      {
        key: 'overrunMin',
        label: 'Overrun (min)',
      },
    ],
    fields: [
      {
        name: 'limitMin',
        label: 'Overrun limit (min)',
        kind: 'number',
        required: false,
        value: 10,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b8/live/hand-aging',
    title: 'Raised hands waiting',
    why: 'Students who have waited a long time with a hand up.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'position',
        label: 'Position',
      },
      {
        key: 'waitedMin',
        label: 'Waited (min)',
      },
    ],
    fields: [
      {
        name: 'waitMin',
        label: 'Waiting more than (min)',
        kind: 'number',
        required: false,
        value: 4,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b8/live/idle-polls',
    title: 'Quiet classes with no poll',
    why: 'Classes with no poll for a while, with a question to ask.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'idleMin',
        label: 'Idle (min)',
      },
      {
        key: 'suggestion',
        label: 'Suggested question',
      },
    ],
    fields: [
      {
        name: 'idleMin',
        label: 'Idle minutes',
        kind: 'number',
        required: false,
        value: 8,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b8/live/question-dupes',
    title: 'The same question asked many times',
    why: 'Questions many students asked in different words.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'question',
        label: 'First question',
      },
      {
        key: 'askedBy',
        label: 'Students asking',
      },
    ],
    fields: [
      {
        name: 'threshold',
        label: 'Similarity',
        kind: 'number',
        required: false,
        value: 0.6,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b8/live/parking-lot',
    title: 'Questions left over',
    why: 'Open questions and those carried to the next class.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'open',
        label: 'Open questions',
      },
      {
        key: 'carried',
        label: 'Carried to next class',
      },
      {
        key: 'at',
        label: 'Digest at',
      },
    ],
    fields: [
      {
        name: 'sinceHours',
        label: 'Ended within (hours)',
        kind: 'number',
        required: false,
        value: 48,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b8/live/breakout-recall',
    title: 'Breakout rooms left open',
    why: 'Rooms that stayed open too long.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'rooms',
        label: 'Rooms',
      },
      {
        key: 'ageMin',
        label: 'Open (min)',
      },
      {
        key: 'recalled',
        label: 'Recalled',
      },
    ],
    fields: [
      {
        name: 'maxMinutes',
        label: 'Allowed minutes',
        kind: 'number',
        required: false,
        value: 20,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b8/live/chat-governor',
    title: 'Chat too fast',
    why: 'Classes where chat is going faster than people can read.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'rate',
        label: 'Msgs last minute',
      },
      {
        key: 'state',
        label: 'State',
      },
    ],
    fields: [
      {
        name: 'perMinute',
        label: 'Messages per minute',
        kind: 'number',
        required: false,
        value: 20,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b8/live/wb-autosnapshot',
    title: 'Whiteboard saved automatically',
    why: 'How many automatic snapshots each class made.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'ops',
        label: 'Drawing ops',
      },
      {
        key: 'snapshots',
        label: 'Auto snapshots',
      },
      {
        key: 'saved',
        label: 'Saved now',
      },
    ],
    fields: [
      {
        name: 'gapMin',
        label: 'Minimum gap (min)',
        kind: 'number',
        required: false,
        value: 5,
      },
      {
        name: 'keep',
        label: 'Keep newest',
        kind: 'number',
        required: false,
        value: 20,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b9/live/question-ratio',
    title: 'How many chat messages are questions',
    why: 'Share of student messages that are questions.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'studentMessages',
        label: 'Student messages',
      },
      {
        key: 'questions',
        label: 'Questions',
      },
      {
        key: 'ratioPct',
        label: 'Questions (%)',
      },
      {
        key: 'flag',
        label: 'Flag',
      },
    ],
    fields: [
      {
        name: 'sinceDays',
        label: 'Look back (days)',
        kind: 'number',
        required: false,
        value: 45,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b9/live/reply-latency',
    title: 'How fast questions are answered',
    why: 'The wait before a trainer replies, and questions never answered.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'questions',
        label: 'Questions',
      },
      {
        key: 'medianSec',
        label: 'Median wait (s)',
      },
      {
        key: 'p90Sec',
        label: '90th pct (s)',
      },
      {
        key: 'unanswered',
        label: 'No staff message after',
      },
    ],
    fields: [
      {
        name: 'sinceDays',
        label: 'Look back (days)',
        kind: 'number',
        required: false,
        value: 45,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b9/live/chat-peak',
    title: 'When chat peaks',
    why: 'The busiest stretch of chat in each class.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'messages',
        label: 'Messages',
      },
      {
        key: 'peakFromMin',
        label: 'Peak starts (min in)',
      },
      {
        key: 'peakCount',
        label: 'In peak',
      },
      {
        key: 'peakSharePct',
        label: 'Share (%)',
      },
    ],
    fields: [
      {
        name: 'sinceDays',
        label: 'Look back (days)',
        kind: 'number',
        required: false,
        value: 45,
      },
      {
        name: 'minMessages',
        label: 'Min messages',
        kind: 'number',
        required: false,
        value: 10,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b9/live/moderation-load',
    title: 'Messages that had to be removed',
    why: 'Messages deleted or pinned in each class.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'messages',
        label: 'Messages',
      },
      {
        key: 'deleted',
        label: 'Deleted',
      },
      {
        key: 'deletedPct',
        label: 'Deleted (%)',
      },
      {
        key: 'pinned',
        label: 'Pinned',
      },
    ],
    fields: [
      {
        name: 'deletePct',
        label: 'Mark above (% deleted)',
        kind: 'number',
        required: false,
        value: 10,
      },
      {
        name: 'sinceDays',
        label: 'Look back (days)',
        kind: 'number',
        required: false,
        value: 60,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b9/live/poll-response-rate',
    title: 'How many answer polls',
    why: 'Responses against students present for each poll.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'poll',
        label: 'Poll',
      },
      {
        key: 'responses',
        label: 'Responses',
      },
      {
        key: 'present',
        label: 'Students present',
      },
      {
        key: 'ratePct',
        label: 'Rate (%)',
      },
    ],
    fields: [
      {
        name: 'minRatePct',
        label: 'Flag below (%)',
        kind: 'number',
        required: false,
        value: 50,
      },
      {
        name: 'sinceDays',
        label: 'Look back (days)',
        kind: 'number',
        required: false,
        value: 60,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b9/live/poll-left-open',
    title: 'Polls left open',
    why: 'Polls still open after a class moved on.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'poll',
        label: 'Poll',
      },
      {
        key: 'ageMin',
        label: 'Open (min)',
      },
      {
        key: 'why',
        label: 'Why listed',
      },
    ],
    fields: [
      {
        name: 'maxMin',
        label: 'Live limit (min)',
        kind: 'number',
        required: false,
        value: 15,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b9/live/feedback-rate',
    title: 'How many give feedback',
    why: 'The share of students who rate each class, with the averages.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'responses',
        label: 'Responses',
      },
      {
        key: 'present',
        label: 'Present',
      },
      {
        key: 'ratePct',
        label: 'Rate (%)',
      },
      {
        key: 'clarity',
        label: 'Clarity',
      },
      {
        key: 'pace',
        label: 'Pace',
      },
      {
        key: 'tech',
        label: 'Tech',
      },
      {
        key: 'flag',
        label: 'Flag',
      },
    ],
    fields: [
      {
        name: 'minRatePct',
        label: 'Thin below (%)',
        kind: 'number',
        required: false,
        value: 30,
      },
      {
        name: 'sinceDays',
        label: 'Look back (days)',
        kind: 'number',
        required: false,
        value: 60,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b9/live/feedback-correlation',
    title: 'Do ratings go together?',
    why: 'How clarity, pace and technical ratings move together.',
    cols: [
      {
        key: 'pair',
        label: 'Pair',
      },
      {
        key: 'r',
        label: 'r',
      },
      {
        key: 'reading',
        label: 'Reading',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b9/live/repeat-messages',
    title: 'The same chat message repeated',
    why: 'Messages repeated by one sender in a short time.',
    cols: [
      {
        key: 'name',
        label: 'Sender',
      },
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'text',
        label: 'Text',
      },
      {
        key: 'count',
        label: 'Times',
      },
      {
        key: 'first',
        label: 'First',
      },
    ],
    fields: [
      {
        name: 'windowSec',
        label: 'Window (s)',
        kind: 'number',
        required: false,
        value: 120,
      },
      {
        name: 'sinceDays',
        label: 'Look back (days)',
        kind: 'number',
        required: false,
        value: 30,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b9/live/poll-chat-lift',
    title: 'Does a poll get people talking?',
    why: 'Chat before and after each poll.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'poll',
        label: 'Poll',
      },
      {
        key: 'before',
        label: 'Messages before',
      },
      {
        key: 'after',
        label: 'Messages after',
      },
      {
        key: 'lift',
        label: 'Lift',
      },
    ],
    fields: [
      {
        name: 'windowMin',
        label: 'Window (min)',
        kind: 'number',
        required: false,
        value: 3,
      },
      {
        name: 'sinceDays',
        label: 'Look back (days)',
        kind: 'number',
        required: false,
        value: 60,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b5/trainer/prep',
    title: 'Am I ready for my next class?',
    why: 'A checklist for a class: files, agenda, quiz and room.',
    cols: [
      {
        key: 'check',
        label: 'Check',
      },
      {
        key: 'ok',
        label: 'OK',
      },
      {
        key: 'detail',
        label: 'Detail',
      },
    ],
    fields: [
      {
        name: 'sid',
        label: 'Class (blank = my next)',
        kind: 'text',
        required: false,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b5/trainer/agenda-budget',
    title: 'Does the agenda fit the time?',
    why: 'Planned class minutes against agenda minutes.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'startsAt',
        label: 'Starts',
      },
      {
        key: 'plannedMin',
        label: 'Class min',
      },
      {
        key: 'agendaMin',
        label: 'Agenda min',
      },
      {
        key: 'fitPct',
        label: 'Fit %',
      },
      {
        key: 'verdict',
        label: 'Verdict',
      },
    ],
    fields: [
      {
        name: 'days',
        label: 'Next N days',
        kind: 'number',
        required: false,
        value: 14,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b5/trainer/outcome-coverage',
    title: 'Learning outcomes covered so far',
    why: 'Which outcomes each class has covered and which are left.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'cohortId',
        label: 'Cohort',
      },
      {
        key: 'declared',
        label: 'Declared',
      },
      {
        key: 'covered',
        label: 'Covered',
      },
      {
        key: 'pct',
        label: 'Covered %',
      },
      {
        key: 'missing',
        label: 'Not yet covered',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b5/trainer/private-sla',
    title: 'Private messages waiting for a reply',
    why: 'Students who wrote to you and are still waiting.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'text',
        label: 'Message',
      },
      {
        key: 'ageMin',
        label: 'Waiting (min)',
      },
    ],
    fields: [
      {
        name: 'limit',
        label: 'Limit (min)',
        kind: 'number',
        required: false,
        value: 15,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b5/trainer/cohort-standing',
    title: 'How my cohorts compare',
    why: 'Attendance and quiz rank of each of my cohorts.',
    cols: [
      {
        key: 'cohortId',
        label: 'Cohort',
      },
      {
        key: 'mine',
        label: 'Mine',
      },
      {
        key: 'att',
        label: 'Attendance %',
      },
      {
        key: 'attRank',
        label: 'Att. rank',
      },
      {
        key: 'quiz',
        label: 'Quiz %',
      },
      {
        key: 'quizRank',
        label: 'Quiz rank',
      },
      {
        key: 'vsMedianAtt',
        label: 'Att. vs median',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b5/trainer/feedback-trend',
    title: 'How student ratings of my classes are changing',
    why: 'Clarity, pace and technical ratings over time.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'sessions',
        label: 'Rated sessions',
      },
      {
        key: 'clarity',
        label: 'Clarity avg',
      },
      {
        key: 'clarityTrend',
        label: 'Clarity trend',
      },
      {
        key: 'pace',
        label: 'Pace avg',
      },
      {
        key: 'paceTrend',
        label: 'Pace trend',
      },
      {
        key: 'tech',
        label: 'Tech avg',
      },
      {
        key: 'techTrend',
        label: 'Tech trend',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b7/trainer/leave',
    title: 'Leave and cover',
    why: 'Planned leave and the classes it affects.',
    cols: [
      {
        key: 'name',
        label: 'Trainer',
      },
      {
        key: 'from',
        label: 'From',
      },
      {
        key: 'to',
        label: 'To',
      },
      {
        key: 'kind',
        label: 'Category',
      },
      {
        key: 'affected',
        label: 'Classes affected',
      },
      {
        key: 'covered',
        label: 'With a substitute request',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b7/trainer/slot-suggestions',
    title: 'Best time for a new class',
    why: 'Slots with the highest expected attendance.',
    cols: [
      {
        key: 'start',
        label: 'Start',
      },
      {
        key: 'weekday',
        label: 'Day',
      },
      {
        key: 'expectedAttendancePct',
        label: 'Expected attendance %',
      },
      {
        key: 'basis',
        label: 'Basis',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
      {
        name: 'durationMin',
        label: 'Length (minutes)',
        kind: 'number',
        required: false,
        value: 60,
      },
      {
        name: 'leadId',
        label: 'Trainer (default: you)',
        kind: 'text',
        required: false,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b7/trainer/late-start-pattern',
    title: 'Why classes start late',
    why: 'Reasons and average delay for a cohort.',
    cols: [
      {
        key: 'reason',
        label: 'Reason',
      },
      {
        key: 'classes',
        label: 'Classes',
      },
      {
        key: 'avgDelayMin',
        label: 'Average delay (min)',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b7/learn/bank',
    title: 'Question bank',
    why: 'Every question with its difficulty and how well it separates students.',
    cols: [
      {
        key: 'text',
        label: 'Question',
      },
      {
        key: 'outcome',
        label: 'Outcome',
      },
      {
        key: 'p',
        label: 'Share correct',
      },
      {
        key: 'disc',
        label: 'Discrimination',
      },
      {
        key: 'n',
        label: 'Answers',
      },
      {
        key: 'band',
        label: 'Band',
      },
      {
        key: 'uses',
        label: 'Quizzes',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: false,
        value: null,
      },
      {
        name: 'outcome',
        label: 'Outcome',
        kind: 'text',
        required: false,
        value: null,
      },
      {
        name: 'band',
        label: 'Band',
        kind: 'text',
        required: false,
        value: '',
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b7/learn/extra-time',
    title: 'Students with extra time',
    why: 'Approved extra-time factors and when they end.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'factor',
        label: 'Factor',
      },
      {
        key: 'reason',
        label: 'Category',
      },
      {
        key: 'until',
        label: 'Until',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'live',
    path: '/api/v1/b7/learn/bands',
    title: 'Grade bands',
    why: 'Each student’s average and band.',
    cols: [
      {
        key: 'name',
        label: 'Student',
      },
      {
        key: 'quizzes',
        label: 'Quizzes',
      },
      {
        key: 'avg',
        label: 'Average %',
      },
      {
        key: 'band',
        label: 'Band',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'evidence',
    path: '/api/v1/b8/reports/evidence-completeness',
    title: 'Is the evidence for each class complete?',
    why: 'For each held class, how much of the expected evidence exists.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'held',
        label: 'Held',
      },
      {
        key: 'evidencePct',
        label: 'Evidence %',
      },
      {
        key: 'missing',
        label: 'Missing',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'evidence',
    path: '/api/v1/b8/reports/outcome-evidence',
    title: 'Evidence for each learning outcome',
    why: 'Sessions, quizzes and files that support each outcome.',
    cols: [
      {
        key: 'class',
        label: 'Class',
      },
      {
        key: 'outcome',
        label: 'Outcome',
      },
      {
        key: 'sessions',
        label: 'Sessions',
      },
      {
        key: 'quizzes',
        label: 'Quizzes',
      },
      {
        key: 'files',
        label: 'Files',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'evidence',
    path: '/api/v1/b8/reports/recordings',
    title: 'Recordings by class',
    why: 'Length, size and views for each recording.',
    cols: [
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'date',
        label: 'Date',
      },
      {
        key: 'state',
        label: 'Recording',
      },
      {
        key: 'minutes',
        label: 'Minutes',
      },
      {
        key: 'mb',
        label: 'MB',
      },
      {
        key: 'views',
        label: 'Views',
      },
    ],
    fields: [
      {
        name: 'cohortId',
        label: 'Cohort',
        kind: 'cohort',
        required: true,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
  {
    group: 'evidence',
    path: '/api/v1/b8/reports/retention-proof',
    title: 'Proof that old data was deleted on time',
    why: 'Each disposal with the class age, the keeping time and the audit record hash.',
    cols: [
      {
        key: 'at',
        label: 'Disposed',
      },
      {
        key: 'title',
        label: 'Class',
      },
      {
        key: 'ageDays',
        label: 'Age (days)',
      },
      {
        key: 'retentionDays',
        label: 'Retention',
      },
      {
        key: 'onTime',
        label: 'On schedule',
      },
      {
        key: 'eventHash',
        label: 'Ledger hash',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'evidence',
    path: '/api/v1/b5/reports/dataset-manifest',
    title: 'What is in the data and its fingerprints',
    why: 'Tables and row counts with a fingerprint, so an auditor can prove the data did not change.',
    cols: [
      {
        key: 'table',
        label: 'Table',
      },
      {
        key: 'rows',
        label: 'Rows',
      },
      {
        key: 'sha',
        label: 'SHA-256 (first 16)',
      },
    ],
    fields: [],
    type: 'table',
    downloads: [],
  },
  {
    group: 'evidence',
    path: '/api/v1/b8/reports/data-dictionary',
    title: 'Data dictionary',
    why: 'Every field of every table with how often it is empty and an example.',
    cols: [
      {
        key: 'table',
        label: 'Table',
      },
      {
        key: 'field',
        label: 'Field',
      },
      {
        key: 'types',
        label: 'Types',
      },
      {
        key: 'emptyPct',
        label: 'Empty %',
      },
      {
        key: 'distinct',
        label: 'Distinct',
      },
      {
        key: 'example',
        label: 'Example',
      },
    ],
    fields: [
      {
        name: 'table',
        label: 'Table (blank = all)',
        kind: 'text',
        required: false,
        value: null,
      },
    ],
    type: 'table',
    downloads: [],
  },
];
