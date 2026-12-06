/* Dialog Research — https://netnl.github.io/dialog/research/

   The research behind the Danny Dialog videos: video plans, a map, a list
   and a calendar of the groups, and a cited page for each. A local app on
   Danny's PC (2026-11-09), then g.zqz.uk (2026-11-16), then its own repo on
   GitHub Pages (2026-12-06). What changed each time is where things are,
   not how they look:

     · the text is sealed into one payload (scripts/research.py seal) and
       opened here, behind the Dialog passcode;
     · the source FILES never leave the PC. Citations link to the sources
       server on 127.0.0.1:8130 (core.js PC), so a footnote opens the real
       PDF at its page on that PC and nowhere else;
     · the map is drawn from province outlines (map.js), not tiles.

   ONE PAGE, MANY VIEWS. Every view is a query string on index.html and a
   click swaps the view in place, so the key is derived once per visit
   (a second of phone) instead of once per click. */

import { dismissSplash } from "./lib/splash.js";
import { openResearchGate } from "./gate.js";
import { openResearch } from "./vault.js";
import { state } from "./nav.js";

/* The offline copy (sw.js): the app and, once opened, the sealed research,
   so it still opens far from any signal. Only where it is served over
   https or from localhost; a failure costs the offline copy, nothing else. */
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch((err) => console.warn("No offline copy:", err));
}
dismissSplash();
await openResearchGate();
const data = openResearch();

const main = document.getElementById("main");
const topbar = document.querySelector(".topbar");
const loaders = {
  home: () => import("./views/home.js"),
  videos: () => import("./views/videos.js"),
  video: () => import("./views/video.js"),
  map: () => import("./views/map.js"),
  list: () => import("./views/list.js"),
  calendar: () => import("./views/calendar.js"),
  press: () => import("./views/press.js"),
  check: () => import("./views/check.js"),
  group: () => import("./views/group.js"),
  print: () => import("./views/print.js"),
};

let cleanup = null;

async function go() {
  const q = new URLSearchParams(window.location.search);
  let view = "home";
  if (q.has("print")) view = "print";
  else if (q.has("g")) view = "group";
  else if (q.has("video")) view = "video";
  else if (loaders[q.get("v")]) view = q.get("v");

  state.shown = window.location.search;
  if (typeof cleanup === "function") cleanup();
  cleanup = null;

  const module = await loaders[view]();
  if (state.shown !== window.location.search) return; /* another click won */

  document.body.dataset.view = view;
  topbar.hidden = view === "home" || view === "print";
  for (const a of topbar.querySelectorAll("[data-tab]")) {
    if (a.dataset.tab === view || (a.dataset.tab === "videos" && view === "video")) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  main.replaceChildren();
  main.className = "";
  for (const pop of document.querySelectorAll(".cite-pop")) pop.remove();
  cleanup = module.render(main, data, q) || null;

  const target = window.location.hash && document.getElementById(decodeURIComponent(window.location.hash.slice(1)));
  if (target) target.scrollIntoView();
  else window.scrollTo(0, 0);
}

/* A click on a view link swaps the view; anything with a modifier key,
   another button or a target is left to the browser. */
document.addEventListener("click", (ev) => {
  const a = ev.target.closest?.("a[data-route]");
  if (!a || ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
  if (a.target && a.target !== "_self") return;
  const url = new URL(a.href, window.location.href);
  if (url.origin !== window.location.origin) return;
  ev.preventDefault();
  if (url.href === window.location.href) return;
  window.history.pushState(null, "", url.href);
  go();
});

/* The search string on screen (nav.js) is what tells a new view from a
   jump to a footnote, which changes only the hash. */
window.addEventListener("popstate", () => {
  if (window.location.search !== state.shown) go();
});

await go();
