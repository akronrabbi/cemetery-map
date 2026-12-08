let initialized = false;

export function initMenu() {
  if (initialized) return;
  initialized = true;

  function closeMenu(restoreFocus = false) {
    const button = document.querySelector('.menu-toggle[aria-expanded="true"]');
    if (!button) return;
    button.setAttribute("aria-expanded", "false");
    if (restoreFocus) button.focus();
  }

  document.addEventListener("click", event => {
    const button = event.target.closest(".menu-toggle");
    if (button) {
      button.setAttribute("aria-expanded", String(button.getAttribute("aria-expanded") !== "true"));
    } else if (event.target.closest("#site-menu a")) {
      closeMenu();
    }
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") closeMenu(true);
  });
  window.addEventListener("hashchange", () => closeMenu());
}

if (document.querySelector(".menu-toggle")) initMenu();
