import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "GDL-102",
  lab: "GDLAB",
  title: "Print-readiness: pixel size, effective DPI, bleed and file-size",
  summary:
    "Given artwork size in pixels and the print size, computes effective DPI, the maximum print size at 300 dpi, required bleed and canvas size, and the uncompressed file size, flagging images that will print soft.",
  fields: [
    f("widthPx", "number", 2480),
    f("heightPx", "number", 3508),
    f("printWidthMm", "number", 210),
    f("printHeightMm", "number", 297),
    f("bleedMm", "number", 3),
    f("targetDpi", "number", 300),
    f("channels", "number", 4),
    f("bitDepth", "number", 8),
  ],
  run(i) {
    need(
      i.widthPx > 0 &&
        i.heightPx > 0 &&
        i.printWidthMm > 0 &&
        i.printHeightMm > 0 &&
        i.targetDpi > 0,
      "all dimensions > 0",
    );
    const mm = 25.4,
      dpiX = (i.widthPx / i.printWidthMm) * mm,
      dpiY = (i.heightPx / i.printHeightMm) * mm,
      eff = Math.min(dpiX, dpiY),
      canvasW = i.printWidthMm + 2 * i.bleedMm,
      canvasH = i.printHeightMm + 2 * i.bleedMm,
      needW = Math.ceil((canvasW / mm) * i.targetDpi),
      needH = Math.ceil((canvasH / mm) * i.targetDpi),
      bytes = i.widthPx * i.heightPx * i.channels * (i.bitDepth / 8);
    return {
      effectiveDpi: round(eff, 1),
      aspectMatch: Math.abs(i.widthPx / i.heightPx - i.printWidthMm / i.printHeightMm) < 0.01,
      verdict:
        eff >= i.targetDpi - 0.5
          ? "OK for print"
          : eff >= i.targetDpi * 0.67
            ? "ACCEPTABLE for viewing distance >1 m only"
            : "TOO LOW: will print soft or pixelated",
      maxPrintAtTargetDpi_mm: [
        round((i.widthPx / i.targetDpi) * mm, 0),
        round((i.heightPx / i.targetDpi) * mm, 0),
      ],
      canvasWithBleed_mm: [canvasW, canvasH],
      pixelsNeededWithBleed: [needW, needH],
      pixelsShortfall: [Math.max(0, needW - i.widthPx), Math.max(0, needH - i.heightPx)],
      uncompressedFileMB: round(bytes / 1048576, 1),
      checklist: [
        "Extend backgrounds into the bleed",
        "Keep text 5 mm inside the trim",
        "Embed or outline fonts",
        "Export CMYK PDF/X with crop marks",
      ],
    };
  },
});
