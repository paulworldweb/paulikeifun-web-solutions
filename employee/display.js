/* PIWS display preferences only. Shares the existing administrator theme setting.
   Does not read or change authentication storage, tokens, credentials or access. */
(() => {
  "use strict";
  const key = "piws-admin-display-mode";
  const root = document.documentElement;
  let mode = "light";
  let toggle;
  try { if (window.localStorage.getItem(key) === "dark") mode = "dark"; } catch (_) {}

  function apply(next, save = false) {
    mode = next === "dark" ? "dark" : "light";
    root.setAttribute("data-piws-admin-mode", mode);
    if (save) {
      try { window.localStorage.setItem(key, mode); } catch (_) {}
    }
    if (toggle) {
      const dark = mode === "dark";
      toggle.textContent = dark ? "☀ Light" : "☾ Dark";
      toggle.setAttribute("aria-pressed", String(dark));
      const hint = dark ? "Switch to light mode" : "Switch to dark mode";
      toggle.setAttribute("aria-label", hint);
      toggle.title = hint;
    }
  }
  apply(mode);
  function attach() {
    toggle = document.getElementById("display-mode");
    if (!toggle) return;
    toggle.addEventListener("click", () => apply(mode === "dark" ? "light" : "dark", true));
    apply(mode);
    toggle.hidden = false;
  }
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) apply(event.newValue);
  });
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", attach, { once: true });
  } else attach();
})();
