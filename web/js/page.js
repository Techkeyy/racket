// Everything that reacts to scrolling: reveals, the rolling marble, the counters and the ticker.
import { prefersReducedMotion } from "./draw.js";

const NOISE = ["DING", "KLONK", "BOING", "TOK", "DING DONG", "SPROING", "CLACK"];

/** Wraps each word so it can rise into place. */
function splitWords(root) {
  let k = 0;
  const walk = (node) => {
    for (const kid of [...node.childNodes]) {
      if (kid.nodeType === 1) walk(kid);
      if (kid.nodeType !== 3) continue;
      const out = document.createDocumentFragment();
      for (const part of kid.textContent.split(/(\s+)/)) {
        if (!part.trim()) {
          out.append(part);
          continue;
        }
        const w = document.createElement("span");
        w.className = "w";
        const wi = document.createElement("span");
        wi.className = "wi";
        wi.style.setProperty("--k", k++);
        wi.textContent = part;
        w.append(wi);
        out.append(w);
      }
      kid.replaceWith(out);
    }
  };
  walk(root);
}

export function createPage({ onSection, onReveal }) {
  const still = prefersReducedMotion() || !("IntersectionObserver" in window);

  if (!still) {
    document.querySelectorAll(".split").forEach(splitWords);
    document.querySelectorAll(".stagger").forEach((s) => [...s.children].forEach((c, i) => c.style.setProperty("--i", i)));
    const io = new IntersectionObserver(
      (es) => {
        for (const e of es) {
          if (!e.isIntersecting) continue;
          e.target.classList.add("in");
          io.unobserve(e.target);
          // canvases measured while their panel was still scaling need measuring again
          if (e.target.classList.contains("stamp")) setTimeout(onReveal, 800);
        }
      },
      { rootMargin: "0px 0px -8% 0px" }
    );
    document.querySelectorAll(".split,.fade,.stamp,.stagger").forEach((n) => io.observe(n));
  }

  // which section sits across the middle of the window
  const sections = ["top", "play", "tower", "referee"].map((id) => document.getElementById(id));
  const roller = document.getElementById("roller");
  let current = "";
  let queued = false;
  const update = () => {
    queued = false;
    const mid = innerHeight / 2;
    const hit = sections.find((s) => {
      const r = s.getBoundingClientRect();
      return r.top <= mid && r.bottom > mid;
    });
    const id = hit ? hit.id : "";
    if (id !== current) onSection((current = id));
    const max = document.documentElement.scrollHeight - innerHeight;
    const x = max > 0 ? (scrollY / max) * (document.documentElement.clientWidth - 26) : 0;
    roller.style.transform = `translateX(${x.toFixed(1)}px) rotate(${((x / 13) * 57.3).toFixed(0)}deg)`;
  };
  const queue = () => {
    if (!queued) requestAnimationFrame(update);
    queued = true;
  };
  addEventListener("scroll", queue, { passive: true });
  addEventListener("resize", queue);
  queue();

  // big numbers count up once they are on screen, then follow changes
  const want = {};
  const shown = {};
  let tilesSeen = still;
  function roll(id) {
    const node = document.getElementById(id);
    const to = want[id];
    if (to == null) return void (node.textContent = "?");
    const from = shown[id] ?? 0;
    shown[id] = to;
    if (still || from === to) return void (node.textContent = to);
    const t0 = performance.now();
    const step = (now) => {
      if (want[id] !== to) return;
      const t = Math.min(1, (now - t0) / 1100);
      node.textContent = Math.round(from + (to - from) * (1 - (1 - t) ** 3));
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  if (!still) {
    const io = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      tilesSeen = true;
      io.disconnect();
      Object.keys(want).forEach(roll);
    });
    io.observe(document.getElementById("tiles"));
  }

  function ticker(news) {
    const track = document.getElementById("ticker");
    track.textContent = "";
    const items = NOISE.flatMap((n, i) => [["b", n], ["span", news.length ? news[i % news.length] : "Three bells, one marble"]]);
    for (let copy = 0; copy < 2; copy++)
      for (const [tag, text] of items) {
        const s = document.createElement("span");
        const inner = tag === "b" ? document.createElement("b") : null;
        if (inner) inner.textContent = text;
        s.append(inner || text);
        track.append(s);
      }
  }
  ticker([]);

  return {
    ticker,
    numbers(next) {
      Object.assign(want, next);
      if (tilesSeen) Object.keys(next).forEach(roll);
    },
  };
}
