import { defineService } from "../../core/service";
import { CONTRACT_SCHEMAS } from "../../contracts.generated";
/**
 * Documented API contracts: builds an OpenAPI 3.1 document from the LIVE service registry — every service is one POST path with its code, name and the roles that may call it — and attaches the request/response JSON Schemas generated
 * from each service's TypeScript types (tools/gen-contracts.mjs) when present. The caller sees only services their roles can call, so the document is also an accurate map of what that user may do. Standard error responses
 * are documented once and referenced.
 */
export default defineService<{ baseUrl?: string; includeAll?: boolean }, Record<string, unknown>>(
  { code: "POE-INT-011", name: "Use documented API contracts", roles: "any" },
  ({ baseUrl = "/api/poe", includeAll }, ctx) => {
    const rt = ctx.rt;
    const services = Object.values(rt?.services ?? {})
      .map((x) => ({ code: x.meta.code, name: x.meta.name, roles: x.meta.roles }))
      .sort((a, b) => a.code.localeCompare(b.code));
    const mine = new Set<string>(ctx.actor.roles);
    const paths: Record<string, unknown> = {};
    const tags = new Set<string>();
    for (const s of services) {
      const roles = s.roles === "any" ? null : (s.roles as string[]);
      if (!includeAll && roles && !roles.some((r) => mine.has(r))) continue;
      const ns = s.code.split("-")[1];
      tags.add(ns);
      const sch = CONTRACT_SCHEMAS[s.code];
      paths[`/services/${s.code}`] = {
        post: {
          operationId: s.code.replace(/-/g, "_"),
          summary: s.name,
          tags: [ns],
          description: roles
            ? `Allowed roles: ${roles.join(", ")}.`
            : "Any authenticated user (object-level checks still apply).",
          "x-roles": roles ?? "any",
          requestBody: {
            required: true,
            content: { "application/json": { schema: sch?.input ?? { type: "object" } } },
          },
          responses: {
            "200": {
              description: "The service result, wrapped as { data }",
              content: {
                "application/json": {
                  schema: { type: "object", properties: { data: sch?.output ?? {} } },
                },
              },
            },
            "400": { $ref: "#/components/responses/Error" },
            "401": { $ref: "#/components/responses/Error" },
            "403": { $ref: "#/components/responses/Error" },
            "404": { $ref: "#/components/responses/Error" },
            "409": { $ref: "#/components/responses/Error" },
            "422": { $ref: "#/components/responses/Error" },
            "429": { $ref: "#/components/responses/Error" },
          },
        },
      };
    }
    return {
      openapi: "3.1.0",
      info: {
        title: "Portfolio of Evidence subsystem API",
        version: "0.1.0-batch5",
        description:
          "Every operation is a service call. Roles are enforced on the server; object-level access is enforced inside each service.",
      },
      servers: [{ url: baseUrl }],
      tags: [...tags].sort().map((name) => ({ name })),
      paths,
      components: {
        securitySchemes: { bearer: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
        responses: {
          Error: {
            description: "Error",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["error"],
                  properties: {
                    error: { type: "string" },
                    message: { type: "string" },
                    details: {},
                  },
                },
              },
            },
          },
        },
      },
      security: [{ bearer: [] }],
      "x-serviceCount": Object.keys(paths).length,
    };
  },
);
