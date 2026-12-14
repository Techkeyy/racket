// The full-screen room: going in through the door, the bells on their ropes, the lights, and the party when it is solved.
import { el, BELL_PATH } from "./svg.js";
import { prefersReducedMotion } from "./draw.js";

const WIDE = { box: "0 0 210 640", at: [[46, 130, 1], [164, 270, 1], [105, 430, 1.12]] }; // x, rope length, size
const FLAT = { box: "0 0 330 104", at: [[60, 22, 0.74], [165, 34, 0.74], [270, 18, 0.74]] };
const PARTY = ["#FFC21A", "#FF4A1C", "#6FD3FF", "#B8F23C", "#FF8FC7", "#FFF9EA"];

export function createRoom({ onEnter, onLeave }) {
  const $ = (id) => document.getElementById(id);
  const game = $("game");
  const door = $("door");
  const still = prefersReducedMotion();
  const outside = [document.querySelector(".top"), $("main"), document.querySelector(".foot")];
  let inside = false;
  let back = null; // what had the focus before

  // ---- the three bells beside the board ----
  const narrow = matchMedia("(max-width: 980px)");
  const bells = [0, 1, 2].map((i) => {
    const cord = el("line", { x1: 0, y1: -700, x2: 0, class: "cord" });
    const body = el("g", {}, el("circle", { cx: 0, cy: 42, r: 9 }), el("path", { class: "sb", d: BELL_PATH }));
    const swing = el("g", { class: "sg" }, cord, body);
    const g = el("g", {}, swing);
    $("score").append(g);
    swing.addEventListener("animationend", () => swing.classList.remove("ring"));
    return { i, g, cord, body, swing };
  });
  function hang() {
    const plan = narrow.matches ? FLAT : WIDE;
    $("score").setAttribute("viewBox", plan.box);
    $("score").setAttribute("preserveAspectRatio", "xMidYMin meet");
    bells.forEach((b) => {
      const [x, len, size] = plan.at[b.i];
      b.g.setAttribute("transform", `translate(${x} 0)`);
      b.cord.setAttribute("y2", len);
      b.body.setAttribute("transform", `translate(0 ${len + 32 * size}) scale(${size})`);
    });
  }
  hang();
  narrow.addEventListener("change", hang);

  // ---- in and out ----
  const centre = (node) => {
    const r = node.getBoundingClientRect();
    // kept on screen: the thing that was pressed may have scrolled away
    return [Math.max(0, Math.min(innerWidth, r.left + r.width / 2)), Math.max(0, Math.min(innerHeight, r.top + r.height / 2))];
  };
  function show([x, y]) {
    game.style.setProperty("--x", x + "px");
    game.style.setProperty("--y", y + "px");
    game.classList.remove("leave");
    game.classList.add("enter");
    game.hidden = false;
    game.scrollTop = 0;
    document.documentElement.classList.add("in-game");
    outside.forEach((n) => (n.inert = true));
    $("buildCanvas").focus({ preventScroll: true });
    onEnter();
  }
  function enter(from, { push = true } = {}) {
    if (inside) return;
    inside = true;
    back = from || door;
    if (push) history.pushState({ room: true }, "", "#room");
    const onDoor = from === door && !still;
    if (onDoor) door.classList.add("opening");
    const at = from ? centre(from) : [innerWidth / 2, innerHeight / 2];
    if (onDoor) setTimeout(() => inside && show(at), 380);
    else show(at);
  }
  function hide() {
    if (!inside) return;
    inside = false;
    door.classList.remove("opening");
    document.documentElement.classList.remove("in-game");
    outside.forEach((n) => (n.inert = false));
    const done = () => {
      if (inside) return;
      game.hidden = true;
      game.classList.remove("enter", "leave");
    };
    game.classList.remove("enter");
    if (still) done();
    else {
      void game.offsetWidth; // restart the iris so it plays backwards
      game.classList.add("leave");
      setTimeout(done, 420);
    }
    if (back && back.isConnected) back.focus({ preventScroll: true });
    onLeave();
  }
  /** Leaves the way a visitor would, so the browser's Back button stays honest. */
  function leave() {
    if (history.state && history.state.room) history.back();
    else {
      history.replaceState(null, "", location.pathname + location.search);
      hide();
    }
  }
  addEventListener("popstate", () => (history.state && history.state.room ? enter(null, { push: false }) : hide()));
  $("leaveBtn").addEventListener("click", leave);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && inside && !e.defaultPrevented && !$("signDialog").open) leave();
  });
  document.querySelectorAll("[data-enter]").forEach((n) =>
    n.addEventListener("click", (e) => {
      e.preventDefault();
      enter(n);
    })
  );

  window.racketReady = true;
  if (window.racketEarly) setTimeout(() => enter(window.racketEarly), 0);

  function party() {
    if (still) return;
    const box = $("confetti");
    box.textContent = "";
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * Math.PI * 2;
      const d = 240 + ((i * 71) % 10) * 34;
      const svg = el("svg", { viewBox: "-50 -50 100 100", style: `--dx:${(Math.cos(a) * d * 1.35).toFixed(0)}px;--dy:${(Math.sin(a) * d * 0.8).toFixed(0)}px;--r:${((i * 97) % 720) - 360}deg;animation-delay:${(i % 5) * 35}ms` });
      const shape = i % 3 === 0 ? BELL_PATH : i % 3 === 1 ? "M-34-8L30-20l4 14-64 12z" : "M0-34l9 23 25 2-19 16 6 25L0 18l-21 14 6-25-19-16 25-2z";
      svg.append(el("path", { d: shape, fill: PARTY[i % PARTY.length] }));
      box.append(svg);
    }
    setTimeout(() => (box.textContent = ""), 2100);
  }

  return {
    enter,
    hide,
    party,
    get inside() {
      return inside;
    },
    paint(skin) {
      document.documentElement.style.setProperty("--board", skin.board);
      document.documentElement.style.setProperty("--wall", skin.wall);
    },
    /** One bell was struck by the marble: it swings and the room flashes. */
    ring(i) {
      bells[i].swing.classList.add("ring");
      game.classList.remove("flash");
      void game.offsetWidth;
      game.classList.add("flash");
    },
    /** Which bells the current ramps reach. Each one turns the lights up. */
    light(rings) {
      const lit = rings.filter((s) => s >= 0).length;
      game.style.setProperty("--lit", lit);
      bells.forEach((b) => b.swing.classList.toggle("lit", rings[b.i] >= 0));
      $("score").setAttribute("aria-label", `${lit} of 3 bells rung`);
    },
  };
}
