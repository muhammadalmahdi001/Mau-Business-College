import { defineService } from "../../core/service";
/**
 * Honest registry of integrations that are NOT available. Every entry states why, what would unblock it and which service already covers the nearest honest alternative. This is deliberately static, reviewable data:
 * a feature that cannot be built truthfully (no documented public API, no written authorisation, no access to the real system) is listed here instead of being faked.
 */
const UNAVAILABLE = [
  {
    id: "regulator-portal-submission",
    name: "Automated submission to a regulator or awarding-body portal",
    reason:
      "No public, documented API has been supplied and no written authorisation exists to automate a login.",
    unblock:
      "A documented API or written permission naming a supported method (see POE-INT-021 and POE-INT-022).",
    alternative:
      "POE-CDACC-027 records every disclosure and OPS-005 produces the verifiable package for manual upload.",
  },
  {
    id: "national-id-verification",
    name: "Live national ID / registry verification",
    reason:
      "Requires a data-sharing agreement and credentials that are not part of this subsystem.",
    unblock: "Signed agreement plus an endpoint specification.",
    alternative:
      "POE-ID-011 checks the documented structure of an identifier without claiming it is registered.",
  },
  {
    id: "open-badges-clr",
    name: "Open Badges / Comprehensive Learner Record issuing",
    reason: "Not implemented; signing and hosting requirements have not been specified.",
    unblock: "Decision to issue badges plus issuer profile and hosting plan.",
    alternative: "POE-INT-018 produces xAPI statements, which are implemented.",
  },
  {
    id: "lti-launch",
    name: "LTI 1.3 tool launch",
    reason:
      "Needs the host LMS platform registration (issuer, client id, JWKS) that exists only after integration with the portal.",
    unblock: "Platform registration from the portal administrators.",
    alternative: "Token-based login through the HTTP server.",
  },
  {
    id: "sms-delivery",
    name: "SMS delivery",
    reason:
      "No gateway contract exists; the notifier hands messages to the host notification service.",
    unblock: "Gateway credentials via POE-SEC-023 and an adapter once a provider is chosen.",
    alternative: "POE-INT-007 reports host notification status.",
  },
] as const;
export default defineService<
  { id?: string },
  { unavailable: (typeof UNAVAILABLE)[number][] | (typeof UNAVAILABLE)[number] }
>({ code: "POE-INT-020", name: "Document unavailable integrations", roles: "any" }, ({ id }) => {
  if (!id) return { unavailable: [...UNAVAILABLE] };
  const hit = UNAVAILABLE.find((u) => u.id === id);
  if (!hit) throw Object.assign(new Error(`no such entry '${id}'`), { status: 404 });
  return { unavailable: hit };
});
