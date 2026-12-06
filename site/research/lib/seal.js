/* Copied unchanged from ZQuidZ (public/shared/js/seal.js) on 2026-12-06,
   when the research moved to its own repo. The ZQuidZ names in it are
   history; the key schedule must stay byte-for-byte what
   scripts/seal.py writes (scripts/test-research-photos.mjs holds them
   together). */

/* ============================================================
   ZQuidZ — SEALED BLOBS
   ------------------------------------------------------------
   Everything under public/ is served to anyone who asks. There
   is no unlisted asset on a CDN and no per-file permission to
   set, so the only way to put private data on this origin is to
   publish it ALREADY ENCRYPTED and hand the key to the reader.
   Cloudflare then only ever holds bytes that mean nothing.

   Two pages do that — m.zqz.uk's trips and photos, i.zqz.uk's
   inventory — and this is the machinery they share. What is NOT
   here is anything either of them keeps to itself: what a
   payload contains, what it is called, which code opens it.
   This file knows how to turn a typed code into keys and a key
   into plaintext, and nothing about what the plaintext says.

   HOW A CODE BECOMES A PAYLOAD

   The code and a public salt go through PBKDF2 into 32 bytes,
   which are hashed apart into two keys — one to decrypt with,
   one to work out file names with. Every sealed file lives
   under 32 hex characters, and a name is an HMAC under the
   naming key, so only someone holding the code can compute one.

   That is also the whole of the wrong-code check. A payload
   sits at <dir>/<HMAC of its label>.bin, so a wrong code asks
   for a file that isn't there and gets a 404. No check blob has
   to ship, no server has to be asked, and nothing on the origin
   has to admit what does exist — a directory of identical-
   looking blobs is the same directory whether one code opens it
   or five.

   THE SALT IS PUBLIC BY DESIGN. It exists to stop one
   precomputed table working against every album in the world,
   not to be a secret itself, and an iteration count has to be
   known to be repeated. Both ship in each site's lock.js.

   WHAT NONE OF IT DOES: stop someone downloading the ciphertext
   and guessing at it offline. 600,000 rounds make each guess
   expensive, so the LENGTH OF THE CODE is what actually
   protects this. A short one is not saved by any of the above.

   TWO DIFFERENT SECRETS USE THIS FILE, and they must not be
   confused. m.zqz.uk's map codes are handed round the family
   and can only ever reveal photos. i.zqz.uk is sealed under the
   ink passcode, which can also WRITE TO THE SHEET — Danny's
   call, made knowing that cracking one now costs the other.
   They live under different names in localStorage, and nothing
   here ever sends either anywhere.
   ============================================================ */

/* Hex characters in a blob name. 128 bits of the HMAC is unguessable by
   any margin that matters; the rest is thrown away. */
const NAME_LENGTH = 32;

const utf8 = new TextEncoder();

export const bytes = (base64) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

export const hex = (buffer) =>
  Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");

/* 32 raw bytes → a key that can only decrypt. Never `encrypt`: nothing in
   the browser seals anything, and a key that can't is one fewer thing a
   mistake could do. */
export const aesKey = (raw) =>
  crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["decrypt"]);

/* master ‖ label → 32 bytes. Two keys out of one PBKDF2 run, so the same
   bytes are never asked to be a cipher key and a MAC key at once, and
   without paying for a second 600,000-round block to get them. */
async function branch(master, label) {
  const suffix = utf8.encode(label);
  const buffer = new Uint8Array(master.byteLength + suffix.length);
  buffer.set(new Uint8Array(master), 0);
  buffer.set(suffix, master.byteLength);
  return crypto.subtle.digest("SHA-256", buffer);
}

/* A code → the two keys everything else hangs off. About a second of
   phone, once per page load. `lock` is the site's generated lock.js:
   { salt, iterations }. */
export async function derive(code, lock) {
  const material = await crypto.subtle.importKey("raw", utf8.encode(code), "PBKDF2", false, [
    "deriveBits",
  ]);
  const master = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: bytes(lock.salt),
      iterations: lock.iterations,
      hash: "SHA-256",
    },
    material,
    256
  );

  return {
    enc: await aesKey(await branch(master, "zqz-enc")),
    name: await crypto.subtle.importKey(
      "raw",
      await branch(master, "zqz-name"),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    ),
  };
}

/* What a sealed thing is called. The same HMAC the generator computed
   when it wrote the file. */
export async function blobName(nameKey, label) {
  const mac = await crypto.subtle.sign("HMAC", nameKey, utf8.encode(label));
  return hex(mac).slice(0, NAME_LENGTH);
}

/* IV is the first 12 bytes; the rest is ciphertext and tag. GCM
   authenticates, so a file that doesn't open fails at the tag rather
   than handing back garbage that looks like data. */
export function open(withKey, sealed) {
  return crypto.subtle.decrypt(
    { name: "AES-GCM", iv: sealed.slice(0, 12) },
    withKey,
    sealed.slice(12)
  );
}

/* A code, tried against the payload it names. One of four answers,
   because the four want four different sentences from whatever is
   asking:

     "ok"       in — `payload` and `keys` are filled
     "wrong"    the payload that code names isn't there
     "offline"  the network didn't answer, which is not the code's fault
     "broken"   the payload is there and won't open — a bad deploy, and
                the only one of these the reader cannot do anything about

   Telling "wrong" from "offline" matters on a phone: a code typed on a
   train that has just gone into a tunnel is right, and saying otherwise
   sends someone off to ask for a code they already have.

   Returns the keys as well as the payload, because a caller may need the
   naming key afterwards to fetch more sealed files — m.zqz.uk's photos
   are exactly that. */
export async function unseal(code, lock, { dir, label }) {
  const keys = await derive(code, lock);
  const name = await blobName(keys.name, label);

  let response;
  try {
    /* no-cache: a payload is re-sealed under the same name whenever it
       changes, so it is asked for fresh — and the service worker reads
       this flag as "network first". See isMutableSeal in sw.js. */
    response = await fetch(`${dir}/${name}.bin`, { cache: "no-cache" });
  } catch {
    return { outcome: "offline" };
  }
  if (response.status === 404) return { outcome: "wrong" };
  if (!response.ok) return { outcome: "offline" };

  /* Read and open in separate breaths. A connection that dies halfway
     through the body rejects here, and calling that a broken deploy
     would send someone to Danny over a dropped signal. */
  let sealed;
  try {
    sealed = new Uint8Array(await response.arrayBuffer());
  } catch {
    return { outcome: "offline" };
  }

  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(await open(keys.enc, sealed)));
  } catch {
    return { outcome: "broken" };
  }

  return { outcome: "ok", payload, keys };
}

/* Where a proved code is kept on this device, under a name the caller
   chooses — the two secrets that use this file are DIFFERENT secrets and
   must never share a slot. Every access is wrapped because private mode
   throws on both read and write, and a locked page is a better outcome
   than a page that won't load. */
export function codeStore(name) {
  return {
    read() {
      try {
        return localStorage.getItem(name) || "";
      } catch {
        return "";
      }
    },
    write(value) {
      try {
        localStorage.setItem(name, value);
      } catch {
        /* private mode — it'll ask again next load, which is fine */
      }
    },
    clear() {
      try {
        localStorage.removeItem(name);
      } catch {
        /* nothing to do */
      }
    },
  };
}
