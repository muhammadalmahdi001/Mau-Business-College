// A42 ACC014 — accessible authentication (WCAG 3.3.8): sign-in must not depend on remembering or transcribing, puzzles, or blocked paste. Audits the sign-in and sign-up source for paste blocking, missing autocomplete hints for password managers, and CAPTCHAs without an alternative.
import { authFindings } from "./a42-acc-rules.js";
import { sourceFile, sourceAvailable, mustViewA11y, type Actor } from "./a42-kit.js";
const PAGES = [
  "pages/Login.tsx",
  "pages/Admissions.tsx",
  "pages/ForgotPassword.tsx",
  "pages/ChangePassword.tsx",
  "pages/AcceptInvitation.tsx",
  "pages/AccountSecurity.tsx",
];
export function audit(actor: Actor) {
  mustViewA11y(actor);
  if (!sourceAvailable())
    return {
      available: false,
      pages: [],
      note: "The React source is not deployed beside the API here.",
    };
  const pages = PAGES.map((p) => {
    const s = sourceFile(p);
    return s == null
      ? { page: p, found: false, findings: [] }
      : { page: p, found: true, findings: authFindings(p, s) };
  });
  const login = sourceFile("pages/Login.tsx") ?? "";
  return {
    available: true,
    pages,
    methods: {
      passwordManagerFriendly: /autoComplete=["']current-password["']/.test(login),
      oneTimeCodeAutofill: /one-time-code/.test(login),
      recoveryCodes: /recovery/i.test(login),
      noCaptcha: !/captcha/i.test(login),
    },
    findings: pages.reduce((n, p) => n + p.findings.length, 0),
    note: "Source audit of the sign-in forms; it does not exercise a password manager.",
  };
}
