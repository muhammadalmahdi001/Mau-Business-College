import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { levenshtein } from "../../core/lib/text.mjs";
const HOMO = { 0: "o", 1: "l", 3: "e", 5: "s", "@": "a", rn: "m", vv: "w", cl: "d" };
const norm = (d) => {
  let s = d.toLowerCase();
  for (const [k, v] of Object.entries(HOMO)) s = s.split(k).join(v);
  return s;
};
const dom = (u) => {
    try {
      return new URL(/^[a-z]+:/i.test(u) ? u : "https://" + u).hostname.toLowerCase();
    } catch {
      return null;
    }
  },
  reg = (h) => h.split(".").slice(-2).join(".");
export default svc({
  id: "CYB-108",
  lab: "CYBLAB",
  title: "Phishing email analyser: authentication, sender mismatch and look-alike domains",
  summary:
    "Scores a (synthetic) email: SPF/DKIM/DMARC results and alignment, From vs Return-Path/Reply-To mismatch, link text vs real destination, look-alike and punycode domains against your trusted list, and urgency language; yields a verdict with the evidence.",
  fields: [
    f("trustedDomains", "json", ["college.ac.ke", "portal.college.ac.ke", "paypal.com"]),
    f("email", "json", {
      from: "IT Support <support@co11ege.ac.ke>",
      returnPath: "bounce@mailer.example.net",
      replyTo: "helpdesk.college@gmail.com",
      authResults: "spf=fail; dkim=none; dmarc=fail",
      subject: "URGENT: Your account will be suspended in 24 hours",
      body: "Dear user, verify your password immediately to avoid suspension.",
      links: [
        { text: "https://portal.college.ac.ke/login", href: "http://co11ege-portal.xyz/login" },
        { text: "Unsubscribe", href: "https://mailer.example.net/u/1" },
      ],
    }),
  ],
  run(i) {
    const E = i.email,
      T = i.trustedDomains.map((d) => d.toLowerCase()),
      ev = [];
    let score = 0;
    const add = (pts, m) => {
      score += pts;
      ev.push({ points: pts, evidence: m });
    };
    const fromDom = dom((E.from.match(/<([^>]+)>/)?.[1] || E.from).split("@")[1] || ""),
      look = (d) => {
        if (!d) return null;
        if (T.includes(d) || T.some((t) => d.endsWith("." + t))) return null;
        if (d.includes("xn--"))
          return { d, why: "punycode (possible homograph attack)", trusted: null };
        const r = reg(d);
        for (const t of T) {
          const tr = reg(t);
          if (levenshtein(r, tr) <= 2 || norm(r) === tr || norm(d).includes(tr.split(".")[0]))
            return { d, why: `imitates ${t}`, trusted: t };
        }
        return null;
      };
    const au = Object.fromEntries(
      String(E.authResults || "")
        .split(";")
        .map((x) => x.trim().split("="))
        .filter((x) => x[0]),
    );
    for (const k of ["spf", "dkim", "dmarc"]) {
      if (au[k] === "fail") add(25, `${k.toUpperCase()} failed`);
      else if (!au[k] || au[k] === "none") add(10, `${k.toUpperCase()} missing`);
    }
    const fl = look(fromDom);
    if (fl) add(30, `Sender domain ${fl.d} ${fl.why}`);
    else if (fromDom && !T.includes(fromDom))
      add(8, `Sender domain ${fromDom} is not on the trusted list`);
    const rp = E.returnPath ? dom(E.returnPath.split("@")[1]) : null;
    if (rp && fromDom && reg(rp) !== reg(fromDom))
      add(15, `Return-Path domain ${rp} differs from From domain ${fromDom}`);
    const rt = E.replyTo ? E.replyTo.split("@")[1]?.toLowerCase() : null;
    if (rt && fromDom && reg(rt) !== reg(fromDom))
      add(15, `Reply-To domain ${rt} differs from From domain: replies go elsewhere`);
    if (/gmail|yahoo|outlook|hotmail/.test(rt || ""))
      add(10, 'Reply-To is a free webmail address for an "organisation"');
    const linkRes = (E.links || []).map((l) => {
      const shown = dom(l.text),
        real = dom(l.href),
        flags = [];
      if (shown && real && /\./.test(l.text) && reg(shown) !== reg(real)) {
        flags.push("link text shows a different domain than the real destination");
        add(25, `Link text "${l.text}" actually goes to ${real}`);
      }
      const ll = look(real);
      if (ll) {
        flags.push(ll.why);
        add(20, `Link domain ${real} ${ll.why}`);
      }
      if (/^http:/i.test(l.href)) {
        flags.push("not HTTPS");
        add(5, `Link ${real} is not HTTPS`);
      }
      return { text: l.text, destination: l.href, flags };
    });
    const urgent = [
      "urgent",
      "immediately",
      "suspend",
      "verify your",
      "password",
      "within 24",
      "final notice",
      "act now",
      "locked",
    ];
    const hits = urgent.filter((w) => `${E.subject} ${E.body}`.toLowerCase().includes(w));
    if (hits.length)
      add(Math.min(15, hits.length * 4), `Pressure/credential language: ${hits.join(", ")}`);
    score = Math.min(100, score);
    const verdict =
      score >= 60 ? "PHISHING (high confidence)" : score >= 30 ? "SUSPICIOUS" : "LOW RISK";
    return {
      score,
      verdict,
      evidence: ev.sort((a, b) => b.points - a.points),
      links: linkRes,
      authentication: au,
      action:
        score >= 30
          ? [
              "Do not click or reply",
              "Report to ICT security (forward as attachment)",
              "If clicked/entered a password: change it and notify ICT immediately",
            ]
          : ["Still verify unexpected requests through a known channel"],
      caveat: "Heuristic scoring supports human judgement: it is not proof.",
    };
  },
});
