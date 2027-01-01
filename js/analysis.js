// Turns a transcript and sound checks into scores, one focus point and comparisons.
import { clean, findFillers, addHums } from "./fillers.js";
import { findVague } from "./vague.js";
import { clarity } from "./clarity.js";
import { longPauses } from "./audio-features.js";
import { LONG_PAUSE_SECONDS } from "./config.js";

/** All everyday forms of a word: tackle, tackles, tackled, tackling... */
export function formsOf(word) {
  const f = new Set([word, word + "s", word + "es", word + "ed", word + "ing", word + "ly", word + "d", word + "r"]);
  if (word.endsWith("e")) { const s = word.slice(0, -1); f.add(s + "ing").add(s + "y").add(s + "ed"); }
  if (word.endsWith("y")) { const s = word.slice(0, -1); f.add(s + "ies").add(s + "ied").add(s + "ily"); }
  if (/[aeiou][bdgmnprt]$/.test(word)) { const l = word.slice(-1); f.add(word + l + "ing").add(word + l + "ed"); }
  // The speech model may write American spellings.
  for (const w of [...f]) f.add(w.replace("our", "or")).add(w.replace(/is(e|ing|ed|es)$/, "iz$1")).add(w.replace("cosy", "cozy").replace(/^practis/, "practic"));
  return f;
}
export function usedWords(targets, words) {
  const spoken = words.map((w) => clean(w.text).replace(/'s$/, ""));
  return targets.map(({ word }) => word).filter((target) => {
    const parts = target.split(/[\s-]+/), first = formsOf(parts[0]);
    return spoken.some((w, i) => (first.has(w) && parts.slice(1).every((p, k) => spoken[i + k + 1] === p)) || w === target);
  });
}

/**
 * Everything the results screen needs.
 * words: [{text, start, end}] (times may be missing), listened: { regions, hums, noisy }, seconds: talk length.
 */
export function analyse({ words, listened, seconds, topic, targets, fillerList, manual = null }) {
  const regions = listened?.regions ?? [];
  let fillers = words ? addHums(findFillers(words, fillerList), listened?.hums ?? [], words, fillerList) : manual ?? [];
  const inFiller = new Set(fillers.flatMap((f) => (f.first < 0 || f.first === undefined ? [] : range(f.first, f.last))));
  const vague = words ? findVague(words, topic.category, inFiller) : [];
  const { percent: clearPercent, places: unclear } = clarity(words, inFiller);
  const pauses = longPauses(regions, LONG_PAUSE_SECONDS);
  // Rates use the time from your first word to your last, so a late start does not distort them.
  const spokenSeconds = regions.length ? regions.at(-1)[1] - regions[0][0] : seconds;
  const minutes = Math.max(spokenSeconds, 1) / 60;
  const wordCount = words ? words.length - fillers.filter((f) => f.type === "um" || f.type === "uh").filter((f) => f.first >= 0).length : null;
  const counts = {};
  for (const f of fillers) counts[f.type] = (counts[f.type] ?? 0) + 1;
  const m = {
    fillerCount: fillers.length, fillersPerMinute: round1(fillers.length / minutes), counts,
    wordCount, wordsPerMinute: words ? Math.round(wordCount / minutes) : null,
    pauses, vagueCount: vague.length, spokenSeconds: round1(spokenSeconds),
    strong: words ? usedWords(targets, words) : [], targetCount: targets.length,
    clearPercent, noisy: Boolean(listened?.noisy), // not part of the score, because a microphone or an accent can lower it
    tooShort: spokenSeconds < 15 || (words && wordCount < 20),
  };
  m.score = m.tooShort ? null : score(m, minutes);
  return { metrics: m, fillers, vague, unclear, focus: pickFocus(m, vague, minutes) };
}

function score(m, minutes) {
  let s = 90;
  s -= Math.min(45, m.fillersPerMinute * 5);
  if (m.wordsPerMinute !== null) {
    const off = Math.max(110 - m.wordsPerMinute, m.wordsPerMinute - 165, 0); // 110 to 165 is comfortable to follow
    s -= Math.min(20, off * 0.4);
    s -= Math.min(10, (m.vagueCount / minutes) * 2);
    s += Math.min(10, m.strong.length * 4);
  }
  s -= Math.min(15, (m.pauses.length / minutes) * 4);
  return Math.max(0, Math.min(100, Math.round(s)));
}

/** Picks the ONE thing with the most room to improve. */
export function pickFocus(m, vague, minutes) {
  if (m.tooShort) return { key: "longer", title: "Say a little more", tip: "That was short, so there is not much to measure yet. Follow the structure and add one example or detail.", why: "" };
  const top = Object.entries(m.counts).sort((a, b) => b[1] - a[1])[0];
  const w = m.wordsPerMinute, options = [
    { need: m.fillersPerMinute / 4, key: "fillers", title: top?.[1] > 1 ? `Swap “${top[0]}” for silence` : "Swap fillers for silence",
      why: top?.[1] > 1 ? `It came up ${times(top[1])}.` : `You used ${m.fillerCount} in a short time.`,
      tip: "When you feel one coming, close your mouth and breathe in. A one-second pause feels long to you and normal to the person listening." },
  ];
  if (w !== null) {
    options.push(
      { need: (w - 150) / 25, key: "fast", title: "Slow down a little", why: `You spoke at ${w} words per minute.`, tip: "Finish each sentence, then take one full breath before the next." },
      { need: (120 - w) / 25, key: "slow", title: "Speed up a little", why: `You spoke at ${w} words per minute.`, tip: "Decide your next step from the structure while you finish the current one. Shorter sentences help." },
      { need: vague.length / minutes / 3, key: "vague", title: vague[0] ? `Replace “${vague[0].text}” with something exact` : "", why: `You used ${vague.length} vague ${vague.length === 1 ? "phrase" : "phrases"}.`, tip: vague[0] ? `Try “${vague[0].ideas[0]}”, or name the real example you have in mind.` : "" },
      { need: m.strong.length ? 0 : 0.45, key: "words", title: "Use one of the stronger words", why: "None of the suggested words came up this time.", tip: "Pick just one before you start, and decide which sentence it belongs in." },
    );
  }
  // Most talks score 90 or more, and noise makes the number unreliable.
  if (Number.isFinite(m.clearPercent) && !m.noisy) options.push({ need: (90 - m.clearPercent) / 12, key: "clarity", title: "Say each word to its last sound", why: `${100 - m.clearPercent} in every 100 words were hard to make out.`, tip: "Over-enunciate on purpose, as if the listener is across the room. Open your mouth wider and finish each word before you start the next." });
  options.push({ need: m.pauses.length / minutes / 1.5, key: "pauses", title: "Shorten the long gaps", why: `You had ${m.pauses.length} ${m.pauses.length === 1 ? "pause" : "pauses"} of ${LONG_PAUSE_SECONDS} seconds or more.`, tip: "Short pauses are good. When one gets long, look at the structure and move to the next step." });
  if (w === null && !m.fillerCount) return { key: "listen", title: "Listen back once", why: "There was no transcript, so the app cannot pick a point for you.", tip: "Play your talk in the Library and notice one moment where a pause would have worked better than a word." };
  const best = options.sort((a, b) => b.need - a.need)[0];
  if (best.need < 0.4) return { key: "ending", title: "Plan your last line", why: "Nothing stood out as a problem this time.", tip: "Choose your final sentence before you start. Say it, then stop." };
  return best;
}

/** Rows for the round-by-round table. better: true, false, or null when it did not really change. */
export function compareRounds(before, after) {
  const row = (label, a, b, lowerIsBetter, small = 0) => ({ label, a, b, better: a === null || b === null || Math.abs(a - b) <= small ? null : lowerIsBetter ? b < a : b > a });
  const pace = (w) => (w === null ? null : Math.max(110 - w, w - 165, 0)); // distance from the comfortable range
  const rows = [
    row("Fillers per minute", before.fillersPerMinute, after.fillersPerMinute, true, 0.3),
    { ...row("Words per minute", pace(before.wordsPerMinute), pace(after.wordsPerMinute), true, 4), a: before.wordsPerMinute, b: after.wordsPerMinute },
    row("Clear words (%)", before.clearPercent ?? null, after.clearPercent ?? null, false, 5), // small changes are chance
    row("Long pauses", before.pauses.length, after.pauses.length, true),
    row("Vague words", before.vagueCount, after.vagueCount, true),
    row("Stronger words used", before.strong.length, after.strong.length, false),
    row("Score", before.score, after.score, false, 2),
  ];
  return rows.filter((r) => r.a !== null || r.b !== null);
}

/** True when fillers per minute went up three sessions in a row. Expects oldest first. */
export function isRising(rates) {
  const r = rates.slice(-4);
  return r.length === 4 && r[1] > r[0] && r[2] > r[1] && r[3] > r[2];
}

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const round1 = (x) => Math.round(x * 10) / 10;
export const times = (n) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
