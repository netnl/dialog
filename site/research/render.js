/* Dialog Research — a group's Markdown and JSON as a Wikipedia-style page with
   numbered citations.

   Citations in any text:   [@key]   [@key, p. 12]   [@key, 12:30]   [@key, "exact words"]   [@a, p. 3; @b]
   A claim without source:  [citation needed]

   NO HTML STRINGS. The research app this came from rendered Markdown to
   HTML and set innerHTML; here the CSP's Trusted Types make that throw, so
   marked is used for its LEXER only and every token becomes nodes through
   shared/js/dom.js. Raw HTML in an article is shown as the text it is, and
   comments (notes to the writer) are dropped. */

import { text } from "./lib/dom.js";
import {
  EVENT_STATUS, el, KIND, ON_PC, calendarUrl, fileUrl, fmtRange, groupUrl, monthNames, nextOccurrence,
  pcUrl, routeLink,
} from "./core.js";

const { marked } = globalThis;

marked.use({
  gfm: true,
  extensions: [
    {
      name: "citation",
      level: "inline",
      start(src) {
        const i = src.indexOf("[@");
        return i < 0 ? undefined : i;
      },
      tokenizer(src) {
        const m = /^\[(@[^\]\n]+)\]/.exec(src);
        return m ? { type: "citation", raw: m[0], inner: m[1] } : undefined;
      },
    },
    {
      name: "citationNeeded",
      level: "inline",
      start(src) {
        const i = src.search(/\[citation needed\]/i);
        return i < 0 ? undefined : i;
      },
      tokenizer(src) {
        const m = /^\[citation needed\]/i.exec(src);
        return m ? { type: "citationNeeded", raw: m[0] } : undefined;
      },
    },
  ],
});

/* marked 12 hands inline text over HTML-escaped; these are the only
   entities its escape() writes, plus numeric ones from the source. */
const ENTITIES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const unescape = (s) =>
  String(s ?? "")
    .replace(/&(?:amp|lt|gt|quot|#39);/g, (m) => ENTITIES[m])
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));

const frag = (...nodes) => {
  const f = document.createDocumentFragment();
  for (const n of nodes.flat(Infinity)) if (n != null && n !== false) f.append(n);
  return f;
};

/* ---- citations ------------------------------------------------------ */

export function parseCitation(inner) {
  const items = [];
  for (const piece of inner.split(/;\s*(?=@)/)) {
    const m = /^\s*@([A-Za-z0-9][A-Za-z0-9_.:-]*)\s*(?:,\s*([\s\S]*))?$/.exec(piece);
    if (!m) return null;
    let locator = (m[2] || "").trim();
    let quote = "";
    const q = /"([^"]+)"|“([^”]+)”/.exec(locator);
    if (q) {
      quote = q[1] || q[2];
      locator = (locator.slice(0, q.index) + locator.slice(q.index + q[0].length)).replace(/^[\s,]+|[\s,]+$/g, "");
    }
    items.push({ key: m[1], locator, quote });
  }
  return items;
}

function pageOf(loc) {
  const m = /\b(?:pp?\.?|pages?|hlm\.?|hal\.?)\s*(\d+)/i.exec(loc || "");
  return m ? Number(m[1]) : null;
}

function secondsOf(loc) {
  const m = /\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/.exec(loc || "");
  if (m) return m[3] ? +m[1] * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2];
  const t = /\bt\s*=\s*(\d+)/.exec(loc || "");
  return t ? Number(t[1]) : null;
}

const textFragment = (q) => `:~:text=${encodeURIComponent(q.trim()).replace(/-/g, "%2D")}`;

/* Where a citation leads: the file on Danny's PC at the page, time or
   passage, else the web address. */
export function linkFor(src, ref = {}) {
  if (!src) return null;
  const local = src.fileExists && src.fileRel;
  const base = local ? fileUrl(src.fileRel) : src.url;
  if (!base) return null;
  const kind = local ? src.fileKind : /\.pdf($|[?#])/i.test(base) ? "pdf" : "html";
  const page = pageOf(ref.locator);
  const secs = secondsOf(ref.locator);
  if (kind === "pdf" && page) return `${base}#page=${page}`;
  if ((kind === "audio" || kind === "video") && secs != null) return `${base}#t=${secs}`;
  if ((kind === "html" || kind === "text") && ref.quote) return `${base}#${textFragment(ref.quote)}`;
  return base;
}

const outside = (href, props = {}, ...children) =>
  el("a", { ...props, href, target: "_blank", rel: "noopener noreferrer" }, ...children);

/* One citer per numbered reference list. `print` makes footnotes jump to
   the list instead of opening files. */
export function createCiter(sources, { prefix = "", print = false } = {}) {
  const refs = [];
  const byId = new Map();
  const citer = {
    refs,
    gaps: 0,
    missing: 0,
    cite(inner, raw) {
      const items = parseCitation(inner);
      if (!items) return [el("span", { class: "cite-bad", title: "This citation cannot be read", text: raw })];
      return items.map((it) => {
        const id = `${it.key}|${it.locator}|${it.quote}`;
        let ref = byId.get(id);
        if (!ref) {
          ref = { n: refs.length + 1, ...it, source: sources[it.key] || null, uses: 0 };
          refs.push(ref);
          byId.set(id, ref);
          if (!ref.source) citer.missing += 1;
        }
        ref.uses += 1;
        const href = !print && linkFor(ref.source, ref);
        const label = `[${ref.n}]`;
        const link = href
          ? outside(href, { data: { ref: `ref-${prefix}${ref.n}` }, title: ref.source?.fileExists ? ON_PC : null }, label)
          : el("a", { href: `#ref-${prefix}${ref.n}`, data: { ref: `ref-${prefix}${ref.n}` }, text: label });
        return el("sup", { class: `cite${ref.source ? "" : " missing"}`, id: `cite-${prefix}${ref.n}-${ref.uses}` }, link);
      });
    },
  };
  return citer;
}

/* ---- Markdown -------------------------------------------------------- */

export const lexBlocks = (md) => marked.Lexer.lex(md || "", marked.defaults);
export const lexInline = (s) => marked.Lexer.lexInline(String(s ?? ""), marked.defaults);

function localHref(href, folder) {
  if (/^(https?:|mailto:)/i.test(href)) return href;
  if (/^#/.test(href)) return href;
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("/")) return "#";
  return fileUrl(`${folder}/${href}`);
}

function inlineNodes(tokens, ctx) {
  const out = [];
  for (const t of tokens || []) {
    switch (t.type) {
      case "text":
        out.push(t.tokens ? inlineNodes(t.tokens, ctx) : text(unescape(t.text)));
        break;
      case "escape":
        out.push(text(unescape(t.text)));
        break;
      case "strong":
        out.push(el("strong", null, inlineNodes(t.tokens, ctx)));
        break;
      case "em":
        out.push(el("em", null, inlineNodes(t.tokens, ctx)));
        break;
      case "del":
        out.push(el("del", null, inlineNodes(t.tokens, ctx)));
        break;
      case "codespan":
        out.push(el("code", { text: unescape(t.text) }));
        break;
      case "br":
        out.push(el("br"));
        break;
      case "link": {
        const href = localHref(t.href, ctx.folder);
        const local = href.startsWith("http://127.0.0.1");
        out.push(outside(href, { title: local ? ON_PC : t.title ? unescape(t.title) : null },
          inlineNodes(t.tokens, ctx)));
        break;
      }
      case "image": {
        /* Pictures stay on the PC with the sources, and img-src is 'self',
           so a picture is a link to it rather than a broken image. */
        const href = localHref(t.href, ctx.folder);
        out.push(outside(href, { class: "pic-link", title: ON_PC }, `Picture: ${unescape(t.text) || t.href}`));
        break;
      }
      case "html":
        if (!/^\s*<!--[\s\S]*-->\s*$/.test(t.text)) out.push(text(t.text));
        break;
      case "citation":
        out.push(ctx.citer ? ctx.citer.cite(t.inner, t.raw) : text(t.raw));
        break;
      case "citationNeeded":
        if (ctx.citer) ctx.citer.gaps += 1;
        out.push(el("sup", { class: "cn", title: "No source for this yet", text: "[citation needed]" }));
        break;
      default:
        if (t.raw) out.push(text(t.raw));
    }
  }
  return out;
}

function blockNodes(tokens, ctx) {
  const out = [];
  for (const t of tokens || []) {
    switch (t.type) {
      case "space":
      case "def":
        break;
      case "heading":
        out.push(el(`h${Math.min(Math.max(t.depth, 2), 4)}`, null, inlineNodes(t.tokens, ctx)));
        break;
      case "paragraph":
        out.push(el("p", null, inlineNodes(t.tokens, ctx)));
        break;
      case "text":
        out.push(t.tokens ? inlineNodes(t.tokens, ctx) : text(unescape(t.text)));
        break;
      case "blockquote":
        out.push(el("blockquote", null, blockNodes(t.tokens, ctx)));
        break;
      case "code":
        out.push(el("pre", null, el("code", { text: t.text })));
        break;
      case "hr":
        out.push(el("hr"));
        break;
      case "list": {
        const items = t.items.map((item) =>
          el("li", null,
            item.task ? el("input", { type: "checkbox", disabled: true, checked: !!item.checked }) : null,
            blockNodes(item.tokens, ctx)));
        out.push(t.ordered
          ? el("ol", { start: t.start !== 1 && t.start !== "" ? t.start : null }, items)
          : el("ul", null, items));
        break;
      }
      case "table": {
        const cell = (tag, c, i) => el(tag, { class: t.align[i] ? `al-${t.align[i]}` : null }, inlineNodes(c.tokens, ctx));
        out.push(el("div", { class: "table-wrap" }, el("table", null,
          el("thead", null, el("tr", null, t.header.map((c, i) => cell("th", c, i)))),
          el("tbody", null, t.rows.map((row) => el("tr", null, row.map((c, i) => cell("td", c, i))))))));
        break;
      }
      case "html":
        if (!/^\s*<!--[\s\S]*-->\s*$/.test(t.text)) out.push(el("p", { class: "raw", text: t.text.trim() }));
        break;
      default:
        if (t.raw && t.raw.trim()) out.push(el("p", { text: t.raw.trim() }));
    }
  }
  return out;
}

export const renderMarkdown = (md, ctx) => frag(blockNodes(lexBlocks(md), ctx));
export const renderInline = (s, ctx) => frag(inlineNodes(lexInline(s), ctx));

/* ---- sources ---------------------------------------------------------- */

const WHOLE = ["book", "report", "thesis", "film", "video"];

export function formatSource(s) {
  const out = [];
  const who = Array.isArray(s.author) ? s.author.join("; ") : s.author;
  if (who) out.push(`${who}${s.year ? ` (${s.year})` : ""}. `);
  else if (s.year) out.push(`(${s.year}). `);
  if (s.title) {
    const lead = s.type === "interview" ? "Interview: " : s.type === "fieldnote" ? "Field notes: " : "";
    out.push(WHOLE.includes(s.type) ? el("cite", { text: s.title }) : `${lead}“${s.title}”`, ". ");
  }
  if (s.container) out.push(el("cite", { text: s.container }), ". ");
  const pub = [s.publisher, s.place].filter(Boolean).join(", ");
  if (pub) out.push(`${pub}. `);
  if (s.date) out.push(`${s.date}. `);
  if (s.accessed) out.push(`Retrieved ${s.accessed}. `);
  return out;
}

function shortSource(s) {
  const who = Array.isArray(s.author) ? s.author[0] : s.author;
  const out = [];
  if (who) out.push(`${who}${s.year ? ` (${s.year})` : ""}`);
  if (s.title) {
    if (out.length) out.push(", ");
    out.push(WHOLE.includes(s.type) ? el("cite", { text: s.title }) : `“${s.title}”`);
  }
  out.push(". ");
  return out;
}

export function referencesNode(citer, { prefix = "", print = false } = {}) {
  if (!citer.refs.length) return el("p", { class: "muted", text: "No citations yet." });
  const given = new Set();
  return el("ol", { class: "refs" }, citer.refs.map((r) => {
    const backs = r.uses === 1
      ? [el("a", { class: "back", href: `#cite-${prefix}${r.n}-1`, title: "Back to the text", text: "^" })]
      : [el("span", { class: "back", text: "^" }), " ",
        Array.from({ length: r.uses }, (_, i) => [
          el("a", { class: "back", href: `#cite-${prefix}${r.n}-${i + 1}`, text: String.fromCharCode(97 + i) }), " "])];
    if (!r.source) {
      return el("li", { id: `ref-${prefix}${r.n}`, class: "missing" }, backs, " ",
        el("b", { text: `Unknown source “@${r.key}”.` }), print ? null : " Add it to sources.json.");
    }
    const s = r.source;
    const first = !given.has(r.key);
    given.add(r.key);
    const body = first ? formatSource(s) : shortSource(s);
    const extra = [r.locator ? ` ${r.locator}.` : "", r.quote ? [" ", el("q", { text: r.quote })] : null];
    if (print) {
      const url = first && s.url ? [" ", el("a", { href: s.url, text: s.url })] : null;
      return el("li", { id: `ref-${prefix}${r.n}` }, backs, " ", el("span", { class: "ref-body" }, body, extra, url));
    }
    const href = linkFor(s, r);
    const main = href
      ? outside(href, { class: "ref-link", title: s.fileExists ? ON_PC : null }, body)
      : el("span", null, body);
    const actions = [];
    if (first) {
      if (s.fileExists) actions.push(outside(pcUrl(s.fileRel), { title: "Open in its app or show in its folder, on Danny's PC" }, "On the PC"));
      else if (s.file) actions.push(el("span", { class: "badfile", text: `File missing: Sources/${s.fileRel || s.file}` }));
      if (s.url) actions.push(outside(s.url, { title: s.url }, "Online"));
      actions.push(el("span", { class: "ref-key", title: "Key and where it is registered", text: `@${r.key} · ${s.origin || "library"}` }));
    }
    return el("li", { id: `ref-${prefix}${r.n}` }, backs, " ",
      el("span", { class: "ref-body" }, main, extra),
      actions.length ? el("span", { class: "ref-actions" }, actions) : null);
  }));
}

/* ---- after the page is built ----------------------------------------- */

export function slug(s) {
  return s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "section";
}

/* Ids on the headings, for the contents box and for links into a page. */
export function headings(root) {
  const used = new Set();
  const toc = [];
  for (const h of root.querySelectorAll("h2, h3")) {
    let id = slug(h.textContent);
    while (used.has(id)) id += "-x";
    used.add(id);
    h.id = h.id || id;
    toc.push({ level: Number(h.tagName[1]), id: h.id, text: h.textContent });
  }
  return toc;
}

export function tocNode(toc) {
  if (toc.filter((t) => t.level === 2).length < 3) return null;
  const top = el("ol");
  let sub = null;
  let n = 0;
  let m = 0;
  for (const t of toc) {
    if (t.level === 2) {
      n += 1;
      m = 0;
      sub = el("ol");
      top.append(el("li", null, el("a", { href: `#${t.id}` }, el("span", { class: "tocn", text: String(n) }), ` ${t.text}`), sub));
    } else if (sub) {
      m += 1;
      sub.append(el("li", null, el("a", { href: `#${t.id}` }, el("span", { class: "tocn", text: `${n}.${m}` }), ` ${t.text}`)));
    }
  }
  for (const ol of top.querySelectorAll("ol")) if (!ol.children.length) ol.remove();
  return el("nav", { class: "toc", "aria-label": "Contents" }, el("b", { text: "Contents" }), top);
}

/* Wikipedia's reference previews: hover a footnote to see the source.
   Once per element: the event dialog outlives the calendar view. */
const previewed = new WeakSet();
export function attachPreviews(root) {
  if (previewed.has(root)) return;
  previewed.add(root);
  let pop = null;
  let hideTimer = null;
  const hide = () => {
    hideTimer = setTimeout(() => {
      pop?.remove();
      pop = null;
    }, 220);
  };
  root.addEventListener("mouseover", (ev) => {
    const sup = ev.target.closest?.("sup.cite");
    if (!sup) return;
    const link = sup.querySelector("a");
    const li = document.getElementById(link.dataset.ref);
    if (!li) return;
    clearTimeout(hideTimer);
    pop?.remove();
    const body = li.querySelector(".ref-body");
    const actions = li.querySelector(".ref-actions");
    pop = el("div", { class: "cite-pop" },
      el("div", null, (body || li).cloneNode(true)),
      el("div", { class: "ref-actions" }, actions ? [...actions.childNodes].map((n) => n.cloneNode(true)) : null,
        el("a", { href: `#${li.id}`, text: "↓ References" })));
    document.body.append(pop);
    const r = link.getBoundingClientRect();
    const w = pop.offsetWidth;
    const left = Math.max(8, Math.min(window.scrollX + r.left - 20, window.scrollX + document.documentElement.clientWidth - w - 8));
    pop.style.setProperty("--x", `${left}px`);
    pop.style.setProperty("--y", `${window.scrollY + r.bottom + 6}px`);
    pop.addEventListener("mouseenter", () => clearTimeout(hideTimer));
    pop.addEventListener("mouseleave", hide);
  });
  root.addEventListener("mouseout", (ev) => {
    if (ev.target.closest?.("sup.cite")) hide();
  });
}

/* ---- pieces of a group page (shared by the page and its print view) ---- */

export function infoboxNode(data, g, citer, { print = false } = {}) {
  const rows = [];
  const row = (label, value) => {
    if (value) rows.push(el("tr", null, el("th", { scope: "row", text: label }), el("td", null, value)));
  };
  const ctx = { citer, folder: g.id };
  row("Own name", g.localName ? renderInline(g.localName, ctx) : null);
  if (g.aka?.length) row("Also known as", frag(g.aka.map((x, i) => [i ? ", " : null, renderInline(x, ctx)])));
  row("Kind", KIND[g.kind] || null);
  for (const f of g.facts || []) row(f.label, renderInline(f.value, ctx));
  const provs = g.allProvinces.map((p) => data.provinces[p]).filter(Boolean);
  if (provs.length) {
    row(provs.length > 1 ? "Provinces" : "Province", frag(provs.map((p, i) => [i ? el("br") : null, p.name,
      p.en !== p.name ? [" ", el("span", { class: "muted", text: `(${p.en})` })] : null])));
  }
  const link = (x) => (print ? x.name : routeLink(groupUrl(x.id), { text: x.name }));
  const parents = g.ancestors.map((a) => data.groups[a]);
  const children = g.children.map((c) => data.groups[c]);
  if (parents.length) row("Part of", frag(parents.map((p, i) => [i ? " › " : null, link(p)])));
  if (children.length) row("Subgroups", frag(children.map((c, i) => [i ? el("br") : null, link(c)])));
  const img = g.image
    ? el("p", { class: "ib-img" }, outside(fileUrl(`${g.id}/${g.image}`), { title: ON_PC }, "Picture"),
      g.imageCaption ? [" ", renderInline(g.imageCaption, ctx)] : null)
    : null;
  return el("aside", { class: "infobox" }, el("div", { class: "ib-title", text: g.name }), img,
    el("table", { class: "ib-table" }, el("tbody", null, rows)));
}

/* The group's pictures. Each is a sealed WebP opened by `load` (vault.js
   photoUrl) only when the page shows it; the payload brings each one's width
   and height, so the grid has its final shape before a byte arrives. A
   caption may cite like any other text, and the credit and licence always
   show: most of these are Creative Commons pictures that require them. On
   screen a picture opens its original on the PC; in print it is just itself. */
const captionText = (s) => String(s || "").replace(/\[@[^\]]*\]/g, "").replace(/[*_`]/g, "").replace(/\s+/g, " ").trim();

export function galleryNode(g, citer, { print = false, load } = {}) {
  const list = g.photos || [];
  if (!list.length || !load) return null;
  const ctx = { citer, folder: g.id };
  return el("div", { class: "gallery" }, list.map((p) => {
    const img = el("img", { alt: p.alt || captionText(p.caption), width: p.w, height: p.h, decoding: "async" });
    const frame = el("div", { class: "photo-frame" }, print || !p.file ? img : outside(fileUrl(p.file), { title: `${ON_PC}: the original` }, img));
    load(p.blob).then((url) => { img.src = url; },
      () => { frame.classList.add("photo-failed"); frame.append(el("span", { text: "This picture did not open." })); });
    const credit = [p.credit, p.license].filter(Boolean).join(" · ");
    return el("figure", { class: "photo" }, frame,
      el("figcaption", null, p.caption ? renderInline(p.caption, ctx) : null,
        credit ? el("span", { class: "photo-credit", text: credit }) : null));
  }));
}

export function phrasesNode(g, citer, { print = false } = {}) {
  const list = (g.phrases || []).filter((p) => !print || p.checked);
  if (!list.length) return null;
  const ctx = { citer, folder: g.id };
  return el("div", { class: "table-wrap" }, el("table", { class: "phrases" },
    el("thead", null, el("tr", null, ["Phrase", "Say it", "Indonesian", "English"].map((h) => el("th", { text: h })))),
    el("tbody", null, list.map((p) => el("tr", { class: p.checked ? null : "unchecked" },
      el("td", { class: "ph-local" }, renderInline(p.local, ctx), p.source ? renderInline(` ${p.source}`, ctx) : null,
        !print && !p.checked ? el("span", { class: "ph-flag", title: "Not yet checked with a speaker", text: "check" }) : null),
      el("td", { class: "ph-say", text: p.say || "" }),
      el("td", { text: p.indonesian || "" }),
      el("td", null, renderInline(p.english || "", ctx),
        p.note ? el("div", { class: "ph-note" }, renderInline(p.note, ctx)) : null))))));
}

export function whenNode(e, ctx) {
  const parts = [];
  const o = nextOccurrence(e);
  if (o) {
    const st = o.status || "unverified";
    parts.push([el("b", { text: fmtRange(o.start, o.end) }), " ",
      el("span", { class: `ev-st ev-${st}`, text: EVENT_STATUS[st] || st }),
      o.note ? [" ", el("span", { class: "muted" }, renderInline(o.note, ctx))] : null]);
  }
  if (e.recurrence) parts.push(renderInline(e.recurrence, ctx));
  if (e.months?.length && !o) parts.push(`Usually in ${monthNames(e.months)}`);
  return frag(parts.map((p, i) => [i ? el("br") : null, p]));
}

export function eventsNode(g, events, citer, { print = false } = {}) {
  if (!events?.length) return null;
  const ctx = { citer, folder: g.id };
  return el("ul", { class: "events" }, events.map((e) => el("li", { class: "event" },
    el("div", { class: "ev-head" }, el("b", { class: "ev-name", text: e.name }),
      e.localName ? [" ", el("span", { class: "local", text: e.localName })] : null,
      print ? null : routeLink(calendarUrl({ ...e, group: g.id }), { class: "ev-cal", text: "In the calendar" })),
    el("div", { class: "ev-when" }, whenNode(e, ctx)),
    e.where ? el("div", { class: "ev-where" }, renderInline(e.where, ctx)) : null,
    e.summary ? el("p", null, renderInline(e.summary, ctx)) : null)));
}
