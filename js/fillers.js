// Decides which words are fillers. "like", "so" and similar words only count
// when the words and commas around them suggest they carry no meaning.

const UM = /^(u+m+|uhm+|e+r+m+|h+m+|m{2,})$/, UH = /^(u+h+|e+r+|e+h+|a+h+)$/;
export const clean = (w) => (w ?? "").toLowerCase().replace(/[’`]/g, "'").replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, "");
const endsWith = (w, marks) => new RegExp(`[${marks}]["')]*$`).test(w ?? "");
const set = (s) => new Set(s.split(" "));

const PRONOUNS = set("i you we they he she it i'm you're we're they're he's she's it's i've we've i'd we'd they'd");
// "like" is a real word after these: "I like", "looks like", "something like", "kind of like".
const LIKE_REAL_AFTER = set("would i'd you'd we'd they'd he'd she'd don't doesn't didn't not to really also always never still might may will i'll you'll do does did you i we they people who feel feels felt feeling look looks looked looking sound sounds sounded seem seems seemed taste tastes tasted smell smells smelled act acts acted something anything nothing everything things thing stuff someone somebody places days words more much just exactly kinda bit lot of is it's that's he's she's i'm you're they're was were be been the or");
const LIKE_FILLER_AFTER = set("and but because so when then with for a my your his her our this in on at had have has are could should can went going go get got him them me us mean about than well okay yeah basically maybe only");
const LIKE_FILLER_BEFORE = set("i you we they he she really literally so basically whatever maybe");
const NUMBERS = set("one two three four five six seven eight nine ten eleven twelve fifteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million half");
const YOU_KNOW_REAL_AFTER = set("do did does don't didn't would let should");
const YOU_KNOW_REAL_BEFORE = set("what how why where who whether");
const KIND_REAL_AFTER = set("a an the what some any this that these those every each same different another one other right wrong best new certain many two all which my first only");
const OPENERS = set("well yeah okay ok oh right so and but anyway");

/**
 * Is the word or phrase at `i` (`n` words long) being used as a filler?
 * The speech model writes no commas, so a short silence is treated as one.
 */
function isFiller(phrase, words, i, n) {
  const c = (k) => clean(words[k]?.text), gap = (k) => (words[k + 1]?.start ?? 0) - (words[k]?.end ?? 0); // silence after word k
  const prev = c(i - 1), next = c(i + n), raw = words[i + n - 1].text;
  const first = i === 0 || endsWith(words[i - 1].text, ".!?…") || gap(i - 1) > 0.8;
  const last = i + n >= words.length || endsWith(raw, ".!?…") || gap(i + n - 1) > 0.8;
  const commaBefore = !first && endsWith(words[i - 1].text, ",–—-"), commaAfter = endsWith(raw, ",–—-…");
  const restBefore = commaBefore || first || gap(i - 1) > 0.25, restAfter = commaAfter || last || gap(i + n - 1) > 0.25;
  const isUm = (w) => UM.test(w) || UH.test(w), nearUm = isUm(prev) || isUm(next);

  switch (phrase) {
    case "like":
      if (commaAfter && (commaBefore || first)) return true;             // ", like,"
      if (next === "that" || next === "this") return first;              // "like that"
      if (NUMBERS.has(next) || /^\d/.test(next)) return !/^(looks?|feels?|sounds?|seems?|the|of|to)$/.test(prev); // "like twenty people"
      if (/^(was|were|is|it's)$/.test(prev) && /^(so|really|very|super|literally|totally|pretty)$/.test(next)) return true; // "was like so tired"
      if (prev === "know" && c(i - 2) === "you") return true;            // "you know like"
      if (LIKE_REAL_AFTER.has(prev)) return false;
      if (first) return commaAfter || isUm(next) || LIKE_FILLER_BEFORE.has(next) && !/^(i|you)$/.test(next);
      if (nearUm) return true;
      if (last) return false;                                            // "what was it like?"
      return LIKE_FILLER_AFTER.has(prev) || (restBefore && restAfter);
    case "so":
      if (/^(that|much|many|far|long|few|little|on|called)$/.test(next)) return false;
      if (nearUm || next === "so" || next === "like") return true;       // "so um", "so so"
      if (/^(well|okay|ok|oh|yeah|right)$/.test(prev) || next === "yeah") return true; // "okay so"
      if (last) return /^(and|but|or|yeah|because)$/.test(prev);         // trailing "and so..."
      return restBefore && (commaAfter || gap(i) > 0.25);                // "so," on its own
    case "you know":
      if (prev === "as" && c(i - 2) !== "as") return false;              // "as you know"
      if (YOU_KNOW_REAL_AFTER.has(prev) && !commaBefore && !commaAfter) return false;
      if (first && last) return false;
      if (prev === "if") return !/^(the|any|anyone|anything|someone|that|this|him|her|them|me)$/.test(next) && !YOU_KNOW_REAL_BEFORE.has(next);
      return !YOU_KNOW_REAL_BEFORE.has(next) || commaAfter || isUm(prev);
    case "kind of":
      return !KIND_REAL_AFTER.has(prev);
    case "actually":
      if (/^(what|who|did|does|do|not|to|if|whether|didn't|doesn't|don't)$/.test(prev) && !commaAfter) return false;
      return restBefore || restAfter || nearUm || OPENERS.has(prev) || PRONOUNS.has(next);
    default:
      return true; // "basically" and anything you add yourself
  }
}

/** Finds fillers. Returns [{ type, first, last, start, end, sound }], in order. */
export function findFillers(words, list) {
  const found = [], wantUm = list.includes("um"), wantUh = list.includes("uh");
  const phrases = list.filter((f) => f !== "um" && f !== "uh").map((f) => ({ name: f, parts: f.toLowerCase().split(/\s+/).map(clean) }))
    .sort((a, b) => b.parts.length - a.parts.length); // longest first
  for (let i = 0; i < words.length; i++) {
    const w = clean(words[i].text);
    let type = null, n = 1;
    if (UM.test(w)) type = wantUm && "um";
    else if (UH.test(w)) type = wantUh && "uh";
    else {
      const hit = phrases.find(({ parts }) => parts.every((p, k) => p && clean(words[i + k]?.text) === p));
      if (hit && isFiller(hit.name, words, i, hit.parts.length)) { type = hit.name; n = hit.parts.length; }
    }
    if (!type) continue;
    found.push({ type, first: i, last: i + n - 1, start: words[i].start, end: words[i + n - 1].end });
    i += n - 1;
  }
  return found;
}

/**
 * Adds long hums the transcript missed. A hum only counts if it sits where no word was heard,
 * because ordinary words can also contain long steady vowels.
 */
export function addHums(fillers, hums, words, list) {
  if (!list.includes("um") && !list.includes("uh")) return fillers;
  const timed = words.some((w) => w.start !== undefined);
  const extra = hums.filter((h) => {
    if (!timed) return false; // without word times a hum cannot be told apart from a long vowel
    let covered = 0;
    for (const w of words) covered += Math.max(0, Math.min(w.end, h.end) - Math.max(w.start, h.start));
    return covered < (h.end - h.start) * 0.25;
  }).map((h) => ({ type: list.includes("um") ? "um" : "uh", first: -1, last: -1, start: h.start, end: h.end, sound: true }));
  return [...fillers, ...extra].sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
}
