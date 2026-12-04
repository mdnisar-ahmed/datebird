// Applies the Appearance setting (J1): "system" follows the browser, "light" and "dark" force a theme.
// The tokens in shared/theme.css read the data-theme attribute on the element this is given.
(function () {
  const THEMES = ["system", "light", "dark"];

  function normalize(theme) {
    return THEMES.includes(theme) ? theme : "system";
  }

  // element: a page's <html> element, or the Shadow DOM host of the on-page widget.
  function applyAppearance(element, theme) {
    if (!element) return;
    const t = normalize(theme);
    if (t === "system") element.removeAttribute("data-theme");
    else element.setAttribute("data-theme", t);
  }

  const api = { THEMES, normalize, applyAppearance };
  if (typeof window !== "undefined") window.DB_APPEARANCE = api;
  if (typeof globalThis !== "undefined") globalThis.DB_APPEARANCE = api;
})();

// Panel style: "auto" (default: Liquid glass in light mode, Frosted in dark mode), "glass", "frosted" or "solid".
// Frosted is also used when the browser can't blur, and Solid when reduced transparency is on (CSS).
// theme: the Appearance setting ("system" | "light" | "dark"). Sets data-panel-style on the element.
(function () {
  const PANEL_STYLES = ["auto", "glass", "frosted", "solid"];
  function isDark(theme) {
    if (theme === "dark") return true;
    if (theme === "light") return false;
    return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
  }
  function applyPanelStyle(element, style, theme) {
    if (!element) return;
    let s = PANEL_STYLES.includes(style) ? style : "auto";
    if (s === "auto") s = isDark(theme) ? "frosted" : "glass";
    const noBlur = typeof CSS !== "undefined" && CSS.supports && !CSS.supports("backdrop-filter", "blur(1px)");
    if (s === "glass" && noBlur) s = "frosted";
    if (s === "glass") element.removeAttribute("data-panel-style");
    else element.setAttribute("data-panel-style", s);
  }
  const api = { PANEL_STYLES, isDark, applyPanelStyle };
  if (typeof window !== "undefined") Object.assign(window.DB_APPEARANCE || (window.DB_APPEARANCE = {}), api);
  if (typeof globalThis !== "undefined") Object.assign(globalThis.DB_APPEARANCE || (globalThis.DB_APPEARANCE = {}), api);
})();
