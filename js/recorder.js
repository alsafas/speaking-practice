// Microphone, camera and recording.
import { RATE } from "./audio-features.js";

const pick = (types) => types.find((t) => window.MediaRecorder?.isTypeSupported(t)) ?? "";
const AUDIO = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];
const VIDEO = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/mp4", "video/webm"];

/** Opens the microphone (and camera). Noise suppression is off because it can erase a soft "um". */
export function openMic(video) {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    throw Object.assign(new Error("Recording is not available"), { name: window.isSecureContext ? "Unsupported" : "Insecure" });
  }
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true },
    video: video ? { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } } : false,
  });
}

export class Recorder {
  constructor(stream, video) {
    this.stream = stream;
    this.main = this.track(stream, video ? VIDEO : AUDIO, video ? { videoBitsPerSecond: 900000, audioBitsPerSecond: 96000 } : { audioBitsPerSecond: 96000 });
    // With video, also keep a sound-only copy: some browsers cannot read the sound back out of a video.
    if (video) try { this.sound = this.track(new MediaStream(stream.getAudioTracks()), AUDIO, { audioBitsPerSecond: 96000 }); } catch { /* use the video */ }
  }
  track(stream, types, options) {
    const recorder = new MediaRecorder(stream, { mimeType: pick(types), ...options }), parts = [];
    recorder.ondataavailable = (e) => e.data.size && parts.push(e.data);
    const finished = new Promise((resolve) => { recorder.onstop = () => resolve(new Blob(parts, { type: recorder.mimeType.split(";")[0] || types[0].split(";")[0] })); });
    return { recorder, finished };
  }
  start() { this.main.recorder.start(1000); this.sound?.recorder.start(1000); }
  /** Stops, switches the microphone off, and returns { recording, sound }. */
  async stop() {
    for (const t of [this.main, this.sound]) if (t && t.recorder.state !== "inactive") t.recorder.stop();
    const [recording, sound] = await Promise.all([this.main.finished, this.sound?.finished]);
    this.stream.getTracks().forEach((t) => t.stop());
    return { recording, sound: sound?.size ? sound : recording };
  }
}

/** Reads a recording back as 16 kHz mono samples. */
export async function toSamples(blob) {
  const context = new (window.OfflineAudioContext ?? window.webkitOfflineAudioContext)(1, RATE, RATE);
  const decoded = await context.decodeAudioData(await blob.arrayBuffer()); // also converts to 16 kHz
  if (decoded.numberOfChannels === 1) return decoded.getChannelData(0).slice();
  const a = decoded.getChannelData(0), b = decoded.getChannelData(1);
  return a.map((v, i) => (v + b[i]) / 2);
}

/** What to tell someone when the microphone does not open. */
export function micHelp(error, video) {
  const ua = navigator.userAgent, device = video ? "microphone or camera" : "microphone";
  const steps = /iPhone|iPad/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1)
    ? ["Tap the page settings button at the left of the address bar.", `Open Website Settings and set ${video ? "Microphone and Camera" : "Microphone"} to Allow.`, "If it is still blocked, open the Settings app, find your browser, and switch the microphone on there."]
    : /Android/.test(ua) ? ["Tap the icon at the left of the address bar.", `Open Permissions and allow the ${device}.`, "If it is still blocked, open Android Settings, Apps, your browser, Permissions, and allow the microphone."]
    : /Firefox/.test(ua) ? ["Click the crossed-out microphone at the left of the address bar.", "Remove the block.", "Press Try again and choose Allow."]
    : /Safari/.test(ua) && !/Chrome|Chromium|Edg/.test(ua) ? ["In the menu bar, choose Safari, then Settings for This Website.", `Set ${video ? "Microphone and Camera" : "Microphone"} to Allow.`, "Reload this page."]
    : ["Click the icon at the left of the address bar, next to the page address.", `Switch ${video ? "Microphone and Camera" : "Microphone"} on.`, "Press Try again. If it is still blocked, check your computer's own privacy settings for the browser."];
  switch (error.name) {
    case "NotAllowedError": case "SecurityError": return { title: `Your ${device} is blocked`, text: "The browser needs your permission before it can record. Your recordings are saved only on this device.", steps };
    case "NotFoundError": case "OverconstrainedError": return { title: `No ${device} found`, text: "", steps: ["Plug in or switch on a microphone or headset.", "Check that it is selected in your computer's sound settings.", "Press Try again."] };
    case "NotReadableError": case "AbortError": return { title: `Another app is using your ${device}`, text: "", steps: ["Close video calls and other recording apps.", "Unplug and reconnect the microphone if it is external.", "Press Try again."] };
    case "Insecure": return { title: "This address cannot use the microphone", text: "Browsers only allow recording on secure pages.", steps: ["Open the app at an address that starts with https://", "On your own computer, use http://localhost:8000 and not the file itself."] };
    default: return { title: "This browser cannot record", text: "", steps: ["Update your browser, or open this page in a current version of Chrome, Edge, Safari or Firefox."] };
  }
}
