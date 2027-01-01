// Background thread for the speech model, so the page never freezes.
import * as ort from "../lib/ort.wasm.min.mjs";
import { Whisper } from "./whisper.js";
import { loudness, speechRegions, steadySounds } from "./audio-features.js";
import { MODEL, PREFIX } from "./config.js";

// Everything is loaded from this site. One thread means no special server headers are needed.
ort.env.wasm.wasmPaths = new URL("../lib/", import.meta.url).href;
ort.env.wasm.numThreads = 1;

const CACHE = PREFIX + "speech-model";
let whisper = null;

/** Gets the weights from this browser's cache, or downloads and caches them. */
async function getWeights(onProgress) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(MODEL.url);
  if (saved) return new Uint8Array(await saved.arrayBuffer());

  const response = await fetch(MODEL.url, { credentials: "omit", referrerPolicy: "no-referrer" });
  if (!response.ok) throw new Error(`The model host answered ${response.status}`);
  const total = +response.headers.get("content-length") || MODEL.megabytes * 1e6;
  const reader = response.body.getReader(), parts = [];
  let done = 0;
  for (;;) {
    const { value, done: finished } = await reader.read();
    if (finished) break;
    parts.push(value); done += value.length;
    onProgress(Math.min(1, done / total));
  }
  if (+response.headers.get("content-length") && done < total) throw new Error("The download was cut short");
  const file = new Blob(parts);
  // Forget older versions of the model, then keep this one. If storage is full, carry on without saving.
  for (const old of await cache.keys()) await cache.delete(old);
  await cache.put(MODEL.url, new Response(file)).catch(() => {});
  return new Uint8Array(await file.arrayBuffer());
}

async function load(id) {
  if (whisper) return;
  const say = (stage, value) => postMessage({ id, type: "progress", stage, value });
  const get = (name) => fetch(new URL(`../model/${name}`, import.meta.url)).then((r) => {
    if (!r.ok) throw new Error(`Missing file: model/${name}`);
    return r;
  });
  const [encoder, decoder, tokens] = await Promise.all([
    get("encoder.onnx").then((r) => r.arrayBuffer()), get("decoder.onnx").then((r) => r.arrayBuffer()), get("tokens.txt").then((r) => r.text()),
  ]);
  const weights = await getWeights((v) => say("download", v));
  say("start", 0);
  const options = { executionProviders: ["wasm"], externalData: [{ path: "model.safetensors", data: weights }] };
  const enc = await ort.InferenceSession.create(new Uint8Array(encoder), options);
  const dec = await ort.InferenceSession.create(new Uint8Array(decoder), options);
  const ready = new Whisper(ort, enc, dec, tokens, MODEL.size);
  // Half a second of near-silence proves that the model really runs on this device.
  await ready.piece(new Float32Array(8000).map(() => (Math.random() - 0.5) / 500), 0);
  whisper = ready;
}

onmessage = async ({ data: { id, type, audio } }) => {
  try {
    if (type === "load") {
      await load(id);
      postMessage({ id, type: "done" });
    } else if (type === "listen") { // sound checks only, no speech model
      const sound = loudness(audio);
      postMessage({ id, type: "done", result: { regions: speechRegions(sound), hums: steadySounds(audio, sound), noisy: sound.noisy } });
    } else if (type === "transcribe") {
      await load(id);
      const words = await whisper.transcribe(audio, { onProgress: (value) => postMessage({ id, type: "progress", stage: "transcribe", value }) });
      postMessage({ id, type: "done", result: words });
    }
  } catch (error) {
    postMessage({ id, type: "error", message: String(error?.message ?? error) });
  }
};
