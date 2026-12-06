/* Dialog Research — scouting scores: how promising a group is for a film.

   Danny, 2026-11-16:
   - distinctiveness: how distinct daily life is from the wider society
     (traditional dress worn, crafts made, dances danced, own language spoken);
   - remoteness: hours from a major airport, riding a rented motorbike;
   - accessibility: for a documentary: earlier films, clear people to ask
     for permission, a culture open to cameras. A 1 is skipped; a 2 can
     work through fringe villages.
   All 1 to 5, 5 the most. Shown in the map's popup and the list's
   accordion: the scores, a paragraph on the group, and why each score
   (group.json "scout"). Private: never in the PDF. */

import { KIND, el, groupUrl, routeLink, sourcesFor, statusChip } from "./core.js";
import { createCiter, referencesNode, renderInline } from "./render.js";

export const METRICS = [
  {
    key: "distinctiveness", name: "Distinctiveness",
    about: "How distinct daily life is from the wider society: traditional dress, crafts, dances, their own language.",
    scale: [
      "Daily life is mainstream.",
      "Own language and adat, but daily life is mainstream.",
      "Clear living traditions; much of daily life is mainstream.",
      "Much of daily life is visibly their own.",
      "Daily life is visibly traditional.",
    ],
  },
  {
    key: "remoteness", name: "Remoteness",
    about: "Hours from a major airport, riding a rented motorbike where roads go.",
    scale: [
      "Under 2 hours.",
      "2 to 5 hours.",
      "5 to 9 hours.",
      "9 to 15 hours, or a boat that sails only on some days.",
      "More than 15 hours, or a long sea crossing and then a river or a trek.",
    ],
  },
  {
    key: "accessibility", name: "Accessibility",
    about: "For filming: earlier films and visitors, clear people to ask for permission, openness to cameras.",
    scale: [
      "Skip: cameras unwelcome, or no one to ask.",
      "Possible only through fringe villages that accept cameras.",
      "Possible with an introduction.",
      "Used to visitors, with clear people to ask.",
      "Used to cameras.",
    ],
  },
];

const scoreOf = (s, key) => {
  const n = Number(s?.[key]?.score);
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
};

/* Five pips, the score filled. */
function meter(n) {
  return el("span", { class: `sc-meter sc-${n ?? 0}`, role: "img", "aria-label": n ? `${n} of 5` : "not scored" },
    [1, 2, 3, 4, 5].map((i) => el("i", { class: n && i <= n ? "on" : null })));
}

/* "5 · 5 · 4" for a subgroup line. */
export const scoreLine = (s) => METRICS.map((m) => scoreOf(s, m.key) ?? "–").join(" · ");

/* The scores, the paragraph and the reasons, with footnotes that open the
   files on Danny's PC. `prefix` keeps footnote ids apart when several
   panels share a page. */
export function scoutNode(data, g, { prefix = "s" } = {}) {
  const s = g.scout;
  if (!s) return null;
  const citer = createCiter(sourcesFor(data, g.id), { prefix: `${prefix}-` });
  const ctx = { citer, folder: g.id };

  const rows = METRICS.map((m) => {
    const n = scoreOf(s, m.key);
    return el("div", { class: `sc-row${m.key === "accessibility" && n === 1 ? " is-skip" : ""}` },
      el("span", { class: "sc-name", title: m.about, text: m.name }),
      meter(n),
      el("b", { class: "sc-num", text: n ? String(n) : "–" }),
      m.key === "remoteness" && s.remoteness?.hours ? el("span", { class: "sc-hours", text: s.remoteness.hours }) : null);
  });

  /* The paragraph first, so its footnotes are numbered from 1. */
  const summary = s.summary ? el("p", { class: "sc-summary" }, renderInline(s.summary, ctx)) : null;
  const reasons = METRICS.map((m) => {
    const n = scoreOf(s, m.key);
    const note = s[m.key]?.note;
    return [
      el("dt", null, `${m.name} ${n ?? "–"}`, n ? el("span", { class: "sc-scale", text: ` · ${m.scale[n - 1]}` }) : null),
      el("dd", null, note ? renderInline(note, ctx) : el("span", { class: "muted", text: "No reason written yet." })),
    ];
  });
  if (s.timing) reasons.push(el("dt", { text: "Timing" }), el("dd", null, renderInline(s.timing, ctx)));

  const why =el("details", { class: "sc-more" }, el("summary", { text: "Why these scores" }), el("dl", { class: "sc-why" }, reasons));
  const refs = citer.refs.length
    ? el("details", { class: "sc-more" }, el("summary", { text: `Sources (${citer.refs.length})` }),
      referencesNode(citer, { prefix: `${prefix}-` }))
    : null;

  return el("div", { class: "scout" },
    el("div", { class: "sc-scores" }, rows),
    summary, why, refs,
    s.date ? el("p", { class: "sc-date muted", text: `Scored ${s.date}` }) : null);
}

/* What a group shows when it has no scores: its line, and its scored subgroups. */
export function unscoredNode(data, g, onPick) {
  const scored = g.children.map((c) => data.groups[c]).filter((c) => c.scout);
  return el("div", { class: "scout scout--none" },
    g.summary ? el("p", { class: "sc-summary", text: g.summary }) : null,
    el("p", { class: "muted", text: scored.length ? "Not scored itself. Scored subgroups:" : "Not scored yet." }),
    scored.length
      ? el("ul", { class: "sc-subs" }, scored.map((c) => el("li", null,
        onPick
          ? el("button", { type: "button", class: "sc-sub", text: c.name, data: { pick: c.id } })
          : routeLink(groupUrl(c.id), { text: c.name }),
        el("span", { class: "sc-subscores", title: "Distinctiveness · Remoteness · Accessibility", text: scoreLine(c.scout) }))))
      : null);
}

/* Heading line of a popup or panel: name, own name, status, kind. */
export function headNode(g) {
  return el("div", { class: "sc-head" },
    el("b", { class: "sc-title", text: g.name }),
    g.localName && g.localName !== g.name ? el("span", { class: "local", text: g.localName }) : null,
    statusChip(g.status),
    g.kind !== "group" ? el("span", { class: "muted", text: KIND[g.kind] }) : null);
}

export const pageLink = (g) => routeLink(groupUrl(g.id), { class: "sc-open", text: "Open the page →" });
