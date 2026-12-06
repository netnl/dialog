/* Dialog Research — the lock.

   Everything this site shows ships as ONE sealed payload, written by
   `python3 scripts/research.py seal` and opened here. How a code becomes
   a key is lib/seal.js; this file is only what is true of the research:
   one payload, one label, one code.

   THE CODE IS THE DIALOG PASSCODE (DIALOG_KEY), kept on this device under
   "dialog-key" once it has proved right. Its own code since 2026-12-06,
   when the research left ZQuidZ for a public repo: the blob is downloadable
   for good, so the code is all that protects it and must open nothing else.
   This page never SENDS it anywhere: there is no server to send it to.

   Nothing is fetched until a code is tried, and a wrong code is a code
   whose blob does not exist. */

import { LOCK } from "./lock.js";
import { codeStore, open, unseal } from "./lib/seal.js";

const STORE = codeStore("dialog-key");

/* Beside this module, not the page: only import.meta.url is right wherever
   the site is served from (/dialog/research/ on GitHub Pages, anything locally). */
const ENC = new URL("enc", import.meta.url).href;
const LABEL = "research"; /* scripts/research.py seals under the same word */

let data = null;
let keys = null;
let asking = null;

async function attempt(code) {
  const result = await unseal(code, LOCK, { dir: ENC, label: LABEL });
  if (result.outcome !== "ok") return result.outcome;
  const payload = result.payload;
  /* A payload without these is a bad seal, not a bad code. */
  if (!payload || typeof payload.groups !== "object" || !Array.isArray(payload.regions)) return "broken";
  payload.videos ||= {};
  data = payload;
  keys = result.keys; /* kept for the photos, which are sealed one blob each */
  return "ok";
}

export const hasCode = () => STORE.read() !== "";

export function useStoredCode() {
  if (data) return Promise.resolve("ok");
  if (asking) return asking;
  asking = (async () => {
    try {
      const saved = STORE.read();
      return saved ? await attempt(saved) : "wrong";
    } finally {
      asking = null;
    }
  })();
  return asking;
}

/* Remembered only once proved right. */
export async function useCode(code) {
  if (!code) return "wrong";
  const outcome = await attempt(code);
  if (outcome === "ok") STORE.write(code);
  return outcome;
}

export function openResearch() {
  if (!data) throw new Error("vault.js: locked");
  return data;
}

/* A group's photo as something an <img> can show. research.py seals each
   picture as its own WebP blob, named in the payload, so a page fetches only
   the pictures it shows. The name never changes for the same picture, so
   this is an ordinary fetch the service worker may hold (a sealed thing it
   was handed). One decrypt per photo however
   often it is asked for; a failure is forgotten, so the next render retries. */
const photos = new Map();
const BLOB = /^[0-9a-f]{32}$/;

export function photoUrl(name) {
  if (!keys) return Promise.reject(new Error("vault.js: locked"));
  if (!BLOB.test(name)) return Promise.reject(new Error("vault.js: not a photo name"));
  if (!photos.has(name)) {
    const opening = (async () => {
      const response = await fetch(`${ENC}/${name}.bin`);
      if (!response.ok) throw new Error(`vault.js: photo ${response.status}`);
      const plain = await open(keys.enc, new Uint8Array(await response.arrayBuffer()));
      return URL.createObjectURL(new Blob([plain], { type: "image/webp" }));
    })();
    opening.catch(() => photos.delete(name));
    photos.set(name, opening);
  }
  return photos.get(name);
}
