// Plain signal checks on the recording. No speech model needed.
// Everything works on 16 kHz mono sound.
export const RATE = 16000;
const HOP = 160; // 10 ms

/** Loudness every 10 ms, plus the level that separates speech from silence. */
export function loudness(audio) {
  const n = Math.floor(audio.length / HOP);
  const db = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let j = i * HOP; j < (i + 1) * HOP; j++) sum += audio[j] * audio[j];
    db[i] = 10 * Math.log10(sum / HOP + 1e-10);
  }
  // Smooth over 50 ms so single clicks do not count as speech.
  const smooth = db.map((_, i) => {
    let s = 0, c = 0;
    for (let k = Math.max(0, i - 2); k <= Math.min(n - 1, i + 2); k++) { s += db[k]; c++; }
    return s / c;
  });
  const sorted = Float32Array.from(smooth).sort();
  const quiet = sorted[Math.floor(n * 0.1)] ?? -100;
  const loud = sorted[Math.floor(n * 0.95)] ?? -100;
  // A third of the way up from room noise to speech, but never below a very faint level.
  const threshold = Math.max(-60, quiet + Math.max(6, (loud - quiet) * 0.33));
  // Speech in a quiet room is 40 or more above the background. Under 20, noise hides parts of words.
  return { db: smooth, threshold, silent: loud < -58, noisy: loud - quiet < 20 };
}

/** Stretches of speech as [start, end] in seconds. Gaps under 0.25 s are joined. */
export function speechRegions({ db, threshold, silent }) {
  if (silent) return [];
  const out = [];
  for (let i = 0; i < db.length; i++) {
    if (db[i] < threshold) continue;
    const last = out[out.length - 1];
    if (last && i - last[1] <= 25) last[1] = i + 1;
    else out.push([i, i + 1]);
  }
  return out.filter(([a, b]) => b - a >= 8).map(([a, b]) => [a / 100, b / 100]);
}

/** Silences of at least `min` seconds between the first and last speech. */
export function longPauses(regions, min) {
  const out = [];
  for (let i = 1; i < regions.length; i++) {
    const start = regions[i - 1][1], end = regions[i][0];
    if (end - start >= min) out.push({ start, end });
  }
  return out;
}

/** Cuts a long recording at its quietest moments, so no word is split. */
export function splitAtQuiet(audio, { db }, maxSeconds = 28, minSeconds = 18) {
  const cuts = [0], total = Math.floor(audio.length / HOP);
  while (total - cuts[cuts.length - 1] > maxSeconds * 100) {
    const from = cuts[cuts.length - 1];
    let best = from + maxSeconds * 100, bestLevel = Infinity;
    for (let i = from + minSeconds * 100; i < from + maxSeconds * 100; i++) {
      let level = 0; // average over 200 ms
      for (let k = i - 10; k < i + 10; k++) level += db[k];
      if (level < bestLevel) { bestLevel = level; best = i; }
    }
    cuts.push(best);
  }
  cuts.push(total);
  return cuts.slice(1).map((end, i) => [cuts[i] / 100, end / 100]);
}

/**
 * Finds long, steady hums such as a drawn-out "ummm" or "uhhh":
 * voiced sound whose pitch and tone colour barely change.
 */
export function steadySounds(audio, { db, threshold }, minSeconds = 0.3) {
  // Work at 8 kHz: enough for pitch and vowel colour, and four times faster.
  const half = new Float32Array(audio.length >> 1);
  for (let i = 0; i < half.length; i++) half[i] = (audio[2 * i] + audio[2 * i + 1]) / 2;
  const W = 256, frames = Math.floor((half.length - W) / 80);
  const cos = [], sin = [], BANDS = 18;
  for (let b = 0; b < BANDS; b++) { // log-spaced probes from 150 to 3400 Hz
    const f = 150 * Math.pow(3400 / 150, b / (BANDS - 1));
    cos.push(Float32Array.from({ length: W }, (_, i) => Math.cos(2 * Math.PI * f * i / 8000) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / W))));
    sin.push(Float32Array.from({ length: W }, (_, i) => Math.sin(2 * Math.PI * f * i / 8000) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / W))));
  }
  const pitch = new Float32Array(frames), tone = new Array(frames);
  for (let f = 0; f < frames; f++) {
    if (db[f] < threshold + 2) continue;
    const at = f * 80;
    // Pitch: the delay at which the sound best repeats itself (70 to 350 Hz).
    let energy = 0; for (let i = 0; i < W - 115; i++) energy += half[at + i] ** 2;
    let best = 0, bestLag = 0;
    for (let lag = 23; lag < 115; lag++) {
      let c = 0, e = 0;
      for (let i = 0; i < W - 115; i++) { const v = half[at + i + lag]; c += half[at + i] * v; e += v * v; }
      const r = c / Math.sqrt(energy * e + 1e-12);
      if (r > best + 0.02) { best = r; bestLag = lag; }
    }
    if (best < 0.7) continue;
    pitch[f] = 8000 / bestLag;
    // Tone colour: loudness in 18 bands, relative to their average.
    const bands = new Float32Array(BANDS); let mean = 0;
    for (let b = 0; b < BANDS; b++) {
      let re = 0, im = 0;
      for (let i = 0; i < W; i++) { re += half[at + i] * cos[b][i]; im += half[at + i] * sin[b][i]; }
      bands[b] = Math.log10(re * re + im * im + 1e-9) * 10;
    }
    // Ignore bands far below the loudest one: they only hold room noise.
    const floor = Math.max(...bands) - 35;
    for (let b = 0; b < BANDS; b++) { bands[b] = Math.max(bands[b], floor); mean += bands[b] / BANDS; }
    tone[f] = bands.map((v) => v - mean);
  }
  const out = [];
  let start = -1;
  const steady = (f) => {
    if (f < 6 || f >= frames || !tone[f] || !tone[f - 6]) return false;
    if (Math.abs(Math.log2(pitch[f] / pitch[f - 6])) > 0.12) return false;
    let change = 0;
    for (let b = 0; b < BANDS; b++) change += Math.abs(tone[f][b] - tone[f - 6][b]) / BANDS;
    return change < 3.5;
  };
  for (let f = 0, miss = 0; f <= frames; f++) {
    if (steady(f)) { if (start < 0) start = f - 6; miss = 0; continue; }
    if (start >= 0 && (++miss > 2 || f === frames)) {
      const end = f - miss + 1;
      if (end - start >= minSeconds * 100) out.push({ start: start / 100, end: end / 100 });
      start = -1; miss = 0;
    }
  }
  return out;
}

/** A short piece of the recording as a WAV file, used for the filler clips. */
export function wavClip(audio, start, end) {
  const from = Math.max(0, Math.floor(start * RATE)), to = Math.min(audio.length, Math.ceil(end * RATE));
  const n = Math.max(0, to - from), view = new DataView(new ArrayBuffer(44 + n * 2));
  const text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF"); view.setUint32(4, 36 + n * 2, true); text(8, "WAVEfmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true); view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, "data"); view.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const fade = Math.min(1, i / 320, (n - i) / 320); // 20 ms fades avoid clicks
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, audio[from + i])) * fade * 32767, true);
  }
  return new Blob([view.buffer], { type: "audio/wav" });
}
