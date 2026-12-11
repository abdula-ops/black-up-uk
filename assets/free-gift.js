(function () {
  const DEBOUNCE_MS = 300;
  const config = window.freeGiftConfig || {};
  let suppressWrites = 0;
  let chain = Promise.resolve(false);

  function requestUrl(input) {
    if (typeof input === "string") return input;
    if (input instanceof URL) return input.href;
    if (input && typeof input.url === "string") return input.url;
    return "";
  }

  function isGiftItem(item) {
    const flag = item && item.properties && item.properties._free_gift;
    return flag === true || flag === "true";
  }

  function eligibleSubtotal(cart) {
    return (cart.items || []).reduce((sum, item) => {
      if (isGiftItem(item)) return sum;
      return sum + (item.final_line_price || 0);
    }, 0);
  }

  function giftLines(cart) {
    return (cart.items || [])
      .map((item, index) => ({ item, line: index + 1 }))
      .filter(({ item }) => isGiftItem(item));
  }

  function collectSectionIds() {
    const ids = [];
    const drawer = document.querySelector("cart-drawer");
    if (drawer && typeof drawer.getSectionsToRender === "function") {
      drawer.getSectionsToRender().forEach((section) => {
        ids.push(section.section || section.id);
      });
    } else {
      ids.push("cart-drawer", "cart-icon-bubble");
    }

    if (document.body.classList.contains("template-cart")) {
      ["main-cart-items", "main-cart-footer"].forEach((id) => {
        const el = document.getElementById(id);
        if (el && el.dataset.id) ids.push(el.dataset.id);
      });
      ids.push("cart-live-region-text");
    }

    return [...new Set(ids.filter(Boolean))];
  }

  function sectionInnerHTML(html, selector) {
    if (!html) return "";
    return (
      new DOMParser().parseFromString(html, "text/html").querySelector(selector)
        ?.innerHTML || ""
    );
  }

  function applySections(parsedState) {
    if (!parsedState || !parsedState.sections) return;

    const drawer = document.querySelector("cart-drawer");
    if (drawer && typeof drawer.getSectionsToRender === "function") {
      const sections = drawer.getSectionsToRender();
      const canUseDrawerRender = sections.every(
        (section) => parsedState.sections[section.id],
      );
      if (canUseDrawerRender && typeof drawer.renderContents === "function") {
        try {
          drawer.renderContents(parsedState, false);
        } catch (error) {
          console.error(error);
        }
      } else {
        sections.forEach((section) => {
          const html = parsedState.sections[section.id];
          if (!html) return;
          const sectionElement = section.selector
            ? document.querySelector(section.selector)
            : document.getElementById(section.id);
          if (!sectionElement) return;
          sectionElement.innerHTML = sectionInnerHTML(
            html,
            section.selector || ".shopify-section",
          );
        });
      }
    }

    if (document.body.classList.contains("template-cart")) {
      [
        { id: "main-cart-items", selector: ".js-contents" },
        { id: "main-cart-footer", selector: ".js-contents" },
        { id: "cart-live-region-text", selector: ".shopify-section" },
      ].forEach((section) => {
        const container = document.getElementById(section.id);
        if (!container) return;
        const sectionKey = container.dataset.id || section.id;
        const html = parsedState.sections[sectionKey];
        if (!html) return;
        if (section.selector === ".shopify-section") {
          container.innerHTML = sectionInnerHTML(html, section.selector);
          return;
        }
        const elementToReplace =
          container.querySelector(section.selector) || container;
        elementToReplace.innerHTML = sectionInnerHTML(html, section.selector);
      });
    }

    if (!drawer) return;
    if (typeof parsedState.item_count === "number") {
      const empty = parsedState.item_count === 0;
      drawer.classList.toggle("wt-cart--empty", empty);
      drawer.classList.toggle("is-empty", empty);
      const cartItems = document.querySelector("cart-items");
      const footer = document.getElementById("main-cart-footer");
      if (cartItems) cartItems.classList.toggle("is-empty", empty);
      if (footer) footer.classList.toggle("is-empty", empty);
    } else {
      drawer.classList.remove("wt-cart--empty", "is-empty");
    }
  }

  async function cartRequest(url, payload) {
    suppressWrites += 1;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-Requested-With": "XMLHttpRequest",
      },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.status) {
      console.error("Free gift cart update failed", data);
      return null;
    }
    applySections(data);
    return data;
  }

  async function firstAvailableVariant(handle) {
    const response = await fetch(
      `/products/${encodeURIComponent(handle)}.js`,
      { headers: { Accept: "application/json" } },
    );
    if (!response.ok) return null;
    const product = await response.json();
    return (
      (product.variants || []).find((variant) => variant.available === true) ||
      null
    );
  }

  async function reconcileOnce() {
    const response = await fetch("/cart.js", {
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return false;
    const cart = await response.json();
    const gifts = giftLines(cart);
    const qualified = eligibleSubtotal(cart) >= Number(config.threshold || 0);
    const sections = collectSectionIds();
    const sectionsUrl = window.location.pathname;

    if (qualified) {
      if (!gifts.length) {
        const variant = await firstAvailableVariant(config.productHandle);
        if (!variant || variant.available !== true) return false;
        const added = await cartRequest(
          (window.routes && window.routes.cart_add_url) || "/cart/add.js",
          {
            id: variant.id,
            quantity: 1,
            properties: { _free_gift: "true" },
            sections,
            sections_url: sectionsUrl,
          },
        );
        return Boolean(added);
      }

      const primary = gifts[0];
      if (primary.item.quantity !== 1) {
        const updated = await cartRequest(
          (window.routes && window.routes.cart_change_url) || "/cart/change.js",
          {
            id: primary.item.key,
            quantity: 1,
            sections,
            sections_url: sectionsUrl,
          },
        );
        return Boolean(updated);
      }

      if (gifts.length > 1) {
        const extra = gifts[gifts.length - 1];
        const removed = await cartRequest(
          (window.routes && window.routes.cart_change_url) || "/cart/change.js",
          {
            id: extra.item.key,
            quantity: 0,
            sections,
            sections_url: sectionsUrl,
          },
        );
        return Boolean(removed);
      }

      return false;
    }

    if (!gifts.length) return false;
    const lastGift = gifts[gifts.length - 1];
    const removed = await cartRequest(
      (window.routes && window.routes.cart_change_url) || "/cart/change.js",
      {
        id: lastGift.item.key,
        quantity: 0,
        sections,
        sections_url: sectionsUrl,
      },
    );
    return Boolean(removed);
  }

  async function reconcileAll() {
    if (!config.enabled || !config.productHandle) return false;
    let changed = false;
    try {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const didChange = await reconcileOnce();
        if (!didChange) break;
        changed = true;
      }
    } catch (error) {
      console.error("Free gift sync failed", error);
    }
    return changed;
  }

  function syncFreeGift() {
    const run = chain.then(reconcileAll, reconcileAll);
    chain = run.then(
      () => false,
      () => false,
    );
    return run;
  }

  let debounceTimer = null;
  function scheduleFreeGiftSync() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(syncFreeGift, DEBOUNCE_MS);
  }

  function installCartWriteHook() {
    if (window.__freeGiftFetchHook) return;
    window.__freeGiftFetchHook = true;
    const originalFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      const url = requestUrl(input);
      const isCartWrite = /\/cart\/(add|change)(\.js)?(\?|$)/.test(url);
      const skip = isCartWrite && suppressWrites > 0;
      if (skip) suppressWrites -= 1;
      const promise = originalFetch(input, init);
      if (isCartWrite && !skip) {
        promise.then((response) => {
          if (response && response.ok) scheduleFreeGiftSync();
        }, () => { });
      }
      return promise;
    };
  }

  installCartWriteHook();
  window.syncFreeGift = syncFreeGift;

  if (typeof subscribe === "function" && typeof PUB_SUB_EVENTS !== "undefined") {
    subscribe(PUB_SUB_EVENTS.cartUpdate, scheduleFreeGiftSync);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", scheduleFreeGiftSync);
  } else {
    scheduleFreeGiftSync();
  }
})();
