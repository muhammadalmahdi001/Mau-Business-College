import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
// HTTP response security-header and cookie auditor with weighted scoring.
export default svc({
  id: "CYB-107",
  lab: "CYBLAB",
  title: "HTTP security-header & cookie auditor",
  summary:
    "Scores a captured HTTP response: HSTS strength, Content-Security-Policy weaknesses (unsafe-inline/eval, wildcards), clickjacking, MIME sniffing, referrer policy, CORS wildcard-with-credentials, server banner leakage and Set-Cookie flags.",
  fields: [
    f("headers", "json", {
      "Strict-Transport-Security": "max-age=3600",
      "Content-Security-Policy":
        "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.example.com",
      "X-Content-Type-Options": "nosniff",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Credentials": "true",
      Server: "Apache/2.4.41 (Ubuntu)",
      "X-Powered-By": "PHP/7.4.3",
      "Set-Cookie": ["sid=abc123; Path=/", "prefs=dark; Path=/; Secure; HttpOnly; SameSite=Lax"],
    }),
  ],
  run(i) {
    const H = Object.fromEntries(Object.entries(i.headers).map(([k, v]) => [k.toLowerCase(), v])),
      F = [],
      add = (sev, pts, h, msg, fix) =>
        F.push({ severity: sev, header: h, problem: msg, fix, points: pts });
    let max = 0,
      got = 0;
    const chk = (w, ok, sev, h, msg, fix) => {
      max += w;
      if (ok) got += w;
      else add(sev, w, h, msg, fix);
    };
    const hs = String(H["strict-transport-security"] || ""),
      age = +(hs.match(/max-age=(\d+)/)?.[1] || 0);
    chk(
      15,
      age >= 15552000,
      "HIGH",
      "Strict-Transport-Security",
      hs ? `max-age ${age}s is too short (< 180 days)` : "missing",
      "Strict-Transport-Security: max-age=31536000; includeSubDomains",
    );
    chk(
      5,
      /includeSubDomains/i.test(hs),
      "LOW",
      "Strict-Transport-Security",
      "includeSubDomains not set",
      "add includeSubDomains once all subdomains support HTTPS",
    );
    const csp = String(H["content-security-policy"] || "");
    chk(
      20,
      !!csp,
      "HIGH",
      "Content-Security-Policy",
      "missing",
      "default-src 'self'; object-src 'none'; base-uri 'none'",
    );
    if (csp) {
      chk(
        10,
        !/unsafe-inline/.test(
          csp
            .split(";")
            .filter((d) => /^\s*(script-src|default-src)/.test(d))
            .join(";"),
        ),
        "HIGH",
        "Content-Security-Policy",
        "script directive allows 'unsafe-inline': XSS protection largely lost",
        "use nonces or hashes",
      );
      chk(
        5,
        !/unsafe-eval/.test(csp),
        "MEDIUM",
        "Content-Security-Policy",
        "'unsafe-eval' allowed",
        "remove eval-style APIs",
      );
      chk(
        5,
        !/(^|\s)(\*|https?:)(\s|;|$)/.test(csp),
        "MEDIUM",
        "Content-Security-Policy",
        "wildcard source in policy",
        "list explicit origins",
      );
      chk(
        5,
        /frame-ancestors/.test(csp) || !!H["x-frame-options"],
        "MEDIUM",
        "Clickjacking",
        "no frame-ancestors / X-Frame-Options",
        "frame-ancestors 'none'",
      );
    } else
      chk(
        5,
        !!H["x-frame-options"],
        "MEDIUM",
        "X-Frame-Options",
        "missing (clickjacking)",
        "X-Frame-Options: DENY",
      );
    chk(
      8,
      String(H["x-content-type-options"]).toLowerCase() === "nosniff",
      "MEDIUM",
      "X-Content-Type-Options",
      "missing nosniff",
      "X-Content-Type-Options: nosniff",
    );
    chk(
      5,
      !!H["referrer-policy"],
      "LOW",
      "Referrer-Policy",
      "missing",
      "Referrer-Policy: strict-origin-when-cross-origin",
    );
    const acao = H["access-control-allow-origin"],
      cred = String(H["access-control-allow-credentials"]).toLowerCase() === "true";
    chk(
      10,
      !(acao === "*" && cred),
      "HIGH",
      "CORS",
      "Access-Control-Allow-Origin: * together with credentials (browsers reject it, and it signals a reflective-origin misconfiguration)",
      "allow an explicit origin list",
    );
    chk(
      5,
      acao !== "*",
      "LOW",
      "CORS",
      "wildcard origin: any site can read responses",
      "restrict to trusted origins",
    );
    const banner = [H.server, H["x-powered-by"]].filter(Boolean).join(" ");
    chk(
      5,
      !/\d+\.\d+/.test(banner),
      "LOW",
      "Server / X-Powered-By",
      `version disclosure: ${banner}`,
      "remove or genericise banners",
    );
    const cookies = [].concat(H["set-cookie"] || []);
    cookies.forEach((c) => {
      const n = c.split("=")[0];
      chk(4, /;\s*secure/i.test(c), "HIGH", `Cookie ${n}`, "missing Secure", "add Secure");
      chk(
        4,
        /;\s*httponly/i.test(c) || !/^(sid|session|token|auth)/i.test(n),
        "HIGH",
        `Cookie ${n}`,
        "session cookie without HttpOnly",
        "add HttpOnly",
      );
      chk(
        3,
        /;\s*samesite=(lax|strict)/i.test(c),
        "MEDIUM",
        `Cookie ${n}`,
        "no SameSite=Lax/Strict (CSRF)",
        "add SameSite=Lax",
      );
    });
    const pct = Math.round((got / max) * 100);
    return {
      scorePct: pct,
      grade: pct >= 90 ? "A" : pct >= 80 ? "B" : pct >= 65 ? "C" : pct >= 50 ? "D" : "F",
      findings: F.sort(
        (a, b) =>
          ["HIGH", "MEDIUM", "LOW"].indexOf(a.severity) -
          ["HIGH", "MEDIUM", "LOW"].indexOf(b.severity),
      ),
      cookiesChecked: cookies.length,
      note: "Headers are one layer: they reduce impact but do not fix vulnerable code.",
    };
  },
});
