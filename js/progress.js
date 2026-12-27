// Fillers per minute over time.
import { listSessions } from "./storage.js";
import { isRising } from "./analysis.js";
import { h, show, day } from "./ui.js";

const svg = (tag, props, ...children) => {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(props)) el.setAttribute(k, v);
  el.append(...children);
  return el;
};

export async function showProgress() {
  // Only first rounds, so repeating a talk does not make the line look better than it is.
  const all = (await listSessions()).filter((s) => s.metrics && !s.metrics.tooShort && (s.method !== "none" || s.fillers.length));
  const firsts = all.filter((s) => s.round === 1), rates = firsts.map((s) => s.metrics.fillersPerMinute);
  if (firsts.length < 2) {
    return show(h("h1", {}, "Progress"), h("p", {}, firsts.length ? "One talk is in. Finish one more and your chart starts here." : "Finish two talks of at least 15 seconds and your chart starts here."), h("p", {}, h("a", { class: "button primary", href: "#practice" }, "Practise now")));
  }
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length, half = Math.min(3, Math.floor(firsts.length / 2));
  const early = mean(rates.slice(0, half)), late = mean(rates.slice(-half));
  const text = Math.abs(late - early) < 0.3 ? "about the same as when you started" : `${Math.abs(late - early).toFixed(1)} ${late < early ? "fewer" : "more"} per minute than when you started`;
  show(h("h1", {}, "Progress"),
    h("p", { class: "lead" }, h("strong", {}, late.toFixed(1)), ` fillers per minute lately, ${text}.`),
    isRising(rates) && h("p", { class: "note" }, "Up three sessions in a row. You were played a short refresher after the last one. Try the next talk a little slower."),
    h("section", { class: "card" }, h("h2", {}, "Fillers per minute"), h("p", { class: "muted" }, "First round of each talk. Lower is better."), chart(firsts)),
    h("details", { class: "card" }, h("summary", {}, "See the numbers as a table"),
      h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["Date", "Topic", "Round", "Fillers/min", "Words/min", "Score"].map((t) => h("th", {}, t)))),
        h("tbody", {}, [...all].reverse().map((s) => h("tr", {}, h("td", {}, day(s.date)), h("td", {}, s.topic.text), h("td", {}, s.round), h("td", {}, s.metrics.fillersPerMinute), h("td", {}, s.metrics.wordsPerMinute ?? "–"), h("td", {}, s.metrics.score ?? "–"))))))));
}

function chart(sessions) {
  const W = Math.min(720, Math.max(300, document.getElementById("view").clientWidth - 48)), H = 240, L = 32, R = 14, T = 14, B = 28;
  const rates = sessions.map((s) => s.metrics.fillersPerMinute), step = [1, 2, 5, 10, 20, 50].find((s) => Math.max(...rates, 2) / s <= 4) ?? 100;
  const top = Math.ceil(Math.max(...rates, 2) / step) * step;
  const x = (i) => L + (i * (W - L - R)) / (sessions.length - 1), y = (v) => T + (1 - v / top) * (H - T - B);
  const label = (at, anchor, content) => svg("text", { x: at, y: H - 6, "text-anchor": anchor }, content);
  const guide = svg("line", { class: "guide", y1: T, y2: H - B, visibility: "hidden" }), tip = h("div", { class: "tip", hidden: true });
  const dots = sessions.map((s, i) => svg("circle", { class: "dot", cx: x(i), cy: y(rates[i]), r: sessions.length > 40 ? 2.5 : 4.5 }));
  const art = svg("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: "chart", tabindex: "0", role: "img", "aria-label": `Line chart of ${sessions.length} talks, from ${rates[0]} to ${rates.at(-1)} fillers per minute. Use the arrow keys to read each talk.` });
  for (let v = 0; v <= top; v += step) art.append(svg("line", { class: "grid", x1: L, x2: W - R, y1: y(v), y2: y(v) }), svg("text", { x: L - 8, y: y(v) + 4, "text-anchor": "end" }, String(v)));
  art.append(label(L, "start", day(sessions[0].date)), label(W - R, "end", day(sessions.at(-1).date)), guide,
    svg("polyline", { class: "line", points: rates.map((r, i) => `${x(i)},${y(r)}`).join(" ") }), ...dots);
  let at = sessions.length - 1;
  const point = (i) => {
    at = Math.max(0, Math.min(sessions.length - 1, i));
    guide.setAttribute("x1", x(at)); guide.setAttribute("x2", x(at)); guide.setAttribute("visibility", "visible");
    tip.hidden = false;
    tip.replaceChildren(h("strong", {}, rates[at]), ` per minute, ${day(sessions[at].date)}`, h("br"), h("span", { class: "muted" }, sessions[at].topic.text));
    tip.style.left = `${Math.max(0, Math.min(W - 210, x(at) - 105))}px`; tip.style.top = `${y(rates[at]) > H / 2 ? 0 : H - 90}px`;
  };
  const hide = () => { tip.hidden = true; guide.setAttribute("visibility", "hidden"); };
  art.addEventListener("pointermove", (e) => { const box = art.getBoundingClientRect(); point(Math.round((((e.clientX - box.left) * W / box.width - L) / (W - L - R)) * (sessions.length - 1))); });
  art.addEventListener("pointerleave", hide); art.addEventListener("blur", hide); art.addEventListener("focus", () => point(at));
  art.addEventListener("keydown", (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); point(at + d); } });
  return h("div", { class: "plot" }, art, tip);
}
