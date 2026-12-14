// Demo backend: the same interface as the chain backend, but backed by fixture data.
// Only used when the visitor opens ?demo=1. Builds here stay in this tab and are never sent anywhere.
import { DEMO_LINES, DEMO_TIP } from "./demo-data.js";
import { parseRunLine } from "./chain.js";
import { bellsFor, LAYOUTS } from "./bells.js";
import { simulate, decodeRamps, rampProblem, encodeRamps, RULES } from "./marble.js";

export function demoBackend() {
  const rooms = DEMO_LINES.map(parseRunLine);
  let tip = DEMO_TIP;
  const byId = (id) => rooms[id];

  function path(from, limit) {
    const out = [];
    let r = byId(from);
    while (r && out.length < limit) {
      out.push(r);
      if (r.id === 0) break;
      r = byId(r.parent);
    }
    return out;
  }
  function problem(parent, layout, text) {
    if (!byId(parent)) return "There is no such room to build under.";
    if (!(layout >= 0 && layout < LAYOUTS)) return "There is no such set of bells.";
    const ramps = decodeRamps(text);
    if (ramps.length < RULES.minRamps || ramps.length > RULES.maxRamps) return `A room needs ${RULES.minRamps} to ${RULES.maxRamps} ramps.`;
    for (const p of ramps) {
      const bad = rampProblem(p);
      if (bad) return bad;
    }
    const r = simulate(byId(parent).exit, ramps, { bells: bellsFor(parent, layout) });
    return r.ok ? "" : r.reason;
  }
  return {
    kind: "demo",
    async run(from, limit) {
      return path(from === -1 ? tip : from, limit).map((r) => ({ ...r, children: r.children.slice() }));
    },
    async stats() {
      return { rooms: rooms.length, tip, builders: new Set(rooms.slice(1).map((r) => r.builder)).size };
    },
    async check(parent, layout, text) {
      return problem(parent, layout, text) || "ok";
    },
    /** Local only. Mirrors the realm's rules so the whole flow can be tried without a wallet. */
    async build(parent, layout, text, builder) {
      const bad = problem(parent, layout, text);
      if (bad) throw new Error(bad);
      const p = byId(parent);
      const ramps = decodeRamps(text);
      const bells = bellsFor(parent, layout);
      const sim = simulate(p.exit, ramps, { bells });
      const id = rooms.length;
      const score = p.score + (builder !== p.builder ? 1 : 0);
      rooms.push({ id, parent, depth: p.depth + 1, score, builder, exit: sim.exit, steps: sim.steps, layout, bells, ramps, rampsText: encodeRamps(ramps), children: [] });
      p.children.push(id);
      if (parent === tip || score > byId(tip).score) tip = id;
      return id;
    },
  };
}
