// MAIN-world script (runs in the page's own JavaScript context, no chrome.* APIs).
// 1. Observes fetch and XHR: reports { url, status } when a request finishes.
//    It never changes, repeats or delays a request.
// 2. Runs the page's jQuery "change" trigger when the content script asks for it.
// Messages go through window.postMessage. The content script only accepts messages from this window.
(function () {
  if (window.__dbHook) return;
  window.__dbHook = true;

  // startedAt: when the request was sent. The checker only counts requests sent after a location change.
  function report(url, status, startedAt) {
    window.postMessage({ db: "net", url: String(url || ""), status: status, startedAt: startedAt || 0 }, "*");
  }

  // Wrap fetch: return the same promise, so the caller gets exactly what it would have got.
  const originalFetch = window.fetch;
  if (typeof originalFetch === "function") {
    window.fetch = function (input, init) {
      const url = typeof input === "string" ? input : (input && input.url) || "";
      const startedAt = Date.now();
      const promise = originalFetch.apply(this, arguments);
      promise.then((res) => report(url, res.status, startedAt), () => report(url, 0, startedAt));
      return promise;
    };
  }

  // Wrap XHR open and send, so the URL is known when the request finishes.
  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__dbUrl = url;
    return originalOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    const startedAt = Date.now();
    this.addEventListener("loadend", () => report(this.__dbUrl, this.status, startedAt));
    return originalSend.apply(this, arguments);
  };

  // Content script asks: run the page's jQuery change handlers for this selector.
  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data || event.data.db !== "trigger-change") return;
    const $ = window.jQuery || window.$;
    if (typeof $ === "function") {
      const el = $(event.data.selector);
      if (el.length) el.trigger("change");
    }
  });
})();
