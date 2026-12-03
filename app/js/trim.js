// app/js/trim.js: Automatic trim at 18.5 s (playback kept inside it), fine stepping, the skip button, cutting the file (needs grid-trim.js).
// Part of Grid Player, loaded by Grid-v5.html with a plain <script> (no modules, so it also works opened from disk).

// ---- Trim: automatic. Every video is cut at 18.5 s: no trim step, nobody picks In / Out. ----
// Nothing is encoded here: playback is simply kept inside [0, 18.5 s]; Send cuts the file at the end (send.js).
const TRIM_END = 18.5; // CHANGE HERE: where every video ends (seconds). A shorter video keeps its whole length.
let tIn = 0, tOut = null; // tOut = null -> end of video (the video is shorter than TRIM_END)
const lo = () => tIn;
const hi = () => (tOut ?? v.duration) || 0;
const rangeEnd = () => (tOut ?? v.duration) || 0;

function autoTrim() {
  tIn = 0;
  tOut = v.duration > TRIM_END ? TRIM_END : null;
  console.log(`[trim] automatic: 0 -> ${rangeEnd().toFixed(3)} s`);
}
function clearTrim() { tIn = 0; tOut = null; }

// Goes to the recording step (the only step before Send)
function setMode() {
  document.body.classList.remove("send-mode"); // never the send step (send.js)
  v.pause();
  v.currentTime = tIn;
  fit(); updateStatus(); reclaim();
  if (typeof stepBackUpdate === "function") stepBackUpdate(); // the ◂ Back button in the title bar (send.js)
}

// Starting playback from the end of the clip restarts it at In
v.onplay = () => { if (v.currentTime >= hi() - 0.05) v.currentTime = lo(); };

function clampToTrim() {
  if (v.seeking || !v.duration) return;
  const t = v.currentTime;
  if (t < lo() - 0.001) v.currentTime = lo();
  else if (!v.paused && t >= hi()) {
    if ($("loop").checked) v.currentTime = lo();
    else { v.pause(); v.currentTime = hi(); }
  } else if (v.paused && t > hi() + 0.05) v.currentTime = hi();
}

// ---- Fine stepping: move by a fixed time step (not frame-exact), always inside the trim range ----
const stepMs = () => Math.max(1, +$("step").value || 40);
function nudge(ms) {
  v.pause();
  v.currentTime = Math.min(hi(), Math.max(lo(), v.currentTime + ms / 1000));
}

// ---- The small button beside the clock: click = skip forward a little (keeps playing or paused, never past the trim range);
//      click and hold = a window to change how far. The choice is remembered in this browser. ----
const SKIP_DEFAULT = 0.85; // CHANGE HERE: how far it skips until someone changes it (seconds)
const SKIP_QUICK = [0.5, 0.75, 0.85, 0.95, 1, 1.5]; // CHANGE HERE: the quick choices in the window
const HOLD_MS = 550; // CHANGE HERE: how long to hold the button before the window opens
let skipS = SKIP_DEFAULT;
try { skipS = +localStorage.getItem("skipSeconds") || SKIP_DEFAULT; } catch {}
const skipLabel = () => ($("skipBtn").textContent = `+${+skipS.toFixed(2)} s ▸`);
skipLabel();

let holdTimer = null, held = false;
$("skipBtn").addEventListener("pointerdown", () => { held = false; holdTimer = setTimeout(() => { held = true; skipAsk(true); }, HOLD_MS); });
["pointerup", "pointerleave", "pointercancel"].forEach((t) => $("skipBtn").addEventListener(t, () => clearTimeout(holdTimer)));
$("skipBtn").addEventListener("contextmenu", (e) => e.preventDefault()); // a long press on a touch screen opens the window, not a menu
$("skipBtn").onclick = () => {
  if (held) return (held = false); // that was a hold: the window is open, no skip
  v.currentTime = Math.min(hi(), v.currentTime + skipS);
  console.log(`[skip] +${skipS} s -> ${v.currentTime.toFixed(3)}`);
};

function skipAsk(on) {
  $("skipDlg").hidden = !on;
  if (on) {
    $("skipInput").value = +skipS.toFixed(2);
    $("skipQuick").innerHTML = "";
    SKIP_QUICK.forEach((q) => {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = q + " s"; b.classList.toggle("on", q === skipS);
      b.onclick = () => { $("skipInput").value = q; skipSave(); };
      $("skipQuick").append(b);
    });
    $("skipInput").select();
  } else reclaim();
}
function skipSave() {
  const s = Math.round(+$("skipInput").value * 100) / 100;
  if (!(s >= 0.05 && s <= 10)) { $("skipInput").focus(); return; }
  skipS = s;
  try { localStorage.setItem("skipSeconds", String(s)); } catch {}
  skipLabel();
  skipAsk(false);
  console.log(`[skip] now ${s} s`);
}
$("skipForm").onsubmit = (e) => { e.preventDefault(); skipSave(); };
$("skipClose").onclick = $("skipCancel").onclick = () => skipAsk(false);
$("skipDlg").onclick = (e) => { if (e.target === $("skipDlg")) skipAsk(false); };
addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("skipDlg").hidden) skipAsk(false); });

// ---- Export trim video: cuts the loaded file between In and Out WITHOUT re-encoding (like a native trimmer): the picture and sound data are copied as they are. ----
// Runs inside this page with grid-trim.js (app/grid-trim.js): no server, no internet.
// mp4 / mov / m4v only; the container of the original is kept. The cut starts at the key frame before In and the extra frames are hidden, so playback starts at In.
let exporting = false;
let currentFile = null; // the File that was loaded: this exact file is what gets cut
function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  console.log(`[export] saved ${name} (${(blob.size / 1e6).toFixed(2)} MB)`);
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function exportVideo() {
  if (exporting || !v.duration) return;
  if (!currentFile) { setStatus("Load the video with the file picker or by dragging it in, so it can be cut."); return; }
  if (!window.GridTrim) { setStatus("app/grid-trim.js was not found. Put the app folder back next to this page and reload."); console.error("[export] window.GridTrim is missing"); return; }
  exporting = true;
  const start = tIn, end = rangeEnd();
  console.log(`[export] cutting ${currentFile.name} ${start.toFixed(3)}..${end.toFixed(3)} without re-encoding`);
  try {
    setStatus("Cutting…");
    const { blob, ext } = await window.GridTrim.trim(currentFile, start, end, (p) => setStatus(`Cutting… ${Math.round(p * 100)}%`));
    const name = `${currentFile.name.replace(/\.[^.]+$/, "")}-trimmed.${ext}`;
    download(blob, name);
    setStatus(`Export done: ${start.toFixed(3)} → ${end.toFixed(3)} s, ${(blob.size / 1e6).toFixed(1)} MB, not re-encoded`);
  } catch (err) {
    console.error("[export] cut failed:", err);
    setStatus("Cut failed: " + (err && err.message ? err.message : err));
  } finally {
    exporting = false;
  }
}
// (Export trim video is no longer a button: Send cuts the video itself; ▶ Watch → "Save a copy" keeps a file if wanted)
