/* Dialog Research — one group's research page: the article with its infobox,
   subgroups, phrases, events and references, then the private production
   desk (filming notes, the files on the PC, the checks), which never goes
   into the PDF. */

import {
  ON_PC, el, fileUrl, groupUrl, pcUrl, printUrl, routeLink, sourcesFor, statusChip, videoChip, videoUrl, viewUrl,
} from "../core.js";
import {
  attachPreviews, createCiter, eventsNode, galleryNode, headings, infoboxNode, phrasesNode, referencesNode, renderMarkdown, tocNode,
} from "../render.js";
import { photoUrl } from "../vault.js";
import { checksList } from "./check.js";
import { videosOf, whenLine } from "./videos.js";

const KINDS = { pdf: "PDF", html: "Web page", text: "Text", audio: "Audio", video: "Video", image: "Image", other: "File" };
const size = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);
const outside = (href, props, ...kids) => el("a", { ...props, href, target: "_blank", rel: "noopener noreferrer" }, ...kids);

export function render(main, data, q) {
  main.className = "page";
  const id = q.get("g") || "";
  const g = data.groups[id];
  if (!g) {
    document.title = "Not found · Dialog Research";
    main.append(el("p", { class: "notice error", text: `There is no group “${id}”. It needs a folder data/research/groups/${id}/ with a group.json.` }));
    return null;
  }
  document.title = `${g.name} · Dialog Research`;
  const sources = sourcesFor(data, id);
  const events = g.events.map((e) => ({ ...e, group: id, groupName: g.name }));

  /* The public part: what the PDF holds too. */
  const citer = createCiter(sources);
  const ctx = { citer, folder: id };
  const infobox = infoboxNode(data, g, citer);
  const article = g.article.trim()
    ? renderMarkdown(g.article, ctx)
    : el("div", { class: "empty-article" }, "No article yet. Write it in ",
      el("code", { text: `data/research/groups/${id}/article.md` }), " and cite the files in ",
      el("code", { text: `Sources/${id}/` }), ".");
  const children = g.children.map((c) => data.groups[c]);
  const subgroups = children.length
    ? [el("h2", { text: "Subgroups" }), el("ul", { class: "subgroups" }, children.map((c) => el("li", null,
      routeLink(groupUrl(c.id), null, el("b", { text: c.name }), statusChip(c.status),
        c.summary ? el("span", { class: "sum", text: c.summary }) : null))))]
    : null;
  const gallery = galleryNode(g, citer, { load: photoUrl });
  const phrases = phrasesNode(g, citer);
  const eventList = eventsNode(g, events, citer);
  const refs = referencesNode(citer);

  /* The private part. */
  const notesCiter = createCiter(sources, { prefix: "n" });
  const notes = g.notes != null && g.notes.trim()
    ? [el("div", { class: "wiki notes" }, renderMarkdown(g.notes, { citer: notesCiter, folder: id })),
      notesCiter.refs.length ? [el("h3", { class: "notes-refs", text: "Sources in the notes" }), referencesNode(notesCiter, { prefix: "n" })] : null]
    : el("p", { class: "muted" }, "No notes yet. Write them in ", el("code", { text: `data/research/groups/${id}/notes.md` }), ".");

  const problems = data.problems.filter((p) => p.group === id);
  const videos = videosOf(data, id);
  const unchecked = (g.phrases || []).filter((p) => !p.checked).length;
  const errors = problems.filter((p) => p.level === "error").length;
  const health = [
    `${citer.refs.length} ${citer.refs.length === 1 ? "citation" : "citations"}`,
    citer.gaps ? el("span", { class: "gap", text: `${citer.gaps} × citation needed` }) : null,
    citer.missing ? el("span", { class: "bad", text: `${citer.missing} unknown ${citer.missing === 1 ? "source" : "sources"}` }) : null,
    unchecked ? el("span", { class: "gap", text: `${unchecked} ${unchecked === 1 ? "phrase" : "phrases"} to check` }) : null,
    errors ? el("a", { class: "bad", href: "#checks", text: `${errors} ${errors === 1 ? "problem" : "problems"}` }) : null,
  ].filter(Boolean);

  const regions = [...new Map(g.allProvinces.map((p) => data.provinces[p]).filter(Boolean).map((p) => [p.region, p.regionName])).entries()];
  const crumbs = [
    regions.map(([rid, name], i) => [i ? el("span", { class: "sep", text: "/" }) : null, routeLink(`${viewUrl("list")}#${rid}`, { text: name })]),
    g.ancestors.map((a) => [el("span", { class: "sep", text: "›" }), routeLink(groupUrl(a), { text: data.groups[a].name })]),
    el("span", { class: "sep", text: "›" }), el("span", { text: g.name }),
  ];

  const files = g.files.length
    ? el("table", { class: "files" }, el("tbody", null, g.files.map((f) => {
      const state = f.cited ? el("span", { class: "state cited", text: "cited" })
        : f.keys.length ? el("span", { class: "state registered", text: "registered, not cited" })
          : el("span", { class: "state loose", text: "not in sources.json" });
      return el("tr", null, el("td", null,
        el("div", { class: "fname", text: f.name }),
        el("div", { class: "fmeta", text: `${KINDS[f.kind] || "File"} · ${size(f.size)}${f.keys.length ? ` · ${f.keys.map((k) => `@${k}`).join(", ")}` : ""}` }),
        state,
        el("div", { class: "file-actions" },
          outside(fileUrl(f.path), { title: ON_PC, text: "View" }),
          outside(pcUrl(f.path), { title: ON_PC, text: "Open or show in folder" }))));
    })))
    : el("p", { class: "muted", text: "No files yet." });

  const wiki = el("article", { class: "wiki", id: "wiki" },
    infobox, article,
    gallery ? [el("h2", { text: "Pictures" }), gallery] : null,
    subgroups,
    phrases ? [el("h2", { text: "Useful phrases" }), phrases] : null,
    eventList ? [el("h2", { text: "Events and ceremonies" }), eventList] : null,
    el("h2", { text: "References" }), refs);

  main.append(
    el("nav", { class: "crumbs", "aria-label": "Where this group belongs" }, crumbs),
    el("div", { class: "title-row" },
      el("h1", { text: g.name }),
      g.localName && g.localName !== g.name ? el("span", { class: "local", text: g.localName }) : null,
      statusChip(g.status),
      el("div", { class: "title-actions" },
        outside(printUrl(id), { class: "btn primary", title: "Opens the print view; choose Save as PDF there" }, "Save PDF"),
        outside(pcUrl(id), { class: "btn", title: ON_PC }, "Open folder"))),
    el("p", { class: "health" }, health.map((h, i) => [i ? " · " : null, h])),
    g.summary ? el("p", { class: "summary-line", text: g.summary }) : null,
    wiki,
    el("section", { class: "private", "aria-labelledby": "desk" },
      el("div", { class: "private-head" }, el("h2", { id: "desk", text: "Production desk" }),
        el("span", { class: "private-tag", text: "Private · not in the PDF" })),
      el("div", { class: "private-grid" },
        el("div", null,
          videos.length ? el("div", { class: "panel" }, el("h3", { text: "Video plans" }),
            el("ul", { class: "group-videos" }, videos.map((v) => el("li", null,
              routeLink(videoUrl(v.id), { text: v.title }), " ", videoChip(v.status),
              el("span", { class: "muted", text: ` ${whenLine(v)}` }))))) : null,
          el("div", { class: "panel" }, el("h3", { text: "Filming notes" }), notes)),
        el("div", null,
          el("div", { class: "panel" }, el("h3", { text: "Files on the PC" }),
            el("p", { class: "path", text: `${data.sourcesDir}/${id}/` }),
            files,
            el("div", { class: "file-actions file-actions--foot" },
              outside(pcUrl(id), { title: ON_PC, text: "Open the sources folder" }))),
          el("div", { class: "panel", id: "checks" }, el("h3", { text: "Checks" }),
            problems.length ? checksList(problems) : el("p", { class: "muted", text: "All checks pass." }))))),
  );

  const toc = headings(wiki);
  const firstH2 = wiki.querySelector("h2");
  const contents = tocNode(toc);
  if (firstH2 && contents) firstH2.before(contents);
  attachPreviews(main);
  return null;
}
