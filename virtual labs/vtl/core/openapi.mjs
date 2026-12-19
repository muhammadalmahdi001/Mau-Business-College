// Generates an OpenAPI 3.0 document straight from the service registry (single source of truth => cannot drift).
export function buildOpenApi(registry, { baseUrl = "/api/v1", version = "2.0.0-batch2" } = {}) {
  const paths = {
    "/health": { get: { summary: "Liveness", responses: { 200: { description: "ok" } } } },
    "/auth/login": {
      post: {
        summary: "Development login",
        responses: { 200: { description: "token" }, 401: { description: "bad credentials" } },
      },
    },
    "/portal/sso/exchange": {
      post: {
        summary: "Exchange a portal-issued HS256 JWT for a VTL token",
        responses: {
          200: { description: "token" },
          401: { description: "invalid JWT" },
          403: { description: "role not mapped" },
        },
      },
    },
    "/portal/events": {
      get: {
        summary: "Signed pull of domain events (?after=seq)",
        responses: { 200: { description: "events" }, 401: { description: "bad signature" } },
      },
    },
    "/portal/ack": {
      post: {
        summary: "Signed acknowledgement of an outbox message",
        responses: { 200: { description: "acked" } },
      },
    },
    "/portal/roster": {
      post: {
        summary: "Signed roster sync from the portal",
        responses: { 200: { description: "accepted" } },
      },
    },
    "/register": {
      get: {
        summary: "Evidence-derived feature register",
        responses: { 200: { description: "register" } },
      },
    },
    "/system/status": {
      get: {
        summary: "Autopilot, events, audit-chain status (trainer/admin)",
        responses: { 200: { description: "status" } },
      },
    },
  };
  const schemas = {};
  for (const m of registry.values()) {
    const props = Object.fromEntries(
      m.fields.map((f) => [
        f.name,
        {
          type: f.type === "number" ? "number" : f.type === "json" ? "object" : "string",
          default: f.default,
          description: f.label,
        },
      ]),
    );
    schemas[m.id] = { type: "object", properties: props };
    paths[`/services/${m.id}/run`] = {
      post: {
        tags: [m.lab],
        summary: m.title,
        description: m.summary + (m.partial ? ` LIMITATION: ${m.partial}` : ""),
        "x-min-role": m.actor,
        "x-autopilot": m.auto?.every || null,
        requestBody: {
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: { input: { $ref: `#/components/schemas/${m.id}` } },
              },
            },
          },
        },
        responses: {
          200: { description: "result" },
          403: { description: "role" },
          422: { description: "validation" },
          429: { description: "rate limited" },
        },
      },
    };
  }
  return {
    openapi: "3.0.3",
    info: {
      title: "Virtual Technology Lab",
      version,
      description:
        "Subsystem of the college portal. Identity is delegated to the portal (JWT exchange); official grades remain portal-owned.",
    },
    servers: [{ url: baseUrl }],
    components: { securitySchemes: { bearer: { type: "http", scheme: "bearer" } }, schemas },
    security: [{ bearer: [] }],
    paths,
  };
}
