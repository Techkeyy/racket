import { CONFIG } from "../config.js";
import { rpcBackend, explainChainError, ChainError } from "./chain.js";
import { createSound } from "./sound.js";
import { createViewer } from "./viewer.js";
import { createBuilder } from "./builder.js";
import { createHero } from "./hero.js";
import { createReferee } from "./referee.js";
import { createPage } from "./page.js";
import { createRoom } from "./room.js";
import { createGuide } from "./guide.js";
import { builderColor, shortAddr, skinFor } from "./draw.js";
import { RULES, rampProblem } from "./marble.js";
import { bellsFor, LAYOUTS } from "./bells.js";
import { roomThumb, stamp } from "./svg.js";
import { signBuild, adenaAvailable, gnowebFormUrl, realmUrl, humanizeReason, peekAccount } from "./wallet.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
// the realm's own links name their chain (?chain=gnoland-1); people can use ?net=onyx
const byChain = Object.keys(CONFIG.networks).find((k) => CONFIG.networks[k].chainId === params.get("chain"));
const netKey = byChain || (Object.hasOwn(CONFIG.networks, params.get("net") ?? "") ? params.get("net") : CONFIG.defaultNetwork);
const net = CONFIG.networks[netKey];
const isDemo = params.get("demo") === "1";
// the fixture is only loaded when the visitor asks for ?demo=1
const backend = isDemo ? (await import("./demo.js")).demoBackend() : rpcBackend(net);
const roomParam = /^\d{1,9}$/.test(params.get("room")) ? Number(params.get("room")) : null;
const DROP = { id: 0, depth: 0, score: 0, exit: [51200, 0, 0, 0], children: [] };

function h(tag, attrs, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) node.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null) node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return node;
}
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** Link that keeps the network and demo settings. */
function urlFor({ room } = {}) {
  const p = new URLSearchParams();
  if (isDemo) p.set("demo", "1");
  else if (netKey !== CONFIG.defaultNetwork) p.set("net", netKey);
  if (room != null) p.set("room", String(room));
  const q = p.toString();
  return location.origin + location.pathname + (q ? "?" + q : "");
}

// ---- state ----
// offline holds the reason when the chain can't be read: the first room can still be practised
const S = { rooms: [], origin: null, stats: null, focus: null, parent: null, layout: 0, offline: "", active: "", paused: false, solvedWith: 0 };

// ---- sound ----
const sound = createSound();
const soundBtn = $("soundBtn");
let muted = false; // the visitor turned sound off on purpose
sound.onChange((on) => {
  soundBtn.setAttribute("aria-pressed", String(on));
  $("soundLabel").textContent = on ? "Sound on" : "Sound off";
  $("soundWaves").style.display = on ? "" : "none";
  $("soundOff").style.display = on ? "none" : "";
  $("soundBtn2").setAttribute("aria-pressed", String(on));
  $("soundBtn2").querySelector("span").textContent = on ? "Sound on" : "Sound off";
});
const toggleSound = () => {
  if (!sound.supported()) return;
  sound.toggle();
  muted = !sound.on;
  if (sound.on) sound.bell(0); // a note right away, so it is obvious it worked
};
// the tune plays inside the room, and has its own switch
const MUSIC_KEY = "racket:v1:music";
let musicOn = true;
try {
  musicOn = localStorage.getItem(MUSIC_KEY) !== "off";
} catch {
  /* storage can be blocked; the music just starts on */
}
function syncMusic() {
  $("musicBtn").setAttribute("aria-pressed", String(musicOn && sound.on));
  $("musicBtn").querySelector("span").textContent = musicOn && sound.on ? "Music on" : "Music off";
  sound.music(musicOn && gameRoom.inside);
}
sound.onChange(syncMusic);
$("musicBtn").addEventListener("click", () => {
  const next = !(musicOn && sound.on);
  musicOn = next;
  try {
    localStorage.setItem(MUSIC_KEY, next ? "on" : "off");
  } catch {
    /* it still switches, it just isn't remembered */
  }
  if (next && !sound.on) toggleSound(); // asking for music asks for sound
  syncMusic();
});
document.addEventListener("visibilitychange", () => sound.refresh());
soundBtn.addEventListener("click", toggleSound);
$("soundBtn2").addEventListener("click", toggleSound);

// ---- the cover, the header and the scroll reveals ----
createHero($("heroBells"), {
  ring(i) {
    if (!sound.on && !muted && sound.supported()) sound.set(true); // striking a bell asks for sound
    sound.bell(i);
  },
});
const gameRoom = createRoom({
  onEnter() {
    // pressing Play asks for a game, and this one is half sound
    if (!sound.on && !muted && sound.supported() && navigator.userActivation?.isActive) sound.set(true);
    syncActive();
    offerGuide();
  },
  onLeave() {
    if (guide.open) {
      guide.stop();
      if (S.parent) setLayout(S.layout); // give the board back its own room
    }
    syncActive();
  },
});
const page = createPage({
  onSection(id) {
    S.active = id;
    syncActive();
  },
  onReveal() {
    builder.resize();
    viewer.resize();
  },
});
$("netChip").textContent = isDemo ? "Demo data" : net.label;
$("netChip").classList.toggle("demo", isDemo);
$("realmLink").href = realmUrl(net);
$("realmLink").hidden = isDemo;
$("demoLink").hidden = isDemo;

/** Only the marble on screen moves and makes noise. */
function syncActive() {
  syncMusic();
  builder.setActive(gameRoom.inside && !!S.parent);
  if (!gameRoom.inside && S.active === "tower" && S.rooms.length && !S.paused && !viewer.reducedMotion) viewer.play();
  else if (gameRoom.inside || S.active !== "tower") viewer.pause();
  setPlayLabel();
}

// ---- the tower ----
const viewer = createViewer($("runCanvas"), {
  sound,
  onFocus: (idx) => setFocus(S.rooms[idx]),
  onSelect: (idx) => setFocus(S.rooms[idx]),
  onFollowChange: (f) => ($("followBtn").hidden = f),
  onSlot: () => gameRoom.enter($("runCanvas")),
});

function setFocus(room) {
  S.focus = room || null;
  $("focusCard").hidden = !room;
  $("roomList").querySelectorAll(".case").forEach((b) => b.setAttribute("aria-pressed", String(!!room && b.dataset.id === String(room.id))));
  if (!room) return;
  $("focusDot").style.background = builderColor(room.builder);
  $("focusTitle").textContent = "Room " + room.id;
  $("focusBuilder").textContent = shortAddr(room.builder);
  $("focusBuilder").title = room.builder;
  $("focusMeta").textContent = `Solved with ${plural(room.ramps.length, "ramp")}. Built under ${room.parent ? "room " + room.parent : "the first drop"}.`;
  const next = S.rooms[S.rooms.indexOf(room) + 1];
  const others = room.children.filter((c) => !next || c !== next.id);
  const bl = $("branchLinks");
  bl.textContent = "";
  if (others.length) {
    bl.append("Other branches from here: ");
    others.forEach((id, i) => {
      if (i) bl.append(", ");
      bl.append(h("a", { href: urlFor({ room: id }) }, "Room " + id));
    });
  }
}

function renderRooms() {
  const list = $("roomList");
  list.textContent = "";
  S.rooms
    .map((room, idx) => ({ room, idx, entry: idx ? S.rooms[idx - 1].exit : S.origin.exit }))
    .reverse()
    .forEach(({ room, idx, entry }) => {
      const b = h(
        "button",
        {
          class: "case",
          type: "button",
          "aria-pressed": "false",
          "data-id": room.id,
          onclick: () => {
            viewer.goTo(idx);
            setFocus(room);
          },
        },
        roomThumb({ bells: room.bells, ramps: room.ramps, builder: room.builder, entry, skin: skinFor(room.parent) }),
        h("span", {}, `Room ${room.id}`, h("small", {}, shortAddr(room.builder)))
      );
      list.append(h("li", {}, b));
    });
}

// ---- stage messages ----
function stageMessage(node) {
  const m = $("stageMsg");
  m.textContent = "";
  if (node) m.append(node);
}

function showLoading() {
  stageMessage(h("div", { class: "msg-card" }, h("div", { class: "drop", "aria-hidden": "true" }), h("h3", {}, "Asking the chain for the run"), h("p", {}, isDemo ? "Loading the demo run." : `Reading ${net.label}.`)));
}

function showError(err) {
  const e = explainChainError(err, net);
  viewer.pause();
  viewer.setRun({ rooms: [], start: DROP.exit });
  S.rooms = [];
  S.stats = null;
  S.offline = e.title;
  renderRooms();
  setFocus(null);
  page.numbers({ nRooms: null, nBuilders: null, nBells: null });
  $("playBtn").hidden = true;
  const links = () => [
    h("button", { class: "btn small", type: "button", onclick: () => load() }, "Try again"),
    h("a", { class: "btn small", href: location.pathname + "?demo=1" }, "Use demo data"),
  ];
  stageMessage(h("div", { class: "msg-card" }, h("h3", {}, e.title), h("p", {}, e.body), h("div", { class: "row" }, links())));
  showBanner(`${e.title} You can practise on the first room, but you can't add it yet.`, "info", ...links());
  openBuilder(DROP);
}

function showBanner(text, tone, ...extra) {
  const b = $("banner");
  b.textContent = "";
  b.className = "banner" + (tone ? " " + tone : "");
  b.append(h("span", {}, text), ...extra);
  b.hidden = false;
}

// ---- loading the run ----
let loadSeq = 0;
async function load(targetRoom = roomParam, { replayNew = false } = {}) {
  const seq = ++loadSeq;
  showLoading();
  try {
    const [lines, stats] = await Promise.all([backend.run(targetRoom == null ? -1 : targetRoom, CONFIG.runLimit + 1), backend.stats()]);
    if (seq !== loadSeq) return;
    if (!lines.length && targetRoom != null) {
      await load(null);
      if (S.stats) showBanner(`There is no room ${targetRoom} yet, so this is the main run.`, "info");
      return;
    }
    if (!lines.length) throw new ChainError("The chain returned an empty run.", "bad-data");
    const ordered = lines.slice().reverse();
    S.offline = "";
    S.origin = ordered[0];
    S.rooms = ordered.slice(1);
    S.stats = stats;
    stageMessage(null);
    const tip = ordered[ordered.length - 1];
    page.numbers({ nRooms: stats.rooms - 1, nBuilders: stats.builders, nBells: tip.depth * 3 });
    $("lRooms").textContent = stats.rooms === 2 ? "room standing" : "rooms standing";
    $("lBuilders").textContent = stats.builders === 1 ? "builder" : "builders";
    page.ticker(S.rooms.slice(-6).reverse().map((r) => `Room ${r.id} by ${shortAddr(r.builder)}`));
    const branch = targetRoom != null && targetRoom !== stats.tip;
    if (branch) showBanner(`You are looking at the run that ends at room ${tip.id}.`, "info", h("a", { href: urlFor() }, "Back to the main run"));
    else if (!replayNew) $("banner").hidden = true;
    viewer.setRun({ rooms: S.rooms, start: S.origin.exit });
    if (replayNew) viewer.replayFrom(Math.max(0, S.rooms.length - 2));
    renderRooms();
    $("runCanvas").setAttribute(
      "aria-label",
      S.rooms.length ? `A marble rolling through rooms ${S.rooms[0].id} to ${tip.id} of the run.` : "An empty run. The marble is waiting for the first room."
    );
    const mm = viewer.mismatches;
    $("mismatch").hidden = !mm.length;
    if (mm.length) {
      console.warn("Racket: rooms that do not match this page's physics:", mm);
      $("mismatch").textContent = `Room ${mm.join(", ")} did not replay the way the chain recorded it here. The chain's record is the one that counts.`;
    }
    if (!S.rooms.length) {
      stageMessage(h("div", { class: "msg-card" }, h("h3", {}, "No rooms yet"), h("p", {}, "The marble is waiting for the first room. Yours could be it.")));
      setFocus(null);
    } else viewer.followMarble();
    $("playBtn").hidden = !S.rooms.length;
    await openBuilder(tip);
  } catch (err) {
    if (seq !== loadSeq) return;
    console.error(err);
    showError(err);
  }
}

function setPlayLabel() {
  $("playBtn").textContent = viewer.playing ? "Pause" : "Play";
}
$("playBtn").addEventListener("click", () => {
  S.paused = viewer.playing;
  viewer.playing ? viewer.pause() : viewer.play();
  setPlayLabel();
});
$("followBtn").addEventListener("click", () => viewer.followMarble());
$("copyBtn").addEventListener("click", () => S.focus && copyText(urlFor({ room: S.focus.id }), $("copyBtn")));

async function copyText(text, btn) {
  const old = btn && btn.textContent;
  try {
    await navigator.clipboard.writeText(text);
    if (btn) {
      btn.textContent = "Link copied";
      setTimeout(() => (btn.textContent = old), 2000);
    }
  } catch {
    window.prompt("Copy this link", text);
  }
}

// ---- the builder ----
for (let i = 0; i < RULES.maxRamps; i++) $("pips").append(document.createElement("i"));

const builder = createBuilder($("buildCanvas"), {
  sound,
  onChange: onBuilderChange,
  onNote: setNote,
  onRing: (i) => gameRoom.ring(i),
});

// ---- the preview ----
const GUIDE_KEY = "racket:v1:preview-seen";
const guide = createGuide({
  builder,
  onStart: () => setNote(""),
  onWin: () => gameRoom.party(),
  onEnd() {
    try {
      localStorage.setItem(GUIDE_KEY, "1");
    } catch {
      /* storage can be blocked; it will just be offered again */
    }
    setLayout(S.layout);
    $("buildCanvas").focus({ preventScroll: true });
  },
});
/** Plays the preview the first time someone is in the room and the room is ready. */
function offerGuide() {
  if (!gameRoom.inside || !S.parent || !S.ready || guide.open) return;
  try {
    if (localStorage.getItem(GUIDE_KEY)) return;
  } catch {
    return;
  }
  guide.start(S.parent.id);
}
$("guideBtn").addEventListener("click", () => S.ready && guide.start(S.parent.id));

let noteTimer = 0;
function setNote(t) {
  clearTimeout(noteTimer);
  $("note").textContent = t || "";
  if (t) noteTimer = setTimeout(() => ($("note").textContent = ""), 4500);
}

const draftKey = (parentId, layout) => `racket:v1:${isDemo ? "demo" : netKey}:${parentId}:${layout}`;
function loadDraft(parentId, layout) {
  try {
    const p = JSON.parse(localStorage.getItem(draftKey(parentId, layout)) || "[]");
    return Array.isArray(p) ? p.filter((r) => Array.isArray(r) && !rampProblem(r)).slice(0, RULES.maxRamps) : [];
  } catch {
    return [];
  }
}
function saveDraft(parentId, layout, ramps) {
  try {
    if (ramps.length) localStorage.setItem(draftKey(parentId, layout), JSON.stringify(ramps));
    else localStorage.removeItem(draftKey(parentId, layout));
  } catch {
    /* storage can be blocked; the editor still works */
  }
}

// the fewest ramps each layout needs, worked out in the background
let workers = [];
function findFewest(parent) {
  workers.forEach((w) => w.terminate());
  workers = [];
  if (!window.Worker) return;
  for (let i = 0; i < LAYOUTS; i++) {
    const w = new Worker(new URL("./par-worker.js", import.meta.url), { type: "module" });
    w.onmessage = ({ data }) => {
      const small = $("layouts").querySelector(`[data-layout="${data.key}"] small`);
      if (small) small.textContent = data.ramps ? `${plural(data.ramps, "ramp")} can do it` : "a tough one";
      w.terminate();
    };
    w.postMessage({ key: i, start: parent.exit, bells: bellsFor(parent.id, i) });
    workers.push(w);
  }
}

function renderLayouts(parent) {
  const box = $("layouts");
  box.textContent = "";
  for (let i = 0; i < LAYOUTS; i++) {
    box.append(
      h(
        "button",
        { type: "button", "data-layout": i, "aria-pressed": "false", onclick: () => setLayout(i) },
        roomThumb({ bells: bellsFor(parent.id, i), entry: parent.exit, skin: skinFor(parent.id) }),
        h("span", {}, `Bells ${"ABC"[i]}`, h("small", {}, "counting ramps"))
      )
    );
  }
  findFewest(parent);
}

function setLayout(i) {
  const parent = S.parent;
  S.layout = i;
  $("layouts").querySelectorAll("button").forEach((b, k) => b.setAttribute("aria-pressed", String(k === i)));
  const draft = loadDraft(parent.id, i);
  setNote(draft.length ? "Restored the ramps you were working on." : "");
  builder.open({ start: parent.exit, bells: bellsFor(parent.id, i), ramps: draft, color: S.userColor, skin: skinFor(parent.id) });
  syncActive();
}

async function openBuilder(parent) {
  S.parent = parent;
  S.ready = false;
  guide.stop();
  const acct = adenaAvailable() ? await peekAccount(window.adena) : null;
  if (S.parent !== parent) return;
  S.userColor = acct ? builderColor(acct.address) : "#FF5A2B";
  const isBranch = S.stats && parent.id !== S.stats.tip;
  const name = S.offline ? "Practice room" : `Room ${S.stats.rooms}`; // ids count up from the drop, room 0
  const under = S.offline ? "not saved to the chain" : parent.id ? `under room ${parent.id}${isBranch ? ", a branch" : ""}` : "the very first";
  $("buildTitle").textContent = $("doorNo").textContent = name;
  $("buildSub").textContent = under;
  $("doorSub").textContent = S.offline ? "have a go" : "nobody's yet";
  gameRoom.paint(skinFor(parent.id));
  renderLayouts(parent);
  setLayout(parent.id === 0 ? 2 : 0); // the gentlest bells for the very first room
  S.ready = true;
  offerGuide();
}

$("branchBtn").addEventListener("click", async () => {
  if (!S.focus) return;
  await openBuilder(S.focus);
  gameRoom.enter($("branchBtn"));
});

function onBuilderChange(st) {
  if (guide.open) return gameRoom.light(st.sim.rings); // the preview only plays with the lights
  const { tone, title, text, ready } = st.status;
  const solvedWith = ready ? st.ramps.length : 0;
  if (!solvedWith || solvedWith !== S.solvedWith) {
    const box = $("status");
    box.className = "verdict " + tone;
    box.textContent = "";
    box.append(h("p", { class: "vh" }, title), h("p", {}, text));
    if (ready) box.append(stamp("SOLVED", "good", plural(solvedWith, "RAMP").replace("RAMPs", "RAMPS")));
  }
  if (solvedWith && !S.solvedWith && gameRoom.inside) gameRoom.party();
  S.solvedWith = solvedWith;
  $("game").classList.toggle("solved", ready);
  gameRoom.light(st.sim.rings);
  $("count").textContent = `${st.ramps.length} of ${RULES.maxRamps} ramps used`;
  [...$("pips").children].forEach((p, i) => p.classList.toggle("on", i < st.ramps.length));
  $("undoBtn").disabled = !st.canUndo;
  const sel = st.selected;
  $("toolsLabel").textContent = sel >= 0 ? `Ramp ${sel + 1} selected. Drag it, or drag its ends.` : st.ramps.length ? "Tap a ramp to change it." : "Springs bounce harder than wood.";
  const kind = sel >= 0 ? st.ramps[sel][4] : -1;
  for (const [id, k] of [["woodBtn", 0], ["springBtn", 1]]) {
    $(id).disabled = sel < 0;
    $(id).setAttribute("aria-pressed", String(kind === k));
  }
  $("deleteBtn").disabled = sel < 0;
  $("submitBtn").setAttribute("aria-disabled", String(!ready || !!S.offline));
  if (S.parent) saveDraft(S.parent.id, S.layout, st.ramps);
}

$("undoBtn").addEventListener("click", () => {
  setNote("");
  builder.undo();
});
$("woodBtn").addEventListener("click", () => builder.setKind(0));
$("springBtn").addEventListener("click", () => builder.setKind(1));
$("deleteBtn").addEventListener("click", () => {
  setNote("");
  builder.remove();
});
$("submitBtn").addEventListener("click", () => {
  const st = builder.getState();
  if (!st.status.ready) return setNote("Not yet: " + st.status.text);
  if (S.offline) return setNote(`${S.offline} Your ramps are saved here.`);
  openSign(st);
});

// ---- the referee ----
$("refNet").textContent = isDemo ? "demo, in this page" : `${net.label}, read only`;
$("refTag").textContent = isDemo ? "Demo answers" : "Live answers";
createReferee({ backend, where: isDemo ? "the demo" : net.label });

// ---- signing ----
const dlg = $("signDialog");
function dlgShow(...nodes) {
  const body = $("dlgBody");
  body.textContent = "";
  body.append(...nodes.filter(Boolean));
  if (!dlg.open) dlg.showModal();
  const first = body.querySelector("button, a");
  if (first) first.focus();
}
function dlgClose() {
  if (dlg.open) dlg.close();
}
dlg.addEventListener("cancel", (e) => {
  if (dlg.dataset.busy === "1") e.preventDefault();
});
const spin = () => h("div", { class: "dlg-spin", role: "img", "aria-label": "Working" });
const cancelBtn = (label = "Cancel") => h("button", { class: "btn", type: "button", onclick: dlgClose }, label);

function summary(st, parent) {
  return h(
    "div",
    { class: "dlg-sum" },
    roomThumb({ bells: bellsFor(parent.id, S.layout), ramps: st.ramps, builder: "you", entry: parent.exit, skin: skinFor(parent.id) }),
    h("div", {}, h("strong", {}, parent.id ? `A new room under room ${parent.id}` : "The very first room"), `Three bells, solved with ${plural(st.ramps.length, "ramp")}.`)
  );
}

async function openSign(st) {
  const parent = S.parent;
  const rampsText = st.text;
  dlg.dataset.busy = "0";
  if (isDemo) {
    return dlgShow(
      h("h2", { id: "dlgTitle" }, "Add it to the demo run?"),
      summary(st, parent),
      h("p", { class: "dlg-warn" }, "Demo mode. This only adds the room in this tab. Nothing is sent to a wallet or a chain, and a refresh forgets it."),
      h("div", { class: "row" }, h("button", { class: "btn primary", type: "button", onclick: () => finishDemo(st) }, "Add to the demo run"), cancelBtn())
    );
  }
  // ask the chain's own checker first, so a refused room never costs a fee
  dlg.dataset.busy = "1";
  dlgShow(h("h2", { id: "dlgTitle" }, "Checking with the chain"), spin(), h("p", {}, "The realm runs your room through its own physics before you sign."));
  try {
    const verdict = await backend.check(parent.id, S.layout, rampsText);
    if (verdict.trim() !== "ok") {
      dlg.dataset.busy = "0";
      return dlgShow(
        h("h2", { id: "dlgTitle" }, "The chain would refuse this room"),
        h("p", { class: "dlg-bad" }, humanizeReason(verdict) || verdict),
        h("p", {}, "Nothing was sent and nothing was charged. Change a ramp and try again."),
        h("div", { class: "row" }, cancelBtn("Back to the editor"))
      );
    }
  } catch (err) {
    dlg.dataset.busy = "0";
    const e = explainChainError(err, net);
    return dlgShow(
      h("h2", { id: "dlgTitle" }, "Can't check with the chain right now"),
      h("p", { class: "dlg-bad" }, e.title),
      h("p", {}, "Nothing was sent. Your room is saved here, so you can try again in a moment."),
      h("div", { class: "row" }, h("button", { class: "btn primary", type: "button", onclick: () => openSign(builder.getState()) }, "Try again"), cancelBtn("Close"))
    );
  }
  dlg.dataset.busy = "0";
  confirmStep(st);
}

function confirmStep(st) {
  const parent = S.parent;
  const rampsText = st.text;
  const hasAdena = adenaAvailable();
  const faucet = net.testnet && net.faucet ? h("p", { class: "dlg-link" }, "No test coins yet? ", h("a", { href: net.faucet, target: "_blank", rel: "noopener" }, "Get some from the faucet"), ".") : null;
  if (!hasAdena) {
    return dlgShow(
      h("h2", { id: "dlgTitle" }, "You need a wallet to sign"),
      summary(st, parent),
      h("p", {}, "Racket signs with the Adena wallet, and this browser doesn't have it. Install Adena, then reload this page. Your room is saved here."),
      h("p", {}, "Or sign without a wallet extension: gno.land has a form with your room already filled in."),
      faucet,
      h(
        "div",
        { class: "row" },
        h("a", { class: "btn primary", href: CONFIG.adenaUrl, target: "_blank", rel: "noopener" }, "Get the Adena wallet"),
        h("a", { class: "btn", href: gnowebFormUrl(net, parent.id, S.layout, rampsText), target: "_blank", rel: "noopener" }, "Sign on gno.land instead")
      ),
      h("div", { class: "row" }, cancelBtn("Back to the editor"))
    );
  }
  dlgShow(
    h("h2", { id: "dlgTitle" }, "Add it to the run?"),
    summary(st, parent),
    h("p", { class: "dlg-warn" }, `Adding a room costs a small network fee, paid from your wallet on ${net.label}. Adena will show the exact amount before you approve.`),
    faucet,
    h("div", { class: "row" }, h("button", { class: "btn primary", type: "button", onclick: () => doSign(st) }, "Sign with Adena"), cancelBtn())
  );
}

async function doSign(st) {
  const parent = S.parent;
  const rampsText = st.text;
  dlg.dataset.busy = "1";
  const state = (title, text) => dlgShow(h("h2", { id: "dlgTitle" }, title), spin(), h("p", {}, text));
  state("Connecting to Adena", "If Adena asks to connect to this site, approve it.");
  const res = await signBuild({
    adena: window.adena,
    net,
    parent: parent.id,
    layout: S.layout,
    rampsText,
    onState: (s) => {
      if (s === "approving") state("Waiting for your approval", "Check the Adena window and approve the transaction. Your room is not added until you do.");
    },
  });
  dlg.dataset.busy = "0";
  if (res.status === "cancelled") {
    return dlgShow(
      h("h2", { id: "dlgTitle" }, "Nothing changed"),
      h("p", {}, "You cancelled in Adena, so no room was added and nothing was charged. Your ramps are still here."),
      h("div", { class: "row" }, h("button", { class: "btn primary", type: "button", onclick: () => confirmStep(builder.getState()) }, "Try again"), cancelBtn("Back to the editor"))
    );
  }
  if (res.status !== "success") {
    const lowCoins = /coins|fee/i.test(res.reason || "");
    return dlgShow(
      h("h2", { id: "dlgTitle" }, "The room was not added"),
      h("p", { class: "dlg-bad" }, res.reason || "Something went wrong."),
      h("p", {}, "Your ramps are still here."),
      lowCoins && net.testnet && net.faucet ? h("p", { class: "dlg-link" }, h("a", { href: net.faucet, target: "_blank", rel: "noopener" }, "Get test coins from the faucet"), ".") : null,
      h("div", { class: "row" }, h("button", { class: "btn primary", type: "button", onclick: () => confirmStep(builder.getState()) }, "Try again"), cancelBtn("Back to the editor"))
    );
  }
  confirmOnChain(parent, rampsText, res.address);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function findMyRoom(parentId, rampsText, address) {
  const [p] = await backend.run(parentId, 1);
  const kids = (p ? p.children : []).slice().sort((a, b) => b - a);
  for (const id of kids) {
    const [r] = await backend.run(id, 1);
    if (r && r.builder === address && r.layout === S.layout && r.rampsText === rampsText) return r;
  }
  return null;
}

async function confirmOnChain(parent, rampsText, address) {
  dlg.dataset.busy = "1";
  dlgShow(h("h2", { id: "dlgTitle" }, "Submitted. Checking the chain"), spin(), h("p", {}, "Adena sent it. This page only says it worked once the chain shows your room."));
  let room = null;
  let queryFailed = false;
  for (let i = 0; i < 8 && !room; i++) {
    try {
      room = await findMyRoom(parent.id, rampsText, address);
    } catch {
      queryFailed = true;
    }
    if (!room) await sleep(1500);
  }
  dlg.dataset.busy = "0";
  if (!room) {
    return dlgShow(
      h("h2", { id: "dlgTitle" }, "Not confirmed yet"),
      h("p", {}, queryFailed ? "Adena sent your room, but this page can't reach the chain to confirm it." : "Adena sent your room, but it has not shown up on the chain yet. That can take a moment."),
      h("p", {}, "Check again before trying a second time, so you don't pay twice."),
      h("div", { class: "row" }, h("button", { class: "btn primary", type: "button", onclick: () => confirmOnChain(parent, rampsText, address) }, "Check again"), cancelBtn("Close"))
    );
  }
  afterBuilt(room, parent);
}

async function finishDemo(st) {
  const parent = S.parent;
  try {
    const id = await backend.build(parent.id, S.layout, st.text, "g1demo" + "yourroom".padEnd(32, "q"));
    const [room] = await backend.run(id, 1);
    afterBuilt(room, parent, true);
  } catch (e) {
    dlgShow(h("h2", { id: "dlgTitle" }, "The demo refused this room"), h("p", { class: "dlg-bad" }, e.message), h("div", { class: "row" }, cancelBtn("Back to the editor")));
  }
}

async function afterBuilt(room, parent, demo) {
  saveDraft(parent.id, S.layout, []);
  let onMain = true;
  try {
    const main = await backend.run(-1, 50);
    onMain = main.some((r) => r.id === room.id);
  } catch {
    /* stay with the plain success message */
  }
  // however the dialog is closed, the new room is loaded and rolled
  dlg.addEventListener("close", () => watchNew(room, onMain, demo), { once: true });
  const link = urlFor({ room: room.id });
  history.replaceState(null, "", link);
  const msg = onMain
    ? `Room ${room.id} is on the run, under your address.`
    : `Room ${room.id} is built, but someone else extended the run first. It is a valid branch, and the link below shows the run that ends at it.`;
  dlgShow(
    h("h2", { id: "dlgTitle" }, demo ? `Room ${room.id} added to the demo run` : `Room ${room.id} is on the chain`),
    h("p", {}, demo ? "Only in this tab, nothing was sent." : msg),
    h("div", { class: "copy-field" }, link),
    h(
      "div",
      { class: "row" },
      h("button", { class: "btn primary", type: "button", onclick: dlgClose }, "Watch it roll"),
      h("button", { class: "btn", type: "button", onclick: (e) => copyText(link, e.currentTarget) }, "Copy link")
    )
  );
}

async function watchNew(room, onMain, demo) {
  gameRoom.hide();
  S.paused = false;
  $("tower").querySelector(".tower").scrollIntoView({ block: "center" });
  await load(room.id, { replayNew: true });
  const a = h("a", { href: urlFor({ room: room.id }) }, "Link to this run");
  showBanner(
    demo ? `Room ${room.id} is in the demo run, in this tab only.` : onMain ? `Your room ${room.id} is on the run. Share it.` : `Your room ${room.id} is a branch, because someone else extended the run first. It still counts.`,
    "",
    a
  );
}

// ---- go ----
if (!sound.supported()) soundBtn.disabled = $("soundBtn2").disabled = $("musicBtn").disabled = true;
await load();
if (location.hash === "#room") gameRoom.enter(null, { push: !(history.state && history.state.room) });
