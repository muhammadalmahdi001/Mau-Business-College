import { defineService } from "../../core/service";
import { parseHtml } from "../../core/html";
/** Keyboard-navigation audit of generated markup: every control must be reachable and operable by keyboard — no positive tabindex (it breaks natural order), no click handlers on non-interactive elements without role+tabindex, no tabindex=-1 on required controls, a skip link to main content, a main landmark, and no keyboard traps declared via aria-modal without a close control. Findings carry the line number. */
export default defineService<
  { html: string },
  {
    passed: boolean;
    findings: Array<{ rule: string; line: number; message: string; severity: "error" | "warn" }>;
    interactiveCount: number;
  }
>({ code: "POE-ACC-001", name: "Support keyboard navigation", roles: "any" }, ({ html }) => {
  const { all } = parseHtml(html);
  const f: Array<{ rule: string; line: number; message: string; severity: "error" | "warn" }> = [];
  const NATIVE = new Set(["a", "button", "input", "select", "textarea", "summary", "details"]);
  let n = 0;
  for (const e of all) {
    const ti = e.attrs.tabindex;
    const native =
      NATIVE.has(e.tag) &&
      !(e.tag === "a" && e.attrs.href === undefined) &&
      !(e.tag === "input" && e.attrs.type === "hidden");
    if (native || ti !== undefined) n++;
    if (ti !== undefined && Number(ti) > 0)
      f.push({
        rule: "no-positive-tabindex",
        line: e.line,
        message: `tabindex="${ti}" overrides natural tab order`,
        severity: "error",
      });
    if (e.attrs.onclick !== undefined && !NATIVE.has(e.tag)) {
      const role = e.attrs.role;
      if (!role || ti === undefined)
        f.push({
          rule: "click-needs-keyboard",
          line: e.line,
          message: `<${e.tag}> has a click handler but is not keyboard operable (use <button> or add role and tabindex="0" with key handlers)`,
          severity: "error",
        });
    }
    if (e.tag === "a" && e.attrs.href === undefined && e.attrs.onclick !== undefined)
      f.push({
        rule: "anchor-without-href",
        line: e.line,
        message: "<a> without href is not focusable; use <button>",
        severity: "error",
      });
    if (ti === "-1" && NATIVE.has(e.tag) && e.attrs.required !== undefined)
      f.push({
        rule: "required-control-unreachable",
        line: e.line,
        message: "required control removed from tab order",
        severity: "error",
      });
    if (
      e.attrs["aria-modal"] === "true" &&
      !e.children.some((c) => /close|cancel|dismiss/i.test(c.attrs["aria-label"] ?? c.text))
    )
      f.push({
        rule: "modal-needs-close",
        line: e.line,
        message: "modal dialog has no visible close control: a keyboard trap",
        severity: "warn",
      });
  }
  if (!all.some((e) => e.tag === "main" || e.attrs.role === "main"))
    f.push({ rule: "main-landmark", line: 1, message: "no <main> landmark", severity: "warn" });
  const first = all.find((e) => e.tag === "a" && e.attrs.href?.startsWith("#"));
  if (all.some((e) => e.tag === "nav") && !first)
    f.push({
      rule: "skip-link",
      line: 1,
      message: "no skip link to the main content",
      severity: "warn",
    });
  return { passed: !f.some((x) => x.severity === "error"), findings: f, interactiveCount: n };
});
