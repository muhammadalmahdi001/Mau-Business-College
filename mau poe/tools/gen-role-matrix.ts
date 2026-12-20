import { writeFileSync } from "node:fs";
import { ALL_SERVICES } from "../src/backend/services";
import { ALL_ROLES } from "../src/backend/core/types";
const rows = ALL_SERVICES.map(
  (s) =>
    `| ${s.meta.code} | ${s.meta.name.replace(/\|/g, "/")} | ${s.meta.roles === "any" ? "any authenticated actor (object-level checks inside)" : (s.meta.roles as string[]).join(", ")} |`,
);
const perRole = ALL_ROLES.map(
  (r) =>
    `| ${r} | ${ALL_SERVICES.filter((s) => s.meta.roles === "any" || (s.meta.roles as string[]).includes(r)).length} |`,
);

writeFileSync(
  new URL("../docs/ROLE_PERMISSION_MATRIX.md", import.meta.url).pathname,
  `# Role-permission matrix (generated from service metadata - do not edit)\n\nSource of truth: \`meta.roles\` in each service. Enforced server-side by \`defineService\`. "any" services still apply their own ownership/independence rules.\n\n## Services callable per role\n| Role | Services |\n|---|---|\n${perRole.join("\n")}\n\n## Per service\n| Code | Name | Roles |\n|---|---|---|\n${rows.join("\n")}\n`,
);
