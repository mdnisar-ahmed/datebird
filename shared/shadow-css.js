// Loads the on-page stylesheets as text, so they can be adopted into a Shadow DOM as a constructed
// stylesheet (J/glass). A constructed sheet is not overridden by the portal's CSS or its CSP.
(function () {
  const FILES = ["shared/theme.css", "content/content.css"];
  let cached = null;

  // Makes the text usable outside its own file: no @import, and asset URLs point at the extension.
  function fix(text) {
    return text
      .replace(/@import\s+url\([^)]*\);?/g, "")
      .replace(/url\("\.\.\/([^"]+)"\)/g, (m, p) => `url("${chrome.runtime.getURL(p)}")`);
  }

  // Resolves to the combined CSS text, or null when the extension can't be read (then <link> is used).
  function loadShadowCss() {
    if (!cached) {
      cached = Promise.all(FILES.map((f) => fetch(chrome.runtime.getURL(f)).then((r) => r.text())))
        .then((texts) => texts.map(fix).join("\n"))
        .catch(() => null);
    }
    return cached;
  }

  // Adopts the sheet into the root, or falls back to a <link>. Returns true when the sheet was adopted.
  function adoptShadowCss(root, text) {
    if (text && root.adoptedStyleSheets && typeof CSSStyleSheet === "function") {
      try {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(text);
        root.adoptedStyleSheets = [sheet];
        return true;
      } catch (err) { /* fall through to the link */ }
    }
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = chrome.runtime.getURL("content/content.css");
    root.appendChild(link);
    return false;
  }

  const api = { loadShadowCss, adoptShadowCss, fix };
  if (typeof window !== "undefined") window.DB_SHADOW = api;
  if (typeof globalThis !== "undefined") globalThis.DB_SHADOW = api;
})();
