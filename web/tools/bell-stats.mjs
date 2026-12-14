// How hard are the bell rooms? Finds the fewest ramps the search needs for each.
import { readFileSync } from "node:fs";
import { bellsFor, runBells, search } from "../js/bells.js";
const cases = JSON.parse(readFileSync(new URL("../../testdata/vectors.json", import.meta.url), "utf8")).slice(0, 40);
let seed = 5;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const need = { 0: 0, 1: 0, 2: 0, 3: 0, "4 to 6": 0, "not found": 0 };
const blocked = [];
for (let i = 0; i < cases.length; i++) {
  let ways = 0;
  for (let v = 0; v < 3; v++) {
    const b = bellsFor(i, v), s = cases[i].start;
    let n = "not found";
    if (runBells(s, [], b).solved) n = 0;
    else for (const [max, tries, key] of [[1, 1500, 1], [2, 5000, 2], [3, 8000, 3], [6, 20000, "4 to 6"]]) if (search(s, b, max, tries, rnd)) { n = key; break; }
    need[n]++;
    if (n !== "not found") ways++;
  }
  if (!ways) blocked.push(i);
}
console.log("fewest ramps found, over 120 layouts:", need, "rooms with no solvable layout:", blocked);
