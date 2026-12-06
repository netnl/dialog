/* Dialog Research — the groups by region and province, with a filter.

   A click on a group opens it like an accordion (Danny, 2026-11-16): its
   scouting scores and a paragraph on it (scout.js), with a link to its
   page. Open panels stay open while the filter changes. */

import { KIND, el, groupUrl, routeLink, statusChip } from "../core.js";
import { attachPreviews } from "../render.js";
import { pageLink, scoutNode, unscoredNode } from "../scout.js";

const fold = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");

export function render(main, data) {
  document.title = "List · Dialog Research";
  main.className = "page";
  const groups = Object.values(data.groups);
  const byId = new Map(groups.map((g) => [g.id, g]));

  const filter = el("input", { id: "filter", class: "search", type: "search", placeholder: "Filter by name…",
    "aria-label": "Filter groups by name", autocomplete: "off" });
  const jump = el("nav", { class: "region-jump", "aria-label": "Regions" });
  const list = el("div");

  main.append(
    el("div", { class: "page-head" }, el("h1", { text: "Groups by region" }),
      el("p", { text: "Each region, its provinces, and the groups living there with their subgroups." })),
    el("div", { class: "list-tools" }, filter, jump),
    list,
  );

  /* Open panels, by province and group: a group can be listed in two provinces. */
  const opened = new Set();
  let panels = 0;

  function fill(panel, g) {
    panels += 1;
    panel.replaceChildren(
      g.scout ? scoutNode(data, g, { prefix: `l${panels}` }) : unscoredNode(data, g),
      el("p", { class: "sc-foot" }, pageLink(g)));
  }

  function toggler(g, province) {
    const key = `${province}|${g.id}`;
    const id = `gp-${province}-${g.id.replace(/\//g, "--")}`;
    const isOpen = opened.has(key);
    const panel = el("div", { class: "g-panel", id, hidden: !isOpen });
    if (isOpen) fill(panel, g);
    const button = el("button", { type: "button", class: "g-name g-toggle", "aria-expanded": String(isOpen),
      "aria-controls": id, text: g.name });
    button.addEventListener("click", () => {
      const now = !opened.has(key);
      if (now) opened.add(key);
      else opened.delete(key);
      if (now && !panel.firstChild) fill(panel, g);
      panel.hidden = !now;
      button.setAttribute("aria-expanded", String(now));
    });
    return { button, panel };
  }

  function draw() {
    const q = fold(filter.value.trim());
    const hits = new Set();
    const visible = new Set();
    for (const g of groups) {
      const words = fold([g.name, g.localName, ...(g.aka || []), g.summary].join(" "));
      if (!q || words.includes(q)) {
        hits.add(g.id);
        visible.add(g.id);
        g.ancestors.forEach((a) => visible.add(a));
      }
    }

    const item = (g, here, province) => {
      const kids = g.children.map((c) => byId.get(c)).filter((c) => here.has(c.id) && visible.has(c.id));
      const sub = kids.length ? el("ul", null, kids.map((k) => item(k, here, province))) : null;
      if (!g.provinces.includes(province) && kids.length) {
        /* Here only through a subgroup: a short heading; its full entry is in its own provinces. */
        return el("li", { class: "g-context" },
          el("div", { class: "g-row" }, routeLink(groupUrl(g.id), { class: "g-name", text: g.name })), sub);
      }
      const { button, panel } = toggler(g, province);
      return el("li", { class: q && hits.has(g.id) ? "g-hit" : null },
        el("div", { class: "g-row" }, button,
          g.localName && g.localName !== g.name ? el("span", { class: "local", text: g.localName }) : null,
          statusChip(g.status),
          g.kind !== "group" ? el("span", { class: "g-kind", text: KIND[g.kind] }) : null),
        g.summary ? el("p", { class: "g-sum", text: g.summary }) : null,
        panel,
        sub);
    };

    const sections = [];
    const jumps = [];
    let any = false;
    for (const region of data.regions) {
      const cards = [];
      const empty = [];
      const inRegion = new Set();
      for (const p of region.provinces) {
        const here = new Set(groups.filter((g) => g.allProvinces.includes(p.id) && visible.has(g.id)).map((g) => g.id));
        if (!here.size) {
          empty.push(p);
          continue;
        }
        here.forEach((id) => inRegion.add(id));
        const roots = [...here].map((id) => byId.get(id))
          .filter((g) => !g.parent || !here.has(g.parent))
          .sort((a, b) => a.name.localeCompare(b.name));
        cards.push(el("section", { class: "province" },
          el("h3", null, p.name, p.en !== p.name ? el("span", { text: p.en }) : null),
          el("ul", { class: "tree" }, roots.map((g) => item(g, here, p.id)))));
      }
      const count = inRegion.size;
      jumps.push(el("a", { href: `#${region.id}`, class: count ? null : "none" }, region.name, el("small", { text: String(count) })));
      if (q && !count) continue;
      any = any || count > 0;
      sections.push(el("section", { class: "region", id: region.id },
        el("h2", null, region.name, " ", el("small", { text: count ? `${count} ${count === 1 ? "group" : "groups"}` : "nothing yet" })),
        cards.length ? el("div", { class: "provinces" }, cards) : null,
        !q && empty.length
          ? el("p", { class: "empty-provs" }, el("b", { text: "No research yet:" }), ` ${empty.map((p) => p.name).join(" · ")}`)
          : null));
    }
    list.replaceChildren(...(any || !q ? sections : [el("p", { class: "notice nothing", text: `Nothing matches “${filter.value}”.` })]));
    jump.replaceChildren(...jumps);
  }

  filter.addEventListener("input", draw);
  draw();
  attachPreviews(list);
}
