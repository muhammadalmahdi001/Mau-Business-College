// A36 FIL — mounted at /api/registry-fil. Thin wrappers: each endpoint calls exactly one FIL service (the services own every permission check).
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import {
  scanAsset,
  scanHistory,
  rescanPending,
  quarantineList,
} from "../lib/malware-scan-service.js";
import {
  setGlobalQuota,
  clearGlobalQuota,
  globalQuotaStatus,
} from "../lib/file-global-quota-service.js";
import {
  setUserQuota,
  clearUserQuota,
  userQuotaStatus,
  listUserQuotas,
} from "../lib/file-user-quota-service.js";
import {
  setCourseQuota,
  clearCourseQuota,
  courseQuotaStatus,
} from "../lib/file-course-quota-service.js";
import { getMetadata, updateMetadata, tagCloud } from "../lib/file-metadata-service.js";
import { listVersions, restoreVersion } from "../lib/file-versioning-service.js";
import { replaceFile, replacementHistory } from "../lib/file-replacement-history-service.js";
import { duplicatesOf, duplicateReport } from "../lib/duplicate-file-service.js";
import { searchFiles } from "../lib/file-search-service.js";
import {
  setCategory,
  setCategoryBulk,
  categoryCounts,
} from "../lib/file-categorization-service.js";
import {
  createFolder,
  renameFolder,
  moveFolder,
  deleteFolder,
  folderTree,
  fileIntoFolder,
  folderContents,
} from "../lib/file-folder-service.js";
import { checkBatch, finishBatch } from "../lib/bulk-file-upload-service.js";
import { bulkDownload } from "../lib/bulk-file-download-service.js";
import {
  savePolicy,
  listPolicies,
  removePolicy,
  applyRetention,
  retentionSweep,
} from "../lib/file-retention-service.js";
import { archiveFile, unarchiveFile, archivedFiles } from "../lib/file-archival-service.js";
import {
  requestDeletion,
  pendingRequests,
  myRequests,
  decideDeletion,
  cancelRequest,
} from "../lib/file-deletion-approval-service.js";
import { recoverFile, recoveryBin, purgeSweep } from "../lib/file-recovery-service.js";
import {
  collegeUsageReport,
  courseUsageReport,
  myUsageReport,
} from "../lib/storage-usage-report-service.js";
import { checkIntegrity, runIntegrity, integrityReport } from "../lib/file-integrity-service.js";
import { restrictAsExamFile, listExamFiles } from "../lib/exam-file-storage-service.js";
import { fileTrail, searchAccessLog, myFileActivity } from "../lib/file-access-log-service.js";
import { FILE_ADMIN, assetOf, mayManage } from "../lib/file-core.js";
import { fail } from "../lib/a35-kit.js";

export const registryFilRouter = Router();
const any: readonly string[] = [];
const none = z.object({}).passthrough();
// FIL005 scanning
ep(
  registryFilRouter,
  "post",
  "/scan/:id",
  any,
  none,
  async ({ id, actor }) => {
    const a = await assetOf(id);
    if (!(await mayManage(actor, a))) return fail(403, "You can't scan this file.");
    return scanAsset(id, actor.id);
  },
  200,
);
ep(registryFilRouter, "get", "/scan/:id/history", any, null, async ({ id, actor }) => {
  const a = await assetOf(id);
  if (!(await mayManage(actor, a))) return fail(403, "Not allowed.");
  return scanHistory(id);
});
ep(
  registryFilRouter,
  "post",
  "/scan-pending",
  any,
  z.object({ limit: z.number().int().min(1).max(200).default(50) }),
  ({ body, actor }) => rescanPending(actor, body.limit),
  200,
);
ep(registryFilRouter, "get", "/quarantine", ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER"], null, () =>
  quarantineList(),
);
// FIL006/007/008 quotas
ep(
  registryFilRouter,
  "post",
  "/quota/global",
  any,
  z.object({ maxMb: z.number().int() }),
  ({ body, actor }) => setGlobalQuota(actor, body.maxMb),
  200,
);
ep(
  registryFilRouter,
  "post",
  "/quota/global/clear",
  any,
  none,
  ({ actor }) => clearGlobalQuota(actor),
  200,
);
ep(registryFilRouter, "get", "/quota/global", any, null, () => globalQuotaStatus());
ep(
  registryFilRouter,
  "post",
  "/quota/user",
  any,
  z.object({ userId: z.string().nullish(), maxMb: z.number().int() }),
  ({ body, actor }) => setUserQuota(actor, body.userId ?? null, body.maxMb),
  200,
);
ep(
  registryFilRouter,
  "post",
  "/quota/user/clear",
  any,
  z.object({ userId: z.string().nullish() }),
  ({ body, actor }) => clearUserQuota(actor, body.userId ?? null),
  200,
);
ep(registryFilRouter, "get", "/quota/user/status", any, null, ({ actor, q }) =>
  userQuotaStatus(actor, q("userId")),
);
ep(registryFilRouter, "get", "/quota/user", any, null, ({ actor }) => listUserQuotas(actor));
ep(
  registryFilRouter,
  "post",
  "/quota/course/:id",
  any,
  z.object({ maxMb: z.number().int() }),
  ({ id, body, actor }) => setCourseQuota(actor, id, body.maxMb),
  200,
);
ep(
  registryFilRouter,
  "post",
  "/quota/course/:id/clear",
  any,
  none,
  ({ id, actor }) => clearCourseQuota(actor, id),
  200,
);
ep(registryFilRouter, "get", "/quota/course/:id", any, null, ({ id, actor }) =>
  courseQuotaStatus(actor, id),
);
// FIL010 metadata, FIL020 categories
ep(registryFilRouter, "get", "/meta/:id", any, null, ({ id, actor }) => getMetadata(actor, id));
ep(
  registryFilRouter,
  "put",
  "/meta/:id",
  any,
  z.object({
    title: z.string().nullish(),
    description: z.string().nullish(),
    tags: z.array(z.string()).optional(),
    sensitivity: z.string().optional(),
  }),
  ({ id, body, actor }) =>
    updateMetadata(actor, id, {
      title: body.title,
      description: body.description,
      tags: body.tags,
      sensitivity: body.sensitivity,
    }),
);
ep(registryFilRouter, "get", "/tags", any, null, ({ actor }) => tagCloud(actor));
ep(
  registryFilRouter,
  "post",
  "/category/:id",
  any,
  z.object({ category: z.string() }),
  ({ id, body, actor }) => setCategory(actor, id, body.category),
  200,
);
ep(
  registryFilRouter,
  "post",
  "/category-bulk",
  any,
  z.object({ assetIds: z.array(z.string()).min(1).max(100), category: z.string() }),
  ({ body, actor }) => setCategoryBulk(actor, body.assetIds, body.category),
  200,
);
ep(registryFilRouter, "get", "/categories", any, null, ({ actor }) => categoryCounts(actor));
// FIL011/012 versions and replacement
ep(registryFilRouter, "get", "/versions/:id", any, null, ({ id, actor }) =>
  listVersions(actor, id),
);
ep(
  registryFilRouter,
  "post",
  "/versions/:id/restore",
  any,
  z.object({ versionNo: z.number().int().min(1) }),
  ({ id, body, actor }) => restoreVersion(actor, id, body.versionNo),
  200,
);
ep(
  registryFilRouter,
  "post",
  "/replace/:id",
  any,
  z.object({ withAssetId: z.string(), reason: z.string().min(3).max(300) }),
  ({ id, body, actor }) => replaceFile(actor, id, body.withAssetId, body.reason),
  200,
);
ep(registryFilRouter, "get", "/replacements/:id", any, null, ({ id, actor }) =>
  replacementHistory(actor, id),
);
// FIL018 duplicates, FIL019 search
ep(registryFilRouter, "get", "/duplicates/:id", any, null, async ({ id, actor }) => {
  const a = await assetOf(id);
  if (!(await mayManage(actor, a))) return fail(403, "Not allowed.");
  return duplicatesOf(id, actor);
});
ep(registryFilRouter, "get", "/duplicates", any, null, ({ actor, q }) =>
  duplicateReport(actor, q("courseId")),
);
ep(registryFilRouter, "get", "/search", any, null, ({ actor, q }) =>
  searchFiles(actor, q("q") ?? "", {
    includeArchived: q("includeArchived") === "true",
    page: Number(q("page")) || 1,
    courseId: q("courseId"),
  }),
);
// FIL021 folders
ep(
  registryFilRouter,
  "post",
  "/folders",
  any,
  z.object({ name: z.string(), parentId: z.string().nullish(), courseId: z.string().nullish() }),
  ({ body, actor }) => createFolder(actor, body.name, body.parentId ?? null, body.courseId ?? null),
);
ep(
  registryFilRouter,
  "put",
  "/folders/:id",
  any,
  z.object({ name: z.string() }),
  ({ id, body, actor }) => renameFolder(actor, id, body.name),
);
ep(
  registryFilRouter,
  "post",
  "/folders/:id/move",
  any,
  z.object({ parentId: z.string().nullish() }),
  ({ id, body, actor }) => moveFolder(actor, id, body.parentId ?? null),
  200,
);
ep(registryFilRouter, "delete", "/folders/:id", any, null, ({ id, actor }) =>
  deleteFolder(actor, id),
);
ep(registryFilRouter, "get", "/folders", any, null, ({ actor, q }) =>
  folderTree(actor, q("courseId")),
);
ep(registryFilRouter, "get", "/folders/:id/contents", any, null, ({ id, actor }) =>
  folderContents(actor, id),
);
ep(
  registryFilRouter,
  "post",
  "/file/:id/folder",
  any,
  z.object({ folderId: z.string().nullish() }),
  ({ id, body, actor }) => fileIntoFolder(actor, id, body.folderId ?? null),
  200,
);
// FIL022/023 bulk
ep(
  registryFilRouter,
  "post",
  "/bulk/check",
  any,
  z.object({
    courseId: z.string().nullish(),
    items: z
      .array(z.object({ name: z.string(), mimeType: z.string(), sizeBytes: z.number() }))
      .max(200),
  }),
  ({ body, actor }) => checkBatch(actor, body.items, body.courseId ?? null),
  200,
);
ep(
  registryFilRouter,
  "post",
  "/bulk/finish",
  any,
  z.object({
    assetIds: z.array(z.string()).min(1).max(50),
    folderId: z.string().nullish(),
    category: z.string().optional(),
    tags: z.array(z.string()).optional(),
  }),
  ({ body, actor }) =>
    finishBatch(actor, body.assetIds, {
      folderId: body.folderId === undefined ? undefined : body.folderId,
      category: body.category,
      tags: body.tags,
    }),
  200,
);
ep(
  registryFilRouter,
  "post",
  "/bulk/download",
  any,
  z.object({ ids: z.array(z.string()).min(1).max(200) }),
  ({ body, actor, req }) => bulkDownload(actor, body.ids, req.ip),
  200,
);
// FIL024 retention, FIL025 archive
ep(registryFilRouter, "get", "/retention/policies", any, null, () => listPolicies());
ep(
  registryFilRouter,
  "post",
  "/retention/policies",
  any,
  z.object({
    key: z.string(),
    label: z.string(),
    category: z.string().nullish(),
    retainDays: z.number().int(),
    action: z.string(),
    active: z.boolean().optional(),
  }),
  ({ body, actor }) => savePolicy(actor, body),
  200,
);
ep(
  registryFilRouter,
  "post",
  "/retention/policies/:id/remove",
  any,
  none,
  ({ id, actor }) => removePolicy(actor, id),
  200,
);
ep(
  registryFilRouter,
  "post",
  "/retention/apply/:id",
  any,
  none,
  async ({ id, actor }) => {
    const a = await assetOf(id);
    if (!(await mayManage(actor, a))) return fail(403, "Not allowed.");
    return (
      (await applyRetention(id)) ?? {
        applied: false,
        message: "No active policy matches this file's category.",
      }
    );
  },
  200,
);
ep(
  registryFilRouter,
  "post",
  "/retention/sweep",
  any,
  none,
  async ({ actor }) =>
    FILE_ADMIN.includes(actor.role)
      ? retentionSweep()
      : fail(403, "Only the ICT office can run the retention sweep."),
  200,
);
ep(
  registryFilRouter,
  "post",
  "/archive/:id",
  any,
  z.object({ reason: z.string().max(200).optional() }),
  ({ id, body, actor }) => archiveFile(actor, id, body.reason),
  200,
);
ep(
  registryFilRouter,
  "post",
  "/unarchive/:id",
  any,
  none,
  ({ id, actor }) => unarchiveFile(actor, id),
  200,
);
ep(registryFilRouter, "get", "/archived", any, null, ({ actor, q }) =>
  archivedFiles(actor, q("courseId")),
);
// FIL026 deletion approval, FIL027 recovery
ep(
  registryFilRouter,
  "post",
  "/deletion/request/:id",
  any,
  z.object({ reason: z.string() }),
  ({ id, body, actor }) => requestDeletion(actor, id, body.reason),
);
ep(registryFilRouter, "get", "/deletion/pending", any, null, ({ actor }) => pendingRequests(actor));
ep(registryFilRouter, "get", "/deletion/mine", any, null, ({ actor }) => myRequests(actor));
ep(
  registryFilRouter,
  "post",
  "/deletion/:id/decide",
  any,
  z.object({ approve: z.boolean(), note: z.string().max(300).optional() }),
  ({ id, body, actor }) => decideDeletion(actor, id, body.approve, body.note),
  200,
);
ep(
  registryFilRouter,
  "post",
  "/deletion/:id/cancel",
  any,
  none,
  ({ id, actor }) => cancelRequest(actor, id),
  200,
);
ep(
  registryFilRouter,
  "post",
  "/recover/:id",
  any,
  none,
  ({ id, actor }) => recoverFile(actor, id),
  200,
);
ep(registryFilRouter, "get", "/bin", any, null, ({ actor }) => recoveryBin(actor));
ep(
  registryFilRouter,
  "post",
  "/bin/purge",
  any,
  none,
  async ({ actor }) =>
    FILE_ADMIN.includes(actor.role)
      ? purgeSweep()
      : fail(403, "Only the ICT office can purge the bin."),
  200,
);
// FIL028 usage, FIL032 integrity
ep(registryFilRouter, "get", "/usage/college", any, null, ({ actor }) => collegeUsageReport(actor));
ep(registryFilRouter, "get", "/usage/course/:id", any, null, ({ id, actor }) =>
  courseUsageReport(actor, id),
);
ep(registryFilRouter, "get", "/usage/mine", any, null, ({ actor }) => myUsageReport(actor));
ep(
  registryFilRouter,
  "post",
  "/integrity/:id",
  any,
  none,
  async ({ id, actor }) => {
    const a = await assetOf(id);
    if (!(await mayManage(actor, a))) return fail(403, "Not allowed.");
    return checkIntegrity(id);
  },
  200,
);
ep(
  registryFilRouter,
  "post",
  "/integrity-run",
  any,
  z.object({ limit: z.number().int().min(1).max(200).default(50) }),
  ({ body, actor }) => runIntegrity(actor, body.limit),
  200,
);
ep(registryFilRouter, "get", "/integrity/failures", any, null, ({ actor }) =>
  integrityReport(actor),
);
// FIL034 exam files, FIL035 access log
ep(
  registryFilRouter,
  "post",
  "/exam/:id/restrict",
  any,
  z.object({ restrict: z.boolean().default(true) }),
  ({ id, body, actor }) => restrictAsExamFile(actor, id, body.restrict),
  200,
);
ep(registryFilRouter, "get", "/exam/files", any, null, ({ actor }) => listExamFiles(actor));
ep(registryFilRouter, "get", "/access-log/file/:id", any, null, ({ id, actor }) =>
  fileTrail(actor, id),
);
ep(registryFilRouter, "get", "/access-log/mine", any, null, ({ actor }) =>
  myFileActivity(actor.id),
);
ep(registryFilRouter, "get", "/access-log", any, null, ({ actor, q }) =>
  searchAccessLog(actor, {
    userId: q("userId"),
    action: q("action"),
    allowed: q("allowed") === undefined ? undefined : q("allowed") === "true",
    from: q("from"),
    to: q("to"),
  }),
);
