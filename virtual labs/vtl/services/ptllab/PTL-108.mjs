import { svc, f } from "../../core/define.mjs";
export default svc({
  id: "PTL-108",
  lab: "PTLLAB",
  title: "Integration readiness audit: secrets, base path, CORS, roles and endpoints",
  summary:
    "Inspects the running configuration against what a portal integration needs: strong distinct secrets, production flags, base-path mounting, CORS origin, autopilot state, role-map coverage and the signed endpoint list, returning a pass/warn/fail checklist with the exact environment variable to set.",
  actor: "admin",
  stateful: true,
  fields: [
    f("portalUrl", "text", ""),
    f("expectProduction", "text", "no", "yes | no", ["yes", "no"]),
  ],
  auto: { every: "1d", input: {} },
  run(i, ctx) {
    const E = process.env,
      rows = [],
      add = (check, status, detail, fix) =>
        rows.push({ check, status, detail, ...(fix ? { fix } : {}) }),
      weak = (s) => !s || s.length < 32 || /dev-secret|change-me|password|secret$/i.test(s),
      main = E.VTL_SECRET,
      portal = E.VTL_PORTAL_SECRET,
      jwt = E.VTL_PORTAL_JWT_SECRET;
    add(
      "VTL_SECRET (session tokens)",
      weak(main) ? (i.expectProduction === "yes" ? "FAIL" : "WARN") : "PASS",
      weak(main) ? "default or weak (< 32 chars)" : `${main.length} chars`,
      "export VTL_SECRET=$(openssl rand -hex 32)",
    );
    add(
      "VTL_PORTAL_SECRET (signed requests)",
      !portal ? "WARN" : weak(portal) ? "FAIL" : "PASS",
      !portal
        ? "not set: falls back to VTL_SECRET (share a distinct secret with the portal)"
        : `${portal.length} chars`,
      "export VTL_PORTAL_SECRET=<shared with portal>",
    );
    add(
      "VTL_PORTAL_JWT_SECRET (SSO tokens)",
      !jwt ? "WARN" : weak(jwt) ? "FAIL" : "PASS",
      !jwt ? "not set: falls back to VTL_SECRET" : `${jwt.length} chars`,
      "export VTL_PORTAL_JWT_SECRET=<portal signing key>",
    );
    if (main && portal && main === portal)
      add(
        "secrets are distinct",
        "WARN",
        "session and portal secrets are identical: a leak of one compromises both",
        "use separate values",
      );
    add(
      "Issuer / audience pinning",
      E.VTL_PORTAL_ISSUER && E.VTL_PORTAL_AUDIENCE ? "PASS" : "WARN",
      `issuer=${E.VTL_PORTAL_ISSUER || "(any)"} audience=${E.VTL_PORTAL_AUDIENCE || "(any)"}`,
      "export VTL_PORTAL_ISSUER=... VTL_PORTAL_AUDIENCE=vtl",
    );
    add(
      "NODE_ENV",
      i.expectProduction === "yes" && E.NODE_ENV !== "production" ? "FAIL" : "PASS",
      E.NODE_ENV || "(unset)",
    );
    add(
      "Base path mounting",
      E.VTL_BASE_PATH ? "PASS" : "INFO",
      E.VTL_BASE_PATH || "served at /: set VTL_BASE_PATH=/vtl to mount under the portal domain",
    );
    add(
      "CORS",
      E.VTL_CORS_ORIGIN ? (E.VTL_CORS_ORIGIN === "*" ? "WARN" : "PASS") : "INFO",
      E.VTL_CORS_ORIGIN ||
        "disabled (same-origin only: correct when reverse-proxied under the portal)",
      E.VTL_CORS_ORIGIN === "*" ? "restrict to the portal origin" : undefined,
    );
    const jobs = [...ctx.registry.values()].filter((m) => m.auto);
    add(
      "Autopilot",
      E.VTL_AUTOPILOT === "off" ? "WARN" : "PASS",
      E.VTL_AUTOPILOT === "off"
        ? "disabled: no automatic operation"
        : `${jobs.length} jobs registered`,
      "unset VTL_AUTOPILOT",
    );
    add(
      "Portal roster received",
      ctx.sys.get("directory") ? "PASS" : "INFO",
      ctx.sys.get("directory")
        ? `version ${ctx.sys.get("directory").version}, ${Object.keys(ctx.sys.get("directory").users).length} users`
        : "none yet: portal should POST /api/v1/portal/roster",
    );
    const audit = ctx.store.verifyAudit();
    add(
      "Audit chain",
      audit.ok ? "PASS" : "FAIL",
      audit.ok ? `${audit.entries} entries intact` : `${audit.reason} at line ${audit.brokenAt}`,
    );
    if (i.portalUrl)
      add(
        "Portal URL",
        /^https:\/\//.test(i.portalUrl) ? "PASS" : "FAIL",
        i.portalUrl,
        "portal push must use https",
      );
    const count = (s) => rows.filter((r) => r.status === s).length;
    return {
      ready: count("FAIL") === 0,
      summary: {
        pass: count("PASS"),
        warn: count("WARN"),
        fail: count("FAIL"),
        info: count("INFO"),
      },
      checks: rows,
      endpointsForPortal: [
        "GET  /api/v1/portal/events?after=N (signed)",
        "POST /api/v1/portal/ack (signed)",
        "POST /api/v1/portal/roster (signed)",
        "POST /api/v1/portal/sso/exchange (portal JWT)",
        "GET  /api/v1/openapi.json",
        "GET  /api/v1/health",
      ],
    };
  },
});
