import { PoeError } from "../../core/service";
import type { Actor, Role } from "../../core/types";
import { C } from "../../runtime/collections";
import { queueNotification, type PortfolioDoc } from "../../runtime/domain";
import type { Runtime } from "../../runtime/types";
import {
  effectiveDueAt,
  resolveExtraTimePct,
  type AccommodationGrant,
  type AccommodationOption,
} from "./consumers";
import { SettingsError } from "./types";
import type { SettingsService } from "./service";

export const REQUESTS_COL = "accommodation.requests";
export const GRANTS_COL = "accommodation.grants";

export interface AccommodationRequest {
  id: string;
  portfolioId: string;
  learnerId: string;
  optionKey: string;
  optionLabel: string;
  kind: AccommodationOption["kind"];
  reason: string;
  requestedExtraTimePct?: number;
  status: "pending" | "approved" | "declined" | "cancelled";
  requestedAt: string;
  decidedAt?: string;
  decidedBy?: string;
  decisionNote?: string;
  grantId?: string;
  settingVersionId: string;
}

const APPROVERS: Role[] = ["programme_coordinator", "institution_admin", "qa_officer"];

/**
 * Accommodation requests and grants. What may be asked for comes from the accommodations setting in force: a key that is not in it
 * cannot be requested, a grant remembers which version of the setting allowed it, and extra time is capped by that version's limit.
 * Approval is a person's decision (a role in APPROVERS), never the learner's own and never automatic.
 */
export class AccommodationService {
  constructor(
    private rt: Runtime,
    private settings: SettingsService,
  ) {}
  private now() {
    return this.rt.clock().toISOString();
  }

  private options(portfolio: PortfolioDoc) {
    const live = this.settings.resolve<{ options: AccommodationOption[] }>(
      "accommodations",
      portfolio.programmeId ?? "*",
    );
    return live ? { versionId: live.versionId, options: live.content.options ?? [] } : null;
  }

  private ownPortfolio(learner: Actor): PortfolioDoc {
    const mine = this.rt.store
      .list<PortfolioDoc>(C.portfolio, (p) => p.learnerId === learner.id)
      .map((x) => x.doc)
      .filter((p) => !["archived", "withdrawn"].includes(p.state))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (!mine[0]) throw new PoeError("NOT_FOUND", "you do not have an open portfolio", 404);
    return mine[0];
  }

  /** What a learner can ask for, and what they already have or have asked for. */
  forLearner(learner: Actor) {
    const p = this.ownPortfolio(learner);
    const o = this.options(p);
    const requests = this.rt.store
      .list<AccommodationRequest>(REQUESTS_COL, (r) => r.portfolioId === p.id)
      .map((x) => x.doc)
      .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
    const grants = this.grantsFor(p.id);
    return {
      portfolioId: p.id,
      configured: !!o,
      options: (o?.options ?? []).map((x) => ({
        key: x.key,
        label: x.label,
        kind: x.kind,
        maxExtraTimePct: x.maxExtraTimePct ?? null,
        defaultExtraTimePct: x.defaultExtraTimePct ?? null,
        taken: requests.some(
          (r) => r.optionKey === x.key && ["pending", "approved"].includes(r.status),
        ),
      })),
      requests,
      grants,
      due: this.dueFor(p),
    };
  }

  request(
    learner: Actor,
    input: { optionKey: string; reason: string; extraTimePct?: number },
  ): AccommodationRequest {
    const p = this.ownPortfolio(learner);
    const o = this.options(p);
    if (!o)
      throw new SettingsError(
        "STATE",
        "your college has not set up accommodations yet; speak to your coordinator",
      );
    const opt = o.options.find((x) => x.key === input.optionKey);
    if (!opt) throw new SettingsError("INVALID", "that accommodation is not offered");
    const reason = String(input.reason ?? "").trim();
    if (reason.length < 10 || reason.length > 1000)
      throw new SettingsError("INVALID", "tell us why you need this (10 to 1000 characters)");
    if (!["draft", "active", "returned"].includes(p.state))
      throw new SettingsError(
        "STATE",
        "accommodations can only be requested while your portfolio is open",
      );
    const dup = this.rt.store.list<AccommodationRequest>(
      REQUESTS_COL,
      (r) =>
        r.portfolioId === p.id &&
        r.optionKey === opt.key &&
        ["pending", "approved"].includes(r.status),
    )[0];
    if (dup)
      throw new SettingsError(
        "CONFLICT",
        dup.doc.status === "approved"
          ? "you already have this accommodation"
          : "you already asked for this; it is waiting for a decision",
      );
    let pct: number | undefined;
    try {
      pct = resolveExtraTimePct(
        opt,
        input.extraTimePct === undefined ? undefined : Number(input.extraTimePct),
      );
    } catch (e: any) {
      throw new SettingsError("INVALID", e.message);
    }
    const id = `ACR-${String(this.rt.store.nextSeq("accommodation.request")).padStart(6, "0")}`;
    const at = this.now();
    const doc: AccommodationRequest = {
      id,
      portfolioId: p.id,
      learnerId: learner.id,
      optionKey: opt.key,
      optionLabel: opt.label,
      kind: opt.kind,
      reason,
      requestedExtraTimePct: pct,
      status: "pending",
      requestedAt: at,
      settingVersionId: o.versionId,
    };
    this.rt.store.put(REQUESTS_COL, id, doc);
    this.rt.audit({
      actor: learner.id,
      action: "accommodation.requested",
      entity: "portfolio",
      entityId: p.id,
      data: { requestId: id, option: opt.key },
    });
    this.rt.bus.publish(
      "accommodation.requested",
      { requestId: id, portfolioId: p.id, learnerId: learner.id },
      { actor: learner.id, entity: { kind: "accommodation", id } },
    );
    return doc;
  }

  cancel(learner: Actor, id: string): AccommodationRequest {
    const r = this.get(id);
    if (r.learnerId !== learner.id)
      throw new SettingsError("FORBIDDEN", "this is not your request");
    if (r.status !== "pending")
      throw new SettingsError("STATE", `a ${r.status} request cannot be cancelled`);
    const next = { ...r, status: "cancelled" as const, decidedAt: this.now() };
    this.rt.store.put(REQUESTS_COL, id, next);
    return next;
  }

  /** Pending requests for the people who decide them. */
  queue(actor: Actor) {
    this.needApprover(actor);
    const people = (id: string) => this.rt.store.get<{ name?: string }>(C.person, id)?.name ?? id;
    return this.rt.store
      .list<AccommodationRequest>(REQUESTS_COL)
      .map((x) => x.doc)
      .sort(
        (a, b) =>
          (a.status === "pending" ? 0 : 1) - (b.status === "pending" ? 0 : 1) ||
          b.requestedAt.localeCompare(a.requestedAt),
      )
      .slice(0, 200)
      .map((r) => ({ ...r, learnerName: people(r.learnerId) }));
  }

  decide(
    actor: Actor,
    id: string,
    decision: { approve: boolean; note?: string; extraTimePct?: number },
  ): AccommodationRequest {
    this.needApprover(actor);
    const r = this.get(id);
    if (r.status !== "pending")
      throw new SettingsError("STATE", `this request is already ${r.status}`);
    if (r.learnerId === actor.id)
      throw new SettingsError("FOUR_EYES", "you cannot decide your own request");
    const note = String(decision.note ?? "").trim();
    if (!decision.approve && note.length < 5)
      throw new SettingsError("INVALID", "say why the request is declined (at least 5 characters)");
    const at = this.now();
    let grantId: string | undefined;
    if (decision.approve) {
      // The version of the setting that allowed the request is the one that bounds the grant, even if a newer version is live now.
      const v = this.rt.store.get<{ content: { options: AccommodationOption[] } }>(
        "settings.versions",
        r.settingVersionId,
      );
      const opt = v?.content.options.find((o) => o.key === r.optionKey);
      if (!opt)
        throw new SettingsError(
          "STATE",
          "the accommodation is no longer defined; decline this request and ask the learner to apply again",
        );
      let pct: number | undefined;
      try {
        pct = resolveExtraTimePct(opt, decision.extraTimePct ?? r.requestedExtraTimePct);
      } catch (e: any) {
        throw new SettingsError("INVALID", e.message);
      }
      grantId = `ACG-${String(this.rt.store.nextSeq("accommodation.grant")).padStart(6, "0")}`;
      const grant: AccommodationGrant = {
        id: grantId,
        portfolioId: r.portfolioId,
        learnerId: r.learnerId,
        optionKey: r.optionKey,
        kind: r.kind,
        extraTimePct: pct,
        approvedBy: actor.id,
        approvedAt: at,
        settingVersionId: r.settingVersionId,
      };
      this.rt.store.put(GRANTS_COL, grantId, grant);
    }
    const next: AccommodationRequest = {
      ...r,
      status: decision.approve ? "approved" : "declined",
      decidedAt: at,
      decidedBy: actor.id,
      decisionNote: note || undefined,
      grantId,
    };
    this.rt.store.put(REQUESTS_COL, id, next);
    this.rt.audit({
      actor: actor.id,
      action: decision.approve ? "accommodation.approved" : "accommodation.declined",
      entity: "portfolio",
      entityId: r.portfolioId,
      data: { requestId: id, option: r.optionKey, grantId },
    });
    queueNotification(
      this.rt.store,
      {
        to: r.learnerId,
        channel: "email",
        template: decision.approve ? "accommodation.approved" : "accommodation.declined",
        vars: { option: r.optionLabel, note },
        dedupeKey: `accommodation:${id}:${next.status}`,
      },
      at,
    );
    this.rt.bus.publish(
      "accommodation.decided",
      {
        requestId: id,
        portfolioId: r.portfolioId,
        learnerId: r.learnerId,
        userId: r.learnerId,
        approved: decision.approve,
      },
      { actor: actor.id, entity: { kind: "accommodation", id } },
    );
    return next;
  }

  revoke(actor: Actor, grantId: string, note: string): AccommodationGrant {
    this.needApprover(actor);
    const g = this.rt.store.get<AccommodationGrant>(GRANTS_COL, grantId);
    if (!g) throw new SettingsError("NOT_FOUND", "that accommodation does not exist");
    if (g.revokedAt) return g;
    if (String(note ?? "").trim().length < 5)
      throw new SettingsError("INVALID", "say why it is being withdrawn");
    const next = { ...g, revokedAt: this.now() };
    this.rt.store.put(GRANTS_COL, grantId, next);
    this.rt.audit({
      actor: actor.id,
      action: "accommodation.revoked",
      entity: "portfolio",
      entityId: g.portfolioId,
      data: { grantId, note },
    });
    return next;
  }

  grantsFor(portfolioId: string): AccommodationGrant[] {
    return this.rt.store
      .list<AccommodationGrant>(GRANTS_COL, (g) => g.portfolioId === portfolioId && !g.revokedAt)
      .map((x) => x.doc);
  }

  /** The date a portfolio is actually due once approved extra time is added. */
  dueFor(p: PortfolioDoc): {
    dueAt: string | null;
    originalDueAt: string | null;
    extraDays: number;
    extraTimePct: number;
  } {
    const due = p.dueAt ?? null;
    if (!due) return { dueAt: null, originalDueAt: null, extraDays: 0, extraTimePct: 0 };
    const r = effectiveDueAt(p.createdAt, due, this.grantsFor(p.id));
    return {
      dueAt: r.dueAt,
      originalDueAt: due,
      extraDays: r.extraDays,
      extraTimePct: r.extraTimePct,
    };
  }

  private get(id: string): AccommodationRequest {
    const r = this.rt.store.get<AccommodationRequest>(REQUESTS_COL, id);
    if (!r) throw new SettingsError("NOT_FOUND", "that request does not exist");
    return r;
  }
  private needApprover(actor: Actor) {
    if (actor.id.startsWith("svc:"))
      throw new SettingsError("FORBIDDEN", "a machine key cannot decide requests; a person must");
    if (!actor.roles.some((r) => APPROVERS.includes(r)))
      throw new SettingsError("FORBIDDEN", "your role cannot decide accommodation requests");
  }
}
