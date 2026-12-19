// SVG sanitiser. Services return SVG strings built from learner input, so we never assign them to
// innerHTML. We parse, keep only an allowlist of elements and attributes, drop scripts, event
// handlers, external references and CSS that can load resources, and import the clean tree.
const SVG_NS = "http://www.w3.org/2000/svg";

const ELEMENTS = new Set([
  "svg",
  "g",
  "defs",
  "title",
  "desc",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "text",
  "tspan",
  "lineargradient",
  "radialgradient",
  "stop",
  "clippath",
  "mask",
  "pattern",
  "marker",
  "symbol",
  "use",
  "image",
]);
const ATTRS = new Set([
  "id",
  "class",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "d",
  "points",
  "width",
  "height",
  "viewbox",
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-miterlimit",
  "opacity",
  "transform",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "text-anchor",
  "dominant-baseline",
  "alignment-baseline",
  "letter-spacing",
  "dx",
  "dy",
  "offset",
  "stop-color",
  "stop-opacity",
  "gradientunits",
  "gradienttransform",
  "patternunits",
  "patterntransform",
  "clip-path",
  "mask",
  "marker-start",
  "marker-mid",
  "marker-end",
  "markerwidth",
  "markerheight",
  "refx",
  "refy",
  "orient",
  "preserveaspectratio",
  "role",
  "aria-label",
  "aria-hidden",
  "xmlns",
  "visibility",
  "display",
  "rotate",
  "textlength",
]);
// Harmless wrappers (links, switches) are removed but their drawable children are kept.
const UNWRAP = new Set(["a", "switch"]);
function appendUnwrapped(src, target, doc) {
  for (const child of [...src.childNodes]) {
    if (child.nodeType === 3) target.append(doc.createTextNode(child.nodeValue));
    else if (child.nodeType === 1) {
      const c = copyNode(child, doc);
      if (c) target.append(c);
      else if (UNWRAP.has(child.localName.toLowerCase())) appendUnwrapped(child, target, doc);
    }
  }
}
const URL_FN = /url\(\s*['"]?\s*([^)'"]*)/i;

/** Only same-document references (#id) are allowed anywhere a URL can appear. */
function localRef(v) {
  const m = URL_FN.exec(v);
  return !m || m[1].trim().startsWith("#");
}

function cleanAttr(name, value) {
  const n = name.toLowerCase();
  if (n.startsWith("on")) return null;
  if (n === "href" || n === "xlink:href")
    return /^#[\w:.-]+$/.test(value.trim()) ? value.trim() : null;
  if (n === "style") {
    // keep only simple declarations that cannot fetch resources
    const safe = value
      .split(";")
      .map((d) => d.trim())
      .filter(
        (d) =>
          d &&
          !/url\(|expression|javascript:|@import|behavior|binding/i.test(d) &&
          /^[a-z-]+\s*:/i.test(d),
      );
    return safe.length ? safe.join("; ") : null;
  }
  if (!ATTRS.has(n)) return null;
  if (/javascript:|data:text\/html/i.test(value)) return null;
  if (!localRef(value)) return null;
  return value;
}

function copyNode(src, doc) {
  const tag = src.localName.toLowerCase();
  if (!ELEMENTS.has(tag)) return null;
  if (tag === "image") return null; // raster/remote images are not needed for lab output
  const el = doc.createElementNS(SVG_NS, src.localName);
  for (const a of [...src.attributes]) {
    const v = cleanAttr(a.name, a.value);
    if (v === null) continue;
    if (a.name === "xlink:href") el.setAttributeNS("http://www.w3.org/1999/xlink", "xlink:href", v);
    else el.setAttribute(a.name === "viewbox" ? "viewBox" : a.name, v);
  }
  for (const child of [...src.childNodes]) {
    if (child.nodeType === 3) el.append(doc.createTextNode(child.nodeValue));
    else if (child.nodeType === 1) {
      const c = copyNode(child, doc);
      if (c) el.append(c);
      else if (UNWRAP.has(child.localName.toLowerCase())) appendUnwrapped(child, el, doc);
    }
  }
  return el;
}

/** Returns a sanitised <svg> element, or null if the string is not usable SVG. */
export function safeSvg(markup, { maxLength = 800000 } = {}) {
  if (typeof markup !== "string" || markup.length > maxLength || !/<svg[\s>]/i.test(markup))
    return null;
  let parsed;
  try {
    parsed = new DOMParser().parseFromString(markup, "image/svg+xml");
  } catch {
    return null;
  }
  const root = parsed.documentElement;
  if (!root || root.localName.toLowerCase() !== "svg" || parsed.querySelector("parsererror"))
    return null;
  const clean = copyNode(root, document);
  if (!clean) return null;
  clean.setAttribute("xmlns", SVG_NS);
  if (!clean.getAttribute("role")) clean.setAttribute("role", "img");
  return clean;
}

export function svgToString(el) {
  return new XMLSerializer().serializeToString(el);
}
