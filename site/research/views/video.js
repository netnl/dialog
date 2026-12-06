/* Dialog Research — one video's plan: what it is, when it is filmed, and
   the plan itself, cited from its group's sources like the articles are. */

import { el, fmtDay, fmtShoot, groupUrl, routeLink, sourcesFor, videoChip, viewUrl } from "../core.js";
import { attachPreviews, createCiter, headings, referencesNode, renderInline, renderMarkdown, tocNode } from "../render.js";
import { groupLinkFor, thumbNode } from "./videos.js";

const outside = (href, props, ...kids) => el("a", { ...props, href, target: "_blank", rel: "noopener noreferrer" }, ...kids);

export function render(main, data, q) {
  main.className = "page";
  const id = q.get("video") || "";
  const v = data.videos?.[id];
  if (!v) {
    document.title = "Not found · Dialog Research";
    main.append(el("p", { class: "notice error", text: `There is no video plan “${id}”. It needs a folder videos/${id}/ with a video.json.` }));
    return null;
  }
  document.title = `${v.title} · Video Plans`;
  const g = v.group && data.groups[v.group];
  const citer = createCiter(g ? sourcesFor(data, v.group) : { ...data.library });
  const ctx = { citer, folder: v.group || "" };

  const facts = [
    ["Filming", fmtShoot(v.shoot) || "Not set"],
    v.shoot?.note ? ["Dates", v.shoot.note] : null,
    v.published ? ["Published", fmtDay(v.published)] : null,
    g ? ["Group", groupLinkFor(data, v)] : null,
    v.otherTitles?.length ? ["Other titles", v.otherTitles.join(" · ")] : null,
  ].filter(Boolean);

  const plan = el("article", { class: "wiki v-plan", id: "wiki" },
    v.plan.trim() ? renderMarkdown(v.plan, ctx)
      : el("div", { class: "empty-article" }, "No plan yet. Write it in ", el("code", { text: `videos/${id}/plan.md` }), "."),
    citer.refs.length ? [el("h2", { text: "Sources in the plan" }), referencesNode(citer)] : null);

  main.append(
    el("nav", { class: "crumbs", "aria-label": "Where this video belongs" },
      routeLink(viewUrl("videos"), { text: "Video Plans" }),
      el("span", { class: "sep", text: "›" }),
      el("span", { text: v.status === "published" ? "Past Videos" : "Upcoming Videos" })),
    el("div", { class: "title-row" },
      el("h1", { text: v.title }),
      videoChip(v.status),
      el("div", { class: "title-actions" },
        v.url ? outside(v.url, { class: "btn primary" }, "Watch") : null,
        g ? routeLink(groupUrl(v.group), { class: "btn" }, `${g.name} research`) : null)),
    v.summary ? el("p", { class: "summary-line" }, renderInline(v.summary, ctx)) : null,
    el("div", { class: "v-head" },
      thumbNode(v, "v-thumb v-thumb--big"),
      el("dl", { class: "v-facts" }, facts.map(([k, val]) => [el("dt", { text: k }), el("dd", null, val)]))),
    plan,
  );

  const firstH2 = plan.querySelector("h2");
  const contents = tocNode(headings(plan));
  if (firstH2 && contents) firstH2.before(contents);
  attachPreviews(main);
  return null;
}
