import { describe, expect, it } from "vitest";
import { buildAct, fillPath, pathsOf } from "./feature-kit";

describe("feature kit", () => {
  it("fills path placeholders from the row, then the form", () => {
    expect(fillPath("/api/x/{id}/y/{slug}", { id: "a b" }, { slug: "s" }).path).toBe(
      "/x/a%20b/y/s",
    );
    expect(() => fillPath("/api/x/{id}", undefined, {})).toThrow("id is required.");
  });
  it("sends GET fields as a query and others as a JSON body", () => {
    expect(
      buildAct(
        {
          label: "g",
          method: "GET",
          path: "/api/x",
          fields: [{ name: "q", label: "Q", req: true }],
        },
        undefined,
        { q: "a&b" },
      ).url,
    ).toBe("/x?q=a%26b");
    const r = buildAct(
      {
        label: "p",
        method: "POST",
        path: "/api/x/{id}",
        fromRow: { slug: "slug" },
        fields: [
          { name: "id", label: "Id" },
          { name: "n", label: "N", kind: "number" },
          { name: "l", label: "L", kind: "list" },
          { name: "b", label: "B", kind: "bool" },
        ],
      },
      { id: "1", slug: "s" },
      { n: "3", l: "a, b", b: true },
    );
    expect(r.url).toBe("/x/1");
    expect(JSON.parse(r.init!.body as string)).toEqual({ slug: "s", n: 3, l: ["a", "b"], b: true });
  });
  it("nests fields under `into` and rejects bad input", () => {
    const r = buildAct(
      {
        label: "p",
        method: "POST",
        path: "/api/x",
        fields: [
          { name: "roles", label: "R", kind: "list", into: "audience" },
          { name: "kind", label: "K", into: "audience" },
        ],
      },
      undefined,
      { roles: "A,B", kind: "roles" },
    );
    expect(JSON.parse(r.init!.body as string)).toEqual({
      audience: { roles: ["A", "B"], kind: "roles" },
    });
    expect(() =>
      buildAct(
        {
          label: "p",
          method: "POST",
          path: "/api/x",
          fields: [{ name: "j", label: "J", kind: "json" }],
        },
        undefined,
        { j: "{" },
      ),
    ).toThrow("not valid JSON");
    expect(() =>
      buildAct(
        {
          label: "p",
          method: "POST",
          path: "/api/x",
          fields: [{ name: "r", label: "Reason", req: true }],
        },
        undefined,
        {},
      ),
    ).toThrow("Reason is required.");
  });
  it("lists every route a spec calls", () => {
    expect(
      pathsOf({
        slug: "s",
        title: "t",
        blurb: "b",
        portals: ["admin"],
        tabs: [
          {
            id: "t",
            label: "T",
            codes: [],
            panels: [
              {
                t: "records",
                title: "r",
                path: "/api/a",
                rowActions: [{ label: "x", method: "POST", path: "/api/a/{id}" }],
              },
            ],
          },
        ],
      }),
    ).toEqual(["GET /api/a", "POST /api/a/{id}"]);
  });
});
