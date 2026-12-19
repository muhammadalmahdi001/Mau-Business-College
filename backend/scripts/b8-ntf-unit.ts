import { redactSubject } from "../src/lib/subject-redaction.js";
const cases: Array<[string, string]> = [
  ["Your fee balance KES 45,000 is overdue", "Your fee balance [amount] is overdue"],
  ["Call me on 0712 345 678 about it", "Call me on [phone] about it"],
  ["Call +254 722 111 222 now", "Call [phone] now"],
  ["Results for jane.doe@gmail.com", "Results for [email]"],
  ["You scored 45% in CAT 2", "You [result] in CAT 2"],
  ["National ID 12345678 does not match", "National ID [number] does not match"],
  ["Your one-time code is 483920", "Your one-time [security code]"],
  ["Reset link https://x.ac.ke/reset?token=abc123 inside", "Reset link [private link] inside"],
  [
    "Case ACC-2026-0002 needs review (S-B5-001) on Dec 13, 2026",
    "Case ACC-2026-0002 needs review (S-B5-001) on Dec 13, 2026",
  ],
  ["Rent 12,000/= due", "Rent [amount] due"],
];
let bad = 0;
for (const [i, want] of cases) {
  const got = redactSubject(i);
  const ok = got === want;
  if (!ok) bad++;
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${JSON.stringify(i)} -> ${JSON.stringify(got)}${ok ? "" : "  (wanted " + JSON.stringify(want) + ")"}`,
  );
}
console.log(`\n${cases.length - bad}/${cases.length} passed`);
process.exit(bad ? 1 : 0);
