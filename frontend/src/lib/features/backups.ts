// A48 BKP — backups and business continuity as one designed page. Every path is a real /api/registry-bkp39 route.
import type { FAct, FeatureSpec, FField } from "../feature-kit";
const B = "/api/registry-bkp39";
const a = (label: string, x: Omit<FAct, "label">): FAct => ({ label, ...x });
const idf = (label: string, name = "id"): FField => ({ name, label, req: true });
const job: FField[] = [
  { name: "name", label: "Name", req: true },
  { name: "everyMinutes", label: "Run every (minutes)", kind: "number", req: true, def: "1440" },
  { name: "target", label: "Where it is stored", req: true },
  { name: "retainDays", label: "Keep for (days)", kind: "number" },
  { name: "encrypted", label: "Encrypted", kind: "bool", def: true },
  { name: "ownerId", label: "Owner (user id)" },
];
const jobRows = (kind: string, path: string, code: string, toggle = true) => ({
  t: "records" as const,
  title: kind,
  code,
  path: `${B}/${path}`,
  rowActions: toggle
    ? [
        a("Switch on or off", {
          method: "POST" as const,
          path: `${B}/${path}/{id}/active`,
          code,
          done: "Saved.",
          fields: [{ name: "enabled", label: "On", kind: "bool" as const, def: true }],
        }),
      ]
    : [],
  create: {
    label: `Add to ${kind.toLowerCase()}`,
    method: "POST" as const,
    path: `${B}/${path}`,
    code,
    done: "Saved.",
    fields: job,
  },
});
const dry: FField = {
  name: "dryRun",
  label: "Preview only (change nothing)",
  kind: "bool",
  def: true,
};

const spec: FeatureSpec = {
  slug: "backups",
  title: "Backups and continuity",
  blurb:
    "Backup jobs, integrity checks, recovery drills and targets, alerts, incident exercises and the business continuity plan.",
  portals: ["admin"],
  tabs: [
    {
      id: "jobs",
      label: "Backup jobs",
      codes: ["BKP001", "BKP002", "BKP003", "BKP004", "BKP005", "BKP006", "BKP007", "BKP015"],
      panels: [
        jobRows("Database backup jobs", "db-jobs", "BKP001"),
        {
          t: "records",
          title: "Database jobs that are due",
          code: "BKP001",
          path: `${B}/db-jobs/due`,
        },
        jobRows("File backup jobs", "file-jobs", "BKP002"),
        {
          t: "facts",
          title: "What the file backups cover",
          code: "BKP002",
          path: `${B}/file-jobs/scope`,
        },
        jobRows("Configuration backup jobs", "config-jobs", "BKP003", false),
        {
          t: "records",
          title: "Configuration snapshots",
          code: "BKP003",
          path: `${B}/config-snapshots`,
          rowActions: [
            a("Compare with now", {
              method: "GET",
              path: `${B}/config-snapshots/{id}/compare`,
              code: "BKP003",
            }),
          ],
          create: {
            label: "Take a snapshot now",
            method: "POST",
            path: `${B}/config-snapshots`,
            code: "BKP003",
            done: "Snapshot taken.",
            fields: [{ name: "jobId", label: "Job id" }],
          },
        },
        {
          t: "records",
          title: "Recent backup runs",
          code: "BKP005",
          path: `${B}/runs`,
          query: [{ name: "take", label: "How many", kind: "number", def: "50" }],
          rowActions: [
            a("Record encryption", {
              method: "POST",
              path: `${B}/runs/{id}/encryption`,
              code: "BKP004",
              done: "Saved.",
              fields: [
                { name: "encrypted", label: "Encrypted", kind: "bool", def: true },
                { name: "keyVersion", label: "Key version", kind: "number" },
              ],
            }),
            a("Verify checksum", {
              method: "POST",
              path: `${B}/runs/{id}/verify`,
              code: "BKP007",
              show: "facts",
              fields: [{ name: "checksum", label: "Checksum", req: true }],
            }),
          ],
        },
        {
          t: "facts",
          title: "Are all backups encrypted?",
          code: "BKP004",
          path: `${B}/encryption-check`,
        },
        {
          t: "run",
          title: "Alert about unencrypted backups",
          code: "BKP004",
          act: {
            label: "Check and alert",
            method: "POST",
            path: `${B}/encryption-check/alert`,
            done: "Done.",
          },
        },
        { t: "records", title: "Who can see backups", code: "BKP005", path: `${B}/access-log` },
        { t: "facts", title: "Backup access policy", code: "BKP005", path: `${B}/access-policy` },
        { t: "facts", title: "Backup retention", code: "BKP006", path: `${B}/retention` },
        {
          t: "form",
          title: "Change backup retention",
          code: "BKP006",
          act: {
            label: "Save",
            method: "POST",
            path: `${B}/retention`,
            done: "Saved.",
            fields: [
              { name: "kind", label: "Backup kind", req: true },
              { name: "retainDays", label: "Keep for (days)", kind: "number", req: true },
            ],
          },
        },
        {
          t: "form",
          title: "Delete backups past retention",
          code: "BKP006",
          act: {
            label: "Run",
            method: "POST",
            path: `${B}/retention/sweep`,
            show: "facts",
            fields: [dry],
          },
        },
        {
          t: "records",
          title: "Backups not yet verified",
          code: "BKP007",
          path: `${B}/integrity/unverified`,
        },
        { t: "records", title: "Damaged backups", code: "BKP007", path: `${B}/integrity/damaged` },
        {
          t: "records",
          title: "Backup history",
          code: "BKP015",
          path: `${B}/history`,
          query: [
            { name: "kind", label: "Kind" },
            { name: "status", label: "Status" },
            { name: "from", label: "From (date)" },
            { name: "to", label: "To (date)" },
          ],
        },
      ],
    },
    {
      id: "recovery",
      label: "Recovery",
      codes: ["BKP008", "BKP009", "BKP010", "BKP011", "BKP012", "BKP017", "BKP018"],
      panels: [
        {
          t: "records",
          title: "Recovery drills",
          code: "BKP008",
          path: `${B}/drills`,
          rowActions: [
            a("Record the result", {
              method: "POST",
              path: `${B}/drills/{id}/complete`,
              code: "BKP008",
              done: "Recorded.",
              fields: [
                { name: "passed", label: "Passed", kind: "bool", def: true },
                { name: "minutesTaken", label: "Minutes taken", kind: "number", req: true },
                { name: "findings", label: "Findings", kind: "list" },
                { name: "reportRef", label: "Report reference", req: true },
              ],
            }),
          ],
          create: {
            label: "Schedule a drill",
            method: "POST",
            path: `${B}/drills`,
            code: "BKP008",
            done: "Scheduled.",
            fields: [
              { name: "area", label: "Area", req: true },
              { name: "everyDays", label: "Every (days)", kind: "number", req: true, def: "90" },
              { name: "firstDueAt", label: "First due", kind: "datetime" },
              { name: "ownerId", label: "Owner (user id)" },
            ],
          },
        },
        {
          t: "run",
          title: "Remind owners of drills that are due",
          code: "BKP008",
          act: {
            label: "Send reminders",
            method: "POST",
            path: `${B}/drills/remind`,
            done: "Sent.",
          },
        },
        { t: "facts", title: "Point-in-time recovery window", code: "BKP009", path: `${B}/pitr` },
        {
          t: "form",
          title: "Change the recovery window",
          code: "BKP009",
          act: {
            label: "Save",
            method: "POST",
            path: `${B}/pitr`,
            done: "Saved.",
            fields: [
              { name: "enabled", label: "Switched on", kind: "bool", def: true },
              {
                name: "windowHours",
                label: "Window (hours)",
                kind: "number",
                req: true,
                def: "168",
              },
            ],
          },
        },
        {
          t: "form",
          title: "Record that old logs were archived",
          code: "BKP009",
          act: {
            label: "Save",
            method: "POST",
            path: `${B}/pitr/archived`,
            done: "Saved.",
            fields: [{ name: "archivedAt", label: "Archived up to", kind: "datetime", req: true }],
          },
        },
        {
          t: "form",
          title: "Could we recover to a given moment?",
          code: "BKP009",
          act: {
            label: "Check",
            method: "POST",
            path: `${B}/pitr/can-recover`,
            show: "facts",
            fields: [
              { name: "target", label: "Moment to recover to", kind: "datetime", req: true },
            ],
          },
        },
        {
          t: "facts",
          title: "Recovery procedure coverage",
          code: "BKP010",
          path: `${B}/procedures/coverage`,
        },
        {
          t: "form",
          title: "Open the current procedure",
          code: "BKP010",
          act: {
            label: "Open",
            method: "GET",
            path: `${B}/procedures/current/{id}`,
            fields: [idf("Scenario")],
          },
        },
        {
          t: "form",
          title: "Write a procedure",
          code: "BKP010",
          act: {
            label: "Save",
            method: "POST",
            path: `${B}/procedures`,
            done: "Saved as a draft.",
            fields: [
              { name: "scenario", label: "Scenario", req: true },
              { name: "title", label: "Title", req: true },
              {
                name: "steps",
                label: "Steps",
                kind: "json",
                req: true,
                def: '[{"instruction":"Restore the database from the latest backup.","owner":"ICT","maxMinutes":60}]',
              },
            ],
          },
        },
        {
          t: "form",
          title: "Approve a procedure",
          code: "BKP010",
          act: {
            label: "Approve",
            method: "POST",
            path: `${B}/procedures/{id}/approve`,
            done: "Approved.",
            fields: [idf("Procedure id")],
          },
        },
        {
          t: "records",
          title: "Recovery time and data-loss targets",
          code: "BKP011",
          path: `${B}/recovery-targets`,
          create: {
            label: "Set targets for a service",
            method: "POST",
            path: `${B}/recovery-targets`,
            code: "BKP011",
            done: "Saved.",
            fields: [
              { name: "service", label: "Service", req: true },
              { name: "tier", label: "Tier (1 is most critical)", kind: "number", req: true },
              { name: "rtoMinutes", label: "Back within (minutes)", kind: "number", req: true },
              { name: "rpoMinutes", label: "Lose at most (minutes)", kind: "number" },
              { name: "backupKind", label: "Backup kind" },
            ],
          },
        },
        {
          t: "facts",
          title: "Are we meeting recovery time targets?",
          code: "BKP011",
          path: `${B}/recovery-targets/rto-report`,
        },
        {
          t: "form",
          title: "Set a data-loss target",
          code: "BKP012",
          act: {
            label: "Save",
            method: "POST",
            path: `${B}/recovery-targets/rpo`,
            done: "Saved.",
            fields: [
              { name: "service", label: "Service", req: true },
              { name: "rpoMinutes", label: "Lose at most (minutes)", kind: "number", req: true },
              { name: "backupKind", label: "Backup kind" },
            ],
          },
        },
        {
          t: "facts",
          title: "Are we meeting data-loss targets?",
          code: "BKP012",
          path: `${B}/recovery-targets/rpo-report`,
        },
        {
          t: "run",
          title: "Alert about missed targets",
          code: "BKP012",
          act: {
            label: "Send alerts",
            method: "POST",
            path: `${B}/recovery-targets/rpo-alert`,
            done: "Sent.",
          },
        },
        {
          t: "records",
          title: "Outside services we depend on",
          code: "BKP017",
          path: `${B}/dependencies`,
          rowActions: [
            a("Retire", {
              method: "POST",
              path: `${B}/dependencies/{id}/retire`,
              code: "BKP017",
              danger: true,
              done: "Retired.",
            }),
          ],
          create: {
            label: "Add a dependency",
            method: "POST",
            path: `${B}/dependencies`,
            code: "BKP017",
            done: "Saved.",
            fields: [
              { name: "name", label: "Name", req: true },
              { name: "kind", label: "Kind", req: true },
              { name: "vendor", label: "Vendor" },
              { name: "processorId", label: "Processor id" },
              { name: "impact", label: "What happens if it fails", kind: "area", req: true },
              { name: "fallback", label: "What we do instead", kind: "area", req: true },
              { name: "tier", label: "Tier", kind: "number", req: true },
            ],
          },
        },
        {
          t: "facts",
          title: "Dependencies without a fallback",
          code: "BKP017",
          path: `${B}/dependencies/gaps`,
        },
        {
          t: "facts",
          title: "Failover readiness",
          code: "BKP018",
          path: `${B}/failover-readiness`,
        },
      ],
    },
    {
      id: "incidents",
      label: "Exercises, alerts and plan",
      codes: ["BKP013", "BKP014", "BKP016", "BKP019", "BKP020"],
      panels: [
        {
          t: "records",
          title: "Recovery exercises and incidents",
          code: "BKP013",
          path: `${B}/exercises`,
          rowActions: [
            a("Open", { method: "GET", path: `${B}/exercises/{id}`, code: "BKP013" }),
            a("Tick off a step", {
              method: "POST",
              path: `${B}/exercises/{id}/tick`,
              code: "BKP013",
              done: "Ticked.",
              fields: [
                { name: "key", label: "Step", req: true },
                { name: "note", label: "Note" },
              ],
            }),
            a("Reconcile data after recovery", {
              method: "POST",
              path: `${B}/exercises/{id}/reconcile`,
              code: "BKP019",
              show: "facts",
              fields: [
                { name: "tolerancePct", label: "Allowed difference (%)", kind: "number", def: "0" },
              ],
            }),
            a("Close", {
              method: "POST",
              path: `${B}/exercises/{id}/close`,
              code: "BKP013",
              done: "Closed.",
            }),
          ],
          create: {
            label: "Start an exercise or incident",
            method: "POST",
            path: `${B}/exercises`,
            code: "BKP013",
            done: "Started.",
            fields: [
              { name: "scenario", label: "Scenario", req: true },
              { name: "kind", label: "Kind", kind: "select", options: ["exercise", "incident"] },
              { name: "service", label: "Service" },
            ],
          },
        },
        {
          t: "records",
          title: "Who is alerted, and when",
          code: "BKP014",
          path: `${B}/alert-routes`,
          rowActions: [
            a("Remove", {
              method: "POST",
              path: `${B}/alert-routes/{id}/remove`,
              code: "BKP014",
              danger: true,
              done: "Removed.",
            }),
          ],
          create: {
            label: "Add an alert route",
            method: "POST",
            path: `${B}/alert-routes`,
            code: "BKP014",
            done: "Saved.",
            fields: [
              { name: "severity", label: "Severity", req: true },
              { name: "role", label: "Role", req: true },
              { name: "level", label: "Level", kind: "number", req: true },
              {
                name: "escalateAfterMinutes",
                label: "Escalate after (minutes)",
                kind: "number",
                req: true,
              },
            ],
          },
        },
        {
          t: "records",
          title: "Open alerts",
          code: "BKP014",
          path: `${B}/alerts`,
          rowActions: [
            a("Resolve", {
              method: "POST",
              path: `${B}/alerts/{id}/resolve`,
              code: "BKP014",
              done: "Resolved.",
            }),
          ],
        },
        {
          t: "run",
          title: "Escalate alerts nobody has answered",
          code: "BKP014",
          act: { label: "Escalate", method: "POST", path: `${B}/alerts/escalate`, done: "Done." },
        },
        {
          t: "form",
          title: "Backup audit report",
          code: "BKP016",
          act: {
            label: "Generate",
            method: "POST",
            path: `${B}/audit-report`,
            show: "facts",
            fields: [
              { name: "from", label: "From", kind: "datetime", req: true },
              { name: "to", label: "To", kind: "datetime", req: true },
            ],
          },
        },
        {
          t: "form",
          title: "Write or update the continuity plan",
          code: "BKP020",
          act: {
            label: "Save",
            method: "POST",
            path: `${B}/continuity`,
            done: "Saved as a new version.",
            fields: [
              { name: "title", label: "Title", req: true },
              { name: "body", label: "Plan", kind: "area", req: true },
            ],
          },
        },
        {
          t: "form",
          title: "Current plan",
          code: "BKP020",
          act: {
            label: "Open",
            method: "GET",
            path: `${B}/continuity/current`,
            fields: [{ name: "title", label: "Title", req: true, at: "query" }],
          },
        },
        {
          t: "form",
          title: "Plan versions",
          code: "BKP020",
          act: {
            label: "Show",
            method: "GET",
            path: `${B}/continuity/versions`,
            fields: [{ name: "title", label: "Title", req: true, at: "query" }],
          },
        },
        {
          t: "form",
          title: "Compare two versions",
          code: "BKP020",
          act: {
            label: "Compare",
            method: "GET",
            path: `${B}/continuity/diff`,
            fields: [
              { name: "a", label: "Version id (older)", req: true, at: "query" },
              { name: "b", label: "Version id (newer)", req: true, at: "query" },
            ],
          },
        },
        {
          t: "form",
          title: "Approve a plan version",
          code: "BKP020",
          act: {
            label: "Approve",
            method: "POST",
            path: `${B}/continuity/{id}/approve`,
            done: "Approved.",
            fields: [idf("Version id")],
          },
        },
        {
          t: "facts",
          title: "Plans due for review",
          code: "BKP020",
          path: `${B}/continuity/reviews-due`,
        },
      ],
    },
  ],
};
export default spec;
