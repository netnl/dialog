/* Dialog Research — the Press page: what has been written about the channel, and
   the channel as it stood when it was last read. The text is
   data/research/press/press.md, its sources press/sources.json (files in
   Sources/press/ on the PC), drawn like a group's article: footnotes that
   open the saved copy, then the references. */

import { ON_PC, el, pcUrl } from "../core.js";
import { attachPreviews, createCiter, headings, referencesNode, renderMarkdown, tocNode } from "../render.js";

const outside = (href, props, ...kids) => el("a", { ...props, href, target: "_blank", rel: "noopener noreferrer" }, ...kids);

export function render(main, data) {
  document.title = "Press · Dialog Research";
  main.className = "page";
  const press = data.press || { article: "", sources: {} };
  const citer = createCiter({ ...data.library, ...press.sources });
  const article = press.article.trim()
    ? renderMarkdown(press.article, { citer, folder: "press" })
    : el("div", { class: "empty-article" }, "Nothing yet. Write it in ",
      el("code", { text: "data/research/press/press.md" }), " and cite the files in ", el("code", { text: "Sources/press/" }), ".");
  const problems = data.problems.filter((p) => p.group === "press" && p.level !== "info").length;

  const wiki = el("article", { class: "wiki", id: "wiki" }, article, el("h2", { text: "References" }), referencesNode(citer));
  main.append(
    el("div", { class: "title-row" },
      el("h1", { text: "In the press" }),
      el("div", { class: "title-actions" },
        outside(pcUrl("press"), { class: "btn", title: ON_PC }, "Open folder"))),
    el("p", { class: "health" },
      `${citer.refs.length} ${citer.refs.length === 1 ? "citation" : "citations"}`,
      citer.missing ? [" · ", el("span", { class: "bad", text: `${citer.missing} unknown ${citer.missing === 1 ? "source" : "sources"}` })] : null,
      problems ? [" · ", el("span", { class: "bad", text: `${problems} ${problems === 1 ? "problem" : "problems"} in the checks` })] : null),
    wiki,
  );
  const contents = tocNode(headings(wiki));
  const firstH2 = wiki.querySelector("h2");
  if (firstH2 && contents) firstH2.before(contents);
  attachPreviews(main);
  return null;
}
