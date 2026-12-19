// A36 — file library (FIL005–FIL035): scanning, allowances, metadata, versions, folders, bulk, retention, archive, deletion approval, recovery, usage, integrity, exam files, access log.
import type { OpsConfig, OpsField } from "../../components/portal/OpsConsole";
const t = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField => ({
  name,
  label,
  type: "text",
  ...extra,
});
const n = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField => ({
  name,
  label,
  type: "number",
  ...extra,
});
const id = (label = "File ID") => t("id", label);
const opt = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField =>
  t(name, label, { optional: true, ...extra });
const CATS = [
  "lecture",
  "reading",
  "assessment",
  "assignment",
  "evidence",
  "admin",
  "exam",
  "other",
];
export const fileLibraryOps: OpsConfig = {
  base: "/registry-fil",
  sections: [
    {
      title: "Find and organise",
      code: "FIL010 · FIL019 · FIL020 · FIL021",
      actions: [
        {
          label: "Search files",
          method: "GET",
          path: "/search",
          help: "Words plus filters, e.g.  lab report kind:document cat:evidence tag:term1 from:2026-01-01 min:1",
          fields: [
            t("q", "Search"),
            opt("courseId", "Course ID"),
            {
              name: "includeArchived",
              label: "Include archived",
              type: "select",
              options: ["false", "true"],
              optional: true,
            },
          ],
        },
        { label: "File details", method: "GET", path: "/meta/:id", fields: [id()] },
        {
          label: "Edit details",
          method: "PUT",
          path: "/meta/:id",
          fields: [
            id(),
            opt("title", "Title"),
            opt("description", "Description"),
            { name: "tags", label: "Tags", type: "list", optional: true } as OpsField,
            {
              name: "sensitivity",
              label: "Sensitivity (office only)",
              type: "select",
              options: ["normal", "sensitive", "restricted_exam"],
              optional: true,
            },
          ],
        },
        {
          label: "Set category",
          method: "POST",
          path: "/category/:id",
          fields: [id(), { name: "category", label: "Category", type: "select", options: CATS }],
        },
        {
          label: "Set category for many",
          method: "POST",
          path: "/category-bulk",
          fields: [
            { name: "assetIds", label: "File IDs", type: "list" } as OpsField,
            { name: "category", label: "Category", type: "select", options: CATS },
          ],
        },
        { label: "Category counts", method: "GET", path: "/categories" },
        { label: "Tag cloud", method: "GET", path: "/tags" },
        {
          label: "New folder",
          method: "POST",
          path: "/folders",
          fields: [
            t("name", "Folder name"),
            opt("parentId", "Parent folder ID"),
            opt("courseId", "Course ID (shared course folder)"),
          ],
        },
        {
          label: "Rename folder",
          method: "PUT",
          path: "/folders/:id",
          fields: [id("Folder ID"), t("name", "New name")],
        },
        {
          label: "Move folder",
          method: "POST",
          path: "/folders/:id/move",
          fields: [id("Folder ID"), opt("parentId", "New parent ID (blank = top)")],
        },
        {
          label: "Delete empty folder",
          method: "DELETE",
          path: "/folders/:id",
          fields: [id("Folder ID")],
        },
        {
          label: "Folder tree",
          method: "GET",
          path: "/folders",
          fields: [opt("courseId", "Course ID")],
        },
        {
          label: "Open a folder",
          method: "GET",
          path: "/folders/:id/contents",
          fields: [id("Folder ID")],
        },
        {
          label: "File into folder",
          method: "POST",
          path: "/file/:id/folder",
          fields: [id(), opt("folderId", "Folder ID (blank = none)")],
        },
      ],
    },
    {
      title: "Bulk upload and download",
      code: "FIL022 · FIL023",
      actions: [
        {
          label: "Check a batch before uploading",
          method: "POST",
          path: "/bulk/check",
          help: 'Items example: [{"name":"week1.pdf","mimeType":"application/pdf","sizeBytes":120000}]',
          fields: [
            opt("courseId", "Course ID"),
            { name: "items", label: "Files (JSON)", type: "json" } as OpsField,
          ],
        },
        {
          label: "Finish a batch (file the uploads)",
          method: "POST",
          path: "/bulk/finish",
          fields: [
            { name: "assetIds", label: "Uploaded file IDs", type: "list" } as OpsField,
            opt("folderId", "Folder ID"),
            { name: "category", label: "Category", type: "select", options: CATS, optional: true },
            { name: "tags", label: "Tags", type: "list", optional: true } as OpsField,
          ],
        },
        {
          label: "Download many (signed links)",
          method: "POST",
          path: "/bulk/download",
          fields: [{ name: "ids", label: "File IDs", type: "list" } as OpsField],
        },
      ],
    },
    {
      title: "Versions and replacement",
      code: "FIL011 · FIL012",
      actions: [
        { label: "List versions", method: "GET", path: "/versions/:id", fields: [id()] },
        {
          label: "Restore a version",
          method: "POST",
          path: "/versions/:id/restore",
          fields: [id(), n("versionNo", "Version number")],
        },
        {
          label: "Replace with a new upload",
          method: "POST",
          path: "/replace/:id",
          help: "Upload the new content first (it becomes its own file), then give its ID here.",
          fields: [
            id("File to replace"),
            t("withAssetId", "New upload's file ID"),
            t("reason", "Why"),
          ],
        },
        { label: "Replacement history", method: "GET", path: "/replacements/:id", fields: [id()] },
      ],
    },
    {
      title: "Safety: scanning, duplicates, integrity",
      code: "FIL005 · FIL018 · FIL032",
      actions: [
        { label: "Scan a file now", method: "POST", path: "/scan/:id", fields: [id()] },
        { label: "Scan history", method: "GET", path: "/scan/:id/history", fields: [id()] },
        {
          label: "Re-scan pending/failed (ICT)",
          method: "POST",
          path: "/scan-pending",
          fields: [n("limit", "How many", { optional: true })],
        },
        { label: "Quarantined files", method: "GET", path: "/quarantine" },
        { label: "Duplicates of a file", method: "GET", path: "/duplicates/:id", fields: [id()] },
        {
          label: "Duplicate report",
          method: "GET",
          path: "/duplicates",
          fields: [opt("courseId", "Course ID")],
        },
        {
          label: "Check one file's integrity",
          method: "POST",
          path: "/integrity/:id",
          fields: [id()],
        },
        {
          label: "Run an integrity batch (ICT)",
          method: "POST",
          path: "/integrity-run",
          fields: [n("limit", "How many files", { optional: true })],
        },
        { label: "Integrity failures", method: "GET", path: "/integrity/failures" },
      ],
    },
    {
      title: "Allowances and usage",
      code: "FIL006 · FIL007 · FIL008 · FIL028",
      actions: [
        { label: "College allowance", method: "GET", path: "/quota/global" },
        {
          label: "Set college allowance (MB)",
          method: "POST",
          path: "/quota/global",
          fields: [n("maxMb", "MB")],
        },
        { label: "Remove college allowance", method: "POST", path: "/quota/global/clear" },
        {
          label: "My allowance",
          method: "GET",
          path: "/quota/user/status",
          fields: [opt("userId", "User ID (ICT only)")],
        },
        {
          label: "Set a user allowance (MB)",
          method: "POST",
          path: "/quota/user",
          help: "Leave the user blank to set the default for everyone.",
          fields: [opt("userId", "User ID"), n("maxMb", "MB")],
        },
        {
          label: "Remove a user allowance",
          method: "POST",
          path: "/quota/user/clear",
          fields: [opt("userId", "User ID")],
        },
        { label: "All user allowances", method: "GET", path: "/quota/user" },
        {
          label: "Course allowance",
          method: "GET",
          path: "/quota/course/:id",
          fields: [id("Course ID")],
        },
        {
          label: "Set course allowance (MB)",
          method: "POST",
          path: "/quota/course/:id",
          fields: [id("Course ID"), n("maxMb", "MB")],
        },
        {
          label: "Remove course allowance",
          method: "POST",
          path: "/quota/course/:id/clear",
          fields: [id("Course ID")],
        },
        { label: "College usage report", method: "GET", path: "/usage/college" },
        {
          label: "Course usage report",
          method: "GET",
          path: "/usage/course/:id",
          fields: [id("Course ID")],
        },
        { label: "My usage", method: "GET", path: "/usage/mine" },
      ],
    },
    {
      title: "Retention, archive, deletion",
      code: "FIL024 · FIL025 · FIL026 · FIL027",
      actions: [
        { label: "Retention policies", method: "GET", path: "/retention/policies" },
        {
          label: "Save a retention policy",
          method: "POST",
          path: "/retention/policies",
          fields: [
            t("key", "Key (a-z, 0-9, -)"),
            t("label", "Name"),
            { name: "category", label: "Category", type: "select", options: CATS, optional: true },
            n("retainDays", "Keep for (days)"),
            { name: "action", label: "Then", type: "select", options: ["archive", "delete"] },
          ],
        },
        {
          label: "Remove a policy",
          method: "POST",
          path: "/retention/policies/:id/remove",
          fields: [id("Policy key")],
        },
        {
          label: "Apply policy to a file",
          method: "POST",
          path: "/retention/apply/:id",
          fields: [id()],
        },
        { label: "Run retention now (ICT)", method: "POST", path: "/retention/sweep" },
        {
          label: "Archive a file",
          method: "POST",
          path: "/archive/:id",
          fields: [id(), opt("reason", "Reason")],
        },
        {
          label: "Bring back from archive",
          method: "POST",
          path: "/unarchive/:id",
          fields: [id()],
        },
        {
          label: "Archived files",
          method: "GET",
          path: "/archived",
          fields: [opt("courseId", "Course ID")],
        },
        {
          label: "Ask to delete a sensitive file",
          method: "POST",
          path: "/deletion/request/:id",
          fields: [id(), t("reason", "Reason (10+ characters)")],
        },
        { label: "Requests waiting for approval", method: "GET", path: "/deletion/pending" },
        { label: "My requests", method: "GET", path: "/deletion/mine" },
        {
          label: "Approve or refuse",
          method: "POST",
          path: "/deletion/:id/decide",
          fields: [
            id("Request ID"),
            { name: "approve", label: "Decision", type: "select", options: ["true", "false"] },
            opt("note", "Note"),
          ],
        },
        {
          label: "Cancel my request",
          method: "POST",
          path: "/deletion/:id/cancel",
          fields: [id("Request ID")],
        },
        { label: "Recovery bin", method: "GET", path: "/bin" },
        { label: "Recover a file", method: "POST", path: "/recover/:id", fields: [id()] },
        { label: "Erase expired bin items (ICT)", method: "POST", path: "/bin/purge" },
      ],
    },
    {
      title: "Exam files and access log",
      code: "FIL034 · FIL035",
      actions: [
        {
          label: "Restrict / release an exam file",
          method: "POST",
          path: "/exam/:id/restrict",
          fields: [
            id(),
            { name: "restrict", label: "Restrict", type: "select", options: ["true", "false"] },
          ],
        },
        { label: "Exam files", method: "GET", path: "/exam/files" },
        { label: "Trail of one file", method: "GET", path: "/access-log/file/:id", fields: [id()] },
        {
          label: "Search the access log",
          method: "GET",
          path: "/access-log",
          fields: [
            opt("userId", "User ID"),
            {
              name: "action",
              label: "Action",
              type: "select",
              options: [
                "view",
                "download",
                "upload",
                "replace",
                "restore_version",
                "delete",
                "recover",
                "archive",
                "unarchive",
                "scan",
                "deny",
              ],
              optional: true,
            },
            {
              name: "allowed",
              label: "Allowed",
              type: "select",
              options: ["true", "false"],
              optional: true,
            },
            opt("from", "From (date)"),
            opt("to", "To (date)"),
          ],
        },
        { label: "My file activity", method: "GET", path: "/access-log/mine" },
      ],
    },
  ],
};
export const myFilesOps: OpsConfig = {
  base: "/registry-fil",
  sections: [
    {
      title: "My files",
      code: "FIL007 · FIL027 · FIL028 · FIL035",
      actions: [
        { label: "My allowance", method: "GET", path: "/quota/user/status" },
        { label: "My usage", method: "GET", path: "/usage/mine" },
        { label: "Recovery bin", method: "GET", path: "/bin" },
        { label: "Recover a file", method: "POST", path: "/recover/:id", fields: [id()] },
        { label: "Who opened my files", method: "GET", path: "/access-log/mine" },
      ],
    },
  ],
};
