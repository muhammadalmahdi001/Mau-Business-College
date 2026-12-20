import { PoeError } from "../../core/service";
import { canonicalJson, hmacHex, safeEqualHex, sha256Hex } from "../../core/hash";
import type { Actor, Role } from "../../core/types";
import { C2 } from "../../runtime/collections";
import type { Runtime, Store } from "../../runtime/types";
import {
  diffContent,
  KIND_SPECS,
  normaliseContent,
  STARTERS,
  summarise,
  validatorInput,
  type Change,
} from "./kinds";
import {
  ACTIVE_COL,
  SETTINGS_COL,
  SettingsError,
  SETTING_KINDS,
  VERSIONS_COL,
  type ActiveSetting,
  type SettingDoc,
  type SettingEvent,
  type SettingKind,
  type SettingStatus,
  type SettingVersion,
} from "./types";

const PENDING_COL = "settings.pending";
const OPEN: SettingStatus[] = ["draft", "submitted", "approved"];
const MAX_CONTENT_BYTES = 200_000;
const MAX_AHEAD_MS = 366 * 86_400_000;
const SETTINGS_READERS: Role[] = ["system_admin", "auditor"];

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
export const settingId = (kind: SettingKind, scope: string) =>
  `${kind}:${scope === "*" ? "default" : slug(scope) || "x"}`;
const versionId = (sid: string, n: number) => `${sid}@${n}`;

export interface CreateInput {
  kind: SettingKind;
  scope?: string;
  name: string;
  content?: Record<string, any>;
  changeNote?: string;
}
export interface Bundle {
  format: "poe-settings/1";
  exportedAt: string;
  exportedBy: string;
  items: Array<{
    kind: SettingKind;
    scope: string;
    name: string;
    version: number;
    content: Record<string, any>;
    contentHash: string;
  }>;
  signature: string;
}

/**
 * The settings store: versions with a review step, dates and history, plus the lookups the rest of the system reads.
 *
 * Rules that hold for every kind:
 * - Content is only accepted after the kind's existing rule service has checked it (ADM-003, ADM-009, ADM-011, ADM-016, ACC-010).
 * - The person who approves is never the person who wrote, edited or submitted it (four-eyes), and must hold an approve role.
 * - A live version is never edited. A change is a new version that goes through the same steps, and the old one stays in the history.
 * - Only one version of a setting is live at a time; going live supersedes the previous one in the same step.
 * - Every step writes to the audit chain and publishes an event, so a configuration change can be traced to the people who made it.
 */
export class SettingsService {
  constructor(private rt: Runtime) {}
  private get store(): Store {
    return this.rt.store;
  }
  private now(): string {
    return this.rt.clock().toISOString();
  }

  /* ------------------------------------------------------------------ access */

  private roleOk(actor: Actor, roles: Role[]): boolean {
    return actor.roles.some((r) => roles.includes(r));
  }
  private needEdit(actor: Actor, kind: SettingKind): void {
    if (!this.roleOk(actor, KIND_SPECS[kind].editRoles))
      throw new SettingsError(
        "FORBIDDEN",
        `your role cannot edit ${KIND_SPECS[kind].label.toLowerCase()} settings`,
      );
  }
  private needApprove(actor: Actor, kind: SettingKind): void {
    if (actor.id.startsWith("svc:"))
      throw new SettingsError("FORBIDDEN", "a machine key cannot approve settings; a person must");
    if (!this.roleOk(actor, KIND_SPECS[kind].approveRoles))
      throw new SettingsError(
        "FORBIDDEN",
        `your role cannot approve ${KIND_SPECS[kind].label.toLowerCase()} settings`,
      );
  }
  /** Which kinds this person may see in lists. Editors and approvers see their kinds; system administrators and auditors may read all. */
  kindsFor(actor: Actor): SettingKind[] {
    if (this.roleOk(actor, SETTINGS_READERS)) return [...SETTING_KINDS];
    return SETTING_KINDS.filter((k) =>
      this.roleOk(actor, [...KIND_SPECS[k].editRoles, ...KIND_SPECS[k].approveRoles]),
    );
  }
  capabilities(
    actor: Actor,
  ): Record<SettingKind, { read: boolean; edit: boolean; approve: boolean }> {
    const out = {} as Record<SettingKind, { read: boolean; edit: boolean; approve: boolean }>;
    const readable = new Set(this.kindsFor(actor));
    for (const k of SETTING_KINDS)
      out[k] = {
        read: readable.has(k),
        edit: this.roleOk(actor, KIND_SPECS[k].editRoles),
        approve: this.roleOk(actor, KIND_SPECS[k].approveRoles),
      };
    return out;
  }

  /* ------------------------------------------------------------------ reads */

  getSetting(id: string): SettingDoc {
    const s = this.store.get<SettingDoc>(SETTINGS_COL, id);
    if (!s) throw new SettingsError("NOT_FOUND", "that setting does not exist");
    return s;
  }
  getVersion(id: string): SettingVersion {
    const v = this.store.get<SettingVersion>(VERSIONS_COL, id);
    if (!v) throw new SettingsError("NOT_FOUND", "that version does not exist");
    return v;
  }
  private canRead(actor: Actor, kind: SettingKind): void {
    if (!this.kindsFor(actor).includes(kind))
      throw new SettingsError("FORBIDDEN", "your role cannot see these settings");
  }

  list(actor: Actor, filter: { kind?: SettingKind; includeArchived?: boolean } = {}) {
    const kinds = new Set(this.kindsFor(actor));
    return this.store
      .list<SettingDoc>(
        SETTINGS_COL,
        (s) =>
          kinds.has(s.kind) &&
          (!filter.kind || s.kind === filter.kind) &&
          (filter.includeArchived || !s.archived),
      )
      .map(({ doc: s }) => {
        const versions = this.versionsOf(s.id);
        const active = versions.find((v) => v.status === "active") ?? null;
        const open = versions.find((v) => OPEN.includes(v.status)) ?? null;
        return {
          ...s,
          label: KIND_SPECS[s.kind].label,
          active: active && this.brief(active),
          open: open && this.brief(open),
          updatedAt: versions[0]?.updatedAt ?? s.createdAt,
        };
      })
      .sort((a, b) => a.kind.localeCompare(b.kind) || a.scope.localeCompare(b.scope));
  }

  private brief(v: SettingVersion) {
    return {
      id: v.id,
      version: v.version,
      status: v.status,
      title: v.title,
      summary: summarise(v.kind, v.content),
      author: v.author,
      effectiveFrom: v.effectiveFrom ?? null,
      updatedAt: v.updatedAt,
      valid: v.validation?.valid ?? null,
    };
  }
  /** Newest first. */
  versionsOf(sid: string): SettingVersion[] {
    return this.store
      .list<SettingVersion>(VERSIONS_COL, (v) => v.settingId === sid)
      .map((x) => x.doc)
      .sort((a, b) => b.version - a.version);
  }

  detail(actor: Actor, sid: string) {
    const s = this.getSetting(sid);
    this.canRead(actor, s.kind);
    const versions = this.versionsOf(sid);
    return {
      setting: s,
      label: KIND_SPECS[s.kind].label,
      scopeLabel: KIND_SPECS[s.kind].scopeLabel,
      versions: versions.map((v) => ({
        ...this.brief(v),
        changeNote: v.changeNote,
        decidedBy: v.decidedBy ?? null,
        decisionNote: v.decisionNote ?? null,
        restoredFrom: v.restoredFrom ?? null,
      })),
      capabilities: this.capabilities(actor)[s.kind],
    };
  }

  versionDetail(actor: Actor, vid: string) {
    const v = this.getVersion(vid);
    this.canRead(actor, v.kind);
    const caps = this.capabilities(actor)[v.kind];
    // What this version is compared with: the newest earlier version that was ever in force (so a reviewer sees what actually changes).
    const base =
      this.versionsOf(v.settingId).find(
        (x) => x.version < v.version && ["active", "superseded"].includes(x.status),
      ) ?? null;
    const canApprove =
      caps.approve && v.status === "submitted" && !this.conflictOfInterest(actor, v);
    return {
      version: v,
      /** Concurrency token: send it back with an edit so a stale form cannot overwrite a newer draft. */ rev: this.store.version(
        VERSIONS_COL,
        vid,
      ),
      summary: summarise(v.kind, v.content),
      changes: base ? diffContent(base.content, v.content) : [],
      comparedTo: base?.id ?? null,
      capabilities: {
        ...caps,
        canEdit: caps.edit && v.status === "draft",
        canSubmit: caps.edit && v.status === "draft",
        canApprove,
        canWithdraw: v.status === "submitted" && v.submittedBy === actor.id,
        readOnly: v.status !== "draft",
        selfApprovalBlocked:
          caps.approve && v.status === "submitted" && this.conflictOfInterest(actor, v),
      },
    };
  }

  compare(actor: Actor, a: string, b: string): { from: string; to: string; changes: Change[] } {
    const va = this.getVersion(a);
    const vb = this.getVersion(b);
    if (va.settingId !== vb.settingId)
      throw new SettingsError("INVALID", "only versions of the same setting can be compared");
    this.canRead(actor, va.kind);
    return { from: a, to: b, changes: diffContent(va.content, vb.content) };
  }

  starter(kind: SettingKind): Record<string, any> {
    return JSON.parse(JSON.stringify(STARTERS[kind]));
  }

  /* ------------------------------------------------------------------ resolve (what the rest of the system reads) */

  /**
   * The version in force for a kind and scope, falling back to the institution default (`*`). Returns null when nothing has been
   * approved, so every consumer must keep a safe built-in behaviour for "no setting yet".
   */
  resolve<T = any>(kind: SettingKind, scope = "*"): ActiveSetting<T> | null {
    if (this.store.count(PENDING_COL) > 0) this.promoteDue();
    for (const s of scope === "*" ? ["*"] : [scope, "*"]) {
      const a = this.store.get<ActiveSetting<T>>(ACTIVE_COL, `${kind}|${s}`);
      if (a) return a;
    }
    return null;
  }

  /* ------------------------------------------------------------------ writes */

  create(actor: Actor, input: CreateInput): SettingVersion {
    const { kind } = input;
    if (!KIND_SPECS[kind]) throw new SettingsError("INVALID", `unknown kind '${String(kind)}'`);
    this.needEdit(actor, kind);
    const scope = (input.scope ?? "*").trim() || "*";
    if (scope.length > 80 || /[\s|]/.test(scope))
      throw new SettingsError("INVALID", "scope must be 1-80 characters without spaces");
    const name = String(input.name ?? "").trim();
    if (name.length < 3 || name.length > 120)
      throw new SettingsError("INVALID", "name must be 3-120 characters");
    const sid = settingId(kind, scope);
    const raw = input.content ?? this.starter(kind);
    const content = this.cleanContent(kind, raw);
    const created = this.store.transaction((tx) => {
      if (tx.get(SETTINGS_COL, sid))
        throw new SettingsError(
          "CONFLICT",
          "a setting for this scope already exists; open it and start a new version",
        );
      const at = this.now();
      const doc: SettingDoc = {
        id: sid,
        kind,
        scope,
        name,
        createdAt: at,
        createdBy: actor.id,
        latestVersion: 1,
        activeVersion: null,
        archived: false,
      };
      tx.put(SETTINGS_COL, sid, doc);
      const v = this.newVersion(
        sid,
        kind,
        1,
        name,
        content,
        actor,
        at,
        input.changeNote ?? "First version",
        undefined,
      );
      tx.put(VERSIONS_COL, v.id, v);
      return v;
    });
    this.record(actor, "settings.created", created, { scope });
    return created;
  }

  /** Starts the next version, copying the live one (or `fromVersion`). Only one version may be open at a time, so two people cannot approve competing changes. */
  newDraft(
    actor: Actor,
    sid: string,
    opts: { fromVersion?: number; changeNote?: string } = {},
  ): SettingVersion {
    const s = this.getSetting(sid);
    this.needEdit(actor, s.kind);
    if (s.archived) throw new SettingsError("STATE", "this setting is retired");
    const draft = this.store.transaction((tx) => {
      const live = tx.get<SettingDoc>(SETTINGS_COL, sid)!;
      const versions = this.versionsOfTx(tx, sid);
      const open = versions.find((v) => OPEN.includes(v.status));
      if (open)
        throw new SettingsError(
          "CONFLICT",
          `version ${open.version} is still ${open.status}; finish or withdraw it before starting another`,
        );
      const source = opts.fromVersion
        ? versions.find((v) => v.version === opts.fromVersion)
        : (versions.find((v) => v.status === "active") ?? versions[0]);
      if (!source) throw new SettingsError("NOT_FOUND", "there is no version to copy");
      const n = live.latestVersion + 1;
      const at = this.now();
      const v = this.newVersion(
        sid,
        s.kind,
        n,
        s.name,
        source.content,
        actor,
        at,
        opts.changeNote ?? "",
        { kind: "clone", ref: source.id },
      );
      tx.put(VERSIONS_COL, v.id, v);
      tx.put(SETTINGS_COL, sid, { ...live, latestVersion: n });
      return v;
    });
    this.record(actor, "settings.draft_started", draft, { from: draft.origin?.ref });
    return draft;
  }

  update(
    actor: Actor,
    vid: string,
    patch: { content?: Record<string, any>; changeNote?: string; title?: string },
    ifVersion?: number,
  ): SettingVersion {
    const cur = this.getVersion(vid);
    this.needEdit(actor, cur.kind);
    if (cur.status !== "draft")
      throw new SettingsError(
        "STATE",
        `a ${cur.status} version cannot be edited; start a new version instead`,
      );
    const next: SettingVersion = {
      ...cur,
      updatedAt: this.now(),
      editors: cur.editors.includes(actor.id) ? cur.editors : [...cur.editors, actor.id],
      events: [...cur.events],
    };
    if (patch.content !== undefined) {
      next.content = this.cleanContent(cur.kind, patch.content);
      next.contentHash = this.hash(next.content);
      next.validation = undefined;
    }
    if (patch.changeNote !== undefined) next.changeNote = String(patch.changeNote).slice(0, 500);
    if (patch.title !== undefined) {
      const t = String(patch.title).trim();
      if (t.length < 3 || t.length > 120)
        throw new SettingsError("INVALID", "title must be 3-120 characters");
      next.title = t;
    }
    next.events.push(this.ev(actor, "edited"));
    try {
      this.store.put(VERSIONS_COL, vid, next, {
        ifVersion: ifVersion ?? this.store.version(VERSIONS_COL, vid),
      });
    } catch (e) {
      if (e instanceof PoeError && e.status === 409)
        throw new SettingsError(
          "CONFLICT",
          "someone else changed this draft while you were editing; reload to see their changes",
        );
      throw e;
    }
    this.record(actor, "settings.edited", next, { hash: next.contentHash });
    return next;
  }

  /** Runs the kind's rule service and stores the answer on the version. Nothing is submitted or approved without a passing check. */
  async check(actor: Actor, vid: string): Promise<SettingVersion> {
    const v = this.getVersion(vid);
    this.needEdit(actor, v.kind);
    const result = await this.runValidator(actor, v);
    const next: SettingVersion = { ...v, validation: result };
    if (v.status === "draft") next.updatedAt = this.now();
    this.store.put(VERSIONS_COL, vid, next);
    return next;
  }

  async submit(actor: Actor, vid: string, note?: string): Promise<SettingVersion> {
    const v = this.getVersion(vid);
    this.needEdit(actor, v.kind);
    if (v.status !== "draft")
      throw new SettingsError("STATE", `only a draft can be submitted (this one is ${v.status})`);
    const validation = await this.runValidator(actor, v);
    if (!validation.valid) {
      this.store.put(VERSIONS_COL, vid, { ...v, validation });
      throw new SettingsError(
        "INVALID",
        "fix the problems below before submitting",
        validation.problems,
      );
    }
    const at = this.now();
    const next: SettingVersion = {
      ...v,
      status: "submitted",
      validation,
      submittedAt: at,
      submittedBy: actor.id,
      updatedAt: at,
      events: [...v.events, this.ev(actor, "submitted", note)],
    };
    this.store.put(VERSIONS_COL, vid, next, { ifVersion: this.store.version(VERSIONS_COL, vid) });
    this.record(actor, "settings.submitted", next, { note });
    this.rt.bus.publish(
      "settings.version_submitted",
      { versionId: vid, kind: v.kind, settingId: v.settingId },
      { actor: actor.id, entity: { kind: "setting", id: v.settingId } },
    );
    return next;
  }

  withdraw(actor: Actor, vid: string, note?: string): SettingVersion {
    const v = this.getVersion(vid);
    if (v.status !== "submitted" && v.status !== "draft")
      throw new SettingsError("STATE", `a ${v.status} version cannot be withdrawn`);
    if (v.author !== actor.id && v.submittedBy !== actor.id && !v.editors.includes(actor.id))
      throw new SettingsError(
        "FORBIDDEN",
        "only the people who worked on this version can withdraw it",
      );
    const next: SettingVersion = {
      ...v,
      status: "withdrawn",
      updatedAt: this.now(),
      events: [...v.events, this.ev(actor, "withdrawn", note)],
    };
    this.store.put(VERSIONS_COL, vid, next);
    this.record(actor, "settings.withdrawn", next, { note });
    return next;
  }

  private conflictOfInterest(actor: Actor, v: SettingVersion): boolean {
    return v.author === actor.id || v.submittedBy === actor.id || v.editors.includes(actor.id);
  }

  async approve(
    actor: Actor,
    vid: string,
    opts: { effectiveFrom?: string; note?: string } = {},
  ): Promise<SettingVersion> {
    const v = this.getVersion(vid);
    this.needApprove(actor, v.kind);
    if (v.status !== "submitted")
      throw new SettingsError(
        "STATE",
        `only a submitted version can be approved (this one is ${v.status})`,
      );
    if (this.conflictOfInterest(actor, v))
      throw new SettingsError(
        "FOUR_EYES",
        "a different person must approve: you wrote, edited or submitted this version",
      );
    const validation = await this.runValidator(actor, v);
    if (!validation.valid)
      throw new SettingsError(
        "INVALID",
        "the rules no longer accept this version; send it back for changes",
        validation.problems,
      );
    const nowMs = this.rt.clock().getTime();
    let effective = nowMs;
    if (opts.effectiveFrom) {
      const t = Date.parse(opts.effectiveFrom);
      if (Number.isNaN(t)) throw new SettingsError("INVALID", "effective date is not a valid date");
      if (t - nowMs > MAX_AHEAD_MS)
        throw new SettingsError("INVALID", "effective date is more than a year away");
      effective = Math.max(t, nowMs);
    }
    const at = this.now();
    const next: SettingVersion = {
      ...v,
      status: "approved",
      validation,
      decidedAt: at,
      decidedBy: actor.id,
      decisionNote: opts.note?.slice(0, 500),
      effectiveFrom: new Date(effective).toISOString(),
      updatedAt: at,
      events: [...v.events, this.ev(actor, "approved", opts.note)],
    };
    this.store.transaction((tx) => {
      tx.put(VERSIONS_COL, vid, next);
      tx.put(PENDING_COL, vid, { versionId: vid, effectiveFrom: next.effectiveFrom });
    });
    this.record(actor, "settings.approved", next, { effectiveFrom: next.effectiveFrom });
    this.promoteDue();
    return this.getVersion(vid);
  }

  reject(actor: Actor, vid: string, note: string): SettingVersion {
    const v = this.getVersion(vid);
    this.needApprove(actor, v.kind);
    const reason = String(note ?? "").trim();
    if (reason.length < 5)
      throw new SettingsError("INVALID", "say why it is being sent back (at least 5 characters)");
    if (v.status !== "submitted")
      throw new SettingsError(
        "STATE",
        `only a submitted version can be rejected (this one is ${v.status})`,
      );
    if (this.conflictOfInterest(actor, v))
      throw new SettingsError(
        "FOUR_EYES",
        "a different person must decide: you wrote, edited or submitted this version",
      );
    const at = this.now();
    const next: SettingVersion = {
      ...v,
      status: "rejected",
      decidedAt: at,
      decidedBy: actor.id,
      decisionNote: reason.slice(0, 500),
      updatedAt: at,
      events: [...v.events, this.ev(actor, "rejected", reason)],
    };
    this.store.put(VERSIONS_COL, vid, next);
    this.record(actor, "settings.rejected", next, { reason });
    return next;
  }

  /** Makes every approved version whose date has come the live one. Called on every read of the active setting and by the server loop. */
  promoteDue(): string[] {
    const nowIso = this.now();
    const due = this.store
      .list<{ versionId: string; effectiveFrom: string }>(
        PENDING_COL,
        (p) => p.effectiveFrom <= nowIso,
      )
      .map((x) => x.doc)
      .sort(
        (a, b) =>
          a.effectiveFrom.localeCompare(b.effectiveFrom) || a.versionId.localeCompare(b.versionId),
      );
    const done: string[] = [];
    for (const p of due) {
      this.store.transaction((tx) => {
        tx.delete(PENDING_COL, p.versionId);
        const v = tx.get<SettingVersion>(VERSIONS_COL, p.versionId);
        if (!v || v.status !== "approved") return;
        const doc = tx.get<SettingDoc>(SETTINGS_COL, v.settingId);
        if (!doc || doc.archived) return;
        const previous = this.versionsOfTx(tx, v.settingId).find((x) => x.status === "active");
        const events: SettingEvent[] = [
          ...v.events,
          { at: nowIso, by: "system:settings", event: "activated" },
        ];
        if (previous)
          tx.put(VERSIONS_COL, previous.id, {
            ...previous,
            status: "superseded",
            supersededAt: nowIso,
            supersededBy: v.id,
            events: [
              ...previous.events,
              {
                at: nowIso,
                by: "system:settings",
                event: "superseded",
                note: `replaced by version ${v.version}`,
              },
            ],
          });
        const live: SettingVersion = { ...v, status: "active", activatedAt: nowIso, events };
        tx.put(VERSIONS_COL, v.id, live);
        tx.put(SETTINGS_COL, v.settingId, { ...doc, activeVersion: v.version });
        const act: ActiveSetting = {
          settingId: v.settingId,
          scope: doc.scope,
          version: v.version,
          versionId: v.id,
          contentHash: v.contentHash,
          effectiveFrom: v.effectiveFrom ?? nowIso,
          content: v.content,
        };
        tx.put(ACTIVE_COL, `${v.kind}|${doc.scope}`, act);
        done.push(v.id);
      });
    }
    for (const id of done) {
      const v = this.getVersion(id);
      this.rt.audit({
        actor: "system:settings",
        action: "settings.activated",
        entity: "setting",
        entityId: v.settingId,
        data: { version: v.version, hash: v.contentHash },
      });
      this.rt.bus.publish(
        "settings.activated",
        {
          versionId: id,
          kind: v.kind,
          settingId: v.settingId,
          scope: this.getSetting(v.settingId).scope,
          version: v.version,
        },
        { actor: "system:settings", entity: { kind: "setting", id: v.settingId } },
      );
    }
    return done;
  }

  /**
   * Restores an earlier version. It does not switch anything on by itself: it opens a new version with the old content and sends it
   * for approval, so reverting a rule gets the same second look as changing it (a revert can be just as wrong as a change).
   */
  async rollback(
    actor: Actor,
    sid: string,
    toVersion: number,
    note: string,
  ): Promise<SettingVersion> {
    const s = this.getSetting(sid);
    this.needEdit(actor, s.kind);
    const target = this.versionsOf(sid).find((v) => v.version === toVersion);
    if (!target) throw new SettingsError("NOT_FOUND", `version ${toVersion} does not exist`);
    if (!["active", "superseded"].includes(target.status))
      throw new SettingsError("STATE", "only a version that was once in force can be restored");
    if (target.status === "active")
      throw new SettingsError("STATE", "that version is already in force");
    const draft = this.newDraft(actor, sid, {
      fromVersion: toVersion,
      changeNote: `Restores version ${toVersion}: ${String(note ?? "").trim() || "no reason given"}`,
    });
    const restored: SettingVersion = {
      ...draft,
      restoredFrom: target.id,
      events: [...draft.events, this.ev(actor, "rolled_back", `from ${target.id}`)],
    };
    this.store.put(VERSIONS_COL, draft.id, restored);
    return this.submit(actor, draft.id, `Restore version ${toVersion}`);
  }

  /** Takes a setting out of use. The live version stops applying (consumers fall back to built-in behaviour); the history stays. */
  retire(actor: Actor, sid: string, note: string): SettingDoc {
    const s = this.getSetting(sid);
    this.needApprove(actor, s.kind);
    if (s.archived) return s;
    if (String(note ?? "").trim().length < 5)
      throw new SettingsError("INVALID", "say why this setting is being retired");
    const next = this.store.transaction((tx) => {
      const at = this.now();
      for (const v of this.versionsOfTx(tx, sid)) {
        if (v.status === "active")
          tx.put(VERSIONS_COL, v.id, {
            ...v,
            status: "superseded",
            supersededAt: at,
            events: [...v.events, this.ev(actor, "superseded", "setting retired")],
          });
        else if (OPEN.includes(v.status)) {
          tx.put(VERSIONS_COL, v.id, {
            ...v,
            status: "withdrawn",
            events: [...v.events, this.ev(actor, "withdrawn", "setting retired")],
          });
          tx.delete(PENDING_COL, v.id);
        }
      }
      tx.delete(ACTIVE_COL, `${s.kind}|${s.scope}`);
      const archived = { ...s, archived: true, activeVersion: null };
      tx.put(SETTINGS_COL, sid, archived);
      return archived;
    });
    this.rt.audit({
      actor: actor.id,
      action: "settings.retired",
      entity: "setting",
      entityId: sid,
      data: { note },
    });
    return next;
  }

  /* ------------------------------------------------------------------ move settings between installs */

  /** A signed copy of what is in force, so a tested configuration can be carried from a staging install to production. */
  exportBundle(actor: Actor): Bundle {
    const kinds = new Set(this.kindsFor(actor));
    const items: Bundle["items"] = [];
    for (const { doc: a } of this.store.list<ActiveSetting>(ACTIVE_COL)) {
      const s = this.store.get<SettingDoc>(SETTINGS_COL, a.settingId);
      if (s && kinds.has(s.kind))
        items.push({
          kind: s.kind,
          scope: s.scope,
          name: s.name,
          version: a.version,
          content: a.content,
          contentHash: a.contentHash,
        });
    }
    items.sort((x, y) => x.kind.localeCompare(y.kind) || x.scope.localeCompare(y.scope));
    const body = {
      format: "poe-settings/1" as const,
      exportedAt: this.now(),
      exportedBy: actor.id,
      items,
    };
    return { ...body, signature: this.sign(body) };
  }

  /**
   * Reads a bundle as drafts. Nothing from another install goes live without the normal check and approval here. A bundle whose
   * signature does not match (edited by hand, or made with a different secret) is refused.
   */
  async importBundle(
    actor: Actor,
    bundle: Bundle,
  ): Promise<{ created: string[]; skipped: Array<{ kind: string; scope: string; why: string }> }> {
    if (!bundle || bundle.format !== "poe-settings/1" || !Array.isArray(bundle.items))
      throw new SettingsError("INVALID", "this is not a settings bundle");
    const { signature, ...body } = bundle;
    if (typeof signature !== "string" || !safeEqualHex(signature, this.sign(body as any)))
      throw new SettingsError(
        "INVALID",
        "the bundle signature does not match; it was changed or made on an install with a different secret",
      );
    const created: string[] = [];
    const skipped: Array<{ kind: string; scope: string; why: string }> = [];
    for (const it of bundle.items) {
      if (!KIND_SPECS[it.kind]) {
        skipped.push({ kind: String(it.kind), scope: it.scope, why: "unknown kind" });
        continue;
      }
      if (!this.roleOk(actor, KIND_SPECS[it.kind].editRoles)) {
        skipped.push({ kind: it.kind, scope: it.scope, why: "your role cannot edit this kind" });
        continue;
      }
      const sid = settingId(it.kind, it.scope);
      const existing = this.store.get<SettingDoc>(SETTINGS_COL, sid);
      const note = `Imported from ${bundle.exportedBy} (${bundle.exportedAt.slice(0, 10)})`;
      try {
        let v: SettingVersion;
        if (!existing)
          v = this.create(actor, {
            kind: it.kind,
            scope: it.scope,
            name: it.name,
            content: it.content,
            changeNote: note,
          });
        else {
          const live = this.versionsOf(sid).find((x) => x.status === "active");
          if (live && live.contentHash === this.hash(this.cleanContent(it.kind, it.content))) {
            skipped.push({ kind: it.kind, scope: it.scope, why: "already in force" });
            continue;
          }
          v = this.newDraft(actor, sid, { changeNote: note });
          v = this.update(actor, v.id, { content: it.content });
        }
        this.store.put(VERSIONS_COL, v.id, {
          ...this.getVersion(v.id),
          origin: { kind: "import", ref: bundle.exportedBy },
          events: [...this.getVersion(v.id).events, this.ev(actor, "imported", note)],
        });
        created.push(v.id);
      } catch (e: any) {
        skipped.push({
          kind: it.kind,
          scope: it.scope,
          why: String(e?.message ?? e).slice(0, 160),
        });
      }
    }
    return { created, skipped };
  }

  /* ------------------------------------------------------------------ internals */

  private sign(body: Omit<Bundle, "signature">): string {
    return hmacHex(
      Buffer.from(this.rt.keys.derive("settings-bundle")).toString("hex"),
      canonicalJson(body),
    );
  }
  private hash(content: unknown): string {
    return sha256Hex(canonicalJson(content));
  }
  private ev(actor: Actor, event: SettingEvent["event"], note?: string): SettingEvent {
    return { at: this.now(), by: actor.id, event, note: note?.slice(0, 300) };
  }
  private versionsOfTx(tx: Store, sid: string): SettingVersion[] {
    return tx
      .list<SettingVersion>(VERSIONS_COL, (v) => v.settingId === sid)
      .map((x) => x.doc)
      .sort((a, b) => b.version - a.version);
  }

  private cleanContent(kind: SettingKind, raw: unknown): Record<string, any> {
    let c: Record<string, any>;
    try {
      c = normaliseContent(kind, raw);
    } catch {
      throw new SettingsError("INVALID", "the settings must be an object");
    }
    if (Buffer.byteLength(JSON.stringify(c)) > MAX_CONTENT_BYTES)
      throw new SettingsError("INVALID", "the settings are too large");
    return c;
  }
  private newVersion(
    sid: string,
    kind: SettingKind,
    n: number,
    title: string,
    content: Record<string, any>,
    actor: Actor,
    at: string,
    changeNote: string,
    origin?: SettingVersion["origin"],
  ): SettingVersion {
    return {
      id: versionId(sid, n),
      settingId: sid,
      kind,
      version: n,
      status: "draft",
      title,
      changeNote: changeNote.slice(0, 500),
      content: JSON.parse(JSON.stringify(content)),
      contentHash: this.hash(content),
      author: actor.id,
      createdAt: at,
      updatedAt: at,
      editors: [],
      origin,
      events: [{ at, by: actor.id, event: "created" }],
    };
  }
  private record(
    actor: Actor,
    action: string,
    v: SettingVersion,
    data: Record<string, unknown> = {},
  ): void {
    this.rt.audit({
      actor: actor.id,
      action,
      entity: "setting",
      entityId: v.settingId,
      data: { version: v.version, kind: v.kind, status: v.status, ...data },
    });
  }

  private criterionIds(scope: string): string[] | undefined {
    const units = this.store
      .list<{
        id: string;
        programmeId?: string;
      }>(C2.units, (u) => scope === "*" || u.programmeId === scope)
      .map((x) => x.id);
    if (!units.length) return undefined;
    const set = new Set(units);
    const ids = this.store
      .list<{ id: string; unitId: string }>(C2.criteria, (c) => set.has(c.unitId))
      .map((x) => x.id);
    return ids.length ? ids : undefined;
  }

  private async runValidator(
    actor: Actor,
    v: SettingVersion,
  ): Promise<NonNullable<SettingVersion["validation"]>> {
    const spec = KIND_SPECS[v.kind];
    const scope = this.getSetting(v.settingId).scope;
    const checkedAt = this.now();
    let problems: string[] = [];
    let valid = false;
    try {
      const out = await this.rt.call<{ valid: boolean; problems: string[] }>(
        spec.validator,
        validatorInput(v.kind, v.content, {
          allCriterionIds: v.kind === "portfolio_template" ? this.criterionIds(scope) : undefined,
        }),
        actor,
      );
      valid = !!out.valid;
      problems = out.problems ?? [];
    } catch (e: any) {
      problems = [
        e instanceof PoeError
          ? e.message
          : "the content is missing a required field or a field has the wrong type",
      ];
    }
    // Rules the existing checks do not cover but the running system depends on.
    if (v.kind === "export_template" && v.content.format === "pdf")
      problems = [...problems, "PDF export is not available in this release; choose zip or json"];
    return { valid: valid && problems.length === 0, problems, checkedAt, service: spec.validator };
  }
}
