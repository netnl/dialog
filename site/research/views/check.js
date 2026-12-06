/* Dialog Research — the checks, as research.py found them when it sealed. */

import { el, groupUrl, routeLink, viewUrl } from "../core.js";

export function render(main, data) {
  document.title = "Checks · Dialog Research";
  main.className = "page";
  const box = el("input", { type: "checkbox", id: "show-info" });
  const out = el("div");
  main.append(
    el("div", { class: "page-head" }, el("h1", { text: "Checks" }),
      el("p", null, "Citations without a source, missing files, unknown provinces, bad dates, as ",
        el("code", { text: "python3 scripts/research.py check --all" }), ` found them when the research was sealed (${data.sealed.slice(0, 10)}).`)),
    el("label", { class: "check-toggle" }, box, " Also show notes"),
    out,
  );

  function draw() {
    const shown = data.problems.filter((p) => box.checked || p.level !== "info");
    if (!shown.length) {
      out.replaceChildren(el("p", { class: "notice", text: "All checks pass." }));
      return;
    }
    const byGroup = new Map();
    for (const p of shown) {
      const k = p.group || "";
      if (!byGroup.has(k)) byGroup.set(k, []);
      byGroup.get(k).push(p);
    }
    out.replaceChildren(...[...byGroup.entries()].sort().map(([gid, list]) => el("section", { class: "panel check-panel" },
      el("h3", null, gid && data.groups[gid] ? routeLink(groupUrl(gid), { text: gid })
        : gid === "press" ? routeLink(viewUrl("press"), { text: "Press" }) : gid || "General"),
      checksList(list))));
  }
  box.addEventListener("change", draw);
  draw();
}

export const checksList = (list) =>
  el("ul", { class: "checks" }, list.map((p) => el("li", null,
    el("span", { class: `lvl ${p.level}`, text: p.level }),
    el("span", null, p.message, p.file ? el("span", { class: "where", text: p.file }) : null))));
