// Runs the Whisper speech model: 16 kHz sound in, words with times out.
// `ort` is ONNX Runtime, passed in so the same code runs in the browser and in tests.
import { RATE, loudness, speechRegions, splitAtQuiet } from "./audio-features.js";

const WINDOW = 30 * RATE;
const MAX_TOKENS = 220;

// Set up to keep hesitations: "um" and "uh" get a small head start over silence or a tidy word.
const KEEP = /^\s?(um+|uh+|uhm|erm?|hmm*|mm+)$/i;
export const KEEP_BONUS = 0.5;

export class Whisper {
  /** size: { layers, heads, start, end } where start and end are the model's control tokens. */
  constructor(ort, encoder, decoder, tokensText, size) {
    Object.assign(this, { ort, encoder, decoder }, size);
    const END = this.end;
    this.vocab = [];
    for (const line of tokensText.split("\n")) {
      const [b64, id] = line.split(" ");
      if (id) this.vocab[+id] = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    }
    const text = new TextDecoder();
    const all = this.vocab.map((bytes) => text.decode(bytes));
    this.keep = all.flatMap((t, i) => (i < END && KEEP.test(t) ? [i] : []));
    // Never write sound-effect symbols such as music notes or brackets.
    this.ban = all.flatMap((t, i) => (i < END && /[♪♫\[\]{}<>()#*@^_|~\\/=+]/.test(t) ? [i] : []));
  }

  /** Transcribes a whole recording in pieces of up to 28 seconds. */
  async transcribe(audio, { onProgress = () => {}, keepBonus = KEEP_BONUS } = {}) {
    const sound = loudness(audio), regions = speechRegions(sound), words = [];
    const pieces = splitAtQuiet(audio, sound);
    for (const [i, [from, to]] of pieces.entries()) {
      // Skip silent pieces: speech models invent text when nobody is speaking.
      if (regions.some(([a, b]) => b > from && a < to)) {
        const piece = audio.subarray(from * RATE, to * RATE);
        for (const w of await this.piece(piece, keepBonus)) {
          words.push(fitToSound({ ...w, start: w.start + from, end: Math.min(to, w.end + from) }, sound));
        }
      }
      onProgress((i + 1) / pieces.length);
    }
    return words;
  }

  async piece(audio, keepBonus) {
    const { Tensor } = this.ort, END = this.end;
    const input = new Float32Array(WINDOW); input.set(audio.subarray(0, WINDOW));
    // Bring quiet recordings up to a normal level.
    let peak = 0; for (const v of input) peak = Math.max(peak, Math.abs(v));
    if (peak > 0.001 && peak < 0.5) for (let i = 0; i < input.length; i++) input[i] *= 0.5 / peak;

    const cross = await this.encoder.run({ audio: new Tensor("float32", input, [1, 1, WINDOW]) });
    let past = { past_k: new Tensor("float32", new Float32Array(0), [this.layers, this.heads, 0, 64]), past_v: new Tensor("float32", new Float32Array(0), [this.layers, this.heads, 0, 64]) };
    const frames = Math.min(1500, Math.ceil(audio.length / 320)); // 20 ms per frame
    const tokens = [], attention = [], sure = [];
    let next = this.start;
    while (tokens.length < MAX_TOKENS) {
      const out = await this.decoder.run({
        tokens: new Tensor("int64", BigInt64Array.from(next, BigInt), [1, next.length]),
        ...past, cross_k: cross.cross_k, cross_v: cross.cross_v,
      });
      const scores = out.logits.data;
      for (const id of this.ban) scores[id] = -Infinity;
      const total = sumOfExp(scores); // before the head start for "um", so it does not distort how sure the model is
      for (const id of this.keep) scores[id] += keepBonus;
      let best = END;
      for (let id = 0; id < END; id++) if (scores[id] > scores[best]) best = id;
      attention.push(lastRow(out.attention, frames)); // where the model was listening
      if (best === END) break;
      tokens.push(best);
      const loop = repeatedTail(tokens);
      if (loop) { tokens.splice(-loop); attention.splice(-loop); break; }
      sure.push(Math.exp(scores[best] - (this.keep.includes(best) ? keepBonus : 0) - total));
      next = [best];
      past = { past_k: out.new_k, past_v: out.new_v };
    }
    if (!tokens.length) return [];
    const starts = alignToSound(attention, frames).map((f) => f / 50);
    while (starts.length <= tokens.length) starts.push(frames / 50);
    return this.toWords(tokens, starts, sure);
  }

  /** Joins word pieces ("speak" + "ing") and attaches punctuation to the word before.
   *  `clear` is how sure the model was of the word's least certain piece, from 0 to 1. */
  toWords(tokens, starts, sure) {
    const decoder = new TextDecoder(), words = [];
    let bytes = [], from = 0;
    tokens.forEach((id, i) => {
      if (!bytes.length) from = i;
      bytes.push(...this.vocab[id]);
      const text = decoder.decode(Uint8Array.from(bytes));
      if (text.includes("\ufffd") && i < tokens.length - 1) return; // letter split over two tokens
      bytes = [];
      const clear = Math.min(...sure.slice(from, i + 1));
      const last = words[words.length - 1];
      if (last && (!text.startsWith(" ") || !/[a-z0-9]/i.test(text))) {
        last.text += text.trim();
        if (/[a-z0-9]/i.test(text)) last.clear = Math.min(last.clear, clear);
        if (/[a-z0-9]/i.test(text)) last.end = starts[i + 1];
      } else words.push({ text: text.trim(), start: starts[from], end: starts[i + 1], clear });
    });
    return words.filter((w) => /[a-z0-9]/i.test(w.text));
  }
}

/** Logarithm of the sum of e^score, used to turn a score into a probability. */
function sumOfExp(scores) {
  let top = -Infinity, sum = 0;
  for (const v of scores) if (v > top) top = v;
  for (const v of scores) sum += Math.exp(v - top);
  return top + Math.log(sum);
}

/** Average attention of the chosen heads for the newest token. */
function lastRow({ data, dims }, frames) {
  const [, heads, n, width] = dims, rows = [];
  for (let h = 0; h < heads; h++) {
    const at = (h * n + n - 1) * width;
    const row = data.slice(at, at + frames), out = new Float32Array(frames);
    for (let i = 0; i < frames; i++) { // median of 7 removes spikes
      const near = []; for (let k = i - 3; k <= i + 3; k++) near.push(row[Math.min(frames - 1, Math.max(0, k))]);
      out[i] = near.sort((a, b) => a - b)[3];
    }
    rows.push(out);
  }
  return rows;
}

/** Finds the best left-to-right match between tokens and sound (dynamic time warping). */
function alignToSound(attention, frames) {
  const rows = attention.length, heads = attention[0].length;
  const cost = Array.from({ length: rows }, () => new Float32Array(frames));
  for (let h = 0; h < heads; h++) for (let f = 0; f < frames; f++) {
    let mean = 0, sq = 0;
    for (let r = 0; r < rows; r++) mean += attention[r][h][f] / rows;
    for (let r = 0; r < rows; r++) sq += (attention[r][h][f] - mean) ** 2 / rows;
    const sd = Math.sqrt(sq) || 1;
    for (let r = 0; r < rows; r++) cost[r][f] -= (attention[r][h][f] - mean) / sd / heads;
  }
  const total = Array.from({ length: rows }, () => new Float32Array(frames).fill(Infinity));
  const step = Array.from({ length: rows }, () => new Uint8Array(frames));
  for (let r = 0; r < rows; r++) for (let f = 0; f < frames; f++) {
    if (!r && !f) { total[0][0] = cost[0][0]; continue; }
    const both = r && f ? total[r - 1][f - 1] : Infinity, up = r ? total[r - 1][f] : Infinity, left = f ? total[r][f - 1] : Infinity;
    const m = Math.min(both, up, left);
    step[r][f] = m === both ? 0 : m === up ? 1 : 2;
    total[r][f] = m + cost[r][f];
  }
  const starts = new Array(rows).fill(0);
  for (let r = rows - 1, f = frames - 1; r > 0 || f > 0;) {
    starts[r] = f;
    const s = step[r][f];
    if (s !== 2) r--;
    if (s !== 1) f--;
  }
  return starts;
}

/** Length of a phrase the model is stuck repeating, or 0. */
function repeatedTail(t) {
  for (let size = 1; size <= 12; size++) {
    const times = size === 1 ? 8 : 4;
    if (t.length < size * times) continue;
    let same = true;
    for (let i = 1; i <= size * (times - 1) && same; i++) same = t[t.length - i] === t[t.length - i - size];
    if (same) return size * (times - 1);
  }
  return 0;
}

/** The model's word times include nearby silence. Trim them to where there is sound. */
function fitToSound(word, { db, threshold }) {
  let a = Math.round(word.start * 100), b = Math.round(word.end * 100);
  while (a < b - 8 && db[a] < threshold) a++;
  while (b > a + 8 && !(db[b - 1] >= threshold)) b--;
  return { ...word, start: a / 100, end: b / 100 };
}
