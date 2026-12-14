import test from "node:test";
import assert from "node:assert/strict";
import { bellsFor, runBells, search, BELL_RULES } from "../js/bells.js";

test("bells are repeatable, inside the room and well apart", () => {
  for (let id = 0; id < 2000; id++)
    for (let v = 0; v < BELL_RULES.layouts; v++) {
      const b = bellsFor(id, v);
      assert.deepEqual(b, bellsFor(id, v));
      b.forEach(([x, y], i) => {
        assert.ok(x >= 3 && x <= 97 && y >= 17 && y <= 63, `${id}/${v}: ${b}`);
        if (i) assert.ok(Math.abs(x - b[i - 1][0]) >= 24, `${id}/${v}: ${b}`);
      });
    }
});

test("the first ten rooms can be solved one after another, and none by doing nothing", () => {
  let seed = 3;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  let start = [51200, 0, 0, 0];
  for (let id = 0; id < 10; id++) {
    const bells = bellsFor(id, 0);
    assert.equal(runBells(start, [], bells).solved, false);
    const found = search(start, bells, 6, 40000, rnd);
    assert.ok(found, `room ${id + 1}`);
    start = runBells(start, found, bells).exit;
  }
});
