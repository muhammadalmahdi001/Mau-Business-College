import { createHash } from "node:crypto";
import { conflict, ensure, forbidden, needRt, notFound } from "../../core/service";
import type { Ctx } from "../../core/types";
import { C, C2 } from "../../runtime/collections";
import type { EvidenceDoc, PortfolioDoc } from "../../runtime/domain";
export interface FolioEntry {
  evidenceId: string;
  folioNo: number;
  ref: string;
  assignedAt: string;
  assignedBy: string;
}
export interface FolioDoc {
  portfolioId: string;
  entries: FolioEntry[];
  frozenAt?: string;
  frozenBy?: string;
  nextNo: number;
}
export const portfolioOrThrow = (ctx: Ctx, id: string): PortfolioDoc => {
  const p = needRt(ctx).store.get<PortfolioDoc>(C.portfolio, id);
  if (!p) throw notFound("portfolio not found");
  return p;
};
export const loadFolio = (ctx: Ctx, portfolioId: string): FolioDoc =>
  needRt(ctx).store.get<FolioDoc>(C2.folio, portfolioId) ?? { portfolioId, entries: [], nextNo: 1 };
export const saveFolio = (ctx: Ctx, f: FolioDoc): void => {
  needRt(ctx).store.put(C2.folio, f.portfolioId, f);
};
/** Stable, human-quotable reference: portfolio-folio number plus 4 hex chars of a hash of the evidence id and file hash, so a typo in a quoted reference is detectable. */
export function makeRef(
  portfolioId: string,
  folioNo: number,
  evidenceId: string,
  sha256: string,
): string {
  const chk = createHash("sha256")
    .update(`${portfolioId}|${folioNo}|${evidenceId}|${sha256}`)
    .digest("hex")
    .slice(0, 4)
    .toUpperCase();
  return `${portfolioId}/F${String(folioNo).padStart(3, "0")}-${chk}`;
}
export function parseRef(
  ref: string,
): { portfolioId: string; folioNo: number; check: string } | null {
  const m = /^(.+)\/F(\d{3,})-([0-9A-F]{4})$/.exec(ref.trim());
  return m ? { portfolioId: m[1], folioNo: Number(m[2]), check: m[3] } : null;
}
export function canAccessPortfolio(ctx: Ctx, p: PortfolioDoc): boolean {
  return p.learnerId === ctx.actor.id || ctx.actor.roles.some((r) => r !== "student");
}
export { conflict, ensure, forbidden, needRt, notFound, C, C2 };
export type { EvidenceDoc, PortfolioDoc };
