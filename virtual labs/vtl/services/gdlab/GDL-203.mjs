import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const PRESETS = {
  "Instagram square": [1080, 1080],
  "Instagram portrait": [1080, 1350],
  "Story / Reel": [1080, 1920],
  "Facebook cover": [820, 312],
  "LinkedIn banner": [1584, 396],
  "YouTube thumbnail": [1280, 720],
  "A4 print @300dpi": [2480, 3508],
  "Passport 35x45mm @600dpi": [827, 1063],
};
export default svc({
  id: "GDL-203",
  lab: "GDLAB",
  title: "Multi-format crop planner: focal-point crops, safe zones, scale & upscaling warnings",
  summary:
    "Plans how one source image is cropped for several output formats: for each target size computes the largest crop of the right aspect ratio that keeps the focal point inside a chosen safe margin, the scale factor and effective resolution, warns when upscaling will blur the image and gives the exact crop rectangle in source pixels.",
  fields: [
    f("sourceWidth", "number", 4000),
    f("sourceHeight", "number", 3000),
    f("focalX", "number", 0.62, "focal point x (0-1)"),
    f("focalY", "number", 0.4, "focal point y (0-1)"),
    f("safeMarginPct", "number", 10),
    f("targets", "json", Object.keys(PRESETS)),
  ],
  run(i) {
    need(
      i.sourceWidth >= 100 &&
        i.sourceHeight >= 100 &&
        i.focalX >= 0 &&
        i.focalX <= 1 &&
        i.focalY >= 0 &&
        i.focalY <= 1 &&
        i.safeMarginPct >= 0 &&
        i.safeMarginPct < 40 &&
        Array.isArray(i.targets) &&
        i.targets.length,
      "source >= 100px, focal 0-1, margin 0-40, targets[]",
    );
    const fx = i.focalX * i.sourceWidth,
      fy = i.focalY * i.sourceHeight,
      rows = i.targets.map((nm) => {
        const t = PRESETS[nm] || (Array.isArray(nm) ? nm : null);
        need(t, `unknown target "${nm}"; use a preset name or [width,height]`);
        const [tw, th] = t,
          ar = tw / th,
          mx = i.safeMarginPct / 100;
        let cw = i.sourceWidth,
          ch = cw / ar;
        if (ch > i.sourceHeight) {
          ch = i.sourceHeight;
          cw = ch * ar;
        }
        let x = Math.min(i.sourceWidth - cw, Math.max(0, fx - cw / 2)),
          y = Math.min(i.sourceHeight - ch, Math.max(0, fy - ch / 2));
        const inX = (fx - x) / cw,
          inY = (fy - y) / ch,
          safe = inX >= mx && inX <= 1 - mx && inY >= mx && inY <= 1 - mx,
          scale = tw / cw;
        return {
          target: Array.isArray(nm) ? `${tw}x${th}` : nm,
          output: `${tw}x${th}`,
          aspect: round(ar, 3),
          cropInSource: {
            x: Math.round(x),
            y: Math.round(y),
            width: Math.round(cw),
            height: Math.round(ch),
          },
          discardedPct: round((1 - (cw * ch) / (i.sourceWidth * i.sourceHeight)) * 100, 1),
          focalPositionInCrop: { x: round(inX, 2), y: round(inY, 2) },
          focalPointInSafeZone: safe,
          scaleFactor: round(scale, 3),
          quality:
            scale > 1.5
              ? "UPSCALED >150%: visibly soft, use a larger source"
              : scale > 1
                ? "slight upscaling: acceptable"
                : "downscaled: sharp",
        };
      });
    return {
      source: `${i.sourceWidth}x${i.sourceHeight}`,
      focalPointPx: { x: Math.round(fx), y: Math.round(fy) },
      crops: rows,
      problems: rows
        .filter((r) => !r.focalPointInSafeZone || r.scaleFactor > 1.5)
        .map(
          (r) =>
            `${r.target}: ${!r.focalPointInSafeZone ? "subject too close to the edge: re-shoot wider or accept an off-centre crop" : "needs a higher-resolution source"}`,
        ),
      tip: "Shoot with spare margin around the subject. Text overlaid on a crop must stay inside the safe zone because platforms add rounded corners and interface overlays.",
    };
  },
});
