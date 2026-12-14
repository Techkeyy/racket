// The quick preview a newcomer sees inside the room. It plays on the real board with the real physics:
// a hand draws each ramp and one more bell rings at every step.
import { bellsFor } from "./bells.js";
import { prefersReducedMotion, skinFor } from "./draw.js";

// a room where nothing rings without ramps, then one, two and three bells
export const LESSON = { start: [73265, 294, 454, 686], bells: bellsFor(33, 1), ramps: [[56, 38, 83, 20, 0], [23, 62, 48, 45, 0]] };
const [A, B] = LESSON.ramps;
const SPRING = [...B.slice(0, 4), 1];

export const STEPS = [
  { title: "You can't steer the marble", text: "It always falls the same way, and the dots show you where. Right now it misses every bell.", ramps: [] },
  { title: "But you can draw ramps", text: "Press, drag and let go. The marble bounces off, and the dots change as you move.", ramps: [A], draw: 0 },
  { title: "Add another one", text: "You get up to six. Each bell you reach turns the lights up a little more.", ramps: [A, B], draw: 1 },
  { title: "Swap wood for a spring", text: "Tap a ramp, then tap Spring. It bounces harder, and that was enough for the last bell.", ramps: [A, SPRING], tap: 1 },
  { title: "Ring all three and it's yours", text: "Add your room to the tower. The next player's marble starts exactly where yours left.", ramps: [A, SPRING], done: true },
];

export function createGuide({ builder, onStart, onEnd, onWin }) {
  const $ = (id) => document.getElementById(id);
  const game = $("game");
  const hand = $("hand");
  const still = prefersReducedMotion();
  let at = -1; // the step on show, or -1 when closed
  let run = 0; // counts up so an abandoned animation knows to stop

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const place = (x, y) => {
    hand.style.left = x + "%";
    hand.style.top = (y / 75) * 100 + "%";
  };
  /** Moves from one point to another over ms, calling each(x, y) on every frame. False if it was abandoned. */
  function glide([x1, y1], [x2, y2], ms, mine, each) {
    return new Promise((done) => {
      const t0 = performance.now();
      const step = (now) => {
        if (mine !== run) return done(false);
        const t = Math.min(1, Math.max(0, now - t0) / ms);
        const e = t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
        each(x1 + (x2 - x1) * e, y1 + (y2 - y1) * e);
        if (t < 1) requestAnimationFrame(step);
        else done(true);
      };
      requestAnimationFrame(step);
    });
  }

  async function play(i) {
    const mine = ++run;
    const s = STEPS[i];
    hand.hidden = true;
    hand.className = "hand";
    if (still || (s.draw == null && s.tap == null)) return builder.lesson(s.ramps);
    const before = STEPS[i - 1].ramps;
    const p = s.ramps[s.draw ?? s.tap];
    builder.lesson(before);
    await wait(450);
    if (mine !== run) return;
    hand.hidden = false;
    if (s.tap != null) {
      const mid = [(p[0] + p[2]) / 2, (p[1] + p[3]) / 2];
      if (!(await glide([88, 80], mid, 800, mine, place))) return;
      hand.classList.add("down");
      builder.lesson(before, s.tap);
      await wait(350);
      if (mine !== run) return;
      hand.classList.add("boing");
      builder.lesson(s.ramps, s.tap);
    } else {
      const [x1, y1, x2, y2] = p;
      if (!(await glide([88, 80], [x1, y1], 750, mine, place))) return;
      hand.classList.add("down");
      const ok = await glide([x1, y1], [x2, y2], 1100, mine, (x, y) => {
        place(x, y);
        if (Math.hypot(x - x1, y - y1) >= 8) builder.lesson([...before, [x1, y1, Math.round(x), Math.round(y), 0]], s.draw);
      });
      if (!ok) return;
      builder.lesson(s.ramps, s.draw);
    }
    await wait(900);
    if (mine !== run) return;
    hand.hidden = true;
    if (s.tap != null) onWin();
  }

  function show(i) {
    at = i;
    const s = STEPS[i];
    $("guideCount").textContent = `${i + 1} of ${STEPS.length}`;
    $("guideTitle").textContent = s.title;
    $("guideText").textContent = s.text;
    [...$("guideDots").children].forEach((d, k) => d.classList.toggle("on", k <= i));
    $("guideNext").textContent = s.done ? "Start playing" : "Next";
    $("guideBack").disabled = i === 0;
    $("guideSkip").hidden = !!s.done;
    play(i);
  }
  function end() {
    if (at < 0) return;
    stop();
    onEnd();
  }
  /** Closes it without handing the board back, for when the visitor leaves the room. */
  function stop() {
    if (at < 0) return;
    at = -1;
    run++;
    hand.hidden = true;
    $("guide").hidden = true;
    game.classList.remove("guiding");
  }
  const next = () => (at + 1 < STEPS.length ? show(at + 1) : end());
  const prev = () => at > 0 && show(at - 1);

  STEPS.forEach(() => $("guideDots").append(document.createElement("i")));
  $("guideNext").addEventListener("click", next);
  $("guideBack").addEventListener("click", prev);
  $("guideSkip").addEventListener("click", end);
  // Escape skips the preview, not the whole room
  game.addEventListener("keydown", (e) => {
    if (at < 0) return;
    if (e.key === "Escape") end();
    else if (e.key === "ArrowRight") next();
    else if (e.key === "ArrowLeft") prev();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }, true);

  return {
    get open() {
      return at >= 0;
    },
    stop,
    start(parentId) {
      at = 0; // open from here on, so the empty lesson board is not taken for the visitor's own ramps
      onStart();
      builder.open({ start: LESSON.start, bells: LESSON.bells, ramps: [], skin: skinFor(parentId), color: "#FF5A2B", ghost: false, locked: true });
      game.classList.add("guiding");
      $("guide").hidden = false;
      show(0);
      $("guideNext").focus({ preventScroll: true });
    },
  };
}
