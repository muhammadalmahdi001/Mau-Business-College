import type { Role } from "../../core/types";

/**
 * Settings are the institution's own rules (what a portfolio contains, how verification samples, what an export holds, how evidence
 * is judged, which accommodations exist). The F7 "Configure ..." services only checked a settings object and forgot it. These types
 * describe the part that was missing: a record that is saved, reviewed by a second person, made live on a date, and read by the
 * features that depend on it.
 */
export type SettingKind =
  | "portfolio_template"
  | "sampling_rule"
  | "export_template"
  | "evidence_checklist"
  | "accommodations";
export const SETTING_KINDS: SettingKind[] = [
  "portfolio_template",
  "sampling_rule",
  "export_template",
  "evidence_checklist",
  "accommodations",
];

/**
 * draft       being written; only the author edits it
 * submitted   frozen and waiting for a second person
 * approved    accepted; goes live on its effective date
 * active      the version in force now (at most one per setting)
 * superseded  was active, replaced by a later version
 * rejected    refused with a reason; the author can start a new draft from it
 * withdrawn   taken back by the author before a decision
 */
export type SettingStatus =
  | "draft"
  | "submitted"
  | "approved"
  | "active"
  | "superseded"
  | "rejected"
  | "withdrawn";

export interface SettingEvent {
  at: string;
  by: string;
  event:
    | "created"
    | "edited"
    | "submitted"
    | "approved"
    | "rejected"
    | "withdrawn"
    | "activated"
    | "superseded"
    | "rolled_back"
    | "imported";
  note?: string;
}

export interface SettingVersion {
  /** `<settingId>@<n>` */
  id: string;
  settingId: string;
  kind: SettingKind;
  version: number;
  status: SettingStatus;
  title: string;
  /** Free-text reason for the change, shown in the history. */ changeNote: string;
  content: Record<string, any>;
  /** SHA-256 of the canonical content, so a change is detectable and two identical versions are recognised. */
  contentHash: string;
  author: string;
  createdAt: string;
  updatedAt: string;
  editors: string[];
  submittedAt?: string;
  submittedBy?: string;
  decidedAt?: string;
  decidedBy?: string;
  decisionNote?: string;
  /** From this instant the version is the one in force. Defaults to the approval time. */
  effectiveFrom?: string;
  activatedAt?: string;
  supersededAt?: string;
  supersededBy?: string;
  /** Result of the rule service the last time the content was checked. */
  validation?: { valid: boolean; problems: string[]; checkedAt: string; service: string };
  /** Set when this version was created by rolling back to an earlier one. */
  restoredFrom?: string;
  /** Set when the content was copied from another setting or an imported bundle. */
  origin?: { kind: "import" | "clone"; ref?: string };
  events: SettingEvent[];
}

/** A named setting: one record per thing that can be configured (a template per programme, one sampling rule per scope, ...). */
export interface SettingDoc {
  id: string;
  kind: SettingKind;
  /** What the setting applies to. `*` is the institution default; otherwise a programme id (or an export/recipient key for export templates). */
  scope: string;
  name: string;
  createdAt: string;
  createdBy: string;
  latestVersion: number;
  activeVersion: number | null;
  archived: boolean;
}

export interface KindSpec {
  kind: SettingKind;
  label: string;
  description: string;
  /** The existing rule service that decides whether content is acceptable. */
  validator: string;
  /** Roles that may write drafts and submit. */
  editRoles: Role[];
  /** Roles that may approve or reject. Approval always needs a person other than the author and any editor. */
  approveRoles: Role[];
  scopeLabel: string;
  /** Whether more than one setting of this kind may be live for different scopes at once. */
  scoped: boolean;
}

export const SETTINGS_COL = "settings.docs";
export const VERSIONS_COL = "settings.versions";
export const ACTIVE_COL = "settings.active";

/** What a consumer reads: the content of the version in force, and where it came from. */
export interface ActiveSetting<T = any> {
  settingId: string;
  scope: string;
  version: number;
  versionId: string;
  contentHash: string;
  effectiveFrom: string;
  content: T;
}

export class SettingsError extends Error {
  constructor(
    public code: "NOT_FOUND" | "FORBIDDEN" | "STATE" | "INVALID" | "CONFLICT" | "FOUR_EYES",
    message: string,
    public problems?: string[],
  ) {
    super(message);
    this.name = "SettingsError";
  }
  get status(): number {
    return {
      NOT_FOUND: 404,
      FORBIDDEN: 403,
      STATE: 409,
      INVALID: 422,
      CONFLICT: 409,
      FOUR_EYES: 403,
    }[this.code];
  }
}
