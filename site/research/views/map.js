/* Dialog Research — the map: Indonesia's 38 provinces and a pin for every group.

   No tiles (Danny, 2026-11-16: no outside servers). The land is SVG paths
   from scripts/gen-research-map.py: BPS's own regency borders merged into
   provinces, coarse for the whole country (map-data.js) and within ~220 m
   once zoomed in (map-fine.js, fetched the first time it is needed).

   ZOOM IS THE viewBox, as in shared/js/worldmap.js: the view is a centre
   and a scale (screen pixels per map unit, a unit being a thousandth of a
   degree), and every frame sets the viewBox from them. Strokes are
   non-scaling, so a border stays one pixel at any zoom. The pins are HTML
   over the map, placed by the same arithmetic (`place`), so they keep the
   research app's look: a status-coloured dot and a label.

   The zoom levels the old Leaflet map used still decide what shows
   (subgroups only once zoomed in): `level` turns the scale back into a
   Leaflet zoom so the same thresholds hold.

   A click on a pin opens its popup (Danny, 2026-11-16): the scouting
   scores and a paragraph on the group (scout.js), with a link to its page.
   On a phone the popup is a sheet along the bottom. A click with a
   modifier key still opens the page itself. */

import { MAP } from "../map-data.js";
import { KIND, STATUS, el, groupUrl, statusChip, svgEl } from "../core.js";
import { attachPreviews } from "../render.js";
import { headNode, pageLink, scoutNode, unscoredNode } from "../scout.js";

const DETAIL_AT = 40; /* pixels per degree from which the fine borders are drawn */
const MAX_PPD = 6000; /* deepest zoom, pixels per degree (about Leaflet 12.4) */
const WHEEL_RATE = 0.0016;
const DRAG_SLOP = 6;
const KEY_PAN = 0.18;
const OPENING = { west: 95, east: 141, north: 6, south: -11 };

/* lng/lat → map units, as gen-research-map.py projects. Change both or neither. */
export const place = (lng, lat) => [(lng - MAP.west) * MAP.unit, (MAP.north - lat) * MAP.unit];
const level = (k) => Math.log2((k * MAP.unit * 360) / 256); /* k px per unit → Leaflet zoom */
const fromLevel = (z) => (256 * 2 ** z) / 360 / MAP.unit;

let fine = null; /* map-fine.js, once loaded */

export function render(main, data, params) {
  document.title = "Map · Dialog Research";
  main.className = "map-main";

  const researched = new Set(Object.values(data.groups).flatMap((g) => g.allProvinces));
  const provPaths = new Map();
  const provinces = svgEl("g", { class: "map-provinces" }, Object.entries(MAP.provinces).map(([id, d]) => {
    const name = data.provinces[id] ? `${data.provinces[id].name}${data.provinces[id].en !== data.provinces[id].name ? ` (${data.provinces[id].en})` : ""}` : id;
    const path = svgEl("path", { d, class: researched.has(id) ? "map-prov is-researched" : "map-prov" }, svgEl("title", { text: name }));
    provPaths.set(id, path);
    return path;
  }));
  const lakes = svgEl("path", { class: "map-lakes", d: MAP.lakes });
  const svgNode = svgEl("svg", { class: "map-svg", "aria-hidden": "true", preserveAspectRatio: "none" },
    svgEl("path", { class: "map-around", d: MAP.around }), provinces, lakes);

  const pinLayer = el("div", { class: "map-pins" });
  const tip = el("div", { class: "pin-tip", role: "tooltip", hidden: true });
  const pop = el("div", { class: "map-pop", role: "dialog", tabindex: "-1", hidden: true });
  const zoomIn = el("button", { type: "button", class: "map-zoom__btn", "aria-label": "Zoom in", text: "+" });
  const zoomOut = el("button", { type: "button", class: "map-zoom__btn", "aria-label": "Zoom out", text: "−" });
  const box = el("div", { class: "map-box", id: "map", tabindex: "0", role: "application",
    "aria-label": "Map of Indonesia with the researched groups. Arrow keys pan, plus and minus zoom." },
  svgNode, pinLayer,
  el("div", { class: "map-zoom" }, zoomIn, zoomOut),
  el("div", { class: "legend" }, el("b", { text: "Production" }),
    el("ul", null, Object.entries(STATUS).map(([k, v]) => el("li", { class: `st-${k}`, text: v }))),
    el("p", { class: "hint", text: "Brown labels are the main groups. Zoom in to see their subgroups." })),
  el("p", { class: "map-credit", text: MAP.credit }),
  pop, tip);
  main.append(box);

  /* ---- pins ---- */

  const pins = [];
  for (const g of Object.values(data.groups)) {
    const own = (g.locations || []).filter((l) => typeof l.lat === "number" && typeof l.lng === "number");
    const points = own.length ? own : g.pin ? [g.pin] : [];
    points.forEach((loc, i) => {
      const cls = ["pin", `st-${g.status}`, `d${Math.min(g.depth, 3)}`];
      if (g.depth === 0) cls.push("top");
      if (i > 0) cls.push("extra");
      if (g.children.length) cls.push("parent");
      const node = el("a", { href: groupUrl(g.id), class: cls.join(" "), "aria-label": g.name, "aria-haspopup": "dialog" },
        el("span", { class: "dot" }),
        i === 0 ? el("span", { class: "label" }, g.name, g.children.length ? el("small", { text: String(g.children.length) }) : null) : null);
      node.style.setProperty("--z", String(g.depth * 100 - i));
      const [x, y] = place(loc.lng, loc.lat);
      node.addEventListener("mouseenter", () => showTip(g, loc, node));
      node.addEventListener("mouseleave", () => {
        tip.hidden = true;
      });
      node.addEventListener("click", (ev) => {
        if (ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return; /* the page, in a new tab */
        ev.preventDefault();
        openPop(g, loc, node);
      });
      node.addEventListener("focus", () => showTip(g, loc, node));
      node.addEventListener("blur", () => {
        tip.hidden = true;
      });
      pins.push({ node, x, y, g, label: i === 0 ? node.querySelector(".label") : null, w: 0, h: 0 });
      pinLayer.append(node);
    });
  }

  function showTip(g, loc, node) {
    if (open && open.g === g) return;
    tip.replaceChildren(
      el("b", { text: g.name }),
      ...(g.localName && g.localName !== g.name ? [" ", el("span", { class: "local", text: g.localName })] : []),
      el("div", { class: "tip-meta" }, statusChip(g.status),
        el("span", { class: "muted", text: `${KIND[g.kind] || ""}${g.children.length ? ` · ${g.children.length} subgroups` : ""}` })),
      loc.name && !loc.derived ? el("div", { class: "muted", text: loc.name }) : null,
      g.summary ? el("p", { text: g.summary }) : null);
    tip.hidden = false;
    const r = node.querySelector(".dot").getBoundingClientRect();
    const b = box.getBoundingClientRect();
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    let left = r.left + r.width / 2 - b.left - w / 2;
    left = Math.max(8, Math.min(left, b.width - w - 8));
    let top = r.top - b.top - h - 10;
    if (top < 8) top = r.bottom - b.top + 10;
    tip.style.setProperty("--x", `${left}px`);
    tip.style.setProperty("--y", `${top}px`);
  }

  /* ---- the popup ---- */

  const sheet = window.matchMedia("(max-width: 640px)");
  let open = null; /* { g, x, y, from } while a popup shows */

  function openPop(g, loc, from = null) {
    tip.hidden = true;
    const [x, y] = place(loc.lng, loc.lat);
    open = { g, x, y, from };
    const close = el("button", { type: "button", class: "map-pop__close", "aria-label": "Close", text: "×" });
    close.addEventListener("click", closePop);
    pop.setAttribute("aria-label", g.name);
    pop.replaceChildren(close, headNode(g),
      g.scout ? scoutNode(data, g, { prefix: "m" }) : unscoredNode(data, g, true),
      el("p", { class: "sc-foot" }, pageLink(g)));
    pop.scrollTop = 0;
    pop.hidden = false;
    placePop();
    pop.focus({ preventScroll: true });
  }

  function closePop() {
    if (!open) return;
    const { from } = open;
    open = null;
    pop.hidden = true;
    for (const p of document.querySelectorAll(".cite-pop")) p.remove();
    if (from && document.activeElement && pop.contains(document.activeElement)) from.focus({ preventScroll: true });
  }

  /* Beside its pin (above it when there is room), kept inside the map. */
  function placePop() {
    if (!open || pop.hidden || sheet.matches) return;
    const vw = W / k;
    const vh = H / k;
    const sx = (open.x - (cx - vw / 2)) * k;
    const sy = (open.y - (cy - vh / 2)) * k;
    const w = pop.offsetWidth;
    const h = pop.offsetHeight;
    const left = Math.max(8, Math.min(sx - w / 2, W - w - 8));
    let top = sy - h - 18;
    if (top < 8) top = sy + 18;
    if (top + h > H - 8) top = Math.max(8, H - h - 8);
    pop.style.setProperty("--x", `${left}px`);
    pop.style.setProperty("--y", `${top}px`);
  }

  pop.addEventListener("click", (ev) => {
    const pick = ev.target.closest?.("[data-pick]");
    if (!pick) return;
    const c = data.groups[pick.dataset.pick];
    const loc = c && ((c.locations || []).find((l) => typeof l.lat === "number") || c.pin);
    if (loc) openPop(c, loc, open?.from);
  });
  pop.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") {
      ev.preventDefault();
      closePop();
    }
  });
  attachPreviews(pop);
  sheet.addEventListener("change", placePop);

  /* ---- the view ---- */

  let W = 1;
  let H = 1;
  let k = 1; /* screen px per map unit */
  let cx = MAP.width / 2;
  let cy = MAP.height / 2;
  let frame = 0;

  /* As far out as the whole frame fits. On a phone held upright that leaves
     sea above and below, which is better than never seeing the whole
     country at once. */
  const minK = () => Math.min(W / MAP.width, H / MAP.height);
  const maxK = () => MAX_PPD / MAP.unit;

  function clamp() {
    k = Math.min(Math.max(k, minK()), maxK());
    const hw = W / k / 2;
    const hh = H / k / 2;
    cx = MAP.width <= hw * 2 ? MAP.width / 2 : Math.min(Math.max(cx, hw), MAP.width - hw);
    cy = MAP.height <= hh * 2 ? MAP.height / 2 : Math.min(Math.max(cy, hh), MAP.height - hh);
  }

  function draw() {
    frame = 0;
    clamp();
    const vw = W / k;
    const vh = H / k;
    const x0 = cx - vw / 2;
    const y0 = cy - vh / 2;
    svgNode.setAttribute("viewBox", `${x0} ${y0} ${vw} ${vh}`);
    for (const p of pins) {
      p.node.style.setProperty("--x", `${(p.x - x0) * k}px`);
      p.node.style.setProperty("--y", `${(p.y - y0) * k}px`);
    }
    const z = level(k);
    box.classList.toggle("z-low", z < 6.5);
    box.classList.toggle("z-mid", z < 8.5);
    box.classList.toggle("z-high", z >= 9.5);
    declutter(z);
    detail(k * MAP.unit >= DETAIL_AT);
    placePop();
  }
  /* Labels give way: a label that would cover another pin's dot, or a
     label already placed, is hidden (the dot stays, and shows its name on
     hover). Main groups first, then by how far along the film is. The
     visibility rules are map.css's zoom classes. */
  const RANK = { published: 0, filmed: 1, ready: 2, researching: 3, idea: 4 };
  const order = () => [...pins].sort((a, b) => a.g.depth - b.g.depth
    || (RANK[a.g.status] ?? 5) - (RANK[b.g.status] ?? 5) || b.g.children.length - a.g.children.length
    || a.g.name.localeCompare(b.g.name));
  let ranked = null;
  function declutter(z) {
    ranked = ranked || order();
    const shown = (d) => d === 0 || (z >= 6.5 && (d === 1 || z >= 8.5));
    const vw = W / k;
    const vh = H / k;
    const x0 = cx - vw / 2;
    const y0 = cy - vh / 2;
    const taken = [];
    const live = [];
    for (const p of ranked) {
      const sx = (p.x - x0) * k;
      const sy = (p.y - y0) * k;
      const on = shown(p.g.depth) && sx > -200 && sx < W + 20 && sy > -20 && sy < H + 20;
      if (!on) continue;
      const r = p.g.depth === 0 && !p.node.classList.contains("extra") ? 10 : 8;
      taken.push({ p, l: sx - r, t: sy - r, r: sx + r, b: sy + r });
      if (p.label) live.push({ p, sx, sy, r });
    }
    const hit = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
    for (const { p, sx, sy, r } of live) {
      if (!p.w) {
        p.w = p.label.offsetWidth;
        p.h = p.label.offsetHeight;
      }
      const box = { l: sx + r + 4, t: sy - p.h / 2, r: sx + r + 6 + p.w, b: sy + p.h / 2 };
      const free = !p.w || !taken.some((o) => o.p !== p && hit(box, o));
      p.node.classList.toggle("no-label", !free);
      if (free && p.w) taken.push({ p, ...box });
    }
  }

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(draw);
  };

  let detailed = false;
  async function detail(want) {
    if (want === detailed) return;
    detailed = want;
    if (want && !fine) {
      try {
        fine = (await import("../map-fine.js")).FINE;
      } catch {
        detailed = false; /* offline and not cached: stay coarse, try again on the next zoom */
        return;
      }
    }
    if (detailed !== want) return;
    const src = want ? fine : MAP;
    for (const [id, path] of provPaths) path.setAttribute("d", src.provinces[id]);
    lakes.setAttribute("d", src.lakes);
  }

  /* Zoom by `factor` keeping the screen point (px, py) still. */
  function zoomAt(factor, px = W / 2, py = H / 2) {
    const before = [cx + (px - W / 2) / k, cy + (py - H / 2) / k];
    k = Math.min(Math.max(k * factor, minK()), maxK());
    cx = before[0] - (px - W / 2) / k;
    cy = before[1] - (py - H / 2) / k;
    schedule();
  }

  function fit(west, east, north, south) {
    const [x0, y0] = place(west, north);
    const [x1, y1] = place(east, south);
    k = Math.min(W / (x1 - x0), H / (y1 - y0)) * 0.96;
    cx = (x0 + x1) / 2;
    cy = (y0 + y1) / 2;
  }

  /* ---- input ---- */

  const pointers = new Map();
  let dragged = false;
  let start = null;
  let pinch = null;

  const local = (ev) => {
    const r = box.getBoundingClientRect();
    return [ev.clientX - r.left, ev.clientY - r.top];
  };

  box.addEventListener("pointerdown", (ev) => {
    if (ev.target.closest(".map-zoom, .legend, .map-pop") || (ev.pointerType === "mouse" && ev.button !== 0)) return;
    pointers.set(ev.pointerId, local(ev));
    dragged = false;
    start = { at: local(ev), cx, cy, id: ev.pointerId };
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), k, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], cx, cy };
      for (const id of pointers.keys()) box.setPointerCapture?.(id);
      dragged = true;
    }
  });

  box.addEventListener("pointermove", (ev) => {
    if (!pointers.has(ev.pointerId)) return;
    const at = local(ev);
    pointers.set(ev.pointerId, at);
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const anchor = [pinch.cx + (pinch.mid[0] - W / 2) / pinch.k, pinch.cy + (pinch.mid[1] - H / 2) / pinch.k];
      k = Math.min(Math.max(pinch.k * (d / pinch.d), minK()), maxK());
      cx = anchor[0] - (mid[0] - W / 2) / k;
      cy = anchor[1] - (mid[1] - H / 2) / k;
      schedule();
      return;
    }
    if (!start || ev.pointerId !== start.id) return;
    const dx = at[0] - start.at[0];
    const dy = at[1] - start.at[1];
    if (!dragged && Math.hypot(dx, dy) < DRAG_SLOP) return;
    if (!dragged) {
      dragged = true;
      tip.hidden = true;
      box.setPointerCapture?.(ev.pointerId); /* only now, so a tap on a pin is still a click on the pin */
      box.classList.add("is-dragging");
    }
    cx = start.cx - dx / k;
    cy = start.cy - dy / k;
    schedule();
  });

  const end = (ev) => {
    pointers.delete(ev.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 1) {
      const [[id, at]] = [...pointers.entries()];
      start = { at, cx, cy, id };
    } else if (!pointers.size) {
      start = null;
      box.classList.remove("is-dragging");
    }
  };
  box.addEventListener("pointerup", end);
  box.addEventListener("pointercancel", end);

  /* A drag that ends on a pin is not a visit to it. */
  box.addEventListener("click", (ev) => {
    if (dragged) {
      ev.preventDefault();
      ev.stopPropagation();
      dragged = false;
    }
  }, true);

  /* A click on the open map closes the popup. */
  box.addEventListener("click", (ev) => {
    /* The path as it was when clicked: a pick in the popup redraws it, so the target is gone by now. */
    const inside = ev.composedPath().some((n) => n instanceof Element && n.matches(".map-pop, .pin, .map-zoom, .legend"));
    if (!inside) closePop();
  });

  box.addEventListener("wheel", (ev) => {
    if (ev.target.closest(".map-pop")) return; /* the popup scrolls itself */
    ev.preventDefault();
    const [px, py] = local(ev);
    const delta = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaY;
    zoomAt(Math.exp(-delta * WHEEL_RATE), px, py);
  }, { passive: false });

  box.addEventListener("dblclick", (ev) => {
    if (ev.target.closest(".pin, .map-zoom, .legend, .map-pop")) return;
    const [px, py] = local(ev);
    zoomAt(ev.shiftKey ? 0.5 : 2, px, py);
  });

  zoomIn.addEventListener("click", () => zoomAt(2));
  zoomOut.addEventListener("click", () => zoomAt(0.5));

  box.addEventListener("keydown", (ev) => {
    if (ev.target !== box) return;
    const step = KEY_PAN / k;
    const moves = { ArrowLeft: [-W * step, 0], ArrowRight: [W * step, 0], ArrowUp: [0, -H * step], ArrowDown: [0, H * step] };
    if (moves[ev.key]) {
      cx += moves[ev.key][0];
      cy += moves[ev.key][1];
      schedule();
    } else if (ev.key === "+" || ev.key === "=") zoomAt(2);
    else if (ev.key === "-" || ev.key === "_") zoomAt(0.5);
    else if (ev.key === "Escape" && open) closePop();
    else return;
    ev.preventDefault();
  });

  /* ---- size, and where it opens ---- */

  let first = true;
  const resize = () => {
    const r = box.getBoundingClientRect();
    W = Math.max(1, r.width);
    H = Math.max(1, r.height);
    if (first) {
      first = false;
      /* ?v=map&at=2.6,98.8,8 opens at that latitude, longitude and (Leaflet) zoom. */
      const at = (params.get("at") || "").split(",").map(Number);
      if (at.length === 3 && at.every(Number.isFinite)) {
        [cx, cy] = place(at[1], at[0]);
        k = fromLevel(at[2]);
      } else fit(OPENING.west, OPENING.east, OPENING.north, OPENING.south);
    }
    draw();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(box);

  return () => {
    sheet.removeEventListener("change", placePop);
    observer.disconnect();
    if (frame) cancelAnimationFrame(frame);
  };
}
