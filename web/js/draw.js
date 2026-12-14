// Shared drawing helpers. Geometry is drawn in room units (the caller sets the transform).
import { S } from "./marble.js";

export const THEME = {
  paper: "#F8F2E3",
  paper2: "#EFE6D2",
  paper3: "#E4D8BF",
  ink: "#15120E",
  ink2: "#4B4337",
  wall: "#15120E",
  accent: "#FF4A1C",
  ok: "#2F6B4F",
};

// Builder colours: each must hold 3:1 against the paper. Chosen by hashing the address.
export const BUILDER_COLORS = [
  "#C73A22", // vermilion
  "#B25F0C", // burnt orange
  "#7F7100", // olive
  "#2C8048", // green
  "#0D7C80", // teal
  "#2A5FC4", // blue
  "#5B43BE", // violet
  "#A0369C", // plum
  "#BE3566", // rose
  "#5C6A22", // moss
];

export function hashAddr(addr) {
  let h = 2166136261;
  for (let i = 0; i < addr.length; i++) {
    h ^= addr.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function builderColor(addr) {
  if (!addr) return THEME.ink2;
  return BUILDER_COLORS[hashAddr(addr) % BUILDER_COLORS.length];
}

export function shortAddr(addr) {
  if (!addr) return "";
  return addr.length > 14 ? addr.slice(0, 6) + "…" + addr.slice(-4) : addr;
}

/** Mixes a #rrggbb colour toward white by f (0..1). */
export function lighten(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const m = (c) => Math.round(c + (255 - c) * f);
  return `rgb(${m(r)},${m(g)},${m(b)})`;
}

/**
 * Draws one ramp in unit space.
 * o: { wobble (radians), flash 0..1, selected, ghost, dashed, alpha }
 */
export function drawRamp(ctx, p, color, o = {}) {
  const [x1, y1, x2, y2, kind] = p;
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  const flash = o.flash || 0;
  const col = flash > 0.01 ? lighten(color, flash * 0.65) : color;
  ctx.save();
  ctx.globalAlpha = o.alpha == null ? 1 : o.alpha;
  if (o.wobble) {
    ctx.translate(cx, cy);
    ctx.rotate(o.wobble);
    ctx.translate(-cx, -cy);
  }
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (o.selected) {
    ctx.strokeStyle = "rgba(35,28,20,.16)";
    ctx.lineWidth = 5.2;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  if (flash > 0.02) {
    ctx.strokeStyle = color;
    ctx.globalAlpha = (o.alpha == null ? 1 : o.alpha) * 0.28 * flash;
    ctx.lineWidth = 3 + 3.5 * flash;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.globalAlpha = o.alpha == null ? 1 : o.alpha;
  }
  if (o.dashed) ctx.setLineDash([1.6, 1.4]);
  if (kind === 1) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const lead = 1.6;
    const n = Math.max(4, Math.round((len - 2 * lead) / 2.2));
    const amp = 1.5 * (1 + (o.pulse || 0));
    ctx.strokeStyle = col;
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 + ux * lead, y1 + uy * lead);
    for (let i = 1; i <= n; i++) {
      const t = lead + ((len - 2 * lead) * (i - 0.5)) / n;
      const s = i % 2 ? 1 : -1;
      ctx.lineTo(x1 + ux * t + nx * amp * s, y1 + uy * t + ny * amp * s);
    }
    ctx.lineTo(x2 - ux * lead, y2 - uy * lead);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = THEME.ink;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(x1, y1, 1.15, 0, 7);
    ctx.arc(x2, y2, 1.15, 0, 7);
    ctx.fill();
  } else {
    ctx.strokeStyle = THEME.ink;
    ctx.lineWidth = 2.7;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.restore();
}

/** A bell hanging at [x, y]. o: { lit, swing (radians), flash 0..1 } */
export function drawBell(ctx, [x, y], o = {}) {
  ctx.save();
  if (o.flash > 0.02) {
    ctx.strokeStyle = `rgba(201,138,0,${0.7 * o.flash})`;
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.arc(x, y, 3.4 + (1 - o.flash) * 7, 0, 7);
    ctx.stroke();
  }
  ctx.translate(x, y - 3.4);
  ctx.rotate(o.swing || 0);
  ctx.lineWidth = 0.6;
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#15120E";
  ctx.fillStyle = "#15120E";
  ctx.beginPath(); // clapper
  ctx.arc(0, 6, 0.95, 0, 7);
  ctx.fill();
  ctx.fillStyle = o.lit ? "#FFC21A" : "#FFFDF6";
  ctx.beginPath();
  ctx.moveTo(-3.3, 5.6);
  ctx.quadraticCurveTo(-2.1, 4.4, -2.1, 2.6);
  ctx.quadraticCurveTo(-2.1, 0, 0, 0);
  ctx.quadraticCurveTo(2.1, 0, 2.1, 2.6);
  ctx.quadraticCurveTo(2.1, 4.4, 3.3, 5.6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath(); // loop it hangs from
  ctx.arc(0, -0.6, 0.6, 0, 7);
  ctx.stroke();
  ctx.restore();
}

export function drawMarble(ctx, x, y, r = 3, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = "rgba(35,28,20,.16)";
  ctx.beginPath();
  ctx.ellipse(x + 0.5, y + r * 0.95, r * 0.9, r * 0.28, 0, 0, 7);
  ctx.fill();
  const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.45, r * 0.1, x, y, r);
  g.addColorStop(0, "#5E5448");
  g.addColorStop(0.45, "#2A2118");
  g.addColorStop(1, "#120D08");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 7);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.9)";
  ctx.beginPath();
  ctx.ellipse(x - r * 0.38, y - r * 0.42, r * 0.22, r * 0.14, -0.7, 0, 7);
  ctx.fill();
  ctx.restore();
}

/** Marble position (units) from a flat path at fractional step t. */
export function pathPoint(path, t) {
  const last = path.length / 2 - 1;
  const k = Math.max(0, Math.min(last, Math.floor(t)));
  const f = k >= last ? 0 : Math.max(0, Math.min(1, t - k));
  const a = k * 2;
  const b = Math.min(last, k + 1) * 2;
  return [(path[a] + (path[b] - path[a]) * f) / S, (path[a + 1] + (path[b + 1] - path[a + 1]) * f) / S];
}

export function rampLenUnits(p) {
  return Math.hypot(p[2] - p[0], p[3] - p[1]);
}

export const prefersReducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
