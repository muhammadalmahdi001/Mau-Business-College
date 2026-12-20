import { defineService } from "../../core/service";
export default defineService<
  { references: Array<{ type: "url" | "doi" | "isbn" | "internal_evidence"; value: string }> },
  {
    valid: Array<{ type: string; normalised: string }>;
    rejected: Array<{ value: string; reason: string }>;
  }
>(
  {
    code: "POE-REF-008",
    name: "Allow learners to attach supporting references",
    roles: ["student", "trainer"],
  },
  ({ references }) => {
    const valid: Array<{ type: string; normalised: string }> = [];
    const rej: Array<{ value: string; reason: string }> = [];
    for (const r of references) {
      const v = r.value.trim();
      if (r.type === "url") {
        if (!/^https:\/\/[^\s/]+\.[^\s/]+/.test(v))
          rej.push({ value: v, reason: "only https URLs are accepted" });
        else if (/[?&](token|key|sig|password)=/i.test(v))
          rej.push({ value: v, reason: "URL appears to contain a credential" });
        else valid.push({ type: r.type, normalised: v });
      } else if (r.type === "doi")
        /^10\.\d{4,9}\/\S+$/.test(v)
          ? valid.push({ type: r.type, normalised: v.toLowerCase() })
          : rej.push({ value: v, reason: "invalid DOI" });
      else if (r.type === "isbn") {
        const d = v.replace(/[-\s]/g, "");
        const ok = /^\d{13}$/.test(d)
          ? d.split("").reduce((a, c, i) => a + Number(c) * (i % 2 ? 3 : 1), 0) % 10 === 0
          : /^\d{9}[\dX]$/.test(d)
            ? d.split("").reduce((a, c, i) => a + (c === "X" ? 10 : Number(c)) * (10 - i), 0) %
                11 ===
              0
            : false;
        ok
          ? valid.push({ type: r.type, normalised: d })
          : rej.push({ value: v, reason: "invalid ISBN checksum" });
      } else
        /^EV-[0-9A-Z]{6}-\d{5}-[0-9A-Z]$/.test(v)
          ? valid.push({ type: r.type, normalised: v })
          : rej.push({ value: v, reason: "not an evidence identifier" });
    }
    return { valid, rejected: rej };
  },
);
