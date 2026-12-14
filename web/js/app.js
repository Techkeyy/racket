import { CONFIG } from "../config.js";
import { rpcBackend, explainChainError, ChainError } from "./chain.js";
import { createSound } from "./sound.js";
import { createViewer } from "./viewer.js";
import { createBuilder } from "./builder.js";
import { builderColor, shortAddr, THEME, prefersReducedMotion } from "./draw.js";
import { RULES, decodePlanks } from "./marble.js";
import { signBuild, adenaAvailable, gnowebFormUrl, realmUrl, humanizeReason, peekAccount } from "./wallet.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
// the realm's own links name their chain (?chain=gnoland-1); people can use ?net=mainnet
const byChain = Object.keys(CONFIG.networks).find((k) => CONFIG.networks[k].chainId === params.get("chain"));
const netKey = byChain || (Object.hasOwn(CONFIG.networks, params.get("net") ?? "") ? params.get("net") : CONFIG.defaultNetwork);
const net = CONFIG.networks[netKey];
const isDemo = params.get("demo") === "1";
// the fixture is only loaded when the visitor asks for ?demo=1
const backend = isDemo ? (await import("./demo.js")).demoBackend() : rpcBackend(net);
const roomParam = params.has("room") && /^\d+$/.test(params.get("room")) ? Number(params.get("room")) : null;

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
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
const S = { rooms: [], origin: null, stats: null, focus: null, mode: "run", parent: null, userColor: THEME.accent, address: null, lastPlanks: "" };

// ---- sound ----
const sound = createSound();
const soundBtn = $("soundBtn");
function syncSound(on) {
  soundBtn.setAttribute("aria-pressed", String(on));
  $("soundLabel").textContent = on ? "Sound on" : "Sound off";
  $("soundWaves").hidden = !on;
  $("soundOff").style.display = on ? "none" : "";
  $("soundNudge").hidden = on || S.mode !== "run";
}
sound.onChange(syncSound);
function toggleSound() {
  if (!sound.supported()) return showBanner("This browser can't play sound.", "info");
  sound.toggle();
  if (sound.on) sound.play(30, 0, 900); // a note right away, so it is obvious it worked
}
soundBtn.addEventListener("click", toggleSound);
$("soundNudge").addEventListener("click", toggleSound);
syncSound(false);

// ---- header chips ----
$("netChip").textContent = net.label;
$("netChip").hidden = isDemo;
$("demoChip").hidden = !isDemo;
$("realmLink").href = realmUrl(net);
$("realmLink").parentElement.hidden = isDemo;

// ---- viewer ----
const viewer = createViewer($("runCanvas"), {
  sound,
  onFocus: (idx) => setFocus(S.rooms[idx]),
  onSelect: (idx) => setFocus(S.rooms[idx]),
  onFollowChange: (f) => ($("followBtn").hidden = f),
});

function setFocus(room) {
  S.focus = room || null;
  const card = $("focusCard");
  if (!room) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  $("focusDot").style.background = builderColor(room.builder);
  $("focusTitle").textContent = "Room " + room.id;
  $("focusBuilder").textContent = shortAddr(room.builder);
  $("focusBuilder").title = room.builder;
  const springs = room.planks.filter((p) => p[4] === 1).length;
  $("focusMeta").textContent = `${plural(room.planks.length, "plank")}${springs ? `, ${plural(springs, "spring")}` : ""}. Built under room ${room.parent}.`;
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

// ---- stage messages ----
function stageMessage(node) {
  const m = $("stageMsg");
  m.textContent = "";
  if (node) m.append(node);
}

function showLoading() {
  $("buildBtn").disabled = true;
  stageMessage(h("div", { class: "msg-card" }, h("div", { class: "drop", "aria-hidden": "true" }), h("h2", {}, "Asking the chain for the run"), h("p", {}, isDemo ? "Loading the demo run." : `Reading ${net.label}.`)));
}

function showError(err) {
  const e = explainChainError(err, net);
  viewer.pause();
  S.rooms = [];
  setFocus(null);
  $("buildBtn").disabled = true;
  $("stats").textContent = "";
  stageMessage(
    h(
      "div",
      { class: "msg-card" },
      h("h2", {}, e.title),
      h("p", {}, e.body),
      h(
        "div",
        { class: "row" },
        h("button", { class: "btn btn-primary", style: "width:auto", type: "button", onclick: () => load() }, "Try again"),
        h("a", { class: "btn btn-quiet", href: urlFor().replace(/\?.*$/, "") + "?demo=1" }, "Preview with demo data")
      ),
      err && err.detail ? h("p", { class: "fine" }, "Details: " + String(err.detail).slice(0, 160)) : null
    )
  );
}

function showBanner(text, tone, extra) {
  const b = $("banner");
  b.textContent = "";
  b.className = "banner" + (tone ? " " + tone : "");
  b.append(h("span", {}, text));
  if (extra) b.append(extra);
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
    if (!lines.length) throw new ChainError("The chain returned an empty run.", "bad-data");
    const ordered = lines.slice().reverse();
    S.origin = ordered[0];
    S.rooms = ordered.slice(1);
    S.stats = stats;
    stageMessage(null);
    $("stats").textContent = `${plural(stats.rooms - 1, "room")} built by ${plural(stats.builders, "builder")}.`;
    $("buildBtn").disabled = false;
    $("buildBtn").textContent = targetRoom != null && targetRoom !== stats.tip ? "Build under this room" : "Build the next room";
    const tip = S.rooms.length ? S.rooms[S.rooms.length - 1] : S.origin;
    S.parent = tip;
    if (targetRoom != null && targetRoom !== stats.tip) {
      showBanner(
        `You are looking at the run that ends at room ${tip.id}.`,
        "info",
        h("a", { href: urlFor() }, "Back to the main run")
      );
    } else if (!replayNew) $("banner").hidden = true;
    viewer.setRun({ rooms: S.rooms, start: S.origin.exit });
    if (replayNew) viewer.replayFrom(Math.max(0, S.rooms.length - 2));
    $("runCanvas").setAttribute(
      "aria-label",
      S.rooms.length ? `A marble rolling through rooms ${S.rooms[0].id} to ${tip.id} of the run, each built by a different hand.` : "An empty run. The marble is waiting for the first room."
    );
    const mm = viewer.mismatches;
    $("mismatch").hidden = !mm.length;
    if (mm.length) {
      console.warn("Racket: rooms that do not match this page's physics:", mm);
      $("mismatch").textContent = `Room ${mm.join(", ")} did not replay the way the chain recorded it here. The chain's record is the one that counts.`;
    }
    if (!S.rooms.length) {
      stageMessage(
        h("div", { class: "msg-card" }, h("h2", {}, "No rooms yet"), h("p", {}, "The marble is waiting for the first room. Yours could be it."))
      );
      setFocus(null);
    } else {
      viewer.followMarble();
      if (!viewer.reducedMotion) viewer.play();
      else setPlayLabel();
    }
    syncSound(sound.on);
    $("playBtn").hidden = !S.rooms.length;
    setPlayLabel();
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
  viewer.playing ? viewer.pause() : viewer.play();
  setPlayLabel();
});
$("followBtn").addEventListener("click", () => viewer.followMarble());

$("copyBtn").addEventListener("click", async () => {
  if (!S.focus) return;
  await copyText(urlFor({ room: S.focus.id }), $("copyBtn"));
});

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

// ---- builder ----
const builder = createBuilder($("buildCanvas"), {
  sound,
  onChange: onBuilderChange,
  onNote: (t) => setNote(t),
});

function setNote(t) {
  const n = $("note");
  n.textContent = t || "";
}

const draftKey = (parentId) => `racket:draft:${isDemo ? "demo" : netKey}:${parentId}`;
function loadDraft(parentId) {
  try {
    const raw = localStorage.getItem(draftKey(parentId));
    if (!raw) return [];
    const p = JSON.parse(raw);
    return Array.isArray(p) ? p.slice(0, RULES.maxPlanks) : [];
  } catch {
    return [];
  }
}
function saveDraft(parentId, planks) {
  try {
    if (planks.length) localStorage.setItem(draftKey(parentId), JSON.stringify(planks));
    else localStorage.removeItem(draftKey(parentId));
  } catch {
    /* storage can be blocked; the editor still works */
  }
}

function showMode(mode) {
  S.mode = mode;
  $("runView").hidden = mode !== "run";
  $("buildView").hidden = mode !== "build";
  syncSound(sound.on);
}

async function openBuilder(parentRoom) {
  S.parent = parentRoom;
  viewer.pause();
  const acct = adenaAvailable() ? await peekAccount(window.adena) : null;
  S.address = acct ? acct.address : null;
  S.userColor = acct ? builderColor(acct.address) : THEME.accent;
  showMode("build");
  const onMain = S.stats && parentRoom.id === S.stats.tip;
  $("buildTitle").textContent = `Your room, under room ${parentRoom.id}`;
  if (parentRoom.id !== 0 && S.stats && !onMain) $("buildTitle").textContent += " (a branch)";
  const draft = loadDraft(parentRoom.id);
  setNote(draft.length ? "Restored the room you were working on." : "");
  builder.open({ start: parentRoom.exit, planks: draft, color: S.userColor });
  $("buildView").scrollIntoView?.({ block: "start" });
  $("buildCanvas").focus({ preventScroll: true });
}

function closeBuilder() {
  builder.close();
  showMode("run");
  viewer.resize();
  if (S.rooms.length && !viewer.reducedMotion) viewer.play();
  setPlayLabel();
}

$("buildBtn").addEventListener("click", () => S.parent && openBuilder(S.parent));
$("branchBtn").addEventListener("click", () => S.focus && openBuilder(S.focus));
$("backBtn").addEventListener("click", closeBuilder);

function onBuilderChange(st) {
  const s = $("status");
  s.textContent = st.status.text;
  s.dataset.tone = st.status.tone;
  // planks counter: filled pips for planks, dashed pips for the ones still needed
  const c = $("count");
  c.textContent = "";
  const pips = h("span", { class: "pips", "aria-hidden": "true" });
  for (let i = 0; i < RULES.maxPlanks; i++) {
    const n = st.planks.length;
    pips.append(h("span", { class: "pip" + (i < n ? " on" : i < RULES.minPlanks ? " need" : "") }));
  }
  c.append(h("span", {}, `${st.planks.length} of 8 planks`), pips, h("span", {}, "(3 to 8)"));
  $("undoBtn").disabled = !st.canUndo;
  const sel = st.selected;
  const tools = $("plankTools");
  tools.dataset.active = String(sel >= 0);
  $("toolsLabel").textContent = sel >= 0 ? `Plank ${sel + 1} selected` : "Tap a plank to change it";
  const kind = sel >= 0 ? st.planks[sel][4] : -1;
  for (const [id, k] of [["woodBtn", 0], ["springBtn", 1]]) {
    $(id).disabled = sel < 0;
    $(id).setAttribute("aria-pressed", String(kind === k));
  }
  $("deleteBtn").disabled = sel < 0;
  const submit = $("submitBtn");
  submit.setAttribute("aria-disabled", String(!st.status.ready));
  S.lastPlanks = st.text;
  if (S.parent) saveDraft(S.parent.id, st.planks);
}

$("undoBtn").addEventListener("click", () => {
  setNote("");
  builder.undo();
});
$("hintBtn").addEventListener("click", () => {
  const r = builder.hint();
  setNote(r.text);
});
$("woodBtn").addEventListener("click", () => builder.setKind(0));
$("springBtn").addEventListener("click", () => builder.setKind(1));
$("deleteBtn").addEventListener("click", () => {
  setNote("");
  builder.remove();
});
$("submitBtn").addEventListener("click", () => {
  const st = builder.getState();
  if (!st.status.ready) {
    setNote("Not yet. " + st.status.text);
    $("status").focus?.();
    return;
  }
  openSign(st);
});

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
const cancelBtn = (label = "Cancel") => h("button", { class: "btn btn-quiet", type: "button", onclick: dlgClose }, label);

function summary(st, parent) {
  return h(
    "div",
    { class: "dlg-sum" },
    h("strong", {}, `A new room under room ${parent.id}`),
    h("span", {}, `${plural(st.planks.length, "plank")}, checked by the same physics the chain uses.`)
  );
}

async function openSign(st) {
  const parent = S.parent;
  const planksText = st.text;
  dlg.dataset.busy = "0";
  if (isDemo) {
    return dlgShow(
      h("h2", { id: "dlgTitle" }, "Add it to the demo run?"),
      summary(st, parent),
      h("p", { class: "dlg-warn" }, "Demo mode. This only adds the room in this tab. Nothing is sent to a wallet or a chain, and a refresh forgets it."),
      h("div", { class: "row" }, h("button", { class: "btn btn-primary", style: "width:auto", type: "button", onclick: () => finishDemo(st) }, "Add to the demo run"), cancelBtn())
    );
  }
  // ask the chain's own checker first, so a refused room never costs a fee
  dlg.dataset.busy = "1";
  dlgShow(h("h2", { id: "dlgTitle" }, "Checking with the chain"), spin(), h("p", {}, "The realm runs your room through its own physics before you sign."));
  try {
    const verdict = await backend.check(parent.id, planksText);
    if (verdict.trim() !== "ok") {
      dlg.dataset.busy = "0";
      return dlgShow(
        h("h2", { id: "dlgTitle" }, "The chain would refuse this room"),
        h("p", { class: "dlg-bad" }, humanizeReason(verdict) || verdict),
        h("p", {}, "Nothing was sent and nothing was charged. Change a plank and try again."),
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
      h("div", { class: "row" }, h("button", { class: "btn btn-primary", style: "width:auto", type: "button", onclick: () => openSign(builder.getState()) }, "Try again"), cancelBtn("Close"))
    );
  }
  dlg.dataset.busy = "0";
  confirmStep(st);
}

function confirmStep(st) {
  const parent = S.parent;
  const planksText = st.text;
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
        h("a", { class: "btn btn-primary", style: "width:auto", href: CONFIG.adenaUrl, target: "_blank", rel: "noopener" }, "Get the Adena wallet"),
        h("a", { class: "btn btn-quiet", href: gnowebFormUrl(net, parent.id, planksText), target: "_blank", rel: "noopener" }, "Sign on gno.land instead")
      ),
      h("div", { class: "row" }, cancelBtn("Back to the editor"))
    );
  }
  dlgShow(
    h("h2", { id: "dlgTitle" }, "Add it to the run?"),
    summary(st, parent),
    h("p", { class: "dlg-warn" }, `Adding a room costs a small network fee, paid from your wallet on ${net.label}. Adena will show the exact amount before you approve.`),
    faucet,
    h("div", { class: "row" }, h("button", { class: "btn btn-primary", style: "width:auto", type: "button", onclick: () => doSign(st) }, "Sign with Adena"), cancelBtn())
  );
}

async function doSign(st) {
  const parent = S.parent;
  const planksText = st.text;
  dlg.dataset.busy = "1";
  const state = (title, text) => dlgShow(h("h2", { id: "dlgTitle" }, title), spin(), h("p", {}, text));
  state("Connecting to Adena", "If Adena asks to connect to this site, approve it.");
  const res = await signBuild({
    adena: window.adena,
    net,
    parent: parent.id,
    planksText,
    onState: (s) => {
      if (s === "approving") state("Waiting for your approval", "Check the Adena window and approve the transaction. Your room is not added until you do.");
    },
  });
  dlg.dataset.busy = "0";
  if (res.status === "cancelled") {
    return dlgShow(
      h("h2", { id: "dlgTitle" }, "Nothing changed"),
      h("p", {}, "You cancelled in Adena, so no room was added and nothing was charged. Your planks are still here."),
      h("div", { class: "row" }, h("button", { class: "btn btn-primary", style: "width:auto", type: "button", onclick: () => confirmStep(builder.getState()) }, "Try again"), cancelBtn("Back to the editor"))
    );
  }
  if (res.status !== "success") {
    const lowCoins = /coins|fee/i.test(res.reason || "");
    return dlgShow(
      h("h2", { id: "dlgTitle" }, "The room was not added"),
      h("p", { class: "dlg-bad" }, res.reason || "Something went wrong."),
      h("p", {}, "Your planks are still here."),
      lowCoins && net.testnet && net.faucet ? h("p", { class: "dlg-link" }, h("a", { href: net.faucet, target: "_blank", rel: "noopener" }, "Get test coins from the faucet"), ".") : null,
      h("div", { class: "row" }, h("button", { class: "btn btn-primary", style: "width:auto", type: "button", onclick: () => confirmStep(builder.getState()) }, "Try again"), cancelBtn("Back to the editor"))
    );
  }
  confirmOnChain(parent, planksText, res.address);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function findMyRoom(parentId, planksText, address) {
  const [p] = await backend.run(parentId, 1);
  const kids = (p ? p.children : []).slice().sort((a, b) => b - a);
  for (const id of kids) {
    const [r] = await backend.run(id, 1);
    if (r && r.builder === address && r.planksText === planksText) return r;
  }
  return null;
}

async function confirmOnChain(parent, planksText, address) {
  dlg.dataset.busy = "1";
  dlgShow(h("h2", { id: "dlgTitle" }, "Submitted. Checking the chain"), spin(), h("p", {}, "Adena sent it. This page only says it worked once the chain shows your room."));
  let room = null;
  let queryFailed = false;
  for (let i = 0; i < 8 && !room; i++) {
    try {
      room = await findMyRoom(parent.id, planksText, address);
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
      h("div", { class: "row" }, h("button", { class: "btn btn-primary", style: "width:auto", type: "button", onclick: () => confirmOnChain(parent, planksText, address) }, "Check again"), cancelBtn("Close"))
    );
  }
  afterBuilt(room, parent);
}

async function finishDemo(st) {
  const parent = S.parent;
  try {
    const id = await backend.build(parent.id, st.text, "g1demo" + "yourroom".padEnd(32, "q"));
    const [room] = await backend.run(id, 1);
    afterBuilt(room, parent, true);
  } catch (e) {
    dlgShow(h("h2", { id: "dlgTitle" }, "The demo refused this room"), h("p", { class: "dlg-bad" }, e.message), h("div", { class: "row" }, cancelBtn("Back to the editor")));
  }
}

async function afterBuilt(room, parent, demo) {
  saveDraft(parent.id, []);
  builder.close();
  let onMain = true;
  try {
    const main = await backend.run(-1, 50);
    onMain = main.some((r) => r.id === room.id);
  } catch {
    /* stay with the plain success message */
  }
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
      h("button", { class: "btn btn-primary", style: "width:auto", type: "button", onclick: () => { dlgClose(); watchNew(room, onMain, demo); } }, "Watch it roll"),
      h("button", { class: "btn btn-quiet", type: "button", onclick: (e) => copyText(link, e.currentTarget) }, "Copy link")
    )
  );
  window.__lastBuilt = room.id;
}

async function watchNew(room, onMain, demo) {
  showMode("run");
  viewer.resize();
  await load(room.id, { replayNew: true });
  const a = h("a", { href: urlFor({ room: room.id }) }, "Link to this run");
  showBanner(
    demo ? `Room ${room.id} is in the demo run, in this tab only.` : onMain ? `Your room ${room.id} is on the run. Share it.` : `Your room ${room.id} is a branch, because someone else extended the run first. It still counts.`,
    "",
    a
  );
}

// ---- go ----
if (!sound.supported()) $("soundBtn").disabled = true;
if (prefersReducedMotion()) $("playBtn").hidden = false;
load();
