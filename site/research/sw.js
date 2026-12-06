/* Dialog Research — the offline copy.

   NETWORK FIRST, THE COPY WHEN THERE IS NONE. Every answer from the site is
   kept as it passes, and the kept copy is used only when the network fails,
   or is so slow (PATIENT) that a copy beats a blank screen. Online, Danny
   always sees the latest seal; somewhere with no signal he sees the last
   one his phone opened.

   A kept copy is never invented: no copy and no network is a network
   error, which lib/seal.js reads as "offline". A 404 is passed straight
   through, never replaced by a copy, because seal.js reads a 404 as "that
   code is wrong" and a cache that faked one would tell Danny his right
   code is wrong (the rule ZQuidZ learnt the hard way, kept here).

   On install the app's own files are fetched once (best effort, one by one,
   so one missing file costs only itself), so every view opens offline, not
   only the ones visited. The sealed research is kept when it is opened:
   this worker never goes looking for a sealed file it was not handed. */

const CACHE = "dialog-research-v3";
const PATIENT = 4000;
const SCOPE = new URL("./", self.location).pathname; /* …/research/ */
const FONTS = new URL("../fonts/", self.location).pathname;

const WARM = [
  "./", "app.js", "core.js", "nav.js", "render.js", "scout.js", "vault.js", "gate.js", "lock.js",
  "lib/dom.js", "lib/seal.js", "lib/door.js", "lib/splash.js", "vendor/marked.min.js", "map-data.js",
  "views/home.js", "views/videos.js", "views/video.js", "views/map.js", "views/list.js", "views/calendar.js",
  "views/press.js", "views/check.js", "views/group.js", "views/print.js",
  "css/base.css", "css/door.css", "css/home.css", "css/article.css", "css/list.css", "css/scout.css",
  "css/map.css", "css/calendar.css", "css/videos.css", "css/print.css",
  "img/logo.webp", "img/logo-plain.webp", "img/favicon.png",
  "../fonts/fonts.css", "../fonts/Fraunces-normal-latin.woff2", "../fonts/SourceSerif4-normal-latin.woff2",
  "../fonts/SourceSerif4-italic-latin.woff2",
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then((cache) =>
    Promise.allSettled(WARM.map((u) => fetch(u, { cache: "no-cache" }).then((r) => (r.ok ? cache.put(u, r) : null))))));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith("dialog-research-") && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(SCOPE) && !url.pathname.startsWith(FONTS)) return;
  event.respondWith(answer(req, url));
});

async function answer(req, url) {
  const cache = await caches.open(CACHE);
  /* Every view is index.html under another query string: one copy serves all. */
  const page = req.mode === "navigate";
  const key = page ? new URL("./", self.location).href : req;
  const sealed = url.pathname.includes("/enc/") || url.pathname.endsWith("/lock.js");

  const network = fetch(req, page || sealed ? { cache: "no-cache" } : {}).then((res) => {
    if (res.ok) cache.put(key, res.clone());
    return res;
  });
  network.catch(() => {}); /* handled below; this only stops an "unhandled rejection" */

  let timer;
  const slow = new Promise((resolve) => { timer = setTimeout(resolve, PATIENT, "slow"); });
  try {
    const first = await Promise.race([network, slow]);
    if (first !== "slow") return first;
  } catch {
    /* no network: fall through to the copy */
  } finally {
    clearTimeout(timer);
  }
  const kept = await cache.match(key, page ? { ignoreSearch: true } : undefined);
  return kept || network; /* no copy: wait on the network after all, or fail as offline */
}
