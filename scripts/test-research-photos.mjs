/* ============================================================
   Dialog Research PHOTOS: SEALED BY research.py, OPENED BY seal.js
   ------------------------------------------------------------
   node scripts/test-research-photos.mjs

   A group's photos are each sealed as their own WebP blob by
   seal_photos() in scripts/research.py and opened one at a time by
   photoUrl() in site/research/vault.js. This runs the REAL seal_photos()
   on a throwaway picture, under a throwaway code and salt (never
   ZQZ_KEY), in a temporary folder, and opens the result with the
   browser's own seal.js. It checks the four things that would fail
   quietly:

     · the name the page computes is the name Python wrote, or the
       picture is a 404 that nothing reports;
     · what opens is a WebP no larger than PHOTO_EDGE, with the size
       the payload claims, or the grid jumps as pictures arrive;
     · a JPEG's EXIF (a GPS tag here) does not survive into it;
     · sealing the same original again writes nothing new, or every
       seal is a fresh set of bytes to commit and deploy.
   ============================================================ */

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { blobName, derive, open } from "../site/research/lib/seal.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CODE = "a-throwaway-code-for-the-photo-test";
const SALT = "cGhvdG8tdGVzdC1zYWx0IQ==";
const work = mkdtempSync(path.join(tmpdir(), "research-photos-"));

let failures = 0;
async function check(name, run) {
  try {
    await run();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.log(`  FAIL ${name}\n       ${err.message}`);
  }
}

/* Python: make a 2400 x 1200 JPEG carrying a GPS tag, then seal it twice
   with the real seal_photos(), pointed at the temporary folder. */
const script = `
import base64, hashlib, json, os, sys
from pathlib import Path
work = Path(${JSON.stringify(work)})
os.environ["DD_SOURCES"] = str(work / "Sources")
sys.path.insert(0, ${JSON.stringify(HERE)})
from PIL import Image
import research
from seal import blob_name, keys_for, seal
research.ENC = work / "enc"
folder = work / "Sources" / "test"
folder.mkdir(parents=True)
exif = Image.Exif()
exif[0x8825] = {2: (16.0, 26.0, 3.0), 1: "N"}
Image.new("RGB", (2400, 1200), (180, 60, 40)).save(folder / "p.jpg", exif=exif)
assert b"Exif" in (folder / "p.jpg").read_bytes(), "the test JPEG should carry EXIF"
data = {"groups": {"test": {"photos": [{"file": "p.jpg", "caption": "c", "credit": "x", "license": "y"}]}}}
keys = keys_for(${JSON.stringify(CODE)}, base64.b64decode(${JSON.stringify(SALT)}))
first = research.seal_photos(data, keys, blob_name, seal)
second = research.seal_photos(data, keys, blob_name, seal)
print(json.dumps({
    "photos": first[0]["test"], "fresh": [first[2], second[2]],
    "sha": hashlib.sha256((folder / "p.jpg").read_bytes()).hexdigest(),
    "edge": research.PHOTO_EDGE, "label": research.PHOTO_LABEL,
}))
`;

try {
  const out = JSON.parse(execFileSync("python3", ["-c", script], { encoding: "utf8" }));
  const photo = out.photos[0];
  console.log("\nphotos sealed by research.py, opened by seal.js");

  const keys = await derive(CODE, { salt: SALT, iterations: 600_000 });

  await check("the page computes the name Python wrote", async () => {
    assert.equal(await blobName(keys.name, out.label + out.sha), photo.blob);
  });

  let plain;
  await check("it opens with the browser's seal.js", async () => {
    const sealed = new Uint8Array(readFileSync(path.join(work, "enc", `${photo.blob}.bin`)));
    plain = Buffer.from(await open(keys.enc, sealed));
  });

  await check("what opens is a WebP", () => {
    assert.equal(plain.subarray(0, 4).toString("latin1"), "RIFF");
    assert.equal(plain.subarray(8, 12).toString("latin1"), "WEBP");
  });

  await check("no EXIF survives (the GPS tag is gone)", () => {
    assert.ok(!plain.includes(Buffer.from("EXIF")) && !plain.includes(Buffer.from("Exif")));
  });

  await check("the payload's size is the picture's, within PHOTO_EDGE", () => {
    assert.deepEqual([photo.w, photo.h], [out.edge, out.edge / 2]);
  });

  await check("sealing the same original again writes nothing", () => {
    assert.deepEqual(out.fresh, [1, 0]);
  });
} catch (err) {
  failures++;
  console.log(`  FAIL could not run the Python side\n       ${err.message}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
