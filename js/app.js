// Starts the app and switches between the four main screens.
import { APP_NAME } from "./config.js";
import { showHome, isBusy } from "./practice.js";
import { showLibrary } from "./library.js";
import { showProgress } from "./progress.js";
import { showSettings } from "./settings.js";
import { getSettings, saveSettings } from "./storage.js";
import { h, show } from "./ui.js";

const SCREENS = { practice: showHome, library: showLibrary, progress: showProgress, settings: showSettings };
document.title = APP_NAME;
// The "Um" in the name is stretched, the same way an "um" is stretched in your transcript.
const start = /^um/i.test(APP_NAME) ? 2 : 0;
document.querySelector(".brand").append(h("span", {}, APP_NAME.slice(0, start)), APP_NAME.slice(start));

// The moon (or sun) button at the top right. The choice is remembered.
const themeButton = document.querySelector(".theme");
const showTheme = () => { window.applyTheme(); themeButton.setAttribute("aria-pressed", document.documentElement.dataset.theme === "dark"); };
themeButton.addEventListener("click", () => { saveSettings({ theme: getSettings().theme === "dark" ? "light" : "dark" }); showTheme(); });
showTheme();

async function route() {
  if (isBusy()) return; // never leave a recording by accident
  const name = SCREENS[location.hash.slice(1)] ? location.hash.slice(1) : "practice";
  for (const a of document.querySelectorAll("nav a")) {
    if (a.getAttribute("href") === `#${name}`) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
  try { await SCREENS[name](); } catch (error) {
    console.error(error);
    show(h("h1", {}, "This screen didn't open"), h("p", {}, "Your browser may be blocking storage, for example in a private window. Try a normal window."), h("p", { class: "muted" }, String(error?.message ?? error)));
  }
}
addEventListener("hashchange", route);
// Tapping "Practice" while already there still returns to the start.
document.querySelector(".top").addEventListener("click", (e) => { if (e.target.getAttribute?.("href") === location.hash) route(); });
route();
