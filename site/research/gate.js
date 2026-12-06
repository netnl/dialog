/* Dialog Research — the door's wording. The door itself is lib/door.js.

   The code is the Dialog passcode (DIALOG_KEY, in .dev.vars on Danny's PC),
   its own and nobody else's: since 2026-12-06 the research is sealed in a
   PUBLIC repo, so the code it is sealed under must open nothing else.

   A link can carry it: …/research/#key=<code> opens the research on a new
   device in one tap. The fragment never leaves the phone (browsers do not
   send it), and it is wiped from the address bar before anything else
   happens, so it does not linger in the history or get copied on. */

import { openDoor } from "./lib/door.js";
import * as vault from "./vault.js";

function codeFromLink() {
  const m = /^#key=([A-Za-z0-9]{12,64})$/.exec(window.location.hash);
  if (!m) return "";
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
  return m[1];
}

export function openResearchGate() {
  return openDoor({
    title: "Dialog Research",
    label: "The Dialog passcode",
    placeholder: "Passcode",
    logo: "img/logo.webp",
    home: "../",
    invite: "The Dialog passcode. Entered once on this device, then remembered.",
    stale: "The passcode saved on this device has stopped working: the research has been sealed under a new one.",
    given: codeFromLink(),
    vault,
  });
}
