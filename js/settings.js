// Settings, filler list, backup, and the research behind the method.
import { DEFAULT_FILLERS, MODEL } from "./config.js";
import { getSettings, saveSettings, exportAll, importAll, storageSpace, listSessions } from "./storage.js";
import { speechModel } from "./transcriber.js";
import { h, show, button, download, megabytes, toast } from "./ui.js";

const RESEARCH = [
  ["Hear your own fillers", "In a 2017 study, four students learned to notice their filled pauses and extra “like”s. All four used fewer, and all needed a refresher later. So the app plays you your own clips, and plays recent ones again if your count rises.", "https://pubmed.ncbi.nlm.nih.gov/27766654/", "Study in the Journal of Applied Behavior Analysis"],
  ["Give the same talk again", "Studies of language learners compare repeating a talk with switching topics, and link repetition to more fluent speech. So the app offers a second round.", "https://www.lrdc.pitt.edu/perfettilab/pubpdfs/de%20Jong%20Language%20Learning.pdf", "De Jong and Perfetti, Language Learning"],
  ["Over-enunciate on purpose", "In a 2013 study, 12 people read sentences in different ways. Listeners in a noisy background understood them best when they were told to over-enunciate, more than when they were told to speak clearly. So that is the tip when many of your words are hard to make out.", "https://pmc.ncbi.nlm.nih.gov/articles/PMC5564316/", "Lam and Tjaden, Journal of Speech, Language, and Hearing Research"],
];

export async function showSettings() {
  window.applyTheme(); // an imported backup may have changed it
  const { usage, quota } = await storageSpace(), talks = (await listSessions()).length, s = getSettings();
  const list = h("ul", { class: "removable" }), status = h("p", { role: "status", class: "muted" });
  const draw = () => {
    const { fillers } = getSettings();
    list.replaceChildren(...fillers.map((f) => h("li", {}, h("button", { type: "button", "aria-label": `Remove ${f}`, onclick: () => { saveSettings({ fillers: fillers.filter((x) => x !== f) }); draw(); } }, f, h("span", { "aria-hidden": "true" }, " ×")))));
  };
  draw();
  const entry = h("input", { "aria-label": "Add a filler", placeholder: "Add a word or phrase", maxlength: "40", autocomplete: "off" });
  const model = h("p", { role: "status" });
  const stop = speechModel.watch((m) => {
    if (!model.isConnected && model.textContent) return stop?.();
    model.textContent = { idle: m.downloadedBefore ? "Downloaded. It starts when you begin a session." : `Not downloaded yet (${MODEL.megabytes} MB, once).`, loading: `Loading, ${Math.round(m.progress.value * 100)}%`, ready: "Ready on this device.", failed: `Could not start: ${m.error?.message ?? "unknown reason"}` }[m.state];
  });
  const file = h("input", { type: "file", hidden: true, onchange: async () => {
    if (!file.files[0]) return;
    status.textContent = "Importing…";
    try { const { added, skipped } = await importAll(file.files[0]); await showSettings(); toast(`Added ${added} ${added === 1 ? "talk" : "talks"}.${skipped ? ` ${skipped} already here.` : ""}`); }
    catch (error) { status.textContent = error.name === "QuotaExceededError" ? "There is not enough space to import everything. Free some space and import the same file again to continue." : error.message; }
    file.value = "";
  } });

  show(h("div", { class: "settings" }, h("h1", {}, "Settings"),
    h("section", {}, h("h2", {}, "Fillers to count"), h("p", { class: "muted" }, "“Like”, “so”, “you know”, “kind of” and “actually” count only when they seem to be used as fillers. Words you add are counted every time. Select a word to remove it."), list,
      h("form", { class: "own", onsubmit: (e) => { e.preventDefault(); const f = entry.value.trim().toLowerCase(), { fillers } = getSettings(); if (f && !fillers.includes(f)) saveSettings({ fillers: [...fillers, f] }); entry.value = ""; draw(); } }, entry, h("button", { class: "button" }, "Add")),
      button("Restore the original list", () => { saveSettings({ fillers: DEFAULT_FILLERS }); draw(); }, "quiet")),
    h("section", {}, h("h2", {}, "After each talk"), h("label", { class: "check" }, h("input", { type: "checkbox", checked: s.autoClips, onchange: (e) => saveSettings({ autoClips: e.target.checked }) }), "Play my filler clips automatically")),
    h("section", {}, h("h2", {}, "Your data"),
      h("p", {}, `${talks} ${talks === 1 ? "talk" : "talks"} on this device. Storage in use: ${megabytes(usage)}${quota ? ` of about ${megabytes(quota)}` : ""}.`),
      h("p", { class: "muted" }, "Everything stays in this browser. Clearing your browser data deletes it, so export a backup now and then."),
      h("div", { class: "row" },
        button("Export my data", async () => { status.textContent = "Preparing your file…"; try { download(await exportAll(), `speaking-practice-backup-${new Date().toISOString().slice(0, 10)}.backup`); status.textContent = "Your backup includes all recordings, transcripts and scores."; } catch (error) { status.textContent = `The export failed: ${error.message}`; } }),
        button("Import my data", () => file.click()), file), status),
    h("section", {}, h("h2", {}, "Speech model"), model, h("p", { class: "muted" }, "This writes down what you say. It runs on your device, so your voice isn't uploaded.")),
    h("section", {}, h("h2", {}, "The research behind it"), RESEARCH.map(([title, text, url, source]) => [h("h3", {}, title), h("p", {}, text, " ", h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, source), ".")]))));
}
