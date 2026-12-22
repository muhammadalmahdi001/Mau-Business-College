import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { prisma } from "./prisma.js";

export type ApiPermissionOperation = {
  key: string;
  method: string;
  resource: string;
  path: string;
  summary: string;
};

type Contract = {
  paths: Record<
    string,
    Record<string, { "x-guard"?: string; security?: unknown[]; summary?: string }>
  >;
};

let operationCatalog: ApiPermissionOperation[] | null = null;
let operationMatchers: Map<string, Array<ApiPermissionOperation & { matcher: RegExp }>> | null = null;
let operationKeys: Set<string> | null = null;

function resourceForPath(path: string): string | null {
  const match = path.split("?")[0].match(/^\/api\/([a-z0-9-]+)(?:\/|$)/i);
  return match?.[1].toLowerCase() ?? null;
}

export function apiPermissionKey(method: string, path: string): string | null {
  const normalizedPath = path.split("?")[0].replace(/\/+$/, "");
  const resource = resourceForPath(normalizedPath);
  if (!resource) return null;
  if (!operationMatchers) {
    operationMatchers = new Map();
    for (const operation of getApiPermissionCatalog()) {
      const key = `${operation.method}:${operation.resource}`;
      const candidates = operationMatchers.get(key) ?? [];
      candidates.push({
        ...operation,
        matcher: new RegExp(
          `^${operation.path
            .split("/")
            .map((segment) =>
              /^\{[^}]+\}$/.test(segment)
                ? "[^/]+"
                : segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
            )
            .join("/")}$`,
          "i",
        ),
      });
      operationMatchers.set(key, candidates);
    }
    for (const candidates of operationMatchers.values()) {
      candidates.sort(
        (a, b) =>
          b.path.split("/").filter((part) => !/^\{[^}]+\}$/.test(part)).length -
            a.path.split("/").filter((part) => !/^\{[^}]+\}$/.test(part)).length ||
          b.path.length - a.path.length,
      );
    }
  }
  return (
    operationMatchers
      .get(`${method.toUpperCase()}:${resource}`)
      ?.find((operation) => operation.matcher.test(normalizedPath))?.key ?? null
  );
}

export function getApiPermissionCatalog(): ApiPermissionOperation[] {
  if (operationCatalog) return operationCatalog;
  const contractPath = fileURLToPath(new URL("../../contracts/openapi.json", import.meta.url));
  const contract = JSON.parse(readFileSync(contractPath, "utf8")) as Contract;
  const operations = new Map<string, ApiPermissionOperation>();
  for (const [path, methods] of Object.entries(contract.paths)) {
    const resource = resourceForPath(path);
    if (!resource) continue;
    for (const [method, operation] of Object.entries(methods)) {
      if (operation["x-guard"] === "NONE" && !operation.security?.length) continue;
      const normalizedMethod = method.toUpperCase();
      const key = `${normalizedMethod}:${path}`;
      operations.set(key, {
        key,
        method: normalizedMethod,
        resource,
        path,
        summary: operation.summary ?? "",
      });
    }
  }
  operationCatalog = [...operations.values()].sort((a, b) =>
    `${a.resource}:${a.method}:${a.path}`.localeCompare(`${b.resource}:${b.method}:${b.path}`),
  );
  return operationCatalog;
}

export function isKnownApiPermission(key: string): boolean {
  operationKeys ??= new Set(getApiPermissionCatalog().map((operation) => operation.key));
  return operationKeys.has(key);
}

export async function deniedApiPermission(userId: string, method: string, path: string) {
  const key = apiPermissionKey(method, path);
  if (!key) return false;
  const override = await prisma.userAccessOverride.findUnique({
    where: { userId_scope_scopeKey: { userId, scope: "API_OPERATION", scopeKey: key } },
    select: { isAllowed: true },
  });
  return override !== null && !override.isAllowed;
}

export async function deniedUserPermission(userId: string, resourceType: string, action: string) {
  const override = await prisma.userAccessOverride.findUnique({
    where: {
      userId_scope_scopeKey: {
        userId,
        scope: "PERMISSION",
        scopeKey: `${resourceType}:${action}`,
      },
    },
    select: { isAllowed: true },
  });
  return override !== null && !override.isAllowed;
}
