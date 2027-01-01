// The results screen: numbers, clips, one focus, comparison and transcript.
import { h, button, toast, clock, dayTime, fillerMark } from "./ui.js";
import { talkStrip } from "./strip.js";
import { wordsToRepeat } from "./clarity.js";
import { playMoment } from "./clips.js";
import { toSamples } from "./recorder.js";
import { compareRounds, times } from "./analysis.js";

const METHODS = {
  model: null,
  browser: "Your browser's speech recognition was used, so “um” and “uh” may be undercounted.",
  none: "No transcript this time, so only your pauses were measured.",
};

export function resultsView({ session, earlier, player, recording, count, again }) {
  const m = session.metrics;
  return h("div", { class: "results" },
    h("h1", { class: "topic-text small" }, session.topic.text),
    h("p", { class: "muted" }, `${session.round > 1 ? `Round ${session.round}, ` : ""}${dayTime(session.date)}`),
    talkStrip(session),
    numbers(session),
    METHODS[session.method] && h("p", { class: "note" }, session.method === "none" && session.fillers.length ? "These fillers were counted by you." : METHODS[session.method]),
    count && manualCount(recording, count),
    player,
    focusCard(session, again),
    earlier && comparison(earlier, session),
    session.words?.length ? transcript(session) : null,
    session.unclear?.length ? sayAgain(session, recording) : null,
    session.vague?.length ? clearer(session) : null,
    h("div", { class: "row" }, h("a", { class: "button", href: "#practice" }, "New topic"), h("a", { class: "button quiet", href: "#library" }, "Open library")));
}

function numbers({ metrics: m, targets, method, fillers }) {
  const counted = method !== "none" || fillers.length;
  const tile = (value, label, detail) => h("div", {}, h("dt", {}, label), h("dd", { class: "big" }, value), detail && h("dd", { class: "more" }, detail));
  const list = Object.entries(m.counts).sort((a, b) => b[1] - a[1]).map(([type, n]) => `${type} ${n}`).join(", ");
  return h("dl", { class: "numbers", "aria-label": "Your numbers" },
    tile(counted ? m.fillersPerMinute : "–", "fillers per minute", counted ? list || "none caught" : "not counted"),
    tile(m.wordsPerMinute ?? "–", "words per minute", m.wordsPerMinute === null ? null : m.wordsPerMinute > 165 ? "quick" : m.wordsPerMinute < 110 ? "slow" : "easy to follow"),
    Number.isFinite(m.clearPercent) ? tile(`${m.clearPercent}%`, "words clear", m.noisy ? "background noise may lower this" : m.clearPercent >= 90 ? "easy to make out" : "some were blurred") : null,
    tile(m.pauses.length, m.pauses.length === 1 ? "long pause" : "long pauses", m.pauses.length ? `longest ${Math.max(...m.pauses.map((p) => p.end - p.start)).toFixed(1)} sec` : "2 seconds or more"),
    tile(method === "none" ? "–" : `${m.strong.length} of ${targets.length}`, "stronger words used", m.strong.join(", ") || null),
    m.score !== null && counted ? tile(m.score, "score out of 100", null) : null);
}

function focusCard({ focus }, again) {
  return h("section", { class: "focus" }, h("p", {}, "Work on this one thing"), h("h2", {}, focus.title),
    focus.why && h("p", {}, focus.why), h("p", {}, focus.tip),
    button("Give the same talk again", again, "primary big"));
}

function comparison(before, after) {
  const word = (r) => (r.better === null ? "about the same" : r.better ? "better" : "worse");
  return h("section", {}, h("h2", {}, `Round ${before.round} and round ${after.round}`),
    h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, ""), h("th", {}, `Round ${before.round}`), h("th", {}, `Round ${after.round}`), h("th", {}, "Change"))),
      h("tbody", {}, compareRounds(before.metrics, after.metrics).map((r) => h("tr", {}, h("th", { scope: "row" }, r.label), h("td", {}, r.a ?? "–"), h("td", {}, r.b ?? "–"), h("td", { class: r.better ? "up" : "" }, word(r)))))));
}

function transcript({ words, fillers, vague, unclear = [] }) {
  const kind = new Map(unclear.map((i) => [i, "unclear"]));
  for (const f of fillers) for (let i = f.first; i >= 0 && i <= f.last; i++) kind.set(i, "filler");
  for (const v of vague) for (let i = v.first; i <= v.last; i++) kind.set(i, "vague");
  const sounds = fillers.filter((f) => f.sound), out = [];
  const first = new Map(fillers.filter((f) => f.first >= 0).map((f) => [f.first, f]));
  words.forEach((w, i) => {
    while (sounds.length && w.start !== undefined && sounds[0].start <= w.start) { const s = sounds.shift(); out.push(fillerMark("[um]", s.end - s.start, "um"), " "); }
    // The model writes no punctuation, so start a new line wherever you paused.
    const pause = i > 0 && w.start - words[i - 1].end > 0.8;
    if (pause) out.push(h("br"));
    const text = i === 0 || pause ? w.text[0].toUpperCase() + w.text.slice(1) : w.text.replace(/^i(?=$|')/, "I");
    if (kind.get(i) === "filler") { // one highlight for the whole phrase, such as "you know"
      const f = first.get(i);
      if (f) out.push(fillerMark([text, ...words.slice(i + 1, f.last + 1).map((x) => x.text)].join(" "), w.end - w.start, f.type), " ");
      return;
    }
    out.push(kind.has(i) ? h("mark", { class: kind.get(i) }, text) : text, " ");
  });
  for (const _ of sounds) if (words[0].start !== undefined) out.push(fillerMark("[um]", _.end - _.start, "um"), " ");
  return h("section", {}, h("h2", {}, "Transcript"),
    h("p", { class: "legend" }, h("mark", { class: "filler" }, "filler"), " ", h("mark", { class: "vague" }, "vague word"), unclear.length > 0 && [" ", h("mark", { class: "unclear" }, "hard to make out")], words[0].start !== undefined && h("span", { class: "muted" }, " A new line means you paused.")),
    h("p", { class: "transcript" }, out));
}

/** Each vague phrase in its own words, with clearer options. */
function clearer({ words, vague }) {
  return h("section", {}, h("h2", {}, "Clearer words"),
    h("ul", { class: "clearer" }, vague.slice(0, 8).map((v) => h("li", {},
      h("p", {}, "… ", words.slice(Math.max(0, v.first - 4), v.first).map((w) => w.text).join(" "), " ", h("mark", { class: "vague" }, words.slice(v.first, v.last + 1).map((w) => w.text).join(" ")), " ", words.slice(v.last + 1, v.last + 4).map((w) => w.text).join(" "), " …"),
      h("p", { class: "muted" }, "Try: ", v.ideas.join(", "))))),
    vague.length > 8 && h("p", { class: "muted" }, `And ${vague.length - 8} more, marked in the transcript.`));
}

/** Words the speech model was unsure of, each with a button that plays that moment. */
function sayAgain({ words, unclear, metrics }, recording) {
  const list = wordsToRepeat(words, unclear);
  if (!list.length) return null;
  let audio = null; // read once, on the first press
  const near = (a, b) => words.slice(Math.max(0, a), b).map((w) => w.text).join(" ");
  const play = async (s) => {
    try { await playMoment(await (audio ??= toSamples(recording)), words[s.first].start, words[s.last].end); } catch (error) { console.warn(error); audio = null; toast("This moment couldn't be played."); }
  };
  return h("section", {}, h("h2", {}, "Say these again"),
    h("p", {}, metrics.noisy ? "There was a lot of background noise, so some of these may not be your speech. " : "", "This is what the app heard at the moments it was least sure of. If a word is wrong, it probably came out blurred. Names, unusual words and accents can cause this too."),
    h("ul", { class: "again" }, list.map((s) => h("li", {},
      h("p", {}, "… ", near(s.first - 4, s.first), " ", h("mark", { class: "unclear" }, near(s.first, s.last + 1)), " ", near(s.last + 1, s.last + 4), " …"),
      recording && h("button", { type: "button", class: "button", "aria-label": `Play “${s.text}”`, onclick: () => play(s) }, "Play")))),
    h("p", { class: "muted" }, "Say each one out loud three times: slowly, with every sound, then at normal speed."));
}

/** Last resort: shown only when neither the speech model nor live recognition worked. */
function manualCount(recording, count) {
  const marks = [], url = URL.createObjectURL(recording);
  const player = h("audio", { controls: true, src: url }), status = h("p", { role: "status" }, "Nothing counted yet.");
  const add = (type) => { const t = player.currentTime; marks.push({ type, first: -1, last: -1, start: Math.max(0, t - 0.8), end: t }); status.textContent = `Counted ${times(marks.length)}. Last: ${type} at ${clock(t)}.`; };
  const box = h("section", {}, h("h2", {}, "Count your fillers yourself?"),
    h("p", {}, "The app couldn't write down your talk on this device. If you like, play it and press a word each time you hear it."), player,
    h("div", { class: "row" }, ["um", "uh", "like", "so", "other"].map((t) => button(t, () => add(t)))), status,
    h("div", { class: "row" }, button("Use my count", () => { URL.revokeObjectURL(url); count(marks); }, "primary"), button("Skip", () => box.remove(), "quiet")));
  return box;
}
