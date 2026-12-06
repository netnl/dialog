/* Dialog Research — ceremonies and festivals by month, with the ones that have
   no date yet beside the grid, and each event opening in a dialog. */

import {
  EVENT_STATUS, MONTHS, allEvents, el, eventKey, fmtRange, groupUrl, iso, monthNames, routeLink, sourcesFor,
  statusChip,
} from "../core.js";
import { attachPreviews, createCiter, referencesNode, renderInline } from "../render.js";
import { replaceQuery } from "../nav.js";

const pad = (n) => String(n).padStart(2, "0");

export function render(main, data, params) {
  document.title = "Calendar · Dialog Research";
  main.className = "page cal-page";
  const events = allEvents(data);
  const byKey = new Map(events.map((e) => [eventKey(e), e]));
  const today = iso(new Date());
  const dialog = document.getElementById("ev-dialog");

  let [year, month] = (params.get("m") || "").split("-").map(Number);
  if (!year || !month || month < 1 || month > 12) {
    const now = new Date();
    year = now.getFullYear();
    month = now.getMonth() + 1;
  }
  const monthStart = () => `${year}-${pad(month)}-01`;
  const monthEnd = () => `${year}-${pad(month)}-${pad(new Date(year, month, 0).getDate())}`;

  const all = [];
  for (const e of events) for (const o of e.dates || []) all.push({ e, o, start: o.start, end: o.end || o.start });
  all.sort((a, b) => a.start.localeCompare(b.start));

  const title = el("h1", { id: "month-title" });
  const grid = el("div", { class: "cal-grid", id: "grid", role: "grid", "aria-labelledby": "month-title" });
  const side = el("aside", { class: "cal-side", id: "side" });
  const btn = (label, aria, fn, cls = "btn icon") => {
    const b = el("button", { class: cls, type: "button", "aria-label": aria, text: label });
    b.addEventListener("click", fn);
    return b;
  };

  main.append(
    el("div", { class: "cal-bar" },
      el("div", { class: "cal-nav" },
        btn("‹", "Previous month", () => go(-1)), title, btn("›", "Next month", () => go(1)),
        btn("Today", null, () => {
          const now = new Date();
          year = now.getFullYear();
          month = now.getMonth() + 1;
          go(0);
        }, "btn")),
      el("ul", { class: "cal-legend", "aria-label": "Legend" },
        el("li", { class: "ev-confirmed", text: "Confirmed date" }),
        el("li", { class: "ev-expected", text: "Expected date" }),
        el("li", { class: "ev-unverified", text: "Unverified" }))),
    el("div", { class: "cal-layout" }, el("div", null, grid), side),
  );

  const chip = (e, o, cont) => {
    const st = o.status || "unverified";
    return el("button", { type: "button", class: `ev-chip ev-${st}${cont ? " cont" : ""}`, data: { key: eventKey(e) },
      title: `${e.name}, ${e.groupName} (${EVENT_STATUS[st] || st})` }, e.name, " ", el("small", { text: e.groupName }));
  };
  const sideItem = (e, line) => el("li", null, el("button", { type: "button", class: "side-item", data: { key: eventKey(e) } },
    el("b", { text: e.name }), el("span", { text: line })));

  function draw() {
    title.textContent = `${MONTHS[month - 1]} ${year}`;
    const first = new Date(year, month - 1, 1);
    const offset = (first.getDay() + 6) % 7; /* weeks start on Monday */
    const days = new Date(year, month, 0).getDate();
    const cells = Math.ceil((offset + days) / 7) * 7;
    const nodes = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => el("div", { class: "cal-dow", role: "columnheader", text: d }));
    for (let i = 0; i < cells; i += 1) {
      const d = new Date(year, month - 1, 1 - offset + i);
      const key = iso(d);
      const here = all.filter((x) => x.start <= key && key <= x.end);
      nodes.push(el("div", {
        class: ["cal-day", d.getMonth() !== month - 1 ? "out" : "", key === today ? "today" : ""].join(" ").trim(),
        role: "gridcell", "aria-label": `${d.getDate()} ${MONTHS[d.getMonth()]}`,
      }, el("span", { class: "cal-num", text: String(d.getDate()) }),
      here.map((x) => chip(x.e, x.o, x.start !== key && d.getDay() !== 1 && d.getDate() !== 1))));
    }
    grid.replaceChildren(...nodes);

    const datedHere = new Set(all.filter((x) => x.start <= monthEnd() && x.end >= monthStart()).map((x) => eventKey(x.e)));
    const seasonal = events.filter((e) => (e.months || []).includes(month) && !datedHere.has(eventKey(e)));
    const upcoming = all.filter((x) => x.end >= today).slice(0, 8);
    const irregular = events.filter((e) => !(e.dates || []).length && !(e.months || []).length);
    const box = (head, note, items, none) => el("section", { class: "side-box" }, el("h2", { text: head }),
      note ? el("p", { text: note }) : null,
      items.length ? el("ul", { class: "side-list" }, items) : el("p", { class: "side-empty", text: none }));
    side.replaceChildren(
      box(`Usually in ${MONTHS[month - 1]}`, "No exact date yet. Ask locally or check the sources.",
        seasonal.map((e) => sideItem(e, `${e.groupName} · usually ${monthNames(e.months)}`)), "Nothing known for this month."),
      box("Coming up", null, upcoming.map((x) => sideItem(x.e,
        `${fmtRange(x.start, x.o.end)} · ${x.e.groupName} · ${EVENT_STATUS[x.o.status || "unverified"]}`)), "No dated events ahead."),
      box("Irregular", "Held when a family or village is ready, so you have to ask around.",
        irregular.map((e) => sideItem(e, e.groupName)), "None recorded."),
    );
  }

  function go(delta) {
    month += delta;
    if (month < 1) {
      month = 12;
      year -= 1;
    }
    if (month > 12) {
      month = 1;
      year += 1;
    }
    const p = new URLSearchParams(window.location.search);
    p.set("m", `${year}-${pad(month)}`);
    p.delete("e");
    replaceQuery(p);
    draw();
  }

  /* ---- the event dialog ---- */

  function openEvent(key) {
    const e = byKey.get(key);
    if (!e) return;
    const p = new URLSearchParams(window.location.search);
    p.set("e", key);
    replaceQuery(p);
    const g = data.groups[e.group];
    const citer = createCiter(sourcesFor(data, e.group));
    const ctx = { citer, folder: e.group };
    const rows = [];
    const row = (label, value) => {
      if (value) rows.push(el("dt", { text: label }), el("dd", null, value));
    };
    const dates = [...(e.dates || [])].sort((a, b) => a.start.localeCompare(b.start));
    row("Dates", dates.length ? el("ul", { class: "evd-dates" }, dates.map((o) => {
      const st = o.status || "unverified";
      return el("li", null, fmtRange(o.start, o.end), " ", el("span", { class: `ev-st ev-${st}`, text: EVENT_STATUS[st] || st }),
        o.note ? [" ", el("span", { class: "muted" }, renderInline(o.note, ctx))] : null);
    })) : null);
    row("Recurs", e.recurrence ? renderInline(e.recurrence, ctx) : null);
    row("Usually", e.months?.length ? monthNames(e.months) : null);
    row("Where", e.where ? renderInline(e.where, ctx) : null);
    row("Kind", e.kind || null);
    row("Access", e.access ? renderInline(e.access, ctx) : null);
    const close = el("button", { class: "evd-close", type: "button", "aria-label": "Close", text: "×" });
    close.addEventListener("click", () => dialog.close());
    dialog.replaceChildren(
      el("div", { class: "evd-head" }, el("h2", { id: "ev-title", text: e.name }), close,
        el("div", { class: "evd-group" }, routeLink(groupUrl(e.group), { text: e.groupName }), statusChip(g.status),
          e.localName ? el("span", { class: "local", text: e.localName }) : null)),
      el("div", { class: "evd-body" },
        rows.length ? el("dl", null, rows) : null,
        e.summary ? el("p", null, renderInline(e.summary, ctx)) : null,
        e.notes ? [el("h3", { text: "Filming notes" }), el("p", null, renderInline(e.notes, ctx))] : null,
        citer.refs.length ? [el("h3", { text: "Sources" }), referencesNode(citer)] : null,
        el("div", { class: "evd-actions" }, routeLink(groupUrl(e.group), { class: "btn primary", text: `Research page: ${e.groupName}` }))),
    );
    if (!dialog.open) dialog.showModal();
  }

  const onClose = () => {
    const p = new URLSearchParams(window.location.search);
    if (!p.has("e")) return;
    p.delete("e");
    replaceQuery(p);
  };
  const onDialogClick = (ev) => {
    if (ev.target === dialog) dialog.close();
    /* A route link inside the dialog leaves the calendar: close it first. */
    if (ev.target.closest?.("a[data-route]")) dialog.close();
  };
  const onClick = (ev) => {
    const b = ev.target.closest?.("[data-key]");
    if (b && !dialog.contains(b)) openEvent(b.dataset.key);
  };
  const onKey = (ev) => {
    if (dialog.open || ev.target.closest?.("input, textarea")) return;
    if (ev.key === "ArrowLeft") go(-1);
    if (ev.key === "ArrowRight") go(1);
  };
  dialog.addEventListener("close", onClose);
  dialog.addEventListener("click", onDialogClick);
  main.addEventListener("click", onClick);
  document.addEventListener("keydown", onKey);
  attachPreviews(dialog);

  draw();
  if (params.get("e")) openEvent(params.get("e"));

  return () => {
    /* Listeners off first: closing fires "close", and by now the address
       is the next view's, which onClose must not edit. */
    dialog.removeEventListener("close", onClose);
    dialog.removeEventListener("click", onDialogClick);
    document.removeEventListener("keydown", onKey);
    if (dialog.open) dialog.close();
  };
}
