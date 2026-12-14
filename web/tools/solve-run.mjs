// Solves one long run of rooms for the shared test cases. The Python reference then judges every one.
import { writeFileSync } from "node:fs";
import { simulate } from "../js/marble.js";
import { bellsFor, search, LAYOUTS } from "../js/bells.js";

let seed = 20261214;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
let start = [51200, 0, 0, 0];
const run = [];
for (let parent = 0; parent < 40; parent++) {
  const bells = bellsFor(parent, parent % LAYOUTS);
  const ramps = search(start, bells, 2 + (parent % 5), 10000, rnd) || search(start, bells, 6, 1e6, rnd); // from 2 ramps to 6
  run.push(ramps);
  start = simulate(start, ramps, { bells }).exit;
}
writeFileSync(new URL("../../testdata/run.json", import.meta.url), "[\n" + run.map((r) => JSON.stringify(r)).join(",\n") + "\n]\n");
console.log(run.length, "rooms");
