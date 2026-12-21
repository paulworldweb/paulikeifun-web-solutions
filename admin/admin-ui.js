/* PIWS administration UI only. No authentication, database, or quote changes. */
(() => {
  "use strict";
  const KEY = "piws-admin-display-mode";
  const root = document.documentElement;
  const mobile = window.matchMedia("(max-width: 1050px)");
  let mode = "light";
  try { if (localStorage.getItem(KEY) === "dark") mode = "dark"; } catch (_) {}
  const toggles = [];
  function applyMode(next, save = false) {
    mode = next === "dark" ? "dark" : "light";
    root.setAttribute("data-piws-admin-mode", mode);
    if (save) { try { localStorage.setItem(KEY, mode); } catch (_) {} }
    for (const button of toggles) {
      const dark = mode === "dark";
      button.textContent = dark ? "☀ Light" : "☾ Dark";
      button.setAttribute("aria-pressed", String(dark));
      button.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
      button.title = dark ? "Switch to light mode" : "Switch to dark mode";
    }
  }
  applyMode(mode);
  window.addEventListener("storage", event => {
    if (event.key === KEY || event.key === null) applyMode(event.newValue);
  });

  function makeButton(className, label) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "admin-secondary-button " + className;
    button.textContent = label;
    return button;
  }
  function makeThemeButton() {
    const button = makeButton("piws-admin-theme-toggle", "");
    toggles.push(button);
    button.addEventListener("click", () => applyMode(mode === "dark" ? "light" : "dark", true));
    applyMode(mode);
    return button;
  }

  function enhance() {
    // Restrict to the actual PIWS administration pages only.
    if (!document.body.classList.contains("admin-dashboard-page") &&
        !document.body.classList.contains("admin-auth-page")) return;
    const header = document.querySelector(".admin-header");
    const actions = header?.querySelector(".admin-header-actions");
    const logout = actions?.querySelector("#logout-button");

    if (header && actions && logout && !header.hasAttribute("data-piws-ui-ready")) {
      // Keep original navigation nodes and buttons: moving nodes doesn't remove listeners.
      const panel = document.createElement("div");
      panel.className = "piws-admin-menu-panel";
      panel.id = "piws-admin-menu-panel";
      panel.setAttribute("role", "navigation");
      panel.setAttribute("aria-label", "Administration navigation and account");
      for (const child of Array.from(actions.children)) {
        if (child !== logout) panel.append(child);
      }
      // Retain existing user-added links; add Quotes if still absent.
      const route = window.location.pathname.split("/").pop();
      const routes = [
        ["dashboard.html", "Applicants"], ["employees.html", "Employees"],
        ["leads.html", "Leads"], ["quotes.html", "Quotes"], ["contracts.html", "Contracts"], ["invoices.html", "Invoices"], ["projects.html", "Projects"]
      ];
      const existing = new Set(Array.from(panel.querySelectorAll("a[href]"), a =>
        new URL(a.getAttribute("href"), window.location.href).pathname.split("/").pop()));
      for (const [href,label] of routes) {
        if (href === route || existing.has(href)) continue;
        const link = document.createElement("a");
        link.href = href;
        link.className = "admin-secondary-button";
        link.textContent = label;
        panel.append(link);
      }

      const toggle = makeButton("piws-admin-menu-toggle", "☰ Menu");
      toggle.setAttribute("aria-controls", panel.id);
      toggle.setAttribute("aria-expanded", "false");
      toggle.setAttribute("aria-label", "Open administration menu");

      function setOpen(value, focus = false) {
        const open = Boolean(value && mobile.matches);
        header.toggleAttribute("data-piws-menu-open", open);
        toggle.setAttribute("aria-expanded", String(open));
        toggle.setAttribute("aria-label", open ? "Close administration menu" : "Open administration menu");
        toggle.textContent = open ? "× Close" : "☰ Menu";
        if (focus && mobile.matches) toggle.focus();
      }
      toggle.addEventListener("click", () => setOpen(!header.hasAttribute("data-piws-menu-open")));
      panel.addEventListener("click", event => {
        if (event.target.closest("a[href],button") && mobile.matches) setOpen(false);
      });
      header.addEventListener("keydown", event => {
        if (event.key === "Escape" && header.hasAttribute("data-piws-menu-open")) {
          event.preventDefault(); setOpen(false, true);
        }
      });
      document.addEventListener("pointerdown", event => {
        if (header.hasAttribute("data-piws-menu-open") && !header.contains(event.target)) setOpen(false);
      });
      if (mobile.addEventListener) mobile.addEventListener("change", () => setOpen(false));
      else if (mobile.addListener) mobile.addListener(() => setOpen(false));

      // DOM order deliberately keeps the opened menu adjacent to its button for keyboard access.
      actions.insertBefore(toggle, logout);
      actions.insertBefore(panel, logout);
      actions.insertBefore(makeThemeButton(), logout);
      setOpen(false);
      header.setAttribute("data-piws-ui-ready", "");
    }
    if (document.body.classList.contains("admin-auth-page")) {
      const shell = document.querySelector(".admin-auth-shell");
      if (shell && !document.querySelector(".piws-admin-auth-preferences")) {
        const bar = document.createElement("div");
        bar.className = "piws-admin-auth-preferences";
        bar.append(makeThemeButton());
        shell.before(bar);
      }
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", enhance, {once:true});
  else enhance();
})();
