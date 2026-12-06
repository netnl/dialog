/* The door: the research has nothing behind it until the code is right.

   Adapted from ZQuidZ's shared/js/gate.js (2026-12-06), with its mechanics
   kept and its ZQuidZ parts (the squid mark, the way back to zqz.uk) taken
   out. It holds no secret: what is typed goes to vault.js, which derives the
   keys and finds out whether they open anything. No server is asked.

   A DEVICE THAT ALREADY HAS THE CODE NEVER SEES THE DOOR: the splash stays up
   for the second the key takes and the page arrives from behind it. The door
   appears only if the saved code stopped working, or the wait passes
   PATIENCE (kept under door.css's four-second failsafe).

   Four outcomes, four sentences: "wrong code" and "no signal" are different
   news, and telling someone the first when it was the second sends them off
   looking for a code they already have. */

import { el, clear } from "./dom.js";
import { holdSplash } from "./splash.js";

const TROUBLE = {
  wrong: "That code didn't work. Check it and try again.",
  offline: "Couldn't reach the research. Check your connection and try again.",
  broken: "The research is there but wouldn't open. It needs sealing again.",
};
const PATIENCE = 2500;

/* Resolves once the research is open; never otherwise (leaving is a
   navigation). `given` is a code that came in the link (#key=…), tried
   instead of the remembered one. */
export function openDoor({ title, label, placeholder, logo, home, invite, stale, given = "", vault }) {
  return new Promise((resolve) => {
    const note = el("p", { class: "gate__note" });
    const input = el("input", {
      class: "gate__input", type: "text", name: "dialog-key",
      autocomplete: "off", autocapitalize: "none", autocorrect: "off", spellcheck: "false",
      "aria-label": label, placeholder,
    });
    const unlock = el("button", { class: "glass gate__unlock", type: "button", on: { click: submit } }, "Unlock");
    const back = el("a", { class: "glass gate__back", href: home }, "Back");
    const root = el("div", { class: "gate", role: "dialog", "aria-modal": "true", "aria-label": `${title} is locked`,
      data: { state: "asking" } },
    el("div", { class: "gate__panel" },
      el("img", { class: "gate__logo", src: logo, alt: "" }),
      el("h1", { class: "gate__title", text: title }),
      note,
      el("div", { class: "gate__form" }, input, el("div", { class: "gate__actions" }, back, unlock))));

    let mounted = false;
    const reveal = () => {
      if (mounted) return;
      mounted = true;
      document.body.appendChild(root);
      void getComputedStyle(root).opacity; /* so a late door fades in rather than snapping on */
    };
    const say = (text) => { clear(note); note.appendChild(document.createTextNode(text)); };
    const busy = (on) => {
      root.dataset.state = on ? "working" : "asking";
      input.disabled = on;
      unlock.disabled = on;
    };

    function enter() {
      root.dataset.state = "open";
      setTimeout(() => root.remove(), 400);
      resolve();
    }

    async function submit() {
      const code = input.value.trim();
      if (!code) return input.focus();
      busy(true);
      say("Checking…");
      const outcome = await vault.useCode(code);
      if (outcome === "ok") return enter();
      busy(false);
      say(TROUBLE[outcome]);
      input.select();
      input.focus();
    }
    input.addEventListener("keydown", (ev) => { if (ev.key === "Enter") submit(); });

    function behindSplash(trying, failure) {
      const release = holdSplash();
      busy(true);
      say("Opening…");
      const patience = setTimeout(() => { reveal(); release(); }, PATIENCE);
      trying().then((outcome) => {
        clearTimeout(patience);
        if (outcome === "ok") {
          release();
          return enter();
        }
        busy(false);
        say(failure(outcome));
        reveal();
        release();
        if (input.value) input.select();
        input.focus();
      });
    }

    if (given) {
      input.value = given;
      behindSplash(() => vault.useCode(given), (outcome) => TROUBLE[outcome]);
      return;
    }
    if (vault.hasCode()) {
      behindSplash(() => vault.useStoredCode(), (outcome) => (outcome === "wrong" ? stale : TROUBLE[outcome]));
      return;
    }
    reveal();
    say(invite);
    input.focus();
  });
}
