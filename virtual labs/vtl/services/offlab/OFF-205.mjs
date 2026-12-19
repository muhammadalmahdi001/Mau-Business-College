import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
const ONES = [
    "",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
    "twelve",
    "thirteen",
    "fourteen",
    "fifteen",
    "sixteen",
    "seventeen",
    "eighteen",
    "nineteen",
  ],
  TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"],
  SCALE = ["", "thousand", "million", "billion", "trillion"];
const under1000 = (n) => {
  const h = Math.floor(n / 100),
    r = n % 100,
    p = [];
  if (h) p.push(`${ONES[h]} hundred`);
  if (r)
    p.push(
      (h ? "and " : "") +
        (r < 20 ? ONES[r] : TENS[Math.floor(r / 10)] + (r % 10 ? `-${ONES[r % 10]}` : "")),
    );
  return p.join(" ");
};
export const words = (n) => {
  if (n === 0) return "zero";
  const g = [];
  let k = 0;
  while (n > 0) {
    const c = n % 1000;
    if (c) g.unshift(`${under1000(c)}${SCALE[k] ? " " + SCALE[k] : ""}`);
    n = Math.floor(n / 1000);
    k++;
  }
  return g
    .join(", ")
    .replace(/, ([^,]*)$/, (m, l) =>
      l.includes(" and ") || !/hundred|thousand|million|billion/.test(l) ? ` and ${l}` : `, ${l}`,
    );
};
export default svc({
  id: "OFF-205",
  lab: "OFFLAB",
  title:
    "Amount in words for cheques & invoices: currency wording, fraud-proof format and cross-check",
  summary:
    'Converts a money amount to words in formal cheque style ("Kenya Shillings One Hundred and Twenty-Five Thousand and Fifty Cents Only"), adds the cents as a fraction, validates a typed words string against the figures to catch mismatches, and generates the asterisk-padded figure line used to prevent alteration.',
  fields: [
    f("amount", "text", "125050.50"),
    f("currencyMajor", "text", "Kenya Shillings"),
    f("currencyMinor", "text", "Cents"),
    f(
      "wordsToCheck",
      "text",
      "One Hundred and Twenty-Five Thousand and Fifty Shillings and Fifty Cents Only",
    ),
  ],
  run(i) {
    need(
      /^\d{1,13}(\.\d{1,2})?$/.test(String(i.amount).trim()),
      "amount: digits with up to 2 decimals, no separators, max 13 integer digits",
    );
    const [a, b = "0"] = String(i.amount).trim().split("."),
      major = +a,
      minor = +b.padEnd(2, "0"),
      cap = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase()).replace(/ And /g, " and "),
      mw = words(major),
      text = `${i.currencyMajor} ${cap(mw)}${minor ? ` and ${cap(words(minor))} ${i.currencyMinor}` : ""} Only`,
      norm = (s) =>
        String(s)
          .toLowerCase()
          .replace(/[^a-z ]/g, " ")
          .replace(/\b(shillings?|kenya|cents?|only|and)\b/g, "")
          .replace(/\s+/g, " ")
          .trim(),
      n1 = norm(`${mw} ${minor ? words(minor) : ""}`),
      n2 = norm(i.wordsToCheck.replace(/shillings and /i, ""));
    return {
      figures: `${major.toLocaleString("en-US")}.${String(minor).padStart(2, "0")}`,
      securityFigureLine: `**${major.toLocaleString("en-US")}/${String(minor).padStart(2, "0")}**`,
      inWords: text,
      fractionStyle: `${cap(mw)} and ${String(minor).padStart(2, "0")}/100 Only`,
      check: {
        typedWords: i.wordsToCheck,
        matchesFigures: n1 === n2,
        explanation:
          n1 === n2
            ? "words and figures agree"
            : `typed words read as "${n2}" but the figures say "${n1}": do not pay until resolved (when figures and words differ most banks pay the WORDS)`,
      },
      rule: 'Start words at the left margin, draw a line through unused space and write "Only" so nothing can be added; amounts are never rounded in words.',
    };
  },
});
