import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, VErr } from "../../core/util.mjs";
import { runJs, deepEq } from "../../core/sandbox.mjs";
const BANK = {
  fizzbuzz: {
    fn: "fizzbuzz",
    prompt:
      'fizzbuzz(n): return "Fizz" if n%3==0, "Buzz" if n%5==0, "FizzBuzz" if both, else the number as a string.',
    visible: [
      [3, "Fizz"],
      [5, "Buzz"],
    ],
    hidden: [
      [15, "FizzBuzz", "multiples of both"],
      [7, "7", "plain number"],
      [30, "FizzBuzz", "larger multiple"],
      [1, "1", "lower bound"],
    ],
  },
  palindrome: {
    fn: "isPalindrome",
    prompt:
      "isPalindrome(s): true if s reads the same backwards ignoring case and non-alphanumerics.",
    visible: [
      ["level", true],
      ["abc", false],
    ],
    hidden: [
      ["A man, a plan, a canal: Panama", true, "punctuation"],
      ["", true, "empty"],
      ["No lemon, no melon", true, "spaces"],
      ["ab", false, "short false"],
    ],
  },
};
export default svc({
  id: "SDL-014",
  lab: "SDLAB",
  title: "Hidden assessment tests (anti-leak)",
  summary:
    "Grades a submission against visible + hidden tests held server-side. Hidden cases reveal only category and pass/fail, attempts are rate-limited, and hard-coded answers are detected.",
  stateful: true,
  fields: [
    f("problem", "text", "fizzbuzz", "fizzbuzz | palindrome"),
    f(
      "code",
      "area",
      'function fizzbuzz(n) {\n  if (n % 15 === 0) return "FizzBuzz";\n  if (n % 3 === 0) return "Fizz";\n  if (n % 5 === 0) return "Buzz";\n  return String(n);\n}',
    ),
  ],
  async run(i, ctx) {
    const P = BANK[i.problem];
    need(P, "Unknown problem");
    const key = `svc:SDL-014:${i.problem}`,
      st = ctx.ws.get(key) || { attempts: 0 };
    if (st.attempts >= 10)
      throw new VErr(
        "Attempt limit (10) reached for this problem: ask your trainer to reset",
        undefined,
        429,
      );
    st.attempts++;
    ctx.ws.put(key, st);
    const all = [
        ...P.visible.map(([a, e]) => ({ args: [a], expect: e, vis: true })),
        ...P.hidden.map(([a, e, c], k) => ({
          args: [a],
          expect: e,
          vis: false,
          cat: c,
          id: k + 1,
        })),
      ],
      r = await runJs({
        code: i.code,
        calls: all.map((t) => ({ fn: P.fn, args: t.args })),
        timeoutMs: 1500,
      });
    const hard =
      P.hidden.filter(
        ([a]) => typeof a === "number" && new RegExp(`(===?|case)\\s*${a}\\b`).test(i.code),
      ).length >= 2;
    if (r.status !== "ok" && !r.results.length)
      return { status: r.status, error: r.error, attemptsUsed: st.attempts };
    const rows = all.map((t, k) => ({
      ...t,
      pass: !!r.results[k]?.ok && deepEq(r.results[k].value, t.expect),
      err: r.results[k]?.error,
    }));
    const vis = rows
        .filter((x) => x.vis)
        .map((x) => ({ input: x.args, expected: x.expect, pass: x.pass, error: x.err })),
      hid = rows
        .filter((x) => !x.vis)
        .map((x) => ({ hiddenTest: x.id, category: x.cat, pass: x.pass }));
    return {
      prompt: P.prompt,
      attemptsUsed: st.attempts,
      attemptsLeft: 10 - st.attempts,
      visible: vis,
      hidden: hid,
      scorePct: round((rows.filter((x) => x.pass).length / rows.length) * 100, 0),
      integrityFlags: hard
        ? [
            "Code appears to special-case specific test inputs (hard-coding). Trainer review required.",
          ]
        : [],
      note: "Hidden test inputs and expected values are never returned.",
    };
  },
});
