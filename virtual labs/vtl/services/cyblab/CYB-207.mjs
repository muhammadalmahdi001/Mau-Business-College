import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
const dec = (s) => {
  let x = String(s);
  for (let k = 0; k < 3; k++) {
    try {
      const y = decodeURIComponent(x);
      if (y === x) break;
      x = y;
    } catch {
      break;
    }
  }
  return x;
};
const dangerous = (s) => {
  const d = dec(s).toLowerCase();
  return (
    /<\s*script|on\w+\s*=|javascript:|<\s*(img|svg|iframe)[^>]*>/.test(d) ||
    ((d.match(/'/g) || []).length % 2 === 1 && /\bor\b|--|;|union/.test(d))
  );
};
const htmlEnc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
export default svc({
  id: "CYB-207",
  lab: "CYBLAB",
  title: "Input filtering vs output encoding: why blacklists fail (XSS & SQL-quote test corpus)",
  summary:
    "Runs a corpus of classic malicious-looking strings through a blacklist filter you define and through context-aware output encoding, then checks whether any string still carries active markup or a quote break-out, so learners see bypasses by case change, nesting and URL-encoding and why encoding at the output plus parameterised queries is the real defence. Pure string analysis: nothing is executed.",
  fields: [
    f("blacklist", "json", ["<script>", "alert", "' OR '1'='1", "onerror"]),
    f("caseSensitive", "text", "yes", "blacklist matching", ["yes", "no"]),
    f("removeOnce", "text", "yes", "remove first occurrence only", ["yes", "no"]),
    f("corpus", "json", [
      "<script>alert(1)</script>",
      "<ScRiPt>alert(1)</ScRiPt>",
      "<scr<script>ipt>alert(1)</scr</script>ipt>",
      "%3Cscript%3Ealert(1)%3C/script%3E",
      "<img src=x onerror=alert(1)>",
      "<svg onload=alert(1)>",
      "' OR '1'='1",
      "x' OR 'a'='a",
      "plain harmless text",
      "O'Brien",
    ]),
  ],
  run(i) {
    need(
      Array.isArray(i.blacklist) && Array.isArray(i.corpus) && i.corpus.length,
      "blacklist[] and corpus[]",
    );
    const flags = i.caseSensitive === "yes" ? "" : "i",
      filt = (s) => {
        let x = String(s);
        for (const b of i.blacklist) {
          const re = new RegExp(
            String(b).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
            i.removeOnce === "yes" ? flags : flags + "g",
          );
          x = x.replace(re, "");
        }
        return x;
      };
    const rows = i.corpus.map((p) => {
      const out = filt(p),
        bypass = dangerous(out),
        enc = htmlEnc(p),
        param = (String(p).match(/'/g) || []).length;
      return {
        payload: p,
        afterBlacklist: out,
        blacklistBypassed: bypass,
        afterHtmlEncoding: enc,
        htmlEncodingSafe: !/[<>"']/.test(enc),
        whyBypass: !bypass
          ? null
          : out === p
            ? "not on the blacklist"
            : /<scr/i.test(out) || (/scr/.test(p) && out !== p)
              ? "removal re-assembled a dangerous token (nested payload)"
              : dec(out) !== out
                ? "URL-encoded form survives the filter and is decoded later"
                : "variant spelling or different vector",
        sqlConcatBreaksLiteral: param % 2 === 1,
        sqlParameterised: "value bound as data: quote has no syntactic meaning",
      };
    });
    const byp = rows.filter((r) => r.blacklistBypassed).length,
      malicious = rows.filter((r) => dangerous(r.payload)).length;
    return {
      corpusSize: rows.length,
      maliciousInCorpus: malicious,
      blacklistBypasses: byp,
      bypassRatePct: malicious ? Math.round((byp / malicious) * 100) : 0,
      htmlEncodingAllSafe: rows.every((r) => r.htmlEncodingSafe),
      results: rows,
      lesson:
        'Blacklists lose to case, nesting, encoding and unknown vectors. Validate input by allow-list for shape, ENCODE for the output context (HTML, attribute, JS, URL) and bind SQL parameters. Note "O\'Brien" is a legitimate value that naive quote-stripping would corrupt.',
    };
  },
});
