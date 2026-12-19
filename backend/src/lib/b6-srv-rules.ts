// B6 survey engine rules: ALU-004 graduate surveys, CAR-005 graduate-outcome surveys, CAR-010 career-programme evaluations. Pure (no database).
export const DAY = 86_400_000;
export const MIN_CELL = 5; // results for fewer respondents than this are hidden so no one can be picked out
export const KINDS = [
  {
    id: "graduate_outcome",
    label: "Graduate outcome (tracer) survey",
    audience: "alumni",
    why: "Where graduates are six to twelve months after finishing. Feeds the employment-rate figures the regulator asks for.",
  },
  {
    id: "graduate_survey",
    label: "Graduate experience survey",
    audience: "alumni",
    why: "How graduates look back on teaching, assessment and support.",
  },
  {
    id: "career_programme_evaluation",
    label: "Career-programme evaluation",
    audience: "students",
    why: "How useful students found guidance, appointments, CV help and events.",
  },
] as const;
export const QTYPES = ["single", "multi", "scale", "yesno", "number", "text"] as const;
export type Q = {
  id: string;
  type: (typeof QTYPES)[number];
  prompt: string;
  required: boolean;
  options?: { id: string; label: string }[];
  min?: number;
  max?: number;
  lowLabel?: string;
  highLabel?: string;
};

export const EMPLOYMENT = [
  { id: "employed_full", label: "Employed full time" },
  { id: "employed_part", label: "Employed part time or casual" },
  { id: "self_employed", label: "Self-employed or running a business" },
  { id: "further_study", label: "In further study or training" },
  { id: "seeking", label: "Looking for work" },
  { id: "not_seeking", label: "Not working and not looking" },
];
export const WORKING = new Set(["employed_full", "employed_part", "self_employed"]);

export function template(kind: string): Q[] {
  if (kind === "graduate_outcome")
    return [
      {
        id: "employment_status",
        type: "single",
        prompt: "What are you mainly doing now?",
        required: true,
        options: EMPLOYMENT,
      },
      {
        id: "related_to_field",
        type: "yesno",
        prompt: "Is your work or study related to what you learned at the college?",
        required: false,
      },
      {
        id: "months_to_first_job",
        type: "number",
        prompt:
          "How many months after finishing did it take you to start your first job or business? (0 if before finishing)",
        required: false,
        min: 0,
        max: 60,
      },
      {
        id: "salary_band",
        type: "single",
        prompt: "Roughly how much do you earn each month?",
        required: false,
        options: [
          { id: "none", label: "No income yet" },
          { id: "lt20", label: "Under KES 20,000" },
          { id: "20_40", label: "KES 20,000 to 40,000" },
          { id: "40_70", label: "KES 40,001 to 70,000" },
          { id: "gt70", label: "Over KES 70,000" },
          { id: "prefer_not", label: "I prefer not to say" },
        ],
      },
      {
        id: "skills_ready",
        type: "scale",
        prompt: "How well did the course prepare you for your work?",
        required: true,
        min: 1,
        max: 5,
        lowLabel: "Not at all",
        highLabel: "Very well",
      },
      {
        id: "missing_skills",
        type: "text",
        prompt: "Which skills did you need at work that the course did not teach?",
        required: false,
      },
    ];
  if (kind === "graduate_survey")
    return [
      {
        id: "overall",
        type: "scale",
        prompt: "Overall, how satisfied are you with your time at the college?",
        required: true,
        min: 1,
        max: 5,
        lowLabel: "Very unhappy",
        highLabel: "Very happy",
      },
      {
        id: "teaching",
        type: "scale",
        prompt: "How good was the teaching?",
        required: true,
        min: 1,
        max: 5,
      },
      {
        id: "assessment",
        type: "scale",
        prompt: "How fair were the assessments?",
        required: true,
        min: 1,
        max: 5,
      },
      {
        id: "support",
        type: "scale",
        prompt: "How useful was student support (counselling, advice, library)?",
        required: false,
        min: 1,
        max: 5,
      },
      {
        id: "recommend",
        type: "yesno",
        prompt: "Would you recommend the college to a friend?",
        required: true,
      },
      {
        id: "improve",
        type: "text",
        prompt: "What is the one thing we should change?",
        required: false,
      },
    ];
  return [
    {
      id: "used",
      type: "multi",
      prompt: "Which career services did you use this year?",
      required: true,
      options: [
        { id: "guidance", label: "Career guidance" },
        { id: "appointment", label: "One-to-one appointment" },
        { id: "cv", label: "CV or interview help" },
        { id: "event", label: "Career event or employer visit" },
        { id: "jobs", label: "Job and attachment listings" },
        { id: "none", label: "None of these" },
      ],
    },
    {
      id: "useful",
      type: "scale",
      prompt: "How useful were the career services you used?",
      required: true,
      min: 1,
      max: 5,
      lowLabel: "Not useful",
      highLabel: "Very useful",
    },
    {
      id: "waiting",
      type: "single",
      prompt: "How long did you wait for an appointment?",
      required: false,
      options: [
        { id: "same_week", label: "Within a week" },
        { id: "two_weeks", label: "One to two weeks" },
        { id: "longer", label: "More than two weeks" },
        { id: "never", label: "I never got one" },
      ],
    },
    {
      id: "confidence",
      type: "scale",
      prompt: "How confident do you feel about finding work after the course?",
      required: true,
      min: 1,
      max: 5,
    },
    {
      id: "suggest",
      type: "text",
      prompt: "What would make the career service better?",
      required: false,
    },
  ];
}

export function questionProblems(qs: Q[], kind: string): string[] {
  const out: string[] = [];
  if (!qs.length) return ["Add at least one question."];
  if (qs.length > 40)
    out.push("A survey can have at most 40 questions; people stop answering long surveys.");
  const ids = new Set<string>();
  qs.forEach((q, i) => {
    const n = i + 1;
    if (!/^[a-z][a-z0-9_]{1,30}$/.test(q.id))
      out.push(`Question ${n}: the key must be lower-case letters, digits and underscores.`);
    if (ids.has(q.id)) out.push(`Question ${n}: the key "${q.id}" is used twice.`);
    ids.add(q.id);
    if (!QTYPES.includes(q.type)) out.push(`Question ${n}: unknown type.`);
    if (q.prompt.trim().length < 8)
      out.push(`Question ${n}: write the question in at least 8 characters.`);
    if (q.type === "single" || q.type === "multi") {
      const o = q.options ?? [];
      if (o.length < 2 || o.length > 12) out.push(`Question ${n}: give between 2 and 12 options.`);
      if (new Set(o.map((x) => x.id)).size !== o.length)
        out.push(`Question ${n}: two options share a key.`);
      if (o.some((x) => !x.label.trim())) out.push(`Question ${n}: an option has no label.`);
    }
    if (
      q.type === "scale" &&
      (q.min === undefined || q.max === undefined || q.max - q.min < 2 || q.max - q.min > 9)
    )
      out.push(`Question ${n}: a scale needs a range of 3 to 10 points.`);
    if (q.type === "number" && q.min !== undefined && q.max !== undefined && q.min >= q.max)
      out.push(`Question ${n}: the smallest number must be below the largest.`);
  });
  if (kind === "graduate_outcome") {
    const es = qs.find((q) => q.id === "employment_status");
    if (!es || es.type !== "single" || !es.required)
      out.push(
        "A graduate-outcome survey must have a required single-choice question with the key employment_status.",
      );
    else {
      const have = new Set((es.options ?? []).map((o) => o.id));
      for (const o of EMPLOYMENT)
        if (!have.has(o.id)) {
          out.push(
            `employment_status must offer "${o.label}" so results match the regulator's categories.`,
          );
          break;
        }
    }
  }
  return out;
}

export function surveyProblem(
  s: {
    kind: string;
    title: string;
    intro: string;
    audience: string;
    opensAt: Date | null;
    closesAt: Date | null;
  },
  now: Date,
): string | null {
  const k = KINDS.find((x) => x.id === s.kind);
  if (!k) return "Choose the kind of survey.";
  if (s.audience !== k.audience) return `A ${k.label.toLowerCase()} goes to ${k.audience}.`;
  if (s.title.trim().length < 8) return "Give the survey a title of at least 8 characters.";
  if (s.intro.trim().length < 40)
    return "Tell people, in at least 40 characters, why you are asking and what you will do with the answers.";
  if (s.opensAt && s.closesAt) {
    if (s.closesAt.getTime() <= s.opensAt.getTime())
      return "The closing date must be after the opening date.";
    if ((s.closesAt.getTime() - s.opensAt.getTime()) / DAY > 90)
      return "A survey should not stay open for more than 90 days.";
  }
  if (s.closesAt && s.closesAt.getTime() <= now.getTime())
    return "The closing date has already passed.";
  return null;
}

export type Cleaned = Record<string, string | string[] | number | boolean>;
export function checkAnswers(
  qs: Q[],
  raw: Record<string, unknown>,
): { clean: Cleaned; problems: string[] } {
  const clean: Cleaned = {};
  const problems: string[] = [];
  for (const q of qs) {
    const v = raw[q.id];
    const empty = v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
    if (empty) {
      if (q.required) problems.push(`Answer: ${q.prompt}`);
      continue;
    }
    if (q.type === "single") {
      if (typeof v !== "string" || !(q.options ?? []).some((o) => o.id === v))
        problems.push(`Choose one of the options for: ${q.prompt}`);
      else clean[q.id] = v;
    } else if (q.type === "multi") {
      const a = Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
      const ok = new Set((q.options ?? []).map((o) => o.id));
      if (!a.length || a.some((x) => !ok.has(x)))
        problems.push(`Choose from the options for: ${q.prompt}`);
      else if (a.includes("none") && a.length > 1)
        problems.push(`"None" cannot be combined with other choices: ${q.prompt}`);
      else clean[q.id] = [...new Set(a)];
    } else if (q.type === "yesno") {
      if (typeof v !== "boolean") problems.push(`Answer yes or no: ${q.prompt}`);
      else clean[q.id] = v;
    } else if (q.type === "scale" || q.type === "number") {
      const n = typeof v === "number" ? v : Number(v);
      const lo = q.min ?? (q.type === "scale" ? 1 : 0),
        hi = q.max ?? (q.type === "scale" ? 5 : 1_000_000);
      if (!Number.isFinite(n) || n < lo || n > hi || (q.type === "scale" && !Number.isInteger(n)))
        problems.push(
          `Enter a ${q.type === "scale" ? "whole number" : "number"} from ${lo} to ${hi}: ${q.prompt}`,
        );
      else clean[q.id] = n;
    } else if (q.type === "text") {
      const t = String(v).trim();
      if (t.length > 2000) problems.push(`Keep it under 2000 characters: ${q.prompt}`);
      else if (t) clean[q.id] = t;
      else if (q.required) problems.push(`Answer: ${q.prompt}`);
    }
  }
  for (const k of Object.keys(raw))
    if (!qs.some((q) => q.id === k)) problems.push(`"${k}" is not a question in this survey.`);
  return { clean, problems };
}

export type Resp = { answers: Cleaned; programmeId?: string | null; cohortYear?: number | null };
export type QSummary = {
  id: string;
  prompt: string;
  type: string;
  answered: number;
  options?: { id: string; label: string; n: number; pct: number }[];
  mean?: number;
  distribution?: { value: number; n: number }[];
  yes?: number;
  no?: number;
  median?: number;
  texts?: string[];
  hidden?: boolean;
};
export function summarise(qs: Q[], rs: Resp[], anonymous: boolean): QSummary[] {
  const small = rs.length < MIN_CELL;
  return qs.map((q) => {
    const vals = rs.map((r) => r.answers[q.id]).filter((v) => v !== undefined);
    const base: QSummary = { id: q.id, prompt: q.prompt, type: q.type, answered: vals.length };
    if (small) return { ...base, hidden: true };
    if (q.type === "single" || q.type === "multi") {
      const flat = vals.flatMap((v) => (Array.isArray(v) ? v : [v])) as string[];
      return {
        ...base,
        options: (q.options ?? []).map((o) => {
          const n = flat.filter((x) => x === o.id).length;
          return {
            id: o.id,
            label: o.label,
            n,
            pct: vals.length ? Math.round((n / vals.length) * 100) : 0,
          };
        }),
      };
    }
    if (q.type === "yesno") {
      const y = vals.filter((v) => v === true).length;
      return { ...base, yes: y, no: vals.length - y };
    }
    if (q.type === "scale" || q.type === "number") {
      const ns = (vals as number[]).slice().sort((a, b) => a - b);
      const mean = ns.length
        ? Math.round((ns.reduce((a, b) => a + b, 0) / ns.length) * 100) / 100
        : 0;
      const median = ns.length
        ? ns.length % 2
          ? ns[(ns.length - 1) / 2]
          : (ns[ns.length / 2 - 1] + ns[ns.length / 2]) / 2
        : 0;
      const dist = new Map<number, number>();
      for (const n of ns) dist.set(n, (dist.get(n) ?? 0) + 1);
      return {
        ...base,
        mean,
        median,
        distribution:
          q.type === "scale"
            ? [...dist.entries()].sort((a, b) => a[0] - b[0]).map(([value, n]) => ({ value, n }))
            : undefined,
      };
    }
    // free text is shown unattributed, shuffled by length so order does not follow submission time, and only when at least MIN_CELL people wrote something
    const t = (vals as string[]).slice().sort((a, b) => a.length - b.length || a.localeCompare(b));
    return {
      ...base,
      texts: anonymous || t.length >= MIN_CELL ? t : undefined,
      hidden: !anonymous && t.length < MIN_CELL,
    };
  });
}

/** Employment outcome measures from a graduate-outcome survey. */
export function outcomes(rs: Resp[]) {
  const answered = rs.filter((r) => typeof r.answers.employment_status === "string");
  const n = answered.length;
  if (n < MIN_CELL) return { n, hidden: true as const };
  const st = (r: Resp) => r.answers.employment_status as string;
  const working = answered.filter((r) => WORKING.has(st(r))).length;
  const study = answered.filter((r) => st(r) === "further_study").length;
  const seeking = answered.filter((r) => st(r) === "seeking").length;
  const withRel = answered.filter(
    (r) => typeof r.answers.related_to_field === "boolean" && WORKING.has(st(r)),
  );
  const months = answered
    .map((r) => r.answers.months_to_first_job)
    .filter((x): x is number => typeof x === "number")
    .sort((a, b) => a - b);
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  return {
    n,
    hidden: false as const,
    employmentRate: pct(working, n),
    employmentOrStudyRate: pct(working + study, n),
    unemploymentRate: pct(seeking, working + seeking),
    relatedToField:
      withRel.length >= MIN_CELL
        ? pct(withRel.filter((r) => r.answers.related_to_field === true).length, withRel.length)
        : null,
    medianMonthsToFirstJob:
      months.length >= MIN_CELL ? months[Math.floor((months.length - 1) / 2)] : null,
  };
}
/** Outcome by programme, hiding small groups. */
export function outcomesBy(rs: Resp[], key: "programmeId" | "cohortYear") {
  const groups = new Map<string, Resp[]>();
  for (const r of rs) {
    const k = String(r[key] ?? "unknown");
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return [...groups.entries()]
    .map(([k, g]) => ({ key: k, ...outcomes(g), respondents: g.length }))
    .sort((a, b) => b.respondents - a.respondents);
}
export const responseRate = (invited: number, responded: number) =>
  invited ? Math.round((responded / invited) * 1000) / 10 : 0;
export function reminderProblem(
  inv: { reminders: number; remindedAt: Date | null; invitedAt: Date },
  now: Date,
): string | null {
  if (inv.reminders >= 2) return "Two reminders were already sent.";
  const last = inv.remindedAt ?? inv.invitedAt;
  if (now.getTime() - last.getTime() < 5 * DAY)
    return "A reminder or invitation went out less than 5 days ago.";
  return null;
}
export const surveyCode = (n: number, now: Date) =>
  `SRV-${now.getUTCFullYear()}-${String(n).padStart(3, "0")}`;
