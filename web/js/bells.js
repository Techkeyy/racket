// Bells: three fixed targets per room. The marble rings a bell by passing through it.
// Whole numbers only, so the chain hangs exactly the same bells.
import { simulate, S, RULES } from "./marble.js";

export const LAYOUTS = 3; // sets of bells to choose from under one parent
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

/** Runs a room: did every bell ring, and did the marble leave through the bottom? */
export function runRoom(start, ramps, bells) {
  const sim = simulate(start, ramps, { track: true, bells });
  return { ...sim, rung: sim.rings.filter((s) => s >= 0).length };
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
    const r = simulate(start, c, { bells });
    return r.rings.filter((s) => s >= 0).length + (r.reason === "stuck" || r.reason === "escaped" ? 0 : 0.5);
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
