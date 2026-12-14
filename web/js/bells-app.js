// The bells playtest: one player, no wallet and no chain. Each solved room drops the marble into the next.
import { createSound } from "./sound.js";
import { createBuilder } from "./builder.js";
import { createViewer } from "./viewer.js";
import { THEME } from "./draw.js";
import { bellsFor, BELL_RULES } from "./bells.js";

const $ = (id) => document.getElementById(id);
const START = [51200, 0, 0, 0];
const SAVE = "racket:bells";
const EASY_FIRST = 2; // the first room opens on its gentlest layout
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

let rooms = [];
let layout = 0;
try {
  rooms = JSON.parse(localStorage.getItem(SAVE)) || [];
} catch {
  rooms = [];
}
const save = () => {
  try {
    localStorage.setItem(SAVE, JSON.stringify(rooms));
  } catch {
    /* storage can be blocked; the game still works */
  }
};

const sound = createSound();
sound.onChange((on) => {
  $("soundBtn").setAttribute("aria-pressed", String(on));
  $("soundLabel").textContent = on ? "Sound on" : "Sound off";
  $("soundWaves").hidden = !on;
  $("soundOff").style.display = on ? "none" : "";
});
$("soundBtn").addEventListener("click", () => {
  sound.toggle();
  if (sound.on) sound.bell(0);
});

const viewer = createViewer($("runCanvas"), { sound });
const builder = createBuilder($("buildCanvas"), { sound, onChange: show, onNote: (t) => ($("note").textContent = t || "") });

// ---- the fewest ramps the computer can find ----
let par = null;
let worker = null;
function findPar() {
  par = null;
  if (worker) worker.terminate();
  worker = new Worker(new URL("./par-worker.js", import.meta.url), { type: "module" });
  const key = `${rooms.length}/${layout}`;
  worker.onmessage = ({ data }) => {
    if (data.key !== key) return;
    par = data.ramps;
    show(builder.getState());
  };
  worker.postMessage({ key, start: entry(), bells: bellsFor(rooms.length, layout) });
}
const entry = () => (rooms.length ? rooms[rooms.length - 1].exit : START);

function openRoom() {
  $("towerView").hidden = true;
  $("buildView").hidden = false;
  viewer.pause();
  $("note").textContent = "";
  $("buildTitle").textContent = `Room ${rooms.length + 1}`;
  $("towerBtn").hidden = !rooms.length;
  findPar();
  builder.open({ start: entry(), bells: bellsFor(rooms.length, layout), color: THEME.accent, ghost: !rooms.length });
}

function show(st) {
  const n = st.planks.length;
  let text = st.status.text;
  if (st.status.ready && par) text += n < par ? " You beat the computer!" : n === par ? " That's as few ramps as the computer could find." : ` The computer found a way with ${par}.`;
  $("status").textContent = text;
  $("status").dataset.tone = st.status.tone;
  $("count").textContent = `${plural(n, "ramp")} of ${BELL_RULES.maxPlanks}. ${par === null ? "Checking how few it takes..." : par ? `It can be done with ${par}.` : "This one looks very hard. Try different bells."}`;
  const sel = st.selected;
  $("undoBtn").disabled = !st.canUndo;
  $("plankTools").dataset.active = String(sel >= 0);
  $("toolsLabel").textContent = sel >= 0 ? `Ramp ${sel + 1} selected` : "Tap a ramp to change it";
  for (const [id, k] of [["woodBtn", 0], ["springBtn", 1]]) {
    $(id).disabled = sel < 0;
    $(id).setAttribute("aria-pressed", String(sel >= 0 && st.planks[sel][4] === k));
  }
  $("deleteBtn").disabled = sel < 0;
  $("nextBtn").setAttribute("aria-disabled", String(!st.status.ready));
}

$("undoBtn").addEventListener("click", () => builder.undo());
$("woodBtn").addEventListener("click", () => builder.setKind(0));
$("springBtn").addEventListener("click", () => builder.setKind(1));
$("deleteBtn").addEventListener("click", () => builder.remove());
$("swapBtn").addEventListener("click", () => {
  layout = (layout + 1) % BELL_RULES.layouts;
  openRoom();
  $("note").textContent = `Bell layout ${layout + 1} of ${BELL_RULES.layouts}.`;
});
$("nextBtn").addEventListener("click", () => {
  const st = builder.getState();
  if (!st.status.ready) return ($("note").textContent = "Not yet. Ring all three bells first.");
  const id = rooms.length + 1;
  rooms.push({ id, builder: `You, ${plural(st.planks.length, "ramp")}`, bells: bellsFor(rooms.length, layout), planks: st.planks, exit: st.sim.exit });
  layout = 0;
  save();
  openRoom();
});
$("towerBtn").addEventListener("click", () => {
  builder.close();
  if (worker) worker.terminate();
  $("buildView").hidden = true;
  $("towerView").hidden = false;
  $("towerText").textContent = `${plural(rooms.length, "room")}, ${plural(rooms.length * 3, "bell")}. In the real game, each room would be built by a different person.`;
  viewer.resize();
  viewer.setRun({ rooms, start: START });
  viewer.replayFrom(0);
  viewer.play();
});
$("onBtn").addEventListener("click", openRoom);
$("resetBtn").addEventListener("click", () => {
  rooms = [];
  layout = EASY_FIRST;
  save();
  openRoom();
});

if (!rooms.length) layout = EASY_FIRST;
openRoom();
