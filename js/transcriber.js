// The one place that decides how speech becomes text:
// 1. the speech model on this device, 2. the browser's live recognition, 3. counting by hand.
import { readSmall, writeSmall } from "./storage.js";

class SpeechModel {
  state = "idle"; // idle, loading, ready, failed
  progress = { stage: "download", value: 0 };
  #worker = null; #jobs = new Map(); #next = 1; #loading = null; #watchers = new Set();

  /** Calls back whenever the state or the download progress changes. Returns a function that stops it. */
  watch(callback) { this.#watchers.add(callback); callback(this); return () => this.#watchers.delete(callback); }
  #tell() { for (const w of this.#watchers) w(this); }

  #send(type, audio, onProgress) {
    if (!this.#worker) {
      this.#worker = new Worker(new URL("./speech-worker.js", import.meta.url), { type: "module" });
      this.#worker.onmessage = ({ data }) => {
        const job = this.#jobs.get(data.id);
        if (!job) return;
        if (data.type === "progress") return job.onProgress?.(data);
        this.#jobs.delete(data.id);
        data.type === "done" ? job.resolve(data.result) : job.reject(new Error(data.message));
      };
      // Runs if the browser ends the worker, for example when memory runs out.
      this.#worker.onerror = (e) => { e.preventDefault?.(); this.#stop(new Error(e.message || "The speech model stopped")); };
    }
    const id = this.#next++;
    return new Promise((resolve, reject) => {
      this.#jobs.set(id, { resolve, reject, onProgress });
      this.#worker.postMessage({ id, type, audio });
    });
  }
  #stop(error) {
    this.#worker?.terminate(); this.#worker = null;
    for (const job of this.#jobs.values()) job.reject(error);
    this.#jobs.clear();
  }

  /** Downloads (first time only) and starts the model. Safe to call many times. */
  prepare() {
    if (this.state === "ready") return Promise.resolve(true);
    this.#loading ??= (async () => {
      this.state = "loading"; this.error = null; this.progress = { stage: "download", value: 0 }; this.#tell();
      try {
        await this.#send("load", undefined, ({ stage, value }) => { this.progress = { stage, value }; this.#tell(); });
        this.state = "ready"; writeSmall("model-downloaded", true);
      } catch (error) {
        console.warn("Speech model:", error); this.state = "failed"; this.error = error;
      }
      this.#loading = null; this.#tell();
      return this.state === "ready";
    })();
    return this.#loading;
  }
  async transcribe(audio, onProgress) {
    if (!(await this.prepare())) throw this.error;
    try {
      // Normal speed is a few seconds per minute. Give slow phones plenty of time, but never hang.
      return await withLimit(this.#send("transcribe", audio, (p) => p.stage === "transcribe" && onProgress?.(p.value)), 60000 + (audio.length / 16000) * 4000);
    } catch (error) {
      this.#stop(error); this.state = "failed"; this.error = error; this.#tell();
      throw error;
    }
  }
  /** Pauses and steady hums. Works even when the speech model does not. */
  listen(audio) { return this.#send("listen", audio); }
  get downloadedBefore() { return readSmall("model-downloaded", false); }
}
export const speechModel = new SpeechModel();

function withLimit(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise((_, no) => { timer = setTimeout(() => no(new Error("The speech model took too long")), ms); })]).finally(() => clearTimeout(timer));
}

// ---------- fallback: live recognition built into the browser ----------
const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
export const liveAvailable = () => Boolean(Recognition);

export class LiveTranscript {
  words = []; #on = true; #restarts = 0;
  constructor() {
    const r = (this.recognition = new Recognition());
    r.lang = "en-US"; r.continuous = true; r.interimResults = false;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) {
        // The browser gives no word times, so these words are saved without them.
        this.words.push(...e.results[i][0].transcript.trim().split(/\s+/).filter(Boolean).map((text) => ({ text })));
      }
    };
    r.onerror = (e) => { if (["not-allowed", "service-not-allowed", "audio-capture", "language-not-supported"].includes(e.error)) this.#on = false; };
    r.onend = () => { // browsers stop listening after a pause, so start again
      this.done?.();
      if (this.#on && this.#restarts++ < 60) setTimeout(() => { try { this.#on && r.start(); } catch { /* already running */ } }, 150);
    };
    r.start();
  }
  /** Stops and returns the words, waiting briefly for the last sentence. */
  async stop() {
    this.#on = false;
    const ended = new Promise((resolve) => { this.done = resolve; setTimeout(resolve, 2500); });
    try { this.recognition.stop(); } catch { /* not running */ }
    await ended;
    return this.words;
  }
}
