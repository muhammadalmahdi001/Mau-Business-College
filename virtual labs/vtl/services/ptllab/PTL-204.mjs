import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
const httpDate = (d) => d.toUTCString();
export default svc({
  id: "PTL-204",
  lab: "PTLLAB",
  title:
    "API deprecation & sunset auditor: Deprecation / Sunset headers (RFC 8594), client usage and migration risk",
  summary:
    "For each API version or endpoint with a deprecation and sunset plan, generates the correct Deprecation and Sunset response headers and a Link to the successor, computes the status at the chosen date (active, deprecated, sunset-imminent, past sunset), joins real call counts by client to show who is still using what is about to disappear and flags notice periods shorter than the minimum.",
  actor: "admin",
  fields: [
    f("asOf", "text", "2026-10-30"),
    f("minNoticeDays", "number", 180),
    f("endpoints", "json", [
      {
        route: "GET /api/v1/services",
        deprecated: "2026-03-01",
        sunset: "2027-03-01",
        successor: "/api/v2/services",
      },
      {
        route: "POST /api/v1/portal/roster-legacy",
        deprecated: "2026-09-01",
        sunset: "2026-11-15",
        successor: "/api/v1/portal/roster",
      },
      { route: "GET /api/v1/health", deprecated: null, sunset: null },
      {
        route: "GET /api/v1/old-report",
        deprecated: "2026-01-01",
        sunset: "2026-10-01",
        successor: "/api/v1/reports",
      },
    ]),
    f("usage", "json", [
      { route: "GET /api/v1/services", client: "portal-core", calls30d: 12000 },
      { route: "POST /api/v1/portal/roster-legacy", client: "hr-sync", calls30d: 900 },
      { route: "POST /api/v1/portal/roster-legacy", client: "portal-core", calls30d: 40 },
      { route: "GET /api/v1/old-report", client: "finance-dash", calls30d: 15 },
    ]),
  ],
  run(i) {
    const at = new Date(i.asOf + "T00:00:00Z");
    need(
      !isNaN(at) && Array.isArray(i.endpoints) && i.endpoints.length && i.minNoticeDays >= 0,
      "valid date, endpoints[]",
    );
    const rows = i.endpoints.map((e) => {
      const dep = e.deprecated ? new Date(e.deprecated + "T00:00:00Z") : null,
        sun = e.sunset ? new Date(e.sunset + "T00:00:00Z") : null;
      if (dep) need(!isNaN(dep), `${e.route}: bad deprecated date`);
      if (sun)
        need(
          !isNaN(sun) && (!dep || sun >= dep),
          `${e.route}: sunset must be on/after deprecation`,
        );
      const left = sun ? Math.ceil((sun - at) / 864e5) : null,
        notice = dep && sun ? Math.round((sun - dep) / 864e5) : null,
        status = !dep
          ? "ACTIVE"
          : sun && at >= sun
            ? "PAST SUNSET (must return 410 Gone)"
            : sun && left <= 30
              ? "SUNSET IMMINENT"
              : at >= dep
                ? "DEPRECATED"
                : "ANNOUNCED",
        users = i.usage.filter((u) => u.route === e.route).sort((a, b) => b.calls30d - a.calls30d),
        headers = {};
      if (dep && at >= dep) headers.Deprecation = `@${Math.floor(dep.getTime() / 1000)}`;
      if (sun) headers.Sunset = httpDate(sun);
      if (e.successor) headers.Link = `<${e.successor}>; rel="successor-version"`;
      return {
        route: e.route,
        status,
        daysToSunset: left,
        noticeGivenDays: notice,
        noticeTooShort: notice !== null && notice < i.minNoticeDays,
        headersToSend: headers,
        stillCalledBy: users.map((u) => `${u.client} (${u.calls30d}/30d)`),
        migrationRisk:
          status.startsWith("PAST") || status === "SUNSET IMMINENT"
            ? users.length
              ? "HIGH: live clients will break"
              : "low: no recorded callers"
            : users.length && status !== "ACTIVE"
              ? "medium"
              : "none",
        response: status.startsWith("PAST")
          ? "410 Gone with a Link to the successor"
          : "normal response plus the headers",
      };
    });
    return {
      asOf: i.asOf,
      endpoints: rows,
      pastSunsetStillCalled: rows
        .filter((r) => r.status.startsWith("PAST") && r.stillCalledBy.length)
        .map((r) => r.route),
      noticeProblems: rows
        .filter((r) => r.noticeTooShort)
        .map(
          (r) => `${r.route}: only ${r.noticeGivenDays} days notice (minimum ${i.minNoticeDays})`,
        ),
      clientsToContact: [
        ...new Set(
          rows
            .filter(
              (r) => r.migrationRisk !== "none" && r.migrationRisk !== "low: no recorded callers",
            )
            .flatMap((r) => r.stillCalledBy.map((s) => s.split(" ")[0])),
        ),
      ],
      note: "Deprecation is an announcement, sunset is removal: keep both headers on every response until removal, and contact the heaviest remaining callers directly.",
    };
  },
});
