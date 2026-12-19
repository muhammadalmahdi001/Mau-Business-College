// "Will I still qualify?" The college sets a required attendance percentage; these functions turn the numbers the
// server sends (classes attended, classes counted so far, classes still to come) into plain answers.
// Same rule as the staff-facing service: classes still needed = ceil(required% of all counted + remaining - attended).
import { round1 } from './time.js';

export function classesNeeded({ attended, counted, remaining, minPct }) {
  const total = counted + remaining;
  return Math.max(0, Math.ceil((minPct / 100) * total - attended - 1e-9));
}

// What the final rate would be if the learner attends `futureAttended` of the remaining classes.
export function projection(s, futureAttended) {
  const total = s.counted + s.remaining;
  const attendedAll = s.attended + Math.min(Math.max(0, futureAttended), s.remaining);
  const pct = total ? round1((100 * attendedAll) / total) : null;
  return { total, attendedAll, pct, meets: pct !== null && pct >= s.minPct };
}

// How many of the remaining classes can still be missed. Negative means the target can no longer be reached.
export function missBudget(s) {
  return s.remaining - classesNeeded(s);
}

export function scenarios(s) {
  return Array.from({ length: s.remaining + 1 }, (_, missed) => ({
    missed,
    ...projection(s, s.remaining - missed),
  }));
}

export function explain(input) {
  const s = {
    ...input,
    pct: input.pct ?? (input.counted ? round1((100 * input.attended) / input.counted) : null),
  };
  const budget = missBudget(s);
  const need = classesNeeded(s);
  if (s.counted === 0 && s.remaining === 0) {
    return {
      tone: 'info',
      headline: 'Nothing to measure yet',
      detail: 'Your attendance starts counting after your first class.',
    };
  }
  if (s.remaining === 0) {
    return s.pct !== null && s.pct >= s.minPct
      ? {
          tone: 'covered',
          headline: 'You met the attendance requirement',
          detail: `You attended ${s.pct}% against a required ${s.minPct}%.`,
        }
      : {
          tone: 'problem',
          headline: 'You are below the requirement',
          detail: `You attended ${s.pct ?? 0}% against a required ${s.minPct}%. Talk to your trainer about makeup options.`,
        };
  }
  if (budget < 0) {
    return {
      tone: 'problem',
      headline: 'The required percentage can no longer be reached',
      detail: `You would need ${need} of the ${s.remaining} classes left, which is more than remain. Even attending all of them gives ${projection(s, s.remaining).pct}%. Speak to your trainer soon.`,
    };
  }
  if (budget === 0) {
    return {
      tone: 'waiting',
      headline: 'Attend every remaining class',
      detail: `You need all ${s.remaining} classes still to come. Missing one means falling below ${s.minPct}%.`,
    };
  }
  if (budget === 1) {
    return {
      tone: 'waiting',
      headline: 'You can afford to miss one more class',
      detail: `You need ${need} of the ${s.remaining} classes still to come.`,
    };
  }
  return {
    tone: 'covered',
    headline: `You can miss up to ${budget} of the ${s.remaining} classes left`,
    detail: `You need ${need} of them to reach ${s.minPct}%.`,
  };
}
