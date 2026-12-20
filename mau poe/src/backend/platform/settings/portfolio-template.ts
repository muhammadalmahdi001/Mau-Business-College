import type { Actor } from "../../core/types";
import { C, C2 } from "../../runtime/collections";
import type { EvidenceDoc, PortfolioDoc } from "../../runtime/domain";
import type { Runtime } from "../../runtime/types";
import { settingId } from "./service";
import { SETTINGS_COL, VERSIONS_COL, type SettingDoc, type SettingVersion } from "./types";

/**
 * The portfolio template that applies to a portfolio: the newest version of the programme's template (or the institution default)
 * that was already in force when the portfolio was created. A template change therefore applies to portfolios created after it goes
 * live, and a learner who started under one standard is never moved to another half way through. No template, or one that went live
 * after the portfolio was created, means the portfolio is judged only by its criteria, exactly as before this feature existed.
 */
export interface AppliedTemplate {
  settingId: string;
  versionId: string;
  version: number;
  name: string;
  content: any;
}

export function templateFor(
  rt: Runtime,
  p: Pick<PortfolioDoc, "programmeId" | "createdAt">,
): AppliedTemplate | null {
  for (const scope of [p.programmeId, "*"]) {
    if (!scope) continue;
    const sid = settingId("portfolio_template", scope);
    const s = rt.store.get<SettingDoc>(SETTINGS_COL, sid);
    if (!s || (s.archived && !s.activeVersion && false)) continue;
    const eligible = rt.store
      .list<SettingVersion>(
        VERSIONS_COL,
        (v) =>
          v.settingId === sid &&
          (v.status === "active" || v.status === "superseded") &&
          !!v.effectiveFrom &&
          v.effectiveFrom <= p.createdAt,
      )
      .map((x) => x.doc)
      .sort((a, b) => b.version - a.version);
    if (eligible[0])
      return {
        settingId: sid,
        versionId: eligible[0].id,
        version: eligible[0].version,
        name: String(eligible[0].content?.name ?? s.name),
        content: eligible[0].content,
      };
  }
  return null;
}

export interface TemplateBlocker {
  kind: "template_section";
  params: { sectionId: string; title: string; why: string; count: number; sectionKind: string };
}
export interface SectionState {
  id: string;
  title: string;
  kind: string;
  required: boolean;
  items: number;
  satisfied: boolean | null;
  why?: string;
}

const LIVE = new Set(["submitted", "accepted", "staged"]);
const SYSTEM: Actor = { id: "system:settings", roles: ["qa_officer"] };

/**
 * Counts what the portfolio holds for each section and asks the template service (POE-ADM-003) which sections are satisfied. Evidence
 * sections count live evidence that is linked to one of the section's criteria (or all live evidence when the section names none);
 * the reflection section counts reflections; declarations are judged by the existing declaration check, and statement or checklist
 * sections have no stored content to count, so they are reported as not checked rather than guessed.
 */
export function templateStatus(
  rt: Runtime,
  p: PortfolioDoc,
  evidence: EvidenceDoc[],
  links: Array<{ evidenceId?: string; criterionId?: string }>,
  declarationSigned: boolean,
): { template: AppliedTemplate | null; sections: SectionState[]; blockers: TemplateBlocker[] } {
  const template = templateFor(rt, p);
  if (!template) return { template: null, sections: [], blockers: [] };
  const t = template.content as {
    sections: Array<{
      id: string;
      title: string;
      kind: string;
      required: boolean;
      criterionIds?: string[];
      evidenceKinds?: string[];
      minItems?: number;
      maxItems?: number;
    }>;
  };
  const live = evidence.filter((e) => LIVE.has(e.status));
  const reflections =
    rt.store.list(C2.reflections, (r: any) => r.portfolioId === p.id || false).length ||
    rt.store.list(C2.reflections).filter((x) => x.id.startsWith(`${p.id}:`)).length;
  const contents: Record<string, { items: number; kinds?: string[] }> = {};
  const state: SectionState[] = [];
  for (const s of t.sections) {
    let items = 0;
    let kinds: string[] | undefined;
    let checked = true;
    if (s.kind === "evidence") {
      const ids = s.criterionIds?.length ? new Set(s.criterionIds) : null;
      const hit = live.filter(
        (e) =>
          !ids ||
          (e.criterionIds ?? []).some((c) => ids.has(c)) ||
          links.some((l) => l.evidenceId === e.id && l.criterionId && ids.has(l.criterionId)),
      );
      items = hit.length;
      kinds = [...new Set(hit.map((e) => e.kind as string))];
    } else if (s.kind === "reflection") items = reflections;
    else if (s.kind === "declaration") items = declarationSigned ? 1 : 0;
    else checked = false;
    if (checked) contents[s.id] = { items, kinds };
    else
      state.push({
        id: s.id,
        title: s.title,
        kind: s.kind,
        required: s.required,
        items: 0,
        satisfied: null,
      });
  }
  const checkable = { ...t, sections: t.sections.filter((s) => s.id in contents) };
  const out = rt.services["POE-ADM-003"].execute(
    {
      template: {
        id: template.settingId,
        name: template.name,
        programmeId: p.programmeId ?? "*",
        version: template.version,
        sections: checkable.sections,
      },
      contents,
    },
    { actor: SYSTEM, now: rt.clock, rt },
  ) as { sectionStatus?: Array<{ id: string; satisfied: boolean; why?: string }> };
  const byId = new Map((out.sectionStatus ?? []).map((s) => [s.id, s] as const));
  const blockers: TemplateBlocker[] = [];
  for (const s of checkable.sections) {
    const r = byId.get(s.id);
    const items = contents[s.id].items;
    state.push({
      id: s.id,
      title: s.title,
      kind: s.kind,
      required: s.required,
      items,
      satisfied: r?.satisfied ?? false,
      why: r?.why,
    });
    // The declaration has its own blocker in the readiness check; do not list it twice.
    if (s.required && r && !r.satisfied && s.kind !== "declaration")
      blockers.push({
        kind: "template_section",
        params: {
          sectionId: s.id,
          title: s.title,
          why: r.why ?? "",
          count: items,
          sectionKind: s.kind,
        },
      });
  }
  const order = new Map(t.sections.map((s, i) => [s.id, i] as const));
  state.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  return { template, sections: state, blockers };
}
void C;
