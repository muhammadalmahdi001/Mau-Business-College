import { defineService } from "../../core/service";
import { parseHtml } from "../../core/html";
/** Mobile evidence-submission audit: viewport meta present and not blocking zoom, file inputs offer camera/microphone capture where the type allows, touch targets are at least 44x44 CSS px when sizes are declared, no hover-only actions, inputs use mobile-appropriate types/autocomplete, and upload is chunked/resumable (declared) because mobile networks drop. */
export default defineService<
  {
    html: string;
    targetSizes?: Record<string, { w: number; h: number }>;
    supportsResumable?: boolean;
  },
  { passed: boolean; findings: Array<{ rule: string; message: string; line?: number }> }
>(
  { code: "POE-ACC-007", name: "Support mobile-friendly evidence submission", roles: "any" },
  ({ html, targetSizes = {}, supportsResumable }) => {
    const { all } = parseHtml(html);
    const f: Array<{ rule: string; message: string; line?: number }> = [];
    const vp = all.find((e) => e.tag === "meta" && e.attrs.name === "viewport");
    if (!vp) f.push({ rule: "viewport", message: "no viewport meta tag" });
    else {
      const c = vp.attrs.content ?? "";
      if (!/width\s*=\s*device-width/.test(c))
        f.push({
          rule: "viewport-width",
          message: "viewport should set width=device-width",
          line: vp.line,
        });
      if (/user-scalable\s*=\s*(no|0)/.test(c) || /maximum-scale\s*=\s*1(\.0)?\b/.test(c))
        f.push({ rule: "zoom-blocked", message: "viewport blocks pinch-zoom", line: vp.line });
    }
    for (const e of all) {
      if (e.tag === "input" && e.attrs.type === "file") {
        const acc = e.attrs.accept ?? "";
        if (!acc)
          f.push({ rule: "file-accept", message: "file input has no accept filter", line: e.line });
        if (/image\//.test(acc) && e.attrs.capture === undefined)
          f.push({
            rule: "capture-photo",
            message:
              'image input could offer capture="environment" so learners can use the camera directly',
            line: e.line,
          });
        if (/audio\//.test(acc) && e.attrs.capture === undefined)
          f.push({
            rule: "capture-audio",
            message: "audio input could offer capture",
            line: e.line,
          });
      }
      if (
        e.tag === "input" &&
        e.attrs.type === "text" &&
        /phone|tel|mobile/i.test(e.attrs.name ?? e.attrs.id ?? "")
      )
        f.push({ rule: "input-type", message: 'phone fields should use type="tel"', line: e.line });
      if (
        e.tag === "input" &&
        /email/i.test(e.attrs.name ?? e.attrs.id ?? "") &&
        e.attrs.type !== "email"
      )
        f.push({
          rule: "input-type",
          message: 'email fields should use type="email"',
          line: e.line,
        });
      if (e.attrs.onmouseover !== undefined || e.attrs.onmouseenter !== undefined)
        f.push({
          rule: "hover-only",
          message: "hover-only behaviour is unreachable on touch screens",
          line: e.line,
        });
      const id = e.attrs.id;
      if (id && targetSizes[id] && (targetSizes[id].w < 44 || targetSizes[id].h < 44))
        f.push({
          rule: "target-size",
          message: `#${id} is ${targetSizes[id].w}x${targetSizes[id].h}px; touch targets should be at least 44x44`,
          line: e.line,
        });
    }
    if (all.some((e) => e.tag === "input" && e.attrs.type === "file") && !supportsResumable)
      f.push({
        rule: "resumable",
        message: "uploads should be resumable (POE-ACC-009) because mobile connections drop",
      });
    return { passed: !f.length, findings: f };
  },
);
