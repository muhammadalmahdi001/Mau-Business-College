// A40 DASH028 — configurable dashboard layouts. A person saves their own widget grid; administrators set a default per role. resolve() returns the person's layout, with any widget the role default added later appended at the bottom.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { layoutProblem, resolveLayout, WIDGET_IDS, type Placement } from "./a40-cal-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL"];
type Actor = { id: string; role: string };
export const widgets = () => WIDGET_IDS;
export async function saveMine(actor: Actor, layout: Placement[], name = "My layout") {
  const bad = layoutProblem(layout);
  if (bad) return fail(400, bad);
  const ex = await prisma.dashboardLayout.findFirst({ where: { userId: actor.id } });
  const row = ex
    ? await prisma.dashboardLayout.update({
        where: { id: ex.id },
        data: { layout: layout as never, name, updatedById: actor.id, updatedAt: new Date() },
      })
    : await prisma.dashboardLayout.create({
        data: { userId: actor.id, name, layout: layout as never, updatedById: actor.id },
      });
  await audit(actor.id, "DASHBOARD_LAYOUT_SAVED", "DashboardLayout", row.id, {});
  return row;
}
export async function resetMine(actor: Actor) {
  const r = await prisma.dashboardLayout.deleteMany({ where: { userId: actor.id } });
  return { removed: r.count };
}
export async function setRoleDefault(actor: Actor, role: string, layout: Placement[]) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = layoutProblem(layout);
  if (bad) return fail(400, bad);
  const ex = await prisma.dashboardLayout.findFirst({ where: { role, isDefault: true } });
  const row = ex
    ? await prisma.dashboardLayout.update({
        where: { id: ex.id },
        data: { layout: layout as never, updatedById: actor.id, updatedAt: new Date() },
      })
    : await prisma.dashboardLayout.create({
        data: {
          role,
          isDefault: true,
          name: `${role} default`,
          layout: layout as never,
          updatedById: actor.id,
        },
      });
  await audit(actor.id, "DASHBOARD_ROLE_DEFAULT_SET", "DashboardLayout", row.id, { role });
  return row;
}
export async function resolve(actor: Actor) {
  const [def, mine] = await Promise.all([
    prisma.dashboardLayout.findFirst({ where: { role: actor.role, isDefault: true } }),
    prisma.dashboardLayout.findFirst({ where: { userId: actor.id } }),
  ]);
  return {
    source: mine ? "personal" : def ? "role_default" : "none",
    layout: resolveLayout(
      (def?.layout as Placement[]) ?? null,
      (mine?.layout as Placement[]) ?? null,
    ),
    widgets: WIDGET_IDS,
  };
}
