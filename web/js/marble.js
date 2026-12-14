// Racket marble physics: a line-for-line port of reference/marble.py.
// Integers only. 1024 = one unit. Division truncates toward zero.
// All intermediates stay below 2^53, so plain Numbers are exact.

export const S = 1024;
export const W = 100 * S;
export const H = 75 * S;
export const R = 3 * S;
const G = 14;
const VMAX = 2000;
export const MAX_STEPS = 900;
const SAMPLE = 5;
const BOUNCE = [14, 18]; // wood, spring (tenths)

export const RULES = { minPlanks: 3, maxPlanks: 8, minLen: 8, maxLen: 60, yMin: 10, yMax: 68, xMax: 100 };

// Exact truncating division for integers (no float rounding).
function div(a, b) {
  return (a - (a % b)) / b;
}
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * simulate([x, y, vx, vy], planks, opts)
 * planks: [[x1, y1, x2, y2, kind], ...] in whole units.
 * opts.track: also return `path`, a flat [x0,y0,x1,y1,...] of the marble after every step
 * (index 0 is the start), for smooth playback.
 * Returns { ok, reason, exit, steps, samples, hits, touched, path? }
 * hits: [step, plankIndex, impact] in order, used for sound.
 * touched: boolean per plank.
 */
export function simulate(start, planks, opts = {}) {
  let [x, y, vx, vy] = start;
  const segs = planks.map(([a, b, c, d, k]) => [a * S, b * S, c * S, d * S, k]);
  const touched = segs.map(() => false);
  const resting = segs.map(() => false);
  const samples = [[x, y]];
  const hits = [];
  const path = opts.track ? [x, y] : null;

  const result = (reason, steps) => ({
    ok: reason === "",
    reason,
    exit: [x, y - H, vx, vy],
    steps,
    samples,
    hits,
    touched,
    ...(path ? { path } : {}),
  });

  for (let step = 1; step <= MAX_STEPS; step++) {
    vy += G;
    vx = clamp(vx, -VMAX, VMAX);
    vy = clamp(vy, -VMAX, VMAX);
    x += vx;
    y += vy;
    if (x < R) {
      x = R;
      if (vx < 0) vx = div(-vx * 4, 10);
    } else if (x > W - R) {
      x = W - R;
      if (vx > 0) vx = div(-vx * 4, 10);
    }
    for (let i = 0; i < segs.length; i++) {
      const [ax, ay, bx, by, kind] = segs[i];
      const ex = bx - ax;
      const ey = by - ay;
      const length2 = ex * ex + ey * ey;
      const t = clamp((x - ax) * ex + (y - ay) * ey, 0, length2);
      const px = ax + div(ex * div(t, S), div(length2, S));
      const py = ay + div(ey * div(t, S), div(length2, S));
      const dx = x - px;
      const dy = y - py;
      const d2 = dx * dx + dy * dy;
      if (d2 >= R * R || d2 === 0) {
        resting[i] = false;
        continue;
      }
      let d = R;
      for (let n = 0; n < 5; n++) d = div(d + div(d2, d), 2);
      if (d === 0) d = 1;
      const nx = div(dx * S, d);
      const ny = div(dy * S, d);
      x = px + div(nx * R, S);
      y = py + div(ny * R, S);
      const vn = div(vx * nx + vy * ny, S);
      if (vn < 0) {
        if (!resting[i]) hits.push([step, i, -vn]);
        vx -= div(div(vn * nx, S) * BOUNCE[kind], 10);
        vy -= div(div(vn * ny, S) * BOUNCE[kind], 10);
      }
      touched[i] = resting[i] = true;
    }
    if (path) path.push(x, y);
    if (y < 0) return result("escaped", step);
    if (step % SAMPLE === 0) samples.push([x, y]);
    if (y > H) {
      samples.push([x, y]);
      for (let i = 0; i < touched.length; i++) {
        if (!touched[i]) return result("missed plank " + (i + 1), step);
      }
      return result("", step);
    }
  }
  return result("stuck", MAX_STEPS);
}

export function checksum(samples) {
  let h = 0;
  for (const [x, y] of samples) h = (h * 31 + x * 7 + y) % 1000003;
  return h;
}

// ---- plank helpers shared by the builder and chain code ----

export function plankLen2(p) {
  const dx = p[2] - p[0];
  const dy = p[3] - p[1];
  return dx * dx + dy * dy;
}

/** Returns "" when the plank obeys the room rules, otherwise a short reason. */
export function plankProblem(p) {
  for (let i = 0; i < 4; i++) if (!Number.isInteger(p[i])) return "Planks sit on whole units.";
  if (p[4] !== 0 && p[4] !== 1) return "Unknown plank kind.";
  if (p[0] < 0 || p[2] < 0 || p[0] > RULES.xMax || p[2] > RULES.xMax) return "A plank is outside the room.";
  if (p[1] < RULES.yMin || p[3] < RULES.yMin || p[1] > RULES.yMax || p[3] > RULES.yMax) return "A plank is too high or too low.";
  const l2 = plankLen2(p);
  if (l2 < RULES.minLen * RULES.minLen) return "A plank is too short.";
  if (l2 > RULES.maxLen * RULES.maxLen) return "A plank is too long.";
  return "";
}

export function encodePlanks(planks) {
  return planks.map((p) => p.join(",")).join(";");
}

export function decodePlanks(s) {
  if (!s) return [];
  return s.split(";").map((part) => part.split(",").map(Number));
}
