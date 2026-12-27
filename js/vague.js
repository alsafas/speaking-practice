// Vague words and clearer replacements that fit the kind of talk.
import { clean } from "./fillers.js";

// What "things" usually means in each kind of talk.
const THINGS = {
  everyday: ["moments", "details", "belongings"], opinions: ["reasons", "points", "effects"],
  explain: ["parts", "steps", "features"], social: ["plans", "topics", "details"],
  work: ["tasks", "decisions", "results"], fun: ["ideas", "gadgets", "surprises"],
};
const ONE = { moments: "moment", details: "detail", belongings: "object", reasons: "reason", points: "point", effects: "effect", parts: "part", steps: "step", features: "feature", plans: "plan", topics: "topic", tasks: "task", decisions: "decision", results: "result", ideas: "idea", gadgets: "gadget", surprises: "surprise" };
const STUFF = {
  everyday: ["belongings", "errands", "supplies"], opinions: ["evidence", "habits", "details"],
  explain: ["material", "ingredients", "equipment"], social: ["news", "plans", "details"],
  work: ["tasks", "materials", "paperwork"], fun: ["gadgets", "props", "nonsense"],
};
// The verb before often tells us more than the topic does.
const AFTER_VERB = {
  buy: ["groceries", "supplies", "gifts"], bought: ["groceries", "supplies", "gifts"], do: ["tasks", "chores", "activities"], doing: ["tasks", "chores", "activities"], did: ["tasks", "chores", "activities"],
  eat: ["snacks", "dishes", "food"], say: ["comments", "remarks", "opinions"], said: ["comments", "remarks", "opinions"], learn: ["skills", "facts", "lessons"], learned: ["skills", "facts", "lessons"],
  make: ["objects", "dishes", "plans"], pack: ["clothes", "belongings", "gear"], carry: ["bags", "equipment", "belongings"], see: ["sights", "places", "changes"], saw: ["sights", "places", "changes"], read: ["articles", "stories", "notes"],
  good: ["benefits", "strengths"], bad: ["problems", "drawbacks"], important: ["priorities", "essentials"], different: ["options", "differences"], new: ["ideas", "changes"], other: ["options", "examples"], fun: ["activities", "games"],
};
const VERY = {
  good: ["excellent", "great"], bad: ["awful", "poor"], big: ["huge", "enormous"], small: ["tiny"], tired: ["exhausted"], happy: ["thrilled", "delighted"], sad: ["heartbroken", "miserable"], hot: ["boiling", "scorching"], cold: ["freezing"], hungry: ["starving"], angry: ["furious"], scared: ["terrified"], interesting: ["fascinating"], important: ["essential", "crucial"], funny: ["hilarious"], hard: ["tough", "demanding"], difficult: ["tough", "demanding"], easy: ["simple", "effortless"], nice: ["lovely", "kind"], fast: ["quick", "rapid"], old: ["ancient"], beautiful: ["stunning"], busy: ["packed", "hectic"], quiet: ["silent", "peaceful"], loud: ["deafening"], expensive: ["pricey"], cheap: ["a bargain"], clean: ["spotless"], dirty: ["filthy"], sure: ["certain"], long: ["endless", "lengthy"], excited: ["thrilled", "eager"], nervous: ["anxious", "on edge"], worried: ["anxious"], surprised: ["stunned"], strange: ["bizarre", "odd"], weird: ["bizarre", "odd"], kind: ["generous", "thoughtful"], smart: ["brilliant", "sharp"], tasty: ["delicious"], boring: ["dull", "tedious"],
};
const UNCOUNTABLE = new Set("time money work food water energy fun effort help space information advice noise traffic pressure stress love music sugar rain research".split(" "));

/** Finds vague words. Returns [{ first, last, text, ideas: [...] }]. */
export function findVague(words, category, skip = new Set()) {
  const out = [], at = (i) => clean(words[i]?.text);
  // The word that hints at the meaning, skipping small words: "bought (some) stuff".
  const hint = (i) => { let k = i - 1; while (k > i - 4 && /^(some|any|the|my|our|your|all|this|that|these|those|more|of|a|lot|lots)$/.test(at(k))) k--; return AFTER_VERB[at(k)]; };
  const add = (first, last, ideas) => out.push({ first, last, text: words.slice(first, last + 1).map((w) => clean(w.text)).join(" "), ideas });
  for (let i = 0; i < words.length; i++) {
    if (skip.has(i)) continue;
    const w = at(i), prev = at(i - 1), next = at(i + 1);
    if (w === "stuff") add(i, i, hint(i) ?? STUFF[category] ?? STUFF.everyday);
    else if (w === "things") add(i, i, hint(i) ?? THINGS[category] ?? THINGS.everyday);
    else if (w === "thing" && prev !== "next") add(i, i, (THINGS[category] ?? THINGS.everyday).map((t) => ONE[t]));
    else if ((w === "a" && next === "lot") || w === "lots") {
      const end = w === "a" ? i + 1 : i, of = at(end + 1) === "of", noun = at(end + 2);
      if (of) { add(i, end + 1, UNCOUNTABLE.has(noun) ? ["plenty of", "hours of", "a great deal of"].filter((x) => x !== "hours of" || noun === "time" || noun === "work" || noun === "fun") : ["dozens of", "many", "several"]); i = end + 1; }
      else { add(i, end, ["often", "constantly", "far more"]); i = end; }
    } else if ((w === "very" || w === "really") && VERY[next]) { add(i, i + 1, VERY[next]); i++; }
    else if (w === "something" && next === "like" && at(i + 2) === "that") { add(i, i + 2, ["about that much", "similar", "name the exact example"]); i += 2; }
    else if (w === "whatever" && (prev === "or" || prev === "and")) add(i, i, ["name one more example", "end the sentence here"]);
  }
  return out;
}
