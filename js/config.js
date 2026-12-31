// Change the app's name here. It is the only place you need to edit.
export const APP_NAME = "Umbelievable";
export const APP_TAGLINE = "Speaking practice for everyday life";

// Every browser storage name starts with this, so the app never touches data from other sites
// that share your github.io address.
export const PREFIX = "speaking-practice-";

// The speech model's weights come from this public file, once, and are then kept in the browser.
// The long code pins one exact version, because the files in model/ are matched to it.
export const MODEL = {
  name: "pitchperfect-whisper-tiny-verbatim",
  url: "https://huggingface.co/alexcsl10/pitchperfect-whisper-tiny-verbatim/resolve/0a5cb747bcd0867a3672fb18f43799a034311fcb/transformers/model.safetensors",
  megabytes: 151,
  // Size and control tokens of this model (start, English, transcribe, no timestamps).
  size: { layers: 4, heads: 6, start: [50258, 50259, 50359, 50363], end: 50257 },
};

// "um" and "uh" as well as everyday filler words. You can edit the list in Settings.
export const DEFAULT_FILLERS = ["um", "uh", "like", "you know", "basically", "actually", "kind of", "so"];

export const DEFAULT_SETTINGS = {
  minutes: 2,
  prep: 15,
  video: false,
  theme: "light", // or "dark"
  autoClips: true,
  fillers: DEFAULT_FILLERS,
};

export const LONG_PAUSE_SECONDS = 2; // shorter pauses are good for you, so they are not flagged
export const MAX_CLIPS = 5;
