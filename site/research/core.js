/* Dialog Research — helpers every view uses: names for statuses, dates read as
   local calendar days, the addresses of the views, and the way to a source
   file on Danny's PC. */

import { el as domEl, svg as domSvg } from "./lib/dom.js";

/* dom.js's builders, taking children nested to any depth: a view here is
   assembled from helpers that each hand back a list, and dom.js flattens
   one level. Still nothing but nodes and text. */
export const el = (tag, props, ...kids) => domEl(tag, props, ...kids.flat(Infinity));
export const svgEl = (tag, props, ...kids) => domSvg(tag, props, ...kids.flat(Infinity));

export const STATUS = {
  idea: "Idea",
  researching: "Researching",
  ready: "Ready to film",
  filmed: "Filmed",
  published: "Published",
};
/* A video plan's stage. Published is a Past video; every other is Upcoming. */
export const VIDEO_STATUS = {
  idea: "Idea",
  planning: "Planning",
  ready: "Ready to film",
  filming: "Filming",
  editing: "Editing",
  published: "Published",
};
export const videoChip = (s) => el("span", { class: `chip vs-${s}`, text: VIDEO_STATUS[s] || s });
export const KIND = { group: "Ethnic group", umbrella: "Umbrella term", area: "Area" };
export const EVENT_STATUS = { confirmed: "Confirmed", expected: "Expected", unverified: "Unverified" };
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August",
  "September", "October", "November", "December"];

/* ---- addresses ------------------------------------------------------
   Query strings on the one page, so a view is a real link (middle-click,
   back button, a bookmark) and moving between views never re-derives the
   key. Relative to the page, wherever it is served from. */

const part = (id) => String(id).split("/").map(encodeURIComponent).join("/");
export const homeUrl = () => "./";
export const viewUrl = (v, extra = "") => `./?v=${v}${extra}`;
export const groupUrl = (id) => `./?g=${part(id)}`;
export const printUrl = (id) => `./?print=${part(id)}`;
export const videoUrl = (id) => `./?video=${encodeURIComponent(id)}`;
export const eventKey = (e) => `${e.group}#${e.id}`;

/* A route link: app.js turns a click on [data-route] into a view change. */
export const routeLink = (href, props, ...children) =>
  el("a", { ...props, href, data: { ...(props?.data || {}), route: "" } }, ...children);

/* ---- the sources server on Danny's PC --------------------------------
   scripts/research.py serve, on 127.0.0.1:8130, started at login. The
   files are never uploaded: these links open them on that PC, and on any
   other device they lead nowhere, which is the design. */

export const PC = "http://127.0.0.1:8130";
export const fileUrl = (rel) => `${PC}/files/${part(rel)}`;
export const pcUrl = (rel) => `${PC}/pc?path=${encodeURIComponent(rel)}`;
export const ON_PC = "Opens on Danny's PC";

/* ---- chips and notices ---------------------------------------------- */

export const statusChip = (s) => el("span", { class: `chip st-${s}`, text: STATUS[s] || s });

export function toast(message, ms = 2600) {
  const node = el("div", { class: "toast", text: message });
  document.body.append(node);
  setTimeout(() => node.remove(), ms);
}

/* ---- dates: local calendar days, never through UTC -------------------- */

export function day(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function iso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function fmtDay(s) {
  const d = day(s);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function fmtRange(start, end) {
  if (!end || end === start) return fmtDay(start);
  const a = day(start);
  const b = day(end);
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) {
    return `${a.getDate()}–${b.getDate()} ${MONTHS[a.getMonth()]} ${a.getFullYear()}`;
  }
  if (a.getFullYear() === b.getFullYear()) {
    return `${a.getDate()} ${MONTHS[a.getMonth()]} – ${b.getDate()} ${MONTHS[b.getMonth()]} ${b.getFullYear()}`;
  }
  return `${fmtDay(start)} – ${fmtDay(end)}`;
}

/* A video's shoot: "11–24 January 2027", or a whole month, "December 2026",
   when it is not yet fixed to a day (video.json may say "2026-12"). */
const fmtMonth = (s) => `${MONTHS[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}`;
export function fmtShoot(shoot) {
  const { start, end } = shoot || {};
  if (!start) return "";
  if (start.length === 7 || end?.length === 7) {
    const a = start.length === 7 ? fmtMonth(start) : fmtDay(start);
    const b = end ? (end.length === 7 ? fmtMonth(end) : fmtDay(end)) : "";
    return b && b !== a ? `${a} – ${b}` : a;
  }
  return fmtRange(start, end);
}

export const monthNames = (months) => (months || []).map((m) => MONTHS[m - 1]).join(", ");

/* The next dated occurrence on or after today, else none. */
export function nextOccurrence(e, today = iso(new Date())) {
  const dates = [...(e.dates || [])].sort((a, b) => a.start.localeCompare(b.start));
  return dates.find((o) => (o.end || o.start) >= today) || null;
}

export function calendarUrl(e) {
  const o = nextOccurrence(e) || (e.dates || []).slice(-1)[0];
  let m;
  if (o) m = o.start.slice(0, 7);
  else if (e.months?.length) {
    const now = new Date();
    const cur = now.getMonth() + 1;
    const month = e.months.find((x) => x >= cur) ?? e.months[0];
    const year = month >= cur ? now.getFullYear() : now.getFullYear() + 1;
    m = `${year}-${String(month).padStart(2, "0")}`;
  }
  return viewUrl("calendar", `${m ? `&m=${m}` : ""}&e=${encodeURIComponent(eventKey(e))}`);
}

/* ---- the research --------------------------------------------------- */

/* Sources a group may cite: the library, then each ancestor, then its own. */
export function sourcesFor(data, gid) {
  const merged = { ...data.library };
  const g = data.groups[gid];
  for (const a of [...g.ancestors, gid]) Object.assign(merged, data.groups[a].sources);
  return merged;
}

export const summary = (data, id) => data.groups[id];

export function allEvents(data) {
  const out = [];
  for (const [gid, g] of Object.entries(data.groups)) {
    for (const e of g.events) out.push({ ...e, group: gid, groupName: g.name });
  }
  return out;
}
