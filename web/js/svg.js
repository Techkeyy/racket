// Small SVG parts shared by the page: bells, comic bursts and miniature rooms.
import { builderColor, SKINS } from "./draw.js";

const NS = "http://www.w3.org/2000/svg";
export function el(tag, attrs = {}, ...kids) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  for (const kid of kids.flat()) if (kid != null) n.append(kid);
  return n;
}

export const BELL_PATH = "M0-34c5 0 9 4 9 9 16 5 21 18 22 36 1 12 5 18 13 25H-44c8-7 12-13 13-25 1-18 6-31 22-36 0-5 4-9 9-9z";

/** Points of a comic burst around (cx, cy). */
export function burstPoints(cx, cy, r, squash = 0.78) {
  const n = 14;
  let out = "";
  for (let i = 0; i < n * 2; i++) {
    const a = (Math.PI * i) / n - Math.PI / 2;
    const d = i % 2 ? r * 0.66 : r * (0.84 + (0.16 * ((i * 5) % 7)) / 6);
    out += `${(cx + d * Math.cos(a)).toFixed(1)},${(cy + d * squash * Math.sin(a)).toFixed(1)} `;
  }
  return out.trim();
}

/** A small bell centred on (x, y), in room units. */
function tinyBell(x, y, cls) {
  return el("path", { class: "tb " + (cls || ""), d: BELL_PATH, transform: `translate(${x} ${y}) scale(.105)` });
}

/** A miniature of a room: its bells and, when it is built, its ramps. */
export function roomThumb({ bells, ramps = [], builder = "", entry, skin = SKINS[0] }) {
  const svg = el("svg", { viewBox: "0 0 100 75", class: "thumb", style: `background:${skin.board}`, "aria-hidden": "true" });
  if (entry) svg.append(el("path", { class: "t-in", d: `M${entry[0] / 1024 - 4} 2h8l-4 6z` }));
  const color = builderColor(builder);
  for (const [a, b, c, d, k] of ramps) {
    svg.append(el("line", { x1: a, y1: b, x2: c, y2: d, class: "t-edge" }));
    svg.append(el("line", { x1: a, y1: b, x2: c, y2: d, stroke: color, class: k ? "t-ramp t-spring" : "t-ramp" }));
  }
  for (const [x, y] of bells) svg.append(tinyBell(x, y, ramps.length ? "lit" : ""));
  return svg;
}

/** A stamped word in a burst, such as SOLVED. */
export function stamp(word, tone, sub) {
  const svg = el("svg", { viewBox: "0 0 160 124", class: `stamp-burst ${tone}`, "aria-hidden": "true" });
  svg.append(el("polygon", { points: burstPoints(80, 62, 78) }));
  const t = el("text", { x: 80, y: sub ? 61 : 68 });
  t.textContent = word;
  svg.append(t);
  if (sub) {
    const s = el("text", { x: 80, y: 79, class: "sub" });
    s.textContent = sub;
    svg.append(s);
  }
  return svg;
}
