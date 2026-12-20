import { defineService } from "../../core/service";
import type { Role } from "../../core/types";

export interface PreviewItem {
  evidenceId: string;
  folioRef: string;
  title: string;
  status: string;
  kind: string;
  pages?: number;
  confidential?: boolean;
}
export interface PreviewSection {
  id: string;
  title: string;
  order: number;
  items: PreviewItem[];
}
export interface PreviewInput {
  portfolioTitle: string;
  sections: PreviewSection[];
  viewerRole: Role;
  viewerIsOwner: boolean;
  confidentialViewers?: Role[];
}
export interface PreviewOutput {
  title: string;
  sections: Array<{
    id: string;
    title: string;
    items: Array<{ folioRef: string; title: string; status: string; masked: boolean }>;
  }>;
  counts: { items: number; hiddenDrafts: number; masked: number; emptySections: number };
  estimatedPages: number;
  warnings: string[];
}

/** Builds the complete read-only portfolio preview in folio order, hiding other people's drafts and masking confidential items by viewer role. */
export default defineService<PreviewInput, PreviewOutput>(
  { code: "POE-FOL-018", name: "Preview the complete portfolio", roles: "any" },
  ({
    portfolioTitle,
    sections,
    viewerRole,
    viewerIsOwner,
    confidentialViewers = [
      "internal_assessor",
      "internal_verifier",
      "external_verifier",
      "programme_coordinator",
      "qa_officer",
    ],
  }) => {
    let hiddenDrafts = 0,
      masked = 0,
      items = 0,
      pages = 0;
    const warnings: string[] = [];
    const out = [...sections]
      .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title))
      .map((s) => ({
        id: s.id,
        title: s.title,
        items: [...s.items]
          .sort((a, b) => a.folioRef.localeCompare(b.folioRef, undefined, { numeric: true }))
          .flatMap((it) => {
            if (it.status === "draft" && !viewerIsOwner) {
              hiddenDrafts++;
              return [];
            }
            const mask =
              !!it.confidential && !viewerIsOwner && !confidentialViewers.includes(viewerRole);
            if (mask) masked++;
            items++;
            pages += it.pages ?? 1;
            return [
              {
                folioRef: it.folioRef,
                title: mask ? "Confidential item" : it.title,
                status: it.status,
                masked: mask,
              },
            ];
          }),
      }));
    const emptySections = out.filter((s) => s.items.length === 0).length;
    out
      .filter((s) => s.items.length === 0)
      .forEach((s) => warnings.push(`section '${s.title}' has no evidence`));
    const refs = out.flatMap((s) => s.items.map((i) => i.folioRef));
    refs
      .filter((r, i) => refs.indexOf(r) !== i)
      .forEach((r) => warnings.push(`folio reference ${r} appears more than once`));
    return {
      title: portfolioTitle,
      sections: out,
      counts: { items, hiddenDrafts, masked, emptySections },
      estimatedPages: pages,
      warnings,
    };
  },
);
