import { describe, expect, it } from "vitest";
import { ADMIN_GROUPS, groupIndexFor, groupNavLinks, locationFor, portalOf } from "./nav-groups";

describe("nav-groups (A55)", () => {
  const links = [
    { to: "/admin/dashboard", label: "Dashboard" },
    { to: "/admin/ledger", label: "General Ledger" },
    { to: "/admin/finance", label: "Finance" },
    { to: "/admin/registry", label: "Registry Actions" },
    { to: "/admin/brand-new-screen", label: "Brand new" },
    { to: "/admin/finance", label: "Finance (dup)" },
  ];
  it("splits a flat list into labelled sections, in section order", () => {
    const g = groupNavLinks("admin", links);
    expect(g.map((x) => x.label)).toEqual([
      "Dashboard",
      "Admissions & Registry",
      "Finance & Assets",
      "More tools",
    ]);
  });
  it("orders links inside a section by the section's own order and shows duplicates once", () => {
    const fin = groupNavLinks("admin", links).find((x) => x.key === "finance")!;
    expect(fin.links.map((l) => l.label)).toEqual(["Finance", "General Ledger"]);
  });
  it("puts an unlisted screen in More tools rather than hiding it", () => {
    expect(
      (() => {
        const g = groupNavLinks("admin", links);
        return g[g.length - 1].links[0].to;
      })(),
    ).toBe("/admin/brand-new-screen");
  });
  it("names where a page lives for the top bar", () => {
    expect(locationFor("admin", "/admin/ledger", links)).toEqual({
      group: "Finance & Assets",
      page: "General Ledger",
    });
    expect(locationFor("admin", "/admin/nowhere", links)).toBeNull();
  });
  it("detects the portal and leaves other portals ungrouped", () => {
    expect(portalOf("/trainer/courses")).toBe("trainer");
    expect(groupNavLinks("other", links)).toEqual([]);
    expect(groupIndexFor("other", "/x/y")).toBe(-1);
  });
  it("lists no path in two admin sections", () => {
    const all = ADMIN_GROUPS.flatMap((d) => d.paths);
    expect(new Set(all).size).toBe(all.length);
  });
});
