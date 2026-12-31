// All saved talks: play, read, download, delete.
import { listSessions, getMedia, deleteSession, storageSpace } from "./storage.js";
import { finishSession, showResults, storageWarning, fileName } from "./practice.js";
import { talkStrip } from "./strip.js";
import { h, show, button, download, dayTime, clock, megabytes, confirmBox, toast } from "./ui.js";

export async function showLibrary() {
  const sessions = (await listSessions()).reverse(), { usage } = await storageSpace();
  show(h("h1", {}, "Library"), await storageWarning(),
    sessions.length ? h("p", { class: "muted" }, `${sessions.length} ${sessions.length === 1 ? "talk" : "talks"} on this device, using about ${megabytes(usage)} including the speech model.`)
      : h("p", {}, "Each talk you record is saved here, on this device. ", h("a", { href: "#practice" }, "Record your first one"), "."),
    h("ul", { class: "library" }, sessions.map(card)));
}

function card(session) {
  const m = session.metrics, holder = h("div", { class: "player" });
  let url = null;
  const play = async () => {
    const media = await getMedia(session.id);
    if (!media?.recording) return toast("This recording is missing.");
    url = URL.createObjectURL(media.recording);
    const player = h(session.video ? "video" : "audio", { controls: true, autoplay: true, playsInline: true, src: url });
    // Some browsers save recordings without a length. Jumping far ahead makes them work it out.
    player.addEventListener("loadedmetadata", () => {
      if (Number.isFinite(player.duration)) return;
      player.addEventListener("durationchange", () => { player.currentTime = 0; player.play().catch(() => {}); }, { once: true });
      player.currentTime = 1e7;
    }, { once: true });
    holder.replaceChildren(player);
  };
  const row = h("li", {},
    h("div", { class: "between" }, h("div", {}, h("h2", {}, session.topic.text), h("p", { class: "muted" }, `${dayTime(session.date)}, ${clock(session.seconds)} long${session.round > 1 ? `, round ${session.round}` : ""}${session.video ? ", video" : ""}`)),
      h("div", { class: "score" }, h("strong", {}, m?.score ?? "–"), h("small", {}, "score"))),
    m ? h("p", {}, session.method === "none" && !session.fillers.length ? "No filler count" : `${m.fillersPerMinute} fillers per minute`, m.wordsPerMinute !== null && `, ${m.wordsPerMinute} words per minute`) : h("p", {}, "Not analysed yet."),
    m && talkStrip(session, true),
    holder,
    h("div", { class: "row" }, button("Play", play),
      m ? button("See results", async () => showResults(session, (await getMedia(session.id)) ?? {}))
        : button("Analyse now", async () => { const media = await getMedia(session.id); if (media?.recording) finishSession(session, media.recording, media.recording); }),
      button("Download", async () => { const media = await getMedia(session.id); if (media?.recording) download(media.recording, fileName(session, media.recording)); }),
      button("Delete", async () => {
        if (!(await confirmBox("Delete this talk?", "This removes the recording, transcript and scores. You can't undo it.", "Delete"))) return;
        await deleteSession(session.id);
        if (url) URL.revokeObjectURL(url);
        showLibrary();
      }, "quiet")));
  return row;
}
