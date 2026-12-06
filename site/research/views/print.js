/* Dialog Research — the print view: what viewers get as a PDF in the video
   description. A4, always light, nothing private (no notes, no files, no
   checks, no paths on the PC, no unchecked phrases). Save as PDF in the
   browser's print dialog makes the file, on any device (Danny,
   2026-11-16: the old headless-browser export only worked on the PC). */

import { el, fmtDay, iso, sourcesFor } from "../core.js";
import {
  createCiter, eventsNode, galleryNode, headings, infoboxNode, phrasesNode, referencesNode, renderMarkdown,
} from "../render.js";
import { photoUrl } from "../vault.js";

export function render(main, data, q) {
  const id = q.get("print") || "";
  const g = data.groups[id];
  main.className = "print-main";
  if (!g) {
    main.append(el("p", { class: "notice", text: `There is no group “${id}”.` }));
    return null;
  }
  /* The title is the PDF's default file name. */
  document.title = `${g.name} · Danny Dialog research notes`;

  const citer = createCiter(sourcesFor(data, id), { print: true });
  const events = g.events.map((e) => ({ ...e, group: id, groupName: g.name }));
  const children = g.children.map((c) => data.groups[c]);
  const infobox = infoboxNode(data, g, citer, { print: true });
  const article = renderMarkdown(g.article, { citer, folder: id });
  /* After the article, so the pictures' citations number on from its own. */
  const gallery = galleryNode(g, citer, { print: true, load: photoUrl });
  const wiki = el("article", { class: "wiki", id: "wiki" },
    infobox, article,
    gallery ? [el("h2", { text: "Pictures" }), gallery] : null,
    children.length ? [el("h2", { text: "Subgroups" }), el("p", { class: "subgroup-names" },
      children.map((c, i) => [i ? " · " : null, el("b", { text: c.name }),
        c.localName && c.localName !== c.name ? [" (", el("i", { text: c.localName }), ")"] : null]))] : null);
  const phrases = phrasesNode(g, citer, { print: true });
  if (phrases) wiki.append(el("h2", { text: "Useful phrases" }), phrases);
  const eventList = eventsNode(g, events, citer, { print: true });
  if (eventList) wiki.append(el("h2", { text: "Events and ceremonies" }), eventList);
  wiki.append(el("h2", { text: "References" }), referencesNode(citer, { print: true }));
  headings(wiki);

  const left = (g.phrases || []).filter((p) => !p.checked).length;
  const warns = [
    citer.gaps ? `${citer.gaps} × citation needed` : "",
    citer.missing ? `${citer.missing} unknown ${citer.missing === 1 ? "source" : "sources"}` : "",
    left ? `${left} unchecked ${left === 1 ? "phrase" : "phrases"} left out` : "",
  ].filter(Boolean);

  const save = el("button", { class: "btn primary", type: "button", text: "Save as PDF…" });
  save.addEventListener("click", () => window.print());

  main.append(
    el("div", { class: "print-bar" }, el("b", { text: g.name }), el("span", { class: "ok", text: "This is what viewers get." }),
      warns.map((w) => el("span", { class: "warn", text: w })),
      el("span", { class: "spacer" }),
      el("span", { class: "hint", text: "In the print dialog, choose Save as PDF." }),
      save),
    el("div", { class: "sheet" },
      el("header", { class: "print-head" },
        el("div", { class: "print-brand" }, el("img", { src: "img/logo-plain.webp", alt: "" }), "Danny Dialog · Research notes"),
        el("h1", { text: g.name }),
        g.localName && g.localName !== g.name ? el("span", { class: "local", text: g.localName }) : null,
        g.video?.url ? el("p", null, "Notes to the video ", el("b", { text: g.video.title || g.name }), ": ",
          el("a", { href: g.video.url, text: g.video.url })) : null,
        el("p", { text: `Compiled ${fmtDay(iso(new Date()))}. Every numbered note leads to a source listed under References.` })),
      wiki,
      el("footer", { class: "print-foot", text: "Compiled by Danny Dialog from the sources under References. "
        + "Corrections are welcome in the comments under the video." })),
  );
  return null;
}
