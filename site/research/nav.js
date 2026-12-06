/* Dialog Research — which view is on screen, kept apart from app.js so a view
   can change its own query string without importing the entry module
   (app.js waits on the view it is loading, so that import would never
   finish). */

export const state = { shown: null };

/* For views that change their own query (the calendar's month, an open
   event) without becoming a new view. */
export function replaceQuery(params) {
  const s = params.toString();
  window.history.replaceState(null, "", `${window.location.pathname}${s ? `?${s}` : ""}${window.location.hash}`);
  state.shown = window.location.search;
}
