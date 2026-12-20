/* PIWS sample navigation disclosure: progressive enhancement, no dependencies. */
(() => {
  "use strict";
  const narrow = window.matchMedia("(max-width: 900px)");
  for (const nav of document.querySelectorAll(".piws-demo-nav")) {
    const button = nav.querySelector(".piws-menu-toggle");
    const links = nav.querySelector(".piws-demo-links");
    const label = button?.querySelector(".piws-menu-label");
    if (!button || !links || !label || button.getAttribute("aria-controls") !== links.id) continue;

    function setOpen(open, returnFocus = false) {
      const expanded = Boolean(open && narrow.matches);
      nav.toggleAttribute("data-menu-open", expanded);
      button.setAttribute("aria-expanded", String(expanded));
      button.setAttribute("aria-label", expanded ? "Close navigation menu" : "Open navigation menu");
      label.textContent = expanded ? "Close" : "Menu";
      if (returnFocus && narrow.matches) button.focus();
    }
    button.addEventListener("click", () => setOpen(button.getAttribute("aria-expanded") !== "true"));
    links.addEventListener("click", event => {
      if (event.target.closest("a[href]") && narrow.matches) setOpen(false);
    });
    nav.addEventListener("keydown", event => {
      if (event.key === "Escape" && nav.hasAttribute("data-menu-open")) {
        event.preventDefault();
        setOpen(false, true);
      }
    });
    document.addEventListener("pointerdown", event => {
      if (!nav.contains(event.target) && nav.hasAttribute("data-menu-open")) setOpen(false);
    });
    const onResize = () => setOpen(false);
    if (narrow.addEventListener) narrow.addEventListener("change", onResize);
    else if (narrow.addListener) narrow.addListener(onResize);

    // Only hide links and enable the toggle once all handlers are attached.
    setOpen(false);
    button.hidden = false;
    nav.setAttribute("data-menu-ready", "");
  }
})();
