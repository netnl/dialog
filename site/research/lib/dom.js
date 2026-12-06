/* Copied unchanged from ZQuidZ (public/shared/js/dom.js) on 2026-12-06,
   when the research moved to its own repo. The ZQuidZ names in it are
   history; the key schedule must stay byte-for-byte what
   scripts/seal.py writes (scripts/test-research-photos.mjs holds them
   together). */

/* ============================================================
   ZQuidZ — DOM TOOLKIT
   ------------------------------------------------------------
   The only sanctioned way to build DOM in this project. There is
   deliberately no function here that accepts a string of HTML:
   every node is created and every value goes in as text or as an
   attribute, so there is no path by which data can become markup.

   The CSP also sets require-trusted-types-for 'script', which
   makes innerHTML throw in Chrome — so a mistake here fails
   loudly in development rather than shipping as an XSS hole.
   ============================================================ */

const SVG_NS = "http://www.w3.org/2000/svg";

/* Schemes allowed in href/src. A bare relative path has no scheme and is
   always fine; javascript:, data: and vbscript: never are.

   tel: was added for c.zqz.uk, where the Call button beside an emergency
   contact is most of the point of the page — without it every one of them
   would silently become "#", which is exactly the kind of failure that
   only shows up when somebody actually needs to dial. It hands a string to
   the OS dialler and cannot execute anything, so it belongs on this list
   for the same reason mailto: does. */
const ALLOWED_SCHEMES = new Set(["http", "https", "mailto", "tel"]);

export function safeUrl(value) {
  const url = String(value == null ? "" : value).trim();
  const scheme = url.match(/^([a-z][a-z0-9+.-]*):/i);
  if (!scheme) return url;
  return ALLOWED_SCHEMES.has(scheme[1].toLowerCase()) ? url : "#";
}

/* el("a", { class: "x", href: "…", text: "Label" }, child, child) */
export function el(tag, props, ...children) {
  return build(document.createElement(tag), props, children);
}

/* Same, in the SVG namespace — SVG elements created with
   createElement() render as nothing, which is a nasty silent failure. */
export function svg(tag, props, ...children) {
  return build(document.createElementNS(SVG_NS, tag), props, children);
}

export function text(value) {
  return document.createTextNode(String(value == null ? "" : value));
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function build(node, props, children) {
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;

    if (key === "html" || key === "innerHTML") {
      throw new Error("dom.js: markup strings are not accepted — build nodes.");
    } else if (key === "text") {
      node.appendChild(text(value));
    } else if (key === "class") {
      node.setAttribute("class", value);
    } else if (key === "on") {
      for (const [type, fn] of Object.entries(value)) node.addEventListener(type, fn);
    } else if (key === "data") {
      for (const [k, v] of Object.entries(value)) node.dataset[k] = v;
    } else if (key === "vars") {
      /* Custom properties only. Setting them through the CSSOM is not an
         inline style as far as CSP is concerned, and it keeps every real
         style decision in the stylesheets. */
      for (const [k, v] of Object.entries(value)) node.style.setProperty(k, v);
    } else if (key === "href" || key === "src") {
      node.setAttribute(key, safeUrl(value));
    } else {
      node.setAttribute(key, value === true ? "" : String(value));
    }
  }

  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    node.appendChild(typeof child === "string" ? text(child) : child);
  }
  return node;
}

/* ---- line art -------------------------------------------------------
   Shapes are drawn twice: once in white (the resting state) and once in
   the page accent, dashed out of sight. CSS reveals the accent copy by
   running its dash offset to zero, which reads as the colour drawing
   itself along the path. pathLength="1" normalises every path to the
   same nominal length, so one CSS rule animates all of them regardless
   of their real geometry. */

/* A circle as two arcs. Circles are authored as {t:"circle"} because that
   reads better, but they're EMITTED as paths: Safari doesn't honour
   pathLength on <circle>, so `stroke-dasharray: 1` stops meaning "one
   whole path" and becomes a literal 1-unit dash pattern — which paints a
   dotted accent outline at rest instead of nothing at all. On a <path>
   pathLength works everywhere. */
function circlePath(cx, cy, r) {
  return (
    `M ${cx - r} ${cy} ` +
    `A ${r} ${r} 0 1 0 ${cx + r} ${cy} ` +
    `A ${r} ${r} 0 1 0 ${cx - r} ${cy} Z`
  );
}

function shapeNode(shape, drawable) {
  const props = drawable ? { pathLength: "1" } : {};
  if (shape.class) props.class = shape.class;
  const d = shape.t === "circle" ? circlePath(shape.cx, shape.cy, shape.r) : shape.d;
  return svg("path", { ...props, d });
}

/* `draw: false` omits the accent layer entirely — for art that is never
   hovered (the background squids), where it would only be dead DOM.

   `fill` is an optional set of shapes painted in the page background
   UNDERNEATH everything, so a drawing can be solid rather than a
   wireframe. Icons don't use it — a 24px glyph over a button reads fine
   either way — but the squid does: see squid.js SILHOUETTE. It's a
   separate list rather than a flag on `shapes` because what encloses an
   area and what is merely a line is knowledge the drawing has, not
   something this function could work out. */
export function lineArt(
  shapes,
  { viewBox, className = "icon", title, draw = true, fill = null } = {}
) {
  return svg(
    "svg",
    {
      class: className,
      viewBox,
      "aria-hidden": title ? null : "true",
      role: title ? "img" : null,
    },
    title ? svg("title", { text: title }) : null,
    fill ? svg("g", { class: "art__fill" }, fill.map((s) => shapeNode(s, false))) : null,
    svg("g", { class: "art__base" }, shapes.map((s) => shapeNode(s, false))),
    draw ? svg("g", { class: "art__draw" }, shapes.map((s) => shapeNode(s, true))) : null
  );
}

/* Convenience: paths given as plain "M …" strings. */
export function pathShapes(list) {
  return list.map((d) => ({ t: "path", d }));
}
