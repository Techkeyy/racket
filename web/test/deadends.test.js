// A nasty room must never end the run: from every extreme way a marble can enter,
// some three-ramp room gets it out again.
import test from "node:test";
import assert from "node:assert/strict";
import { simulate, S } from "../js/marble.js";
import { bellsFor, search, LAYOUTS } from "../js/bells.js";

let seed = 7; // a fixed seed, so a failure can be repeated
const rnd = (a, b) => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return a + Math.floor((seed / 2147483648) * (b - a + 1));
};
function ramp() {
  const x = rnd(0, 80), y = rnd(12, 66), l = rnd(12, 40);
  const y2 = y + (rnd(0, 1) ? 1 : -1) * rnd(2, 16);
  return [x, y, Math.min(100, x + l), Math.max(10, Math.min(68, y2)), rnd(0, 3) ? 0 : 1];
}

test("490 extreme entries, all the way to top speed into a wall, can be continued", () => {
  let entries = 0;
  for (const x of [3, 4, 15, 50, 85, 96, 97])
    for (const vx of [-2000, -1000, -1, 0, 1, 1000, 2000])
      for (const vy of [0, 14, 700, 1400, 2000])
        for (const y of [1, 2000]) {
          entries++;
          let tries = 0;
          while (!simulate([x * S, y, vx, vy], [ramp(), ramp(), ramp()]).ok) {
            assert.ok(++tries < 40000, `no way out from x=${x} y=${y} vx=${vx} vy=${vy}`);
          }
        }
  assert.equal(entries, 490);
});

test("60 extreme entries with real bells: some layout can always be solved", () => {
  const r = () => rnd(0, 1e6) / 1000001;
  for (let i = 0; i < 60; i++) {
    const start = [rnd(3, 97) * S, rnd(1, 2000), rnd(-2000, 2000), rnd(0, 2000)];
    let found = null;
    for (let l = 0; l < LAYOUTS && !found; l++) found = search(start, bellsFor(i, l), 6, 20000, r);
    assert.ok(found, `no way through for ${start} under room ${i}`);
  }
});
