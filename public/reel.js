// "The world in 60 seconds": today's ten photos as a vertical reel. 3s intro,
// ten photos of 5.2s, 5s outro. "Record video" captures just the reel with
// region capture (Chrome on a computer) and saves a .webm to post anywhere.
// The photos come from other sites, so they can't be drawn onto a canvas;
// recording the tab is what makes a video possible without a server.

const $ = (id) => document.getElementById(id);
const INTRO_MS = 3000;
const PHOTO_MS = 5200;
const OUTRO_MS = 5000;

let photos = [];
let timers = [];
let running = false;

const cssUrl = (u) => `url(${JSON.stringify(u)})`;
const niceDate = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" });
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function later(ms, fn) {
  timers.push(setTimeout(fn, ms));
}

function reset() {
  timers.forEach(clearTimeout);
  timers = [];
  $("intro").hidden = false;
  $("text").hidden = true;
  $("outro").hidden = true;
  $("slide").classList.remove("on");
  [...$("bars").children].forEach((b) => (b.className = ""));
}

function showPhoto(i) {
  const p = photos[i];
  $("intro").hidden = true;
  $("slide").classList.remove("on");
  void $("slide").offsetWidth;
  $("img").src = p.image;
  $("img").alt = p.title;
  $("bg").style.backgroundImage = cssUrl(p.image);
  $("slide").classList.add("on");
  $("tag").textContent = `${i + 1} · ${cap(p.category)}`;
  $("title").textContent = p.title;
  $("credit").textContent = `Photo via ${p.source}`;
  $("text").hidden = false;
  [...$("bars").children].forEach((b, j) => (b.className = j < i ? "done" : j === i ? "now" : ""));
  if (photos[i + 1]) new Image().src = photos[i + 1].image;
}

// Plays once from the top; resolves when the outro has been on screen for its time.
function play() {
  reset();
  running = true;
  $("play").textContent = "↺ Restart";
  return new Promise((done) => {
    photos.forEach((_, i) => later(INTRO_MS + i * PHOTO_MS, () => showPhoto(i)));
    const end = INTRO_MS + photos.length * PHOTO_MS;
    later(end, () => {
      $("text").hidden = true;
      $("slide").classList.remove("on");
      $("outro").hidden = false;
      [...$("bars").children].forEach((b) => (b.className = "done"));
    });
    later(end + OUTRO_MS, () => {
      running = false;
      $("play").textContent = "▶ Play again";
      done();
    });
  });
}

function flash(msg, ms = 2600) {
  $("toast").textContent = msg;
  $("toast").hidden = false;
  clearTimeout(flash.t);
  flash.t = setTimeout(() => ($("toast").hidden = true), ms);
}

async function record() {
  const canCrop = "CropTarget" in window && navigator.mediaDevices?.getDisplayMedia;
  if (!canCrop) return flash("Recording works in Chrome on a computer. On a phone, use your screen recorder while it plays.", 4500);
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false, preferCurrentTab: true, selfBrowserSurface: "include" });
    const [track] = stream.getVideoTracks();
    await track.cropTo(await window.CropTarget.fromElement($("reel")));
  } catch {
    stream?.getTracks().forEach((t) => t.stop());
    return flash("Recording was cancelled.");
  }
  const type = ["video/webm;codecs=vp9", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6_000_000 });
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    const a = Object.assign(document.createElement("a"), {
      href: URL.createObjectURL(new Blob(chunks, { type: "video/webm" })),
      download: `world-in-60-seconds-${new Date().toISOString().slice(0, 10)}.webm`,
    });
    a.click();
    flash("Saved! Your video is in Downloads.");
  };
  document.body.classList.add("recording");
  rec.start(1000);
  await play();
  rec.stop();
  document.body.classList.remove("recording");
}

$("play").onclick = () => play();
$("record").onclick = () => !running && record();

async function load() {
  const data = await fetch("data/digests.json", { cache: "no-cache" }).then((r) => r.json());
  const day = data.digests?.[0];
  photos = day?.photos ?? [];
  if (!photos.length) throw new Error("no photos");
  $("introDate").textContent = niceDate(day.date);
  $("url").textContent = location.host || "justvisualnews.vercel.app";
  $("bars").replaceChildren(...photos.map(() => document.createElement("span")));
  photos.slice(0, 3).forEach((p) => (new Image().src = p.image));
  if (new URLSearchParams(location.search).has("autoplay")) play();
}

load().catch(() => {
  $("introDate").textContent = "Today's reel is on its way. Check back in a few minutes.";
  $("play").disabled = $("record").disabled = true;
});
