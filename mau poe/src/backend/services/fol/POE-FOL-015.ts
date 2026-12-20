import { defineService } from "../../core/service";

export interface Appendix {
  id: string;
  label: string;
  title: string;
  sizeBytes: number;
  kind: "supplementary" | "certificate" | "drawing" | "data" | "other";
}
export interface AppendixOutput {
  valid: boolean;
  problems: string[];
  nextLabel: string;
  orphaned: string[];
  unresolvedReferences: string[];
  totalBytes: number;
}

export function appendixLabel(n: number): string {
  let s = "";
  let x = n;
  while (x > 0) {
    const r = (x - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
}
const labelIndex = (l: string) => [...l].reduce((a, c) => a * 26 + (c.charCodeAt(0) - 64), 0);

/** Checks appendix labelling (A, B … Z, AA …), that every appendix is cited from the main folio, and that every citation resolves. */
export default defineService<
  { appendices: Appendix[]; referencedLabels: string[]; maxTotalBytes?: number },
  AppendixOutput
>(
  {
    code: "POE-FOL-015",
    name: "Support appendices and supplementary material",
    roles: ["student", "trainer", "internal_assessor"],
  },
  ({ appendices, referencedLabels, maxTotalBytes }) => {
    const problems: string[] = [];
    const labels = appendices.map((a) => a.label);
    labels.forEach((l, i) => {
      if (!/^[A-Z]{1,2}$/.test(l))
        problems.push(`label '${l}' is not a capital letter or pair of letters`);
      else if (labels.indexOf(l) !== i) problems.push(`label ${l} is used twice`);
    });
    const sorted = labels
      .filter((l) => /^[A-Z]{1,2}$/.test(l))
      .map(labelIndex)
      .sort((a, b) => a - b);
    sorted.forEach((n, i) => {
      if (n !== i + 1 && !problems.some((p) => p.startsWith("labels are not consecutive")))
        problems.push(`labels are not consecutive: expected ${appendixLabel(i + 1)}`);
    });
    appendices.forEach((a) => {
      if (a.title.trim().length < 3) problems.push(`appendix ${a.label} needs a title`);
    });
    const orphaned = labels.filter((l) => !referencedLabels.includes(l));
    const unresolvedReferences = [...new Set(referencedLabels)].filter((l) => !labels.includes(l));
    orphaned.forEach((l) => problems.push(`appendix ${l} is never referred to in the portfolio`));
    unresolvedReferences.forEach((l) =>
      problems.push(`the portfolio refers to appendix ${l}, which does not exist`),
    );
    const totalBytes = appendices.reduce((a, x) => a + x.sizeBytes, 0);
    if (maxTotalBytes !== undefined && totalBytes > maxTotalBytes)
      problems.push(`appendices total ${totalBytes} bytes; limit is ${maxTotalBytes}`);
    return {
      valid: problems.length === 0,
      problems,
      nextLabel: appendixLabel(Math.max(0, ...sorted) + 1),
      orphaned,
      unresolvedReferences,
      totalBytes,
    };
  },
);
