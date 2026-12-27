// ALL saving and loading happens in this file.
// To add online sync later, keep these function names and change what is inside them.
import { PREFIX, DEFAULT_SETTINGS } from "./config.js";

const DB_NAME = PREFIX + "db", VERSION = 1;
let opening = null;

function db() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, VERSION);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("sessions", { keyPath: "id" }); // topic, scores, transcript
      request.result.createObjectStore("media", { keyPath: "id" });    // recording and filler clips
    };
    request.onsuccess = () => { request.result.onversionchange = () => request.result.close(); resolve(request.result); };
    request.onerror = () => { opening = null; reject(request.error); };
  });
  return opening;
}

/** Runs one database transaction and waits until it is safely finished. */
async function run(mode, work) {
  const tx = (await db()).transaction(["sessions", "media"], mode);
  return new Promise((resolve, reject) => {
    let result;
    const keep = (request) => { request.onsuccess = () => { result = request.result; }; };
    tx.oncomplete = () => resolve(result);
    tx.onabort = tx.onerror = () => reject(tx.error ?? new Error("Saving failed"));
    work(tx.objectStore("sessions"), tx.objectStore("media"), keep);
  });
}

// ---------- sessions ----------
/** media: { recording: Blob, clips: [{ blob, type, text }] } */
export const saveSession = (session, media) => run("readwrite", (sessions, store) => {
  sessions.put(session);
  if (media) store.put({ ...media, id: session.id });
});
export const getMedia = (id) => run("readonly", (_, store, keep) => keep(store.get(id)));
export const deleteSession = (id) => run("readwrite", (sessions, store) => { sessions.delete(id); store.delete(id); });
/** All sessions, oldest first, without the large recordings. */
export async function listSessions() {
  const all = await run("readonly", (sessions, _, keep) => keep(sessions.getAll()));
  return all.sort((a, b) => a.date.localeCompare(b.date));
}

// ---------- small settings ----------
export function readSmall(name, fallback) {
  try { return JSON.parse(localStorage.getItem(PREFIX + name)) ?? fallback; } catch { return fallback; }
}
export function writeSmall(name, value) {
  try { localStorage.setItem(PREFIX + name, JSON.stringify(value)); } catch { /* private mode: carry on */ }
}
export const getSettings = () => ({ ...DEFAULT_SETTINGS, ...readSmall("settings", {}) });
export const saveSettings = (changes) => { const s = { ...getSettings(), ...changes }; writeSmall("settings", s); return s; };

// ---------- space ----------
/** How full the browser's storage is. `low` is true when it is time to warn. */
export async function storageSpace() {
  const { usage = 0, quota = 0 } = (await navigator.storage?.estimate?.().catch(() => null)) ?? {};
  const free = quota - usage;
  return { usage, quota, free, low: quota > 0 && (free < 250e6 || usage / quota > 0.85) };
}
/** Asks the browser not to clear the recordings on its own. */
export const keepStorage = () => navigator.storage?.persist?.().catch(() => false);

// ---------- backup ----------
// One file: a title line, the length of the description, the description (JSON), then all recordings.
const TITLE = "speaking-practice-backup-1\n";

export async function exportAll() {
  const sessions = await listSessions(), parts = [], items = [];
  for (const session of sessions) {
    const media = await getMedia(session.id);
    const add = (blob) => { parts.push(blob); return { size: blob.size, type: blob.type }; };
    items.push({ session, recording: media?.recording ? add(media.recording) : null,
      clips: (media?.clips ?? []).map(({ blob, ...rest }) => ({ ...rest, file: add(blob) })) });
  }
  const about = new Blob([JSON.stringify({ created: new Date().toISOString(), settings: getSettings(), seen: readSmall("seen", []), items })]);
  return new Blob([TITLE, String(about.size).padStart(12, "0"), about, ...parts], { type: "application/octet-stream" });
}

/** Adds everything in a backup file. Sessions already here are left alone. */
export async function importAll(file) {
  const start = TITLE.length + 12;
  const head = await file.slice(0, start).text(), size = Number(head.slice(TITLE.length));
  if (!head.startsWith(TITLE) || !Number.isInteger(size)) throw new Error("This is not a backup file from this app.");
  let about;
  try { about = JSON.parse(await file.slice(start, start + size).text()); } catch { throw new Error("This backup file is damaged."); }
  const bytes = about.items.flatMap((i) => [i.recording, ...i.clips.map((c) => c.file)]).reduce((n, f) => n + (f?.size ?? 0), 0);
  if (start + size + bytes !== file.size) throw new Error("This backup file is incomplete. Try exporting it again.");

  const have = new Set((await listSessions()).map((s) => s.id));
  let at = start + size, added = 0;
  const take = (f) => { const piece = file.slice(at, at + f.size, f.type); at += f.size; return piece; };
  const copy = async (blob) => new Blob([await blob.arrayBuffer()], { type: blob.type }); // so it no longer depends on the file
  for (const { session, recording, clips } of about.items) {
    const media = { recording: recording && take(recording), clips: clips.map(({ file: f, ...rest }) => ({ ...rest, blob: take(f) })) };
    if (have.has(session.id)) continue;
    if (media.recording) media.recording = await copy(media.recording);
    for (const c of media.clips) c.blob = await copy(c.blob);
    await saveSession(session, media);
    added++;
  }
  saveSettings(about.settings ?? {});
  writeSmall("seen", [...new Set([...readSmall("seen", []), ...(about.seen ?? [])])]);
  return { added, skipped: about.items.length - added };
}
