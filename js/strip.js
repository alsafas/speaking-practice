// Draws a talk on a time line: solid where you spoke, empty where you paused, amber for each filler.
import { h, svg, clock } from "./ui.js";

/** One row per 30 seconds, or a single short row for the library. Returns null if there is nothing timed to draw. */
export function talkStrip({ regions, fillers, seconds }, mini = false) {
  if (!regions?.length) return null;
  const length = Math.max(seconds, regions.at(-1)[1]), row = mini ? length : 30, count = Math.max(1, Math.ceil(length / row - 0.05));
  const timed = fillers.filter((f) => Number.isFinite(f.start));
  const rows = Array.from({ length: count }, (_, i) => {
    const from = i * row, to = Math.min(length, from + row);
    const art = svg("svg", { viewBox: `0 0 ${row} 1`, preserveAspectRatio: "none", "aria-hidden": "true" });
    // Adds one block, cut to the part that falls in this row.
    const block = (kind, start, end, title) => {
      const a = Math.max(start, from), b = Math.min(end, to);
      if (b > a) art.append(svg("rect", { class: kind, x: a - from, y: 0, width: b - a, height: 1 }, ...(title ? [svg("title", {}, title)] : [])));
    };
    block("base", from, to);
    for (const [a, b] of regions) block("talk", a, b);
    for (const f of timed) block("um", f.start, Math.max(f.end, f.start + length / count / 90), `${f.type} at ${clock(f.start)}`);
    return mini ? art : h("div", {}, h("small", {}, clock(from)), art);
  });
  return h("figure", { class: `strip ${mini ? "mini" : ""}`, role: "img", "aria-label": `Your talk over time, with ${timed.length} fillers marked.` }, rows,
    !mini && h("p", { class: "muted" }, "Solid blocks are you talking, gaps are pauses", timed.length ? ", amber blocks are fillers." : "."));
}
