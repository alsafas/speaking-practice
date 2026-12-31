// Small helpers for building the page.

/** h("p", { class: "muted" }, "text", child) makes an element. Text is always inserted safely. */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key in el && typeof value !== "string") el[key] = value;
    else el.setAttribute(key, value === true ? "" : value);
  }
  el.append(...children.flat(9).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

/** The same for drawings: svg("rect", { x: 0, width: 5 }). */
export function svg(tag, props, ...children) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(props)) el.setAttribute(key, value);
  el.append(...children);
  return el;
}

/** A highlighted filler. "Um" and "uh" get wider the longer you held them. */
export function fillerMark(text, seconds, type = text) {
  const el = h("mark", { class: "filler" }, text);
  if (type === "um" || type === "uh") {
    const long = Math.min(1, Math.max(0, ((seconds || 0.4) - 0.15) / 0.65)); // 0 for a quick one, 1 from 0.8 seconds
    el.style.fontStretch = `${100 + 25 * long}%`;
    el.style.letterSpacing = `${0.1 * long}em`;
  }
  return el;
}

/** Shows a screen and moves keyboard and screen-reader focus to it. */
export function show(...children) {
  const view = document.getElementById("view");
  view.replaceChildren(...children.flat(9).filter(Boolean));
  view.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

export const button = (label, onclick, kind = "") => h("button", { type: "button", class: `button ${kind}`, onclick }, label);

/** A row of choices where one is always selected. */
export function choices(label, options, selected, onpick) {
  const name = "c" + Math.random().toString(36).slice(2);
  return h("fieldset", { class: "choices" }, h("legend", {}, label), h("div", {}, options.map(([value, text]) =>
    h("label", {}, h("input", { type: "radio", name, checked: value === selected, onchange: () => onpick(value) }), h("span", {}, text)))));
}

export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
export const megabytes = (b) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(b > 0 ? 1 : 0, Math.round(b / 1e6))} MB`);
export const day = (iso) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
export const dayTime = (iso) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function download(blob, name) {
  const url = URL.createObjectURL(blob);
  h("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** A short message at the bottom of the screen. */
export function toast(text) {
  document.querySelector(".toast")?.remove();
  const el = h("div", { class: "toast", role: "status" }, text);
  document.body.append(el);
  setTimeout(() => el.remove(), 5000);
}

/** Asks before something that cannot be undone. */
export function confirmBox(title, text, yes) {
  return new Promise((resolve) => {
    const box = h("dialog", {}, h("h2", {}, title), h("p", {}, text),
      h("div", { class: "row" }, button("Cancel", () => box.close("no")), button(yes, () => box.close("yes"), "danger")));
    box.addEventListener("close", () => { box.remove(); resolve(box.returnValue === "yes"); });
    document.body.append(box);
    box.showModal();
  });
}
