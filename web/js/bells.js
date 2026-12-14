// Bells: three fixed targets per room. The marble rings a bell by passing through it.
// Whole numbers only, so the chain can compute exactly the same bells later.
import { simulate, S, RULES } from "./marble.js";

export const BELL_RULES = { maxPlanks: 6, reach: 6, layouts: 3 }; // reach: marble radius 3 + bell radius 3
const BANDS = [[17, 27], [34, 45], [52, 63]]; // one bell high, one in the middle, one low
const GAP = 24; // neighbours are at least this far apart sideways, so one fall can't ring them all

/** The bells for layout 0..2 of the room under `parent`: [[x, y], ...] from top to bottom. */
export function bellsFor(parent, layout) {
  let h = (parent * 7919 + layout * 104729 + 1) % 2147483647;
  const next = (lo, hi) => {
    h = (h * 48271) % 2147483647;
    return lo + (Math.floor(h / 1024) % (hi - lo + 1));
  };
  for (let i = 0; i < 4; i++) next(0, 1);
  const out = [];
  for (const [lo, hi] of BANDS) {
    let x = next(9, 91);
    const prev = out.length ? out[out.length - 1][0] : -100;
    if (Math.abs(x - prev) < GAP) x = prev < 50 ? prev + GAP + next(0, 12) : prev - GAP - next(0, 12);
    out.push([x, next(lo, hi)]);
  }
  return out;
}

/** The step at which each bell is first rung, or -1. `path` is the tracked path of simulate(). */
export function ringSteps(path, bells) {
  const r2 = (BELL_RULES.reach * S) ** 2;
  return bells.map(([bx, by]) => {
    for (let i = 0; i < path.length; i += 2) {
      const dx = path[i] - bx * S;
      const dy = path[i + 1] - by * S;
      if (dx * dx + dy * dy < r2) return i / 2;
    }
    return -1;
  });
}

/** Runs a room under the bell rules. A ramp the marble never touches is allowed. */
export function runBells(start, planks, bells) {
  const sim = simulate(start, planks, { track: true });
  const rings = ringSteps(sim.path, bells);
  const rung = rings.filter((s) => s >= 0).length;
  const out = sim.reason !== "stuck" && sim.reason !== "escaped";
  return { ...sim, rings, rung, out, solved: out && rung === bells.length };
}

/** Searches for a solution with at most `max` ramps. Returns it, or null after `tries` attempts. */
export function search(start, bells, max, tries, rnd = Math.random) {
  const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const fits = ([a, b, c, d]) => {
    const l2 = (c - a) ** 2 + (d - b) ** 2;
    return a >= 0 && c <= RULES.xMax && Math.min(b, d) >= RULES.yMin && Math.max(b, d) <= RULES.yMax && l2 >= RULES.minLen ** 2 && l2 <= RULES.maxLen ** 2;
  };
  const ramp = () => {
    for (;;) {
      const x = int(0, 88), y = int(12, 66);
      const p = [x, y, x + int(8, 34), y + int(-16, 16), int(0, 3) ? 0 : 1];
      if (fits(p)) return p;
    }
  };
  const score = (c) => {
    const r = runBells(start, c, bells);
    return r.rung + (r.out ? 0.5 : 0);
  };
  const goal = bells.length + 0.5;
  for (let t = 0; t < tries; ) {
    let cur = [ramp()];
    let best = score(cur);
    for (let i = 0; i < 400 && t < tries; i++, t++) {
      if (best === goal) return cur;
      const c = cur.map((p) => p.slice());
      const k = int(0, c.length - 1);
      const m = int(0, 9);
      if (m < 2 && c.length < max) c.push(ramp());
      else if (m < 4) c[k] = ramp();
      else {
        c[k][int(0, 3)] += int(-5, 5);
        if (!fits(c[k])) continue;
      }
      const s = score(c);
      if (s >= best) [cur, best] = [c, s];
    }
    if (best === goal) return cur;
  }
  return null;
}
