/* The loading splash, held up while a remembered code is turned into a key.

   Cut down from ZQuidZ's shared/js/splash.js (2026-12-06): the splash is in
   index.html so it paints on the first frame; this only takes it away.
   holdSplash() keeps it up until the returned function is called, so a
   device that already knows the code never sees the door flash up and
   straight back down while the key is derived (about a second of phone).

   door.css carries the failsafe: the splash goes after four seconds
   whatever happens, so a script error can never leave a blank page. The
   door's PATIENCE stays under that. */

let splash = null;
let holds = 0;
let due = false;

function leave() {
  if (!splash || holds > 0 || !due) return;
  const going = splash;
  splash = null;
  going.dataset.done = "true";
  setTimeout(() => going.remove(), 400);
}

export function holdSplash() {
  holds += 1;
  let live = true;
  return () => {
    if (!live) return;
    live = false;
    holds -= 1;
    leave();
  };
}

export function dismissSplash() {
  const root = document.querySelector(".splash");
  if (!root) return;
  splash = root;
  const ready = () => setTimeout(() => { due = true; leave(); }, 300);
  if (document.readyState === "complete") ready();
  else window.addEventListener("load", ready, { once: true });
}
