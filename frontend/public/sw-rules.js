// A30 MOB013/MOB020 — pure decisions for the service worker, kept in their own file so tests can load them.
// Loaded in the worker with importScripts("/sw-rules.js") and in Node with require().
(function (root) {
  var STATIC_DEST = { style: 1, script: 1, font: 1, image: 1 };

  // Signed-in API data must never be stored in the shared Cache: it is not keyed by user, so the next person
  // on the same device could read it offline. Offline lessons live in IndexedDB and are cleared at sign-out.
  function shouldCacheApi() {
    return false;
  }

  // Only complete, successful, same-origin responses of static kinds are cached (206 partial video and errors are not).
  function shouldCacheStatic(destination, status, type) {
    return !!STATIC_DEST[destination] && status === 200 && (type === "basic" || type === "default");
  }

  // A page navigation falls back to the cached app shell when offline.
  function isNavigation(mode, destination) {
    return mode === "navigate" || destination === "document";
  }

  // Data saver: the browser flag, a slow connection type, or the student's own setting turns limited-data mode on.
  function limitedDataActive(preference, connection) {
    if (preference) return true;
    if (!connection) return false;
    if (connection.saveData === true) return true;
    return connection.effectiveType === "slow-2g" || connection.effectiveType === "2g";
  }

  // Polling slows to 4x in limited-data mode and never goes below the base interval.
  function pollInterval(baseMs, limited) {
    return limited ? baseMs * 4 : baseMs;
  }

  var api = {
    shouldCacheApi: shouldCacheApi,
    shouldCacheStatic: shouldCacheStatic,
    isNavigation: isNavigation,
    limitedDataActive: limitedDataActive,
    pollInterval: pollInterval,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SwRules = api;
})(typeof self !== "undefined" ? self : this);
