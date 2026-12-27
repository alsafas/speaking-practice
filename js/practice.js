// The practice session: topic, preparation, speaking, results and the next round.
import { MODEL } from "./config.js";
import { CATEGORIES, STRUCTURES, wordsFor, drawTopic, customTopic } from "./topics.js";
import { getSettings, saveSettings, readSmall, writeSmall, saveSession, listSessions, getMedia, storageSpace, keepStorage } from "./storage.js";
import { openMic, Recorder, toSamples, micHelp } from "./recorder.js";
import { speechModel, LiveTranscript, liveAvailable } from "./transcriber.js";
import { analyse, isRising } from "./analysis.js";
import { makeClips, clipPlayer, unlockSound } from "./clips.js";
import { resultsView } from "./results.js";
import { h, show, button, choices, clock, megabytes, download } from "./ui.js";

let busy = false; // true while preparing, recording or analysing
export const isBusy = () => busy;
function setBusy(on) {
  busy = on;
  document.body.classList.toggle("busy", on);
}
addEventListener("beforeunload", (e) => { if (busy) e.preventDefault(); });

// ---------- 1. choose a topic ----------
export async function showHome() {
  const surprise = (category = null) => {
    const { topic, seen } = drawTopic(readSmall("seen", []), category);
    writeSmall("seen", seen);
    showTopic({ topic, targets: wordsFor(topic), reroll: () => surprise(category) });
  };
  const own = h("input", { name: "topic", maxlength: "160", placeholder: "Type your own topic", "aria-label": "Your own topic", autocomplete: "off" });
  show(
    await storageWarning(),
    h("section", { class: "hero" },
      h("h1", {}, "Ready to talk?"),
      h("p", { class: "muted" }, "Get a topic, speak for a few minutes, and hear one thing to work on."),
      h("button", { type: "button", class: "surprise", onclick: () => surprise() }, "Surprise me")),
    h("section", { class: "pick" },
      h("h2", {}, "Or pick a category"),
      h("div", { class: "chips" }, Object.entries(CATEGORIES).map(([key, name]) => h("button", { type: "button", class: "chip", onclick: () => surprise(key) }, name))),
      h("form", { class: "own", onsubmit: (e) => {
        e.preventDefault();
        const text = own.value.trim();
        if (!text) return own.focus();
        const topic = customTopic(text);
        showTopic({ topic, targets: wordsFor(topic) });
      } }, own, h("button", { class: "button" }, "Use this topic"))),
    modelNote(),
  );
}

/** Says how big the first download is, and lets people start it early. */
function modelNote() {
  if (speechModel.state === "ready" || speechModel.downloadedBefore) { return null; }
  const box = h("section", { class: "note" });
  const stop = speechModel.watch((m) => {
    if (!box.isConnected && box.childNodes.length) return stop?.();
    if (m.state === "idle") box.replaceChildren(h("p", {}, `The first session downloads a ${MODEL.megabytes} MB speech model, once. It then runs on your device, so your voice is not sent anywhere.`), button("Download it now", () => m.prepare(), "quiet"));
    else if (m.state === "loading") box.replaceChildren(h("p", {}, progressText(m)), h("progress", { max: 1, value: m.progress.stage === "download" ? m.progress.value : 1 }));
    else if (m.state === "ready") box.replaceChildren(h("p", {}, "The speech model is ready."));
    else box.replaceChildren(h("p", {}, "The speech model could not start. You can still practise. The app will explain the backup when you begin."), button("Try again", () => m.prepare(), "quiet"));
  });
  return box;
}
const progressText = ({ progress }) => progress.stage === "download"
  ? `Downloading the speech model: ${Math.round(progress.value * MODEL.megabytes)} of ${MODEL.megabytes} MB. This happens only once.` : "Starting the speech model…";

export async function storageWarning() {
  const { low, free } = await storageSpace();
  return low ? h("p", { class: "warning", role: "alert" }, h("strong", {}, `Storage is nearly full (${megabytes(Math.max(free, 0))} left). `), "Export your data, then delete old recordings in the ", h("a", { href: "#library" }, "Library"), ".") : null;
}

// ---------- 2. get ready ----------
/** plan: { topic, targets, reroll?, round?, talkId?, focus? } */
function showTopic(plan) {
  let s = getSettings();
  const set = (changes) => { s = saveSettings(changes); };
  show(h("section", { class: "topic" },
    h("p", { class: "eyebrow" }, plan.round > 1 ? `Round ${plan.round}: same talk again` : plan.topic.custom ? "Your topic" : CATEGORIES[plan.topic.category]),
    h("h1", { class: "topic-text" }, plan.topic.text),
    plan.reroll && button("Give me another", () => { const again = plan.reroll; plan.reroll = null; again(); const b = document.querySelector(".reroll"); b?.remove(); }, "quiet reroll"),
    plan.focus && h("p", { class: "focus-line" }, h("strong", {}, "This time: "), plan.focus.title),
    helpers(plan),
    h("div", { class: "options" },
      choices("Speaking time", [1, 2, 3, 4, 5].map((n) => [n, `${n} min`]), s.minutes, (minutes) => set({ minutes })),
      choices("Prep time", [[0, "None"], [15, "15 sec"], [60, "60 sec"]], s.prep, (prep) => set({ prep })),
      choices("Record", [[false, "Audio"], [true, "Audio and video"]], s.video, (video) => set({ video }))),
    h("div", { class: "row main-action" }, button("Start", () => begin(plan), "primary big"), h("a", { class: "button quiet", href: "#practice" }, "Back"))));
}

const helpers = ({ topic, targets }) => h("div", { class: "helpers" },
  h("div", {}, h("h2", {}, "A simple structure"), h("ol", {}, STRUCTURES[topic.structure].map((step) => h("li", {}, step)))),
  h("div", {}, h("h2", {}, "Stronger words to try"), h("ul", { class: "words" }, targets.map(({ word, instead }) => h("li", {}, h("strong", {}, word), h("span", { class: "muted" }, ` instead of “${instead}”`))))));

async function begin(plan) {
  unlockSound(); // must happen during the tap
  keepStorage();
  setBusy(true);
  try {
    const live = await chooseTranscription();
    if (live === null) return leave();
    let stream;
    try { stream = await openMic(getSettings().video); } catch (error) { return showMicHelp(error, plan); }
    if (!(await prepare(plan, stream))) { stream.getTracks().forEach((t) => t.stop()); return leave(); }
    await speak(plan, stream, live);
  } catch (error) {
    console.error(error); setBusy(false);
    show(h("h1", {}, "Something went wrong"), h("p", {}, String(error?.message ?? error)), button("Back to practice", leave, "primary"));
  }
}
function leave() {
  setBusy(false);
  if (location.hash && location.hash !== "#practice") location.hash = "#practice"; else showHome();
}

/** Resolves to false (use the speech model), true (use live recognition) or null (cancelled). */
function chooseTranscription() {
  if (speechModel.state === "ready") return false;
  return new Promise((resolve) => {
    let stop = () => {};
    const done = (value) => { stop(); resolve(value); };
    const box = h("section", { class: "center" });
    show(box);
    stop = speechModel.watch((m) => {
      if (m.state === "ready") return done(false);
      if (m.state === "failed") {
        const usable = liveAvailable();
        return box.replaceChildren(h("h1", {}, usable ? "Using your browser's speech recognition" : "Transcripts are not available here"),
          h("p", {}, "The more accurate speech model could not run on this device. ", h("span", { class: "muted" }, `(${m.error?.message ?? "unknown reason"})`)),
          usable ? h("ul", {}, h("li", {}, "“Um” and “uh” may be undercounted, because browsers tend to leave them out."), h("li", {}, "While you speak, your browser may send your audio to an online service, such as Google's or Apple's."))
            : h("p", {}, "You can still record, and pauses are still measured."),
          h("div", { class: "row" }, button("Continue", () => done(usable), "primary"), button("Try the speech model again", () => m.prepare()), button("Cancel", () => done(null), "quiet")));
      }
      const first = m.progress.stage === "download" && !m.downloadedBefore;
      box.replaceChildren(h("h1", {}, first ? "One-time setup" : "Starting up"),
        h("p", {}, first ? progressText(m) : "Starting the speech model…"), h("progress", { max: 1, value: first ? m.progress.value : undefined }),
        h("div", { class: "row" }, first && button("Start talking now", () => done(false)), button("Cancel", () => done(null), "quiet")),
        first && h("p", { class: "muted" }, "If you start now, your results will appear when the download finishes."));
    });
    speechModel.prepare();
  });
}

function showMicHelp(error, plan) {
  console.warn(error); setBusy(false);
  const video = getSettings().video, help = micHelp(error, video);
  show(h("section", { class: "center" }, h("h1", {}, help.title), help.text && h("p", {}, help.text), h("ol", {}, help.steps.map((s) => h("li", {}, s))),
    h("div", { class: "row" }, button("Try again", () => begin(plan), "primary"), video && button("Use audio only", () => { saveSettings({ video: false }); begin(plan); }), button("Back", () => showTopic(plan), "quiet"))));
}

/** Counts down in real time. Calls draw(secondsLeft) and resolves at zero or when finish() is called. */
function countdown(seconds, draw) {
  let finish;
  const promise = new Promise((resolve) => {
    const end = performance.now() + seconds * 1000;
    const timer = setInterval(tick, 200);
    finish = () => { clearInterval(timer); resolve(); };
    function tick() { const left = (end - performance.now()) / 1000; draw(Math.max(0, left)); if (left <= 0) finish(); }
    tick();
  });
  return { promise, finish };
}

async function prepare(plan, stream) {
  const { prep } = getSettings();
  if (!prep) return true;
  let go = true;
  const timer = h("p", { class: "timer", role: "timer" });
  show(h("section", { class: "stage" }, h("p", { class: "eyebrow" }, "Get ready"), timer, h("h1", { class: "topic-text small" }, plan.topic.text), helpers(plan),
    h("div", { class: "row" }, button("Start speaking now", () => count.finish(), "primary"), button("Cancel", () => { go = false; count.finish(); }, "quiet"))));
  const count = countdown(prep, (left) => { timer.textContent = clock(Math.ceil(left)); });
  await count.promise;
  return go;
}

// ---------- 3. speak ----------
async function speak(plan, stream, live) {
  const { minutes, video } = getSettings(), total = minutes * 60;
  const timer = h("p", { class: "timer", role: "timer" }), bar = h("progress", { max: total, value: 0, "aria-label": "Time used" }), level = h("div", { class: "level", "aria-hidden": "true" }, h("i"));
  const preview = video && h("video", { class: "preview", muted: true, autoplay: true, playsInline: true });
  let cancelled = false;
  show(h("section", { class: "stage talking" }, h("p", { class: "eyebrow recording" }, "Recording"), timer, bar, level, h("p", { class: "reminder" }, "Pause instead of filling"), preview,
    h("h1", { class: "topic-text small" }, plan.topic.text), h("ol", { class: "steps" }, STRUCTURES[plan.topic.structure].map((s) => h("li", {}, s))),
    h("p", { class: "muted" }, plan.targets.map((t) => t.word).join("  ·  ")),
    h("div", { class: "row" }, button("Finish early", () => count.finish()), button("Discard", () => { cancelled = true; count.finish(); }, "quiet"))));
  if (preview) preview.srcObject = stream;

  const stopLevel = showLevel(stream, level.firstChild);
  const lock = await navigator.wakeLock?.request("screen").catch(() => null); // keeps phones awake
  const recorder = new Recorder(stream, video);
  let transcript = null;
  if (live) try { transcript = new LiveTranscript(); } catch (error) { console.warn(error); }
  recorder.start();
  const began = performance.now();
  const count = countdown(total, (left) => { timer.textContent = clock(Math.ceil(left)); bar.value = total - left; });
  stream.getAudioTracks()[0].onended = () => count.finish(); // microphone unplugged or taken by a call
  await count.promise;
  const seconds = Math.min(total, (performance.now() - began) / 1000);

  show(h("section", { class: "center" }, h("h1", {}, "Saving your talk…")));
  const [{ recording, sound }, liveWords] = await Promise.all([recorder.stop(), transcript?.stop()]);
  stopLevel(); lock?.release().catch(() => {});
  if (cancelled) return leave();

  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const session = { id, date: new Date().toISOString(), talkId: plan.talkId ?? id, round: plan.round ?? 1, topic: plan.topic, targets: plan.targets, seconds: Math.round(seconds), video };
  await saveSafely(session, { recording, clips: [] }); // saved before analysis, so it cannot be lost
  await finishSession(session, recording, sound, live ? (liveWords ?? []) : null);
}

/** Moves the level bar with your voice, to show that the microphone hears you. */
function showLevel(stream, el) {
  let on = true;
  try {
    const context = new (window.AudioContext ?? window.webkitAudioContext)(), meter = context.createAnalyser(), data = new Uint8Array(512);
    context.createMediaStreamSource(stream).connect(meter);
    (function draw() {
      if (!on) return void context.close();
      meter.getByteTimeDomainData(data);
      let sum = 0; for (const v of data) sum += (v - 128) ** 2;
      el.style.transform = `scaleX(${Math.min(1, Math.sqrt(sum / data.length) / 28)})`;
      requestAnimationFrame(draw);
    })();
  } catch { /* the meter is only decoration */ }
  return () => { on = false; };
}

/** Saves, and offers the file instead if the browser is out of space. */
async function saveSafely(session, media) {
  try { await saveSession(session, media); return true; } catch (error) {
    console.error(error);
    const box = h("div", { class: "warning floating", role: "alert" }, h("p", {}, "This talk could not be saved, probably because storage is full. Download it now if you want to keep it."),
      h("div", { class: "row" }, button("Download recording", () => download(media.recording, fileName(session, media.recording))), button("Close", () => box.remove(), "quiet")));
    document.body.append(box);
    return false;
  }
}
export function fileName(session, blob) {
  const type = blob.type, end = type.includes("mp4") ? (session.video ? "mp4" : "m4a") : type.includes("ogg") ? "ogg" : "webm";
  return `${session.date.slice(0, 10)} ${session.topic.text.replace(/[^\p{L}\p{N} ]/gu, "").slice(0, 50).trim()}.${end}`;
}

// ---------- 4. analyse ----------
/** liveWords: null to use the speech model, or the words heard by the browser's live recognition. */
export async function finishSession(session, recording, sound, liveWords = null) {
  setBusy(true);
  const status = h("p", { role: "status" }, "Reading the recording…"), bar = h("progress", { max: 1 });
  show(h("section", { class: "center" }, h("h1", {}, "Listening back"), status, bar));
  let audio = null, listened = null, words = null, method = "none";
  try { audio = await toSamples(sound); } catch (error) { console.warn("Could not read the recording:", error); }
  if (audio) {
    listened = await speechModel.listen(audio).catch(() => null);
    if (liveWords === null) {
      const stop = speechModel.watch((m) => { if (m.state === "loading") { status.textContent = progressText(m); bar.value = m.progress.stage === "download" ? m.progress.value : 1; } });
      try {
        words = await speechModel.transcribe(audio, (value) => { status.textContent = "Writing down every word, including the ums…"; bar.value = value; });
        method = "model";
      } catch (error) { console.warn("Transcription:", error); }
      stop();
    }
  }
  if (liveWords?.length) { words = liveWords; method = "browser"; }
  await complete(session, { recording, audio, listened, words, method });
}

async function complete(session, { recording, audio, listened, words, method, manual = null }) {
  const result = analyse({ words, listened, seconds: session.seconds, topic: session.topic, targets: session.targets, fillerList: getSettings().fillers, manual });
  Object.assign(session, result, { words, method, regions: listened?.regions ?? [] });
  const clips = audio ? makeClips(audio, result.fillers, words) : [];
  await saveSafely(session, { recording, clips });
  setBusy(false);

  // The last resort: count by hand, only when both kinds of transcription failed.
  const count = method === "none" && !manual ? (marks) => complete(session, { recording, audio, listened, words: null, method, manual: marks }) : null;
  await showResults(session, { clips, recording, count, fresh: true });
}

// ---------- 5 and 6. results, clips, one focus, next round ----------
export async function showResults(session, { clips, recording, count = null, fresh = false } = {}) {
  const all = await listSessions();
  const earlier = all.filter((s) => s.talkId === session.talkId && s.round < session.round && s.metrics).at(-1);
  const nextRound = Math.max(...all.filter((s) => s.talkId === session.talkId).map((s) => s.round), session.round) + 1;
  const { autoClips } = getSettings();
  const refresher = fresh ? await getRefresher(all, session) : null;
  const player = refresher
    ? clipPlayer(refresher, { title: "A quick refresher", intro: "Your fillers have gone up three sessions in a row. Here are some recent ones, to help you notice them again.", auto: true })
    : clips?.length ? clipPlayer(clips, { title: "Hear your fillers", intro: "Noticing them is the first step to dropping them.", auto: fresh && autoClips }) : null;
  show(resultsView({ session, earlier, player, recording, count,
    again: () => { player?.stop(); showTopic({ topic: session.topic, targets: session.targets, talkId: session.talkId, round: nextRound, focus: session.focus }); } }));
}

/** Recent clips, when fillers per minute has gone up three first rounds in a row. */
async function getRefresher(all, session) {
  const firsts = all.filter((s) => s.round === 1 && s.metrics && !s.metrics.tooShort && s.method !== "none");
  if (session.round !== 1 || firsts.at(-1)?.id !== session.id || !isRising(firsts.map((s) => s.metrics.fillersPerMinute))) return null;
  const media = await Promise.all(firsts.slice(-3).map((s) => getMedia(s.id)));
  const clips = media.flatMap((m) => (m?.clips ?? []).slice(0, 2));
  return clips.length ? clips : null;
}

