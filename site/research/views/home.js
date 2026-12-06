/* Dialog Research — home: the ways in, and how the research stands.

   Video Plans sits on top, across the whole row (Danny, 2026-12-06): it is
   what the research is FOR, and it names the next video to be made. */

import { el, routeLink, svgEl, viewUrl, allEvents, fmtShoot } from "../core.js";
import { upcoming } from "./videos.js";

const ICONS = {
  /* A clapperboard: the board and its striped clapper. */
  videos: [["rect", { x: 3, y: 9, width: 18, height: 12, rx: 2 }], ["path", { d: "m3.5 9 1-4.2 16 3.6-.9 3.6" }],
    ["path", { d: "m8.5 5.7 1.8 3.3M13.5 6.8l1.8 3.3" }], ["path", { d: "M10 13.5v4l3.5-2-3.5-2Z" }]],
  map: [["path", { d: "M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Z" }], ["path", { d: "M9 4v14M15 6v14" }]],
  list: [["path", { d: "M9 6h12M9 12h12M9 18h12" }], ["circle", { cx: 4.5, cy: 6, r: 1.2, fill: "currentColor" }],
    ["circle", { cx: 4.5, cy: 12, r: 1.2, fill: "currentColor" }], ["circle", { cx: 4.5, cy: 18, r: 1.2, fill: "currentColor" }]],
  calendar: [["rect", { x: 3, y: 5, width: 18, height: 16, rx: 2.5 }], ["path", { d: "M3 10h18M8 3v4M16 3v4" }],
    ["path", { d: "M7.5 14h2M11 14h2M14.5 14h2M7.5 17.5h2M11 17.5h2" }]],
  /* A folded newspaper: the front page and its columns. */
  press: [["path", { d: "M4 5h13v13a2 2 0 0 0 2 2H6a2 2 0 0 1-2-2V5Z" }], ["path", { d: "M17 9h3v9a2 2 0 0 1-2 2" }],
    ["path", { d: "M7 8.5h7M7 12h7M7 15.5h4" }]],
};

export const icon = (name) =>
  svgEl("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "1.8",
    "stroke-linejoin": "round", "stroke-linecap": "round", "aria-hidden": "true" },
  ICONS[name].map(([tag, props]) => svgEl(tag, props)));

const button = (v, label, desc, cls = "") =>
  routeLink(viewUrl(v), { class: `home-btn ${cls}`.trim() },
    el("span", { class: "hb-icon" }, icon(v)),
    el("span", { class: "hb-text" }, el("span", { class: "hb-label", text: label }), el("span", { class: "hb-desc", text: desc })));

export function render(main, data) {
  document.title = "Dialog Research";
  main.className = "home-main";
  const groups = Object.keys(data.groups).length;
  const events = allEvents(data).length;
  const fix = data.problems.filter((p) => p.level !== "info").length;
  const next = upcoming(data)[0];
  const coming = upcoming(data).length;
  main.append(
    el("header", { class: "home-head" },
      el("img", { src: "img/logo.webp", alt: "", class: "home-logo" }),
      el("h1", { text: "Dialog Research" }),
      el("p", { text: "Danny Dialog's field research on the peoples of Indonesia" })),
    el("nav", { class: "home-buttons", "aria-label": "Views" },
      button("videos", "Video Plans",
        next ? `Next: ${next.title}${next.shoot?.start ? ` · ${fmtShoot(next.shoot)}` : ""}${coming > 1 ? ` · ${coming} upcoming` : ""}`
          : "The videos in the making, and the ones already out", "home-btn--wide"),
      button("map", "Map", "Where the groups live"),
      button("list", "List", "By region and province"),
      button("calendar", "Calendar", "Ceremonies and festivals"),
      button("press", "Press", "The channel in the news")),
    el("p", { class: "home-stats" },
      `${groups} groups · ${events} events · `,
      routeLink(viewUrl("check"), { text: fix ? `${fix} ${fix === 1 ? "problem" : "problems"} to fix` : "all checks pass" }),
      el("br"),
      el("span", { class: "home-sealed", text: `Sealed ${data.sealed.slice(0, 10)}` }), " · ",
      el("a", { href: "../", text: "Danny Dialog" })),
  );
}
