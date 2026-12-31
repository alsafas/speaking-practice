// Light or dark. The app always starts light, and the button at the top right switches it.
// This runs before the page is drawn, so a dark screen never flashes white first.
window.applyTheme = () => {
  let theme = "light";
  try { theme = JSON.parse(localStorage.getItem("speaking-practice-settings"))?.theme === "dark" ? "dark" : "light"; } catch { /* storage blocked: stay light */ }
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').content = theme === "dark" ? "#15162c" : "#e3e4f7"; // the browser's own bar
};
window.applyTheme();
