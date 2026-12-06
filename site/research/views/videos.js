/* Dialog Research — Video Plans: the videos in the making, and the ones out.

   Danny, 2026-12-06: the plans used to sit at the foot of the groups'
   pages, in the filming notes; they are their own thing now, one folder
   each under videos/ in the text repo (video.json + plan.md).

   Two lists. UPCOMING is every video not yet published, the soonest to be
   made first (by the day filming starts; undated ones last). PAST is the
   published ones, the most recent first (by the day it came out). */

import { el, fmtDay, fmtShoot, groupUrl, routeLink, svgEl, videoChip, videoUrl } from "../core.js";
import { photoUrl } from "../vault.js";

const byTitle = (a, b) => a.title.localeCompare(b.title);
const list = (data) => Object.values(data.videos || {});

export function upcoming(data) {
  return list(data).filter((v) => v.status !== "published").sort((a, b) => {
    const x = a.shoot?.start || "9999";
    const y = b.shoot?.start || "9999";
    return x.localeCompare(y) || byTitle(a, b);
  });
}

export function past(data) {
  const when = (v) => v.published || v.shoot?.start || "";
  return list(data).filter((v) => v.status === "published").sort((a, b) => when(b).localeCompare(when(a)) || byTitle(a, b));
}

/* The video's thumbnail, sealed like a group's photos and opened only when
   shown; a clapperboard in its place until then, or for good without one. */
export function thumbNode(v, cls = "v-thumb") {
  const box = el("div", { class: cls },
    svgEl("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "1.5",
      "stroke-linejoin": "round", "stroke-linecap": "round", "aria-hidden": "true", class: "v-thumb__mark" },
    svgEl("rect", { x: 3, y: 9, width: 18, height: 12, rx: 2 }), svgEl("path", { d: "m3.5 9 1-4.2 16 3.6-.9 3.6" }),
    svgEl("path", { d: "M10 13.5v4l3.5-2-3.5-2Z" })));
  if (v.thumbnail?.blob) {
    /* src set on the element, not through el(): dom.js passes only the
       schemes it trusts in src, and a decrypted picture is a blob: URL
       (render.js's gallery does the same). */
    photoUrl(v.thumbnail.blob).then((url) => {
      const img = el("img", { alt: v.thumbnail.alt || "", width: v.thumbnail.w, height: v.thumbnail.h });
      img.src = url;
      box.replaceChildren(img);
    }).catch(() => {});
  }
  return box;
}

export const whenLine = (v) => (v.status === "published"
  ? (v.published ? `Published ${fmtDay(v.published)}` : "Published")
  : (v.shoot?.start ? `Filming ${fmtShoot(v.shoot)}` : "No shoot dates yet"));

function card(data, v) {
  const g = v.group && data.groups[v.group];
  return el("li", null, routeLink(videoUrl(v.id), { class: "v-card" },
    thumbNode(v),
    el("div", { class: "v-body" },
      el("h3", { class: "v-title", text: v.title }),
      v.otherTitles?.length ? el("p", { class: "v-other", text: v.otherTitles.join(" · ") }) : null,
      el("p", { class: "v-meta" }, videoChip(v.status), el("span", { text: whenLine(v) }),
        g ? el("span", { class: "v-group", text: g.name }) : null),
      v.summary ? el("p", { class: "v-sum", text: v.summary.replace(/\s*\[@[^\]]*\]/g, "") }) : null)));
}

export function render(main, data) {
  document.title = "Video Plans · Dialog Research";
  main.className = "page";
  const soon = upcoming(data);
  const done = past(data);
  main.append(
    el("div", { class: "page-head" }, el("h1", { text: "Video Plans" }),
      el("p", null, "Each plan is a folder under ", el("code", { text: "videos/" }), " in the research text, cited like the articles.")),
    el("section", { class: "v-section", "aria-labelledby": "upcoming" },
      el("h2", { id: "upcoming", text: "Upcoming Videos" }),
      soon.length ? el("ul", { class: "v-list" }, soon.map((v) => card(data, v)))
        : el("p", { class: "notice", text: "Nothing planned yet." })),
    el("section", { class: "v-section", "aria-labelledby": "past" },
      el("h2", { id: "past", text: "Past Videos" }),
      done.length ? el("ul", { class: "v-list" }, done.map((v) => card(data, v)))
        : el("p", { class: "notice", text: "None yet. A video moves here when its status is \"published\"." })),
  );
  return null;
}

/* For a group's page: the plans that film it or one of its subgroups. */
export function videosOf(data, gid) {
  return list(data).filter((v) => v.group && (v.group === gid || v.group.startsWith(`${gid}/`)))
    .sort((a, b) => (a.shoot?.start || "9999").localeCompare(b.shoot?.start || "9999"));
}
export const groupLinkFor = (data, v) => (v.group && data.groups[v.group] ? routeLink(groupUrl(v.group), { text: data.groups[v.group].name }) : null);
