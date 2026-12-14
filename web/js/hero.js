// The cover: three bells on cords. They swing away from the pointer and ring when struck.
import { el, BELL_PATH, burstPoints } from "./svg.js";
import { prefersReducedMotion } from "./draw.js";

const CORDS = [[90, 150, 1], [235, 330, 1.25], [372, 205, 0.86]]; // x, cord length, size

export function createHero(svg, { ring }) {
  const still = prefersReducedMotion();
  const bells = CORDS.map(([x, len, size], i) => {
    const swing = el("g");
    swing.append(el("line", { x1: 0, y1: -40, x2: 0, y2: len, class: "cord" }));
    const body = el("g", { transform: `translate(0 ${len + 34 * size}) scale(${size})` });
    const clapper = el("circle", { cx: 0, cy: 42, r: 9, class: "clapper" });
    body.append(clapper, el("path", { d: BELL_PATH, class: "h-bell" }), el("path", { d: "M-19 14c1-14 4-23 12-28", class: "h-shine" }), el("path", { d: "M-34 24H34", class: "h-band" }));
    swing.append(body);
    const g = el("g", { class: "hb", transform: `translate(${x} 0)`, role: "button", tabindex: "0", "aria-label": `Ring bell ${i + 1}` });
    const burst = el("g", { class: "hb-burst", transform: `translate(${i === 2 ? -62 : 66} ${len - 4})` });
    const word = el("text", { y: 6 });
    word.textContent = "DING!";
    burst.append(el("polygon", { points: burstPoints(0, 0, 52) }), word);
    g.append(swing, el("rect", { x: -62 * size, y: len - 20, width: 124 * size, height: 110 * size, class: "hit" }), burst);
    svg.append(g);
    const b = { g, swing, clapper, burst, x, len, size, a: 0, v: 0 };
    const strike = (dir) => {
      b.v += dir * 0.075;
      ring(i);
      burst.classList.remove("pop");
      void burst.getBoundingClientRect();
      burst.classList.add("pop");
      wake();
    };
    g.addEventListener("click", (e) => strike(e.offsetX > 0 && i % 2 ? -1 : 1));
    g.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      strike(1);
    });
    return b;
  });

  let raf = 0;
  function wake() {
    if (!raf && !still) raf = requestAnimationFrame(step);
  }
  function step() {
    raf = 0;
    let moving = false;
    for (const b of bells) {
      b.v += -b.a * (5.2 / (b.len + 90));
      b.v *= 0.988;
      b.a = Math.max(-0.7, Math.min(0.7, b.a + b.v));
      if (Math.abs(b.a) > 0.0012 || Math.abs(b.v) > 0.0004) moving = true;
      b.swing.setAttribute("transform", `rotate(${(b.a * 57.3).toFixed(2)})`);
      b.clapper.setAttribute("cx", Math.max(-15, Math.min(15, -b.v * 420)).toFixed(1));
    }
    if (moving) wake();
  }

  // the pointer's own speed pushes the bells it passes
  let px = null;
  svg.closest(".hero").addEventListener("pointermove", (e) => {
    const r = svg.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 460;
    const y = ((e.clientY - r.top) / r.height) * 520;
    if (px !== null) {
      for (const b of bells) {
        const near = Math.max(0, 1 - Math.hypot(x - b.x, y - b.len - 30) / 150);
        b.v += Math.max(-0.02, Math.min(0.02, (x - px) * 0.0011)) * near;
      }
      wake();
    }
    px = x;
  });
  let sy = scrollY;
  addEventListener("scroll", () => {
    const d = scrollY - sy;
    sy = scrollY;
    if (scrollY > innerHeight) return;
    bells.forEach((b, i) => (b.v += Math.max(-0.012, Math.min(0.012, d * 0.0001)) * (i % 2 ? -1 : 1)));
    wake();
  }, { passive: true });
  // they arrive swinging, as if someone just left
  bells.forEach((b, i) => ((b.a = still ? 0 : 0.34 - i * 0.22), (b.v = 0)));
  wake();
}
