import { getLabConnection } from "../integration/lab-config.js"; // A22 (DEV006)
import type { RepositoryStatus } from "../lib/repositories/federated.js";
import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { federatedLibrarySearch } from "../lib/repositories/federated.js";
import { dependencySnapshot } from "../lib/dependency-health.js";
import { levelMessage, overallLevel, vblLevel } from "../lib/integration-admin-rules.js";

// AD031 — Integration Centre. Per-integration status pages already existed
// (library's /library/repository-status, KUCCPS's own batch history) but
// there was no single view an ICT admin could check for "what's connected,
// what last ran, is anything failing" across the institution. This endpoint
// aggregates those real, existing sources — it introduces no new external
// connectors of its own, just a unified read of what's already there.
export const integrationsRouter = Router();

integrationsRouter.get(
  "/status",
  requireAuth,
  requireRole("ICT_ADMIN", "SUPER_ADMIN"),
  async (_req: AuthedRequest, res) => {
    // A20 (ADM013): each source is read on its own, so one failing source no longer turns the whole page into an error.
    const degraded: string[] = [];
    const safe = async <T>(name: string, fn: () => Promise<T>, fallback: T): Promise<T> => {
      try {
        return await fn();
      } catch {
        degraded.push(name);
        return fallback;
      }
    };
    const [
      libraryStatuses,
      lastKuccpsExport,
      lastKuccpsImport,
      lastDataImport,
      dataImportCount,
      vblPending,
      vblFailed,
      vblDead,
      vblLastSent,
      vblLastReceived,
    ] = await Promise.all([
      safe(
        "digital library",
        () => federatedLibrarySearch("").then((r) => r.statuses),
        [] as RepositoryStatus[],
      ),
      safe(
        "KUCCPS export",
        () => prisma.kuccpsExportBatch.findFirst({ orderBy: { createdAt: "desc" } }),
        null,
      ),
      safe(
        "KUCCPS import",
        () => prisma.kuccpsImportBatch.findFirst({ orderBy: { createdAt: "desc" } }),
        null,
      ),
      safe(
        "bulk data tools",
        () => prisma.dataImportSession.findFirst({ orderBy: { createdAt: "desc" } }),
        null,
      ),
      safe("bulk data tools count", () => prisma.dataImportSession.count(), 0),
      safe("virtual lab", () => prisma.integrationEvent.count({ where: { status: "PENDING" } }), 0),
      safe("virtual lab", () => prisma.integrationEvent.count({ where: { status: "FAILED" } }), 0),
      safe(
        "virtual lab",
        () => prisma.integrationEvent.count({ where: { status: "DEAD_LETTER" } }),
        0,
      ),
      safe(
        "virtual lab",
        () =>
          prisma.integrationEvent.findFirst({
            where: { direction: "PORTAL_TO_VBL", status: "SENT" },
            orderBy: { processedAt: "desc" },
          }),
        null,
      ),
      safe(
        "virtual lab",
        () =>
          prisma.integrationEvent.findFirst({
            where: { direction: "VBL_TO_PORTAL" },
            orderBy: { createdAt: "desc" },
          }),
        null,
      ),
    ]);
    const vblConfigured = Boolean(
      (await getLabConnection()).url &&
        process.env.PORTAL_WEBHOOK_SECRET &&
        process.env.PORTAL_SSO_SECRET,
    ); // same test as /api/integration/v1/health
    const virtualLab = {
      configured: vblConfigured,
      pendingEvents: vblPending,
      failedEvents: vblFailed,
      deadLetterEvents: vblDead,
      lastSentToLab: vblLastSent?.processedAt ?? null,
      lastReceivedFromLab: vblLastReceived?.createdAt ?? null,
      level: vblLevel({
        configured: vblConfigured,
        pending: vblPending,
        failed: vblFailed,
        deadLetter: vblDead,
      }),
    };

    // Configuration presence only — never expose the secret values
    // themselves, just whether the institution has set them.
    const mpesaConfigured = Boolean(
      process.env.DARAJA_CONSUMER_KEY &&
        process.env.DARAJA_CONSUMER_SECRET &&
        process.env.DARAJA_SHORTCODE,
    );
    const aiConfigured = Boolean(process.env.ANTHROPIC_API_KEY);

    res.json({
      digitalLibrary: {
        configuredRepositories: libraryStatuses.filter((s) => s.configured).length,
        totalRepositories: libraryStatuses.length,
        repositories: libraryStatuses,
      },
      kuccps: {
        lastExport: lastKuccpsExport
          ? {
              at: lastKuccpsExport.createdAt,
              recordCount: lastKuccpsExport.recordCount,
              status: lastKuccpsExport.status,
            }
          : null,
        lastImport: lastKuccpsImport
          ? {
              at: lastKuccpsImport.createdAt,
              recordCount: lastKuccpsImport.recordCount,
              matchedCount: lastKuccpsImport.matchedCount,
            }
          : null,
      },
      bulkDataTools: {
        totalImportSessions: dataImportCount,
        lastImport: lastDataImport
          ? {
              at: lastDataImport.createdAt,
              type: lastDataImport.importType,
              status: lastDataImport.status,
              successRows: lastDataImport.successRows,
              errorRows: lastDataImport.errorRows,
            }
          : null,
      },
      payments: { mpesaConfigured },
      ai: { anthropicApiConfigured: aiConfigured },
      virtualLab,
      dependencies: dependencySnapshot(), // A20 (PERF030): outcomes of outbound calls since this process started
      health: (() => {
        const failing = dependencySnapshot()
          .filter((d) => d.level === "failing")
          .map((d) => `${d.name} (failing)`);
        const unreadable = [...new Set(degraded)];
        const all = [...unreadable, ...failing];
        const level = overallLevel(
          [virtualLab.level, ...(failing.length ? ["attention" as const] : [])],
          all,
        );
        return { level, message: levelMessage(level, all), degraded: all };
      })(),
    });
  },
);
