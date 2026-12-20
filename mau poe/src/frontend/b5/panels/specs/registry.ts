import type { PanelSpec } from "../../kit/spec";
import { ACCESS } from "./access";
import { ADMIN } from "./admin";
import { ASSURANCE } from "./assurance";
import { DERIVED } from "./derived";
import { AUDIT } from "./audit";
import { AUTOMATION } from "./automation";
import { EVIDENCE } from "./evidence";
import { INTEGRATION } from "./integration";
import { OPERATIONS } from "./operations";
import { REPORTS } from "./reports";
import { SECURITY } from "./security";
import { STORAGE } from "./storage";
/** Every panel that is wired to one real service. The order here is the order of the navigation groups. */
export const PANELS: PanelSpec[] = [
  ...AUTOMATION,
  ...OPERATIONS,
  ...STORAGE,
  ...SECURITY,
  ...AUDIT,
  ...ADMIN,
  ...INTEGRATION,
  ...ACCESS,
  ...REPORTS,
  ...EVIDENCE,
  ...ASSURANCE,
  ...DERIVED,
];
export const PANEL_BY_CODE: Record<string, PanelSpec> = Object.fromEntries(
  PANELS.map((p) => [p.code, p]),
);
export const GROUPS: string[] = [...new Set(PANELS.map((p) => p.group))];
