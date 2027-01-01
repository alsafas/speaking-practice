// How clearly your words came through.
// The speech model gives each word a `clear` value from 0 to 1: how sure it was of what it heard.
// Blurred words score low. So can names, rare words, accents and noisy rooms, so this is only a guide.
import { clean } from "./fillers.js";

export const UNCLEAR = 0.5; // below this, the model wrote the wrong word about 6 times in 10
const MIN_WORDS = 20; // too few words give a meaningless percentage

/**
 * words: the transcript. skip: places of fillers, which are not counted.
 * Returns { percent, places }: the share of clear words, and where the unclear ones are.
 * percent is null when it was not measured, for example with the browser's own speech recognition.
 */
export function clarity(words, skip = new Set()) {
  const counted = (words ?? []).map((_, i) => i).filter((i) => !skip.has(i) && Number.isFinite(words[i].clear));
  const places = counted.filter((i) => words[i].clear < UNCLEAR);
  return { percent: counted.length < MIN_WORDS ? null : Math.round(100 * (1 - places.length / counted.length)), places };
}

/** The least clear words, for saying again. Neighbours are joined. Returns [{ first, last, text }] in spoken order. */
export function wordsToRepeat(words, places, max = 6) {
  const spans = [];
  for (const i of places) {
    const last = spans.at(-1);
    if (last && i === last.last + 1) { last.last = i; last.clear = Math.min(last.clear, words[i].clear); }
    else spans.push({ first: i, last: i, clear: words[i].clear });
  }
  const text = (s) => words.slice(s.first, s.last + 1).map((w) => clean(w.text)).join(" ");
  return spans.map((s) => ({ ...s, text: text(s) }))
    .filter((s) => s.text.split(" ").some((w) => w.length > 3)) // everyone shortens "and", "the" and "to"
    .sort((a, b) => a.clear - b.clear).slice(0, max).sort((a, b) => a.first - b.first);
}
