import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "GDL-108",
  lab: "GDLAB",
  title: "Logo clear-space, minimum-size & placement compliance checker",
  summary:
    "Checks logo placements against brand rules: clear space as a multiple of the logo's x-height unit, minimum print and screen size, aspect-ratio distortion, and collisions with neighbouring elements, listing each violation.",
  fields: [
    f("logo", "json", {
      naturalW: 600,
      naturalH: 200,
      clearSpaceUnits: 1,
      unitFractionOfHeight: 0.25,
    }),
    f("minimum", "json", { printMm: 20, screenPx: 96 }),
    f("placements", "json", [
      {
        id: "Letterhead",
        medium: "print",
        w: 40,
        h: 13.3,
        x: 20,
        y: 10,
        neighbours: [{ name: "Address", x: 70, y: 12, w: 50, h: 10 }],
      },
      { id: "Web header", medium: "screen", w: 120, h: 40, x: 16, y: 16, neighbours: [] },
      { id: "Badge", medium: "print", w: 15, h: 5, x: 5, y: 5, neighbours: [] },
    ]),
  ],
  run(i) {
    const L = i.logo,
      ar = L.naturalW / L.naturalH,
      res = i.placements.map((p) => {
        const v = [],
          unit = p.h * L.unitFractionOfHeight,
          clear = unit * L.clearSpaceUnits,
          min = p.medium === "print" ? i.minimum.printMm : i.minimum.screenPx;
        if (p.w < min)
          v.push(`width ${p.w}${p.medium === "print" ? "mm" : "px"} below minimum ${min}`);
        const par = p.w / p.h;
        if (Math.abs(par / ar - 1) > 0.02)
          v.push(`aspect ratio distorted by ${round((par / ar - 1) * 100, 1)}%`);
        const box = {
          x0: p.x - clear,
          y0: p.y - clear,
          x1: p.x + p.w + clear,
          y1: p.y + p.h + clear,
        };
        for (const n of p.neighbours)
          if (n.x < box.x1 && n.x + n.w > box.x0 && n.y < box.y1 && n.y + n.h > box.y0)
            v.push(`"${n.name}" intrudes into the clear space (${round(clear, 1)} required)`);
        if (p.x < clear || p.y < clear)
          v.push("too close to the page/canvas edge for the clear-space rule");
        return {
          placement: p.id,
          clearSpaceRequired: round(clear, 2),
          compliant: !v.length,
          violations: v,
        };
      });
    return {
      logoAspectRatio: round(ar, 3),
      results: res,
      compliant: res.filter((r) => r.compliant).length,
      nonCompliant: res.filter((r) => !r.compliant).map((r) => r.placement),
    };
  },
});
