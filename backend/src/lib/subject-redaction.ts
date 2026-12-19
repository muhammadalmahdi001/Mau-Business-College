// B8 NTF-010: sensitive details never go into a subject line. Subjects show on lock screens, in mail lists, in
// SMS previews and in server logs, so personal details are replaced by a short label. The message body is untouched.
const RULES: Array<[RegExp, string]> = [
  [/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]"],
  [/https?:\/\/\S*(?:token|key|code|reset|password|secret)=\S*/gi, "[private link]"],
  [
    /\b(?:password|passcode|pin|otp|code|token)\b\s*(?:is|:|=)?\s*[A-Z0-9-]{4,}/gi,
    "[security code]",
  ],
  [/(?:\+?254|\b0)[\s-]?[17]\d{2}[\s-]?\d{3}[\s-]?\d{3}\b/g, "[phone]"],
  [/\b(?:KES|KSH|KSHS|Ksh)\.?\s?\d[\d,.]*(?:\/=)?|\b\d[\d,.]*\s?\/=/gi, "[amount]"],
  [/\b(?:scored|score of|mark of|marks? ?:|grade ?:|got)\s*\d{1,3}(?:\.\d+)?\s?%?/gi, "[result]"],
  [/\b\d{1,3}(?:\.\d+)?\s?%/g, "[%]"],
  [/\b\d{7,9}\b/g, "[number]"],
];
export function redactSubject(title: string): string {
  let t = String(title ?? "");
  for (const [re, label] of RULES) t = t.replace(re, label);
  return t
    .replace(/(\[[a-z %]+\])(?:\s*\1)+/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 200);
}
