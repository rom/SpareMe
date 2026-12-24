// Integration with the Arcade launcher (github.com/rom/arcadelauncher).
//
// Inside the arcade the game runs in an <iframe> on its own origin. The
// launcher injects its bridge script, which handles Esc-hold to exit, key
// remapping and boss mode. Here we only need to (1) know that we are framed,
// so the UI offers "Back to the arcade" instead of a plain exit, and (2) ask
// the launcher to close the game, using the same message the bridge sends.

export const framed = (() => {
  try { return window.self !== window.top; } catch { return true; }
})();

/** True when the arcade's bridge script has been injected into the page. */
export function hasBridge() {
  return !!document.querySelector('script[src*="__arcade/bridge.js"]');
}

/** Leave the game: back to the launcher, or to exitUrl when standalone. */
export function exitGame(exitUrl) {
  if (framed) {
    try {
      window.parent.postMessage({ source: 'arcade-bridge', type: 'exit', reason: 'menu' }, '*');
      return true;
    } catch { /* fall through */ }
  }
  if (exitUrl) {
    window.location.href = exitUrl;
    return true;
  }
  return false;
}

/** Whether an exit button makes sense. */
export function canExit(exitUrl) {
  return framed || !!exitUrl;
}
