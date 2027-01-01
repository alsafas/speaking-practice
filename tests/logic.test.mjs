// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { findFillers, addHums } from "../js/fillers.js";
import { clarity, wordsToRepeat } from "../js/clarity.js";
import { findVague } from "../js/vague.js";
import { analyse, usedWords, isRising, compareRounds } from "../js/analysis.js";
import { TOPICS, CATEGORIES, STRUCTURES, wordsFor, drawTopic } from "../js/topics.js";
import { DEFAULT_FILLERS } from "../js/config.js";
import { RATE, loudness, speechRegions, longPauses, steadySounds, splitAtQuiet } from "../js/audio-features.js";

const say = (s) => s.split(" ").map((text, i) => ({ text, start: i * 0.4, end: i * 0.4 + 0.35 }));
const types = (s) => findFillers(say(s), DEFAULT_FILLERS).map((f) => f.type).join("|");

// [sentence, fillers expected]
const CASES = [
  ["Um, I went to the shop and uh bought milk.", "um|uh"],
  ["Umm I think, uhh, yes. Erm, maybe.", "um|uh|um"],
  ["I like pizza.", ""], ["I would like a coffee.", ""], ["It looks like rain.", ""],
  ["She was, like, really upset.", "like"], ["And like we went home.", "like"], ["It was like so funny.", "like"],
  ["I went to, like, three shops.", "like"], ["What was it like?", ""], ["He runs like a horse.", ""],
  ["Do you like it?", ""], ["Something like that.", ""], ["I feel like going out.", ""], ["Like, I don't know.", "like"],
  ["So, today I want to talk about dogs.", "so"], ["It was so good.", ""], ["I was tired so I left.", ""],
  ["So that we could see.", ""], ["I think so.", ""], ["So um I started.", "so|um"], ["So I went home.", ""],
  ["It was, you know, difficult.", "you know"], ["Do you know what time it is?", ""], ["If you know the answer, tell me.", ""],
  ["You know how it works.", ""], ["It is hard, you know.", "you know"], ["As you know, we moved.", ""],
  ["It was kind of strange.", "kind of"], ["What kind of dog is it?", ""], ["This kind of music is great.", ""],
  ["Basically it broke.", "basically"], ["Actually, I left.", "actually"], ["What actually happened?", ""],
];
for (const [s, want] of CASES) test(`fillers: ${s}`, () => assert.equal(types(s), want));

test("custom filler words are counted", () => assert.equal(findFillers(say("I mean it was right there I mean"), ["i mean"]).length, 2));
test("a removed filler is not counted", () => assert.equal(findFillers(say("Um hello"), ["uh"]).length, 0));
test("a hum counts only where there is no word", () => {
  const words = [{ text: "hello", start: 0, end: 0.5 }];
  assert.equal(addHums([], [{ start: 0.1, end: 0.5 }, { start: 1, end: 1.5 }], words, ["um"]).length, 1);
});
test("vague words get fitting replacements", () => {
  const v = findVague(say("I bought stuff and a lot of things because it was very good"), "work");
  assert.deepEqual(v.map((x) => x.text), ["stuff", "a lot of", "things", "very good"]);
  assert.ok(v[0].ideas.includes("groceries")); assert.ok(v[2].ideas.includes("tasks"));
});
test("stronger words match in any form", () => {
  const t = ["tackle", "figure out", "cosy", "craving", "practise"].map((word) => ({ word }));
  assert.deepEqual(usedWords(t, say("I was tackling it and figured out a cozy way, practicing daily")), ["tackle", "figure out", "cosy", "practise"]);
});
test("168 topics, all complete, none repeated until all are seen", () => {
  assert.ok(TOPICS.length >= 150); assert.equal(new Set(TOPICS.map((t) => t.text)).size, TOPICS.length);
  for (const t of TOPICS) { assert.ok(CATEGORIES[t.category]); assert.ok(STRUCTURES[t.structure]); const n = wordsFor(t).length; assert.ok(n >= 3 && n <= 5); }
  let seen = []; const got = new Set();
  for (let i = 0; i < TOPICS.length; i++) { const r = drawTopic(seen); seen = r.seen; got.add(r.topic.id); }
  assert.equal(got.size, TOPICS.length);
  assert.ok(drawTopic(seen).topic);
});
test("rising means three increases in a row", () => {
  assert.ok(isRising([5, 1, 2, 3, 4])); assert.ok(!isRising([1, 2, 3])); assert.ok(!isRising([1, 2, 2, 3])); assert.ok(!isRising([1, 2, 3, 2]));
});
test("full analysis and round comparison", () => {
  const topic = { category: "work" }, regions = [[0, 20], [23, 40]];
  const talk = (s) => analyse({ words: say(s), listened: { regions, hums: [] }, seconds: 40, topic, targets: [{ word: "priority" }], fillerList: DEFAULT_FILLERS });
  const filler = "um we did the work and um it was fine and um we kept going until um the end of the day came around and um we left. ".repeat(3).trim();
  const a = talk(filler), b = talk(filler.replaceAll("um ", "") + " because the priority was clear to all");
  assert.equal(a.metrics.fillerCount, 15); assert.equal(a.metrics.fillersPerMinute, 22.5); assert.equal(a.focus.key, "fillers");
  assert.equal(a.metrics.pauses.length, 1); assert.deepEqual(b.metrics.strong, ["priority"]);
  assert.equal(compareRounds(a.metrics, b.metrics)[0].better, true); assert.ok(b.metrics.score > a.metrics.score);
});
test("sound checks: pauses, silence and a steady hum", () => {
  const audio = new Float32Array(12 * RATE), noise = () => (Math.random() - 0.5) * 0.002;
  for (let i = 0; i < audio.length; i++) {
    const t = i / RATE; audio[i] = noise();
    if (t > 1 && t < 1.8) for (const h of [1, 2, 3, 4, 5]) audio[i] += 0.08 / h * Math.sin(2 * Math.PI * 130 * h * t); // hum
    if (t > 5 && t < 8) audio[i] += (Math.random() - 0.5) * 0.3; // noisy, not a hum
  }
  const s = loudness(audio), r = speechRegions(s);
  assert.equal(longPauses(r, 2).length, 1);
  const hums = steadySounds(audio, s);
  assert.equal(hums.length, 1); assert.ok(Math.abs(hums[0].start - 1) < 0.15);
  assert.equal(speechRegions(loudness(new Float32Array(RATE))).length, 0);
});
test("long recordings are cut into pieces the model can take", () => {
  const audio = new Float32Array(100 * RATE).map((_, i) => (i % (7 * RATE) < 6 * RATE ? Math.random() - 0.5 : 0));
  const cuts = splitAtQuiet(audio, loudness(audio));
  assert.equal(cuts[0][0], 0); assert.equal(cuts.at(-1)[1], 100);
  for (const [i, [a, b]] of cuts.entries()) { assert.ok(b - a <= 28.01); if (i) assert.equal(a, cuts[i - 1][1]); }
});
test("without commas, a short silence is used instead", () => {
  const w = (text, start, end) => ({ text, start, end });
  const fillers = (words) => findFillers(words, DEFAULT_FILLERS).map((f) => f.type).join("|");
  assert.equal(fillers([w("so", 0, 0.3), w("today", 0.8, 1.2)]), "so");
  assert.equal(fillers([w("so", 0, 0.3), w("today", 0.32, 0.7)]), "");
  assert.equal(fillers([w("i", 0, 0.1), w("like", 0.1, 0.4), w("pizza", 1, 1.4)]), "");
  assert.equal(fillers([w("we", 0, 0.1), w("saw", 0.1, 0.4), w("like", 0.8, 1), w("dolphins", 1.4, 2)]), "like");
});
test("clear words: fillers and unmeasured words are left out", () => {
  const words = say("um " + "word ".repeat(18) + "blurred speech and").map((w, i) => ({ ...w, clear: i > 0 && i < 19 ? 0.9 : 0.2 }));
  const { percent, places } = clarity(words, new Set([0]));
  assert.deepEqual(places, [19, 20, 21]); assert.equal(percent, 86);
  assert.deepEqual(wordsToRepeat(words, places).map((s) => s.text), ["blurred speech and"]);
  assert.deepEqual(wordsToRepeat(words, [21]), []); // small words are not worth drilling
  assert.equal(clarity(say("no values here ".repeat(10).trim())).percent, null);
  assert.equal(clarity(null).percent, null);
});
test("blurred words become the focus, but not in a noisy room", () => {
  const words = say("we walked along the river and talked about the garden ".repeat(6).trim()).map((w, i) => ({ ...w, clear: i % 4 ? 0.9 : 0.1 }));
  const talk = (noisy) => analyse({ words, listened: { regions: [[0, 24]], hums: [], noisy }, seconds: 24, topic: { category: "work" }, targets: [{ word: "river" }], fillerList: DEFAULT_FILLERS });
  const a = talk(false);
  assert.equal(a.metrics.clearPercent, 75); assert.equal(a.focus.key, "clarity"); assert.notEqual(talk(true).focus.key, "clarity");
  const old = { ...a.metrics }; delete old.clearPercent; // talks saved before this was added
  assert.equal(compareRounds(old, a.metrics).find((r) => r.label.startsWith("Clear")).better, null);
});
