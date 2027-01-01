// Picks short filler clips and plays them one after another.
import { h, button, fillerMark } from "./ui.js";
import { wavClip } from "./audio-features.js";
import { MAX_CLIPS } from "./config.js";

let context = null;
/** Call inside a tap or click, so the browser lets clips play by themselves later. */
export function unlockSound() {
  context ??= new (window.AudioContext ?? window.webkitAudioContext)();
  return context.resume().catch(() => {});
}

/** Up to 5 clips, as varied as possible, each with a little speech before and after. */
export function makeClips(audio, fillers, words) {
  const timed = fillers.filter((f) => Number.isFinite(f.start)), chosen = [];
  const count = (type) => chosen.filter((c) => c.type === type).length;
  while (chosen.length < Math.min(MAX_CLIPS, timed.length)) {
    const left = timed.filter((f) => !chosen.includes(f)).sort((a, b) => count(a.type) - count(b.type) || a.start - b.start);
    chosen.push(left[0]);
  }
  return chosen.sort((a, b) => a.start - b.start).map((f) => {
    const from = Math.max(0, f.start - 1.4), to = f.end + 0.9;
    const near = (words ?? []).map((w, i) => ({ ...w, i })).filter((w) => w.end > from + 0.1 && w.start < to - 0.1);
    const before = near.filter((w) => (f.sound ? w.start < f.start : w.i < f.first)).map((w) => w.text).join(" ");
    const after = near.filter((w) => (f.sound ? w.start >= f.start : w.i > f.last)).map((w) => w.text).join(" ");
    return { type: f.type, length: f.end - f.start, before, after, blob: wavClip(audio, from, to) };
  });
}

/** Plays one moment of a recording, with a little speech around it. Returns false if it could not. */
let playing = null;
export async function playMoment(audio, start, end) {
  await unlockSound();
  try { playing?.stop(); } catch { /* already finished */ }
  const buffer = await context.decodeAudioData(await wavClip(audio, Math.max(0, start - 0.6), end + 0.5).arrayBuffer());
  playing = context.createBufferSource(); playing.buffer = buffer; playing.connect(context.destination); playing.start();
}

/** A panel that plays the clips by itself. Skippable at any time. */
export function clipPlayer(clips, { title, intro, auto = true }) {
  let source = null, run = 0;
  const line = h("p", { class: "clip-line" }), count = h("span", { class: "muted" });
  const controls = h("div", { class: "row" });
  const panel = h("section", { class: "clips", "aria-label": title }, h("div", { class: "between" }, h("h2", {}, title), count), h("p", { class: "muted" }, intro), line, controls);

  const stop = () => { run++; try { source?.stop(); } catch { /* already finished */ } source = null; };
  const finish = () => { stop(); count.textContent = ""; line.replaceChildren(); controls.replaceChildren(button(`Play ${clips.length === 1 ? "the clip" : `the ${clips.length} clips`}`, play)); };
  const once = (buffer) => new Promise((resolve) => {
    source = context.createBufferSource(); source.buffer = buffer; source.connect(context.destination); source.onended = resolve; source.start();
  });
  async function play() {
    stop(); const mine = run;
    controls.replaceChildren(button("Skip", finish));
    await unlockSound();
    if (context.state !== "running") return finish(); // the browser wants a tap first
    for (const [i, clip] of clips.entries()) {
      count.textContent = `${i + 1} of ${clips.length}`;
      line.replaceChildren(clip.before ? `… ${clip.before} ` : "… ", fillerMark(clip.type, clip.length), clip.after ? ` ${clip.after} …` : " …");
      const buffer = await context.decodeAudioData(await clip.blob.arrayBuffer());
      if (mine !== run || !panel.isConnected) return stop();
      await once(buffer);
      await new Promise((r) => setTimeout(r, 700));
      if (mine !== run || !panel.isConnected) return stop();
    }
    finish();
  }
  finish();
  if (auto) setTimeout(() => panel.isConnected && play(), 900);
  panel.stop = stop;
  return panel;
}
