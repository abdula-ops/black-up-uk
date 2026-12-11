/* Opens the Redeemly Store credits launcher once for newsletter links.
   The live widget is #mcb-launcher-widget-root (shadow root) with
   button.launcher__floating-button. A second click closes it, so this
   only clicks while the button is still closed. */
(function () {
  var STORAGE_KEY = "redeemly-open-store-credits";
  var opened = false;
  var observer = null;
  var giveUpTimer = 0;
  var scanTimer = 0;

  function hashName() {
    return (window.location.hash || "").replace(/^#/, "").toLowerCase();
  }

  function urlRequestsOpen() {
    var hash = hashName();
    if (hash === "refer" || hash === "referral" || hash === "store-credits") {
      return true;
    }
    try {
      return new URLSearchParams(window.location.search).get("refer") === "1";
    } catch (error) {
      return false;
    }
  }

  function isLoginPage() {
    return /\/account\/login\/?$/.test(window.location.pathname);
  }

  function remember() {
    try {
      sessionStorage.setItem(STORAGE_KEY, "1");
    } catch (error) { }
  }

  function remembered() {
    try {
      return sessionStorage.getItem(STORAGE_KEY) === "1";
    } catch (error) {
      return false;
    }
  }

  function forget() {
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch (error) { }
  }

  function labelOf(element) {
    return (
      (element.getAttribute("aria-label") || "") +
      " " +
      (element.textContent || "")
    )
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function launcherButton(root) {
    if (!root || !root.querySelector) return null;
    return (
      root.querySelector("button.launcher__floating-button") ||
      root.querySelector("button[aria-label='Open launcher']") ||
      root.querySelector("button[aria-label='Close launcher']")
    );
  }

  function findLauncher() {
    var host = document.getElementById("mcb-launcher-widget-root");
    if (host && host.shadowRoot) {
      var known = launcherButton(host.shadowRoot);
      if (known) return known;
    }

    var nodes = document.querySelectorAll(
      "[id*='redeemly'], [class*='redeemly'], [data-redeemly], [id*='launcher-widget']",
    );
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (node.shadowRoot) {
        var inShadow = launcherButton(node.shadowRoot);
        if (inShadow) return inShadow;
      }
      if (
        node.matches &&
        node.matches("button, a, [role='button']") &&
        /store credits|open launcher/.test(labelOf(node))
      ) {
        return node;
      }
      var nested = node.querySelector && node.querySelector("button, a, [role='button']");
      if (nested && /store credits|open launcher/.test(labelOf(nested))) return nested;
    }

    var frames = document.querySelectorAll("iframe");
    for (var f = 0; f < frames.length; f++) {
      var frame = frames[f];
      var hint = ((frame.id || "") + " " + (frame.src || "")).toLowerCase();
      if (hint.indexOf("redeemly") === -1 && hint.indexOf("mcb") === -1) continue;
      try {
        var inFrame = launcherButton(frame.contentDocument);
        if (inFrame) return inFrame;
      } catch (error) { }
    }

    return null;
  }

  function isClosed(button) {
    var className = typeof button.className === "string" ? button.className : "";
    var aria = (button.getAttribute("aria-label") || "").toLowerCase();
    if (className.indexOf("launcher__floating-button--open") !== -1) return false;
    if (aria.indexOf("close") === 0) return false;
    return true;
  }

  function stopWatching() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (giveUpTimer) {
      clearTimeout(giveUpTimer);
      giveUpTimer = 0;
    }
    if (scanTimer) {
      clearTimeout(scanTimer);
      scanTimer = 0;
    }
  }

  function finish() {
    opened = true;
    if (isLoginPage()) remember();
    else forget();
    stopWatching();
  }

  function tryOpen() {
    if (opened) return true;
    var button = findLauncher();
    if (!button) return false;
    if (!isClosed(button)) {
      finish();
      return true;
    }
    button.click();
    finish();
    return true;
  }

  function watch() {
    if (opened || observer) return;
    if (tryOpen()) return;

    observer = new MutationObserver(function () {
      if (scanTimer || opened) return;
      scanTimer = setTimeout(function () {
        scanTimer = 0;
        tryOpen();
      }, 200);
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    giveUpTimer = setTimeout(stopWatching, 10000);
  }

  function arm(fromHashChange) {
    var requested = urlRequestsOpen();
    if (!requested && !remembered()) return;
    if (requested) remember();
    if (fromHashChange) {
      opened = false;
      stopWatching();
    }
    watch();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      arm(false);
    });
  } else {
    arm(false);
  }

  window.addEventListener("hashchange", function () {
    if (urlRequestsOpen()) arm(true);
  });
})();
