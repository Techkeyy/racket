import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { simulate, checksum, encodeRamps, decodeRamps, rampProblem } from "../js/marble.js";

const here = dirname(fileURLToPath(import.meta.url));
const vectors = JSON.parse(readFileSync(join(here, "../../testdata/vectors.json"), "utf8"));

test("vectors file has 160 cases", () => assert.equal(vectors.length, 160));

vectors.forEach((v, i) => {
  test(`vector ${i}: ${v.reason || "ok"}`, () => {
    const r = simulate(v.start, v.ramps, { track: true, bells: v.bells });
    assert.equal(r.ok, v.ok, "ok");
    assert.equal(r.reason, v.reason, "reason");
    assert.deepEqual(r.exit, v.exit, "exit");
    assert.equal(r.steps, v.steps, "steps");
    assert.equal(checksum(r.samples), v.checksum, "checksum");
    assert.equal(r.hits.length, v.hits, "hit count");
    assert.deepEqual(r.rings, v.rings, "rings");
    assert.equal(r.path.length, 2 * (r.steps + 1), "path length");
  });
});

import { bellsFor } from "../js/bells.js";

test("bells hang where the reference says, for 129 layouts", () => {
  const all = JSON.parse(readFileSync(join(here, "../../testdata/bells.json"), "utf8"));
  assert.equal(all.length, 129);
  for (const c of all) assert.deepEqual(bellsFor(c.parent, c.layout), c.bells);
});

test("ramp wire format round trips", () => {
  const s = "12,20,60,30,0;40,50,80,44,1";
  assert.equal(encodeRamps(decodeRamps(s)), s);
  assert.equal(decodeRamps(""). length, 0);
});

test("ramp rules", () => {
  assert.equal(rampProblem([12, 20, 60, 30, 0]), "");
  assert.match(rampProblem([12, 20, 14, 20, 0]), /short/);
  assert.match(rampProblem([0, 20, 100, 20, 0]), /long/);
  assert.match(rampProblem([12, 5, 40, 20, 0]), /high|low/);
});

import { noteIndexForLength, volumeForImpact, rampFreq, midiForIndex } from "../js/sound.js";

test("sound: longer ramps are lower, notes stay on the pentatonic scale", () => {
  assert.ok(rampFreq(60, 0) < rampFreq(8, 0));
  for (let len = 8; len <= 60; len++) {
    const semis = midiForIndex(noteIndexForLength(len)) % 12; // C is 0 when base is 60
    assert.ok([0, 2, 4, 7, 9].includes(semis), `len ${len} -> ${semis}`);
  }
});

test("sound: tiny hits are silent, bigger hits are louder", () => {
  assert.equal(volumeForImpact(50), 0);
  assert.ok(volumeForImpact(400) > 0);
  assert.ok(volumeForImpact(1500) > volumeForImpact(400));
});

import { statusFor } from "../js/builder.js";

test("status text for the main builder situations", () => {
  const P = [[10, 20, 30, 25, 0]];
  const sim = (reason, rings = [5, -1, -1]) => ({ reason, rings, ok: !reason });
  assert.match(statusFor([], sim("missed bell 1", [-1, -1, -1])).text, /Drag anywhere/);
  assert.match(statusFor(P, sim("stuck")).text, /stuck/);
  assert.match(statusFor(P, sim("escaped")).text, /top/);
  const part = statusFor(P, sim("missed bell 2"));
  assert.equal(part.title, "1 of 3 bells");
  assert.equal(part.ready, false);
  assert.equal(statusFor(P, sim("", [5, 9, 12])).ready, true);
});

import { CASES, LAYOUT } from "../js/referee.js";

test("referee: each example does what its button says", () => {
  const got = CASES.map((c) => rampsVerdict(c.ramps));
  assert.deepEqual(got, ["ok", "missed bell 1", "stuck", "bad ramp", "too many"]);
  function rampsVerdict(text) {
    const ramps = decodeRamps(text);
    if (ramps.length > 6) return "too many";
    if (ramps.some(rampProblem)) return "bad ramp";
    return simulate([51200, 0, 0, 0], ramps, { bells: bellsFor(0, LAYOUT) }).reason || "ok";
  }
});

import { classifyAdena, humanizeReason, gnowebFormUrl, signBuild } from "../js/wallet.js";

test("wallet: cancel, failure and success are told apart", () => {
  assert.equal(classifyAdena({ code: 4000, status: "failure", type: "TRANSACTION_REJECTED" }).status, "cancelled");
  assert.equal(classifyAdena({ code: 0, status: "success", type: "TRANSACTION_SUCCESS", data: { hash: "x" } }).status, "success");
  const f = classifyAdena({ code: 4001, status: "failure", type: "TRANSACTION_FAILED", data: { error: { message: "panic: missed bell 2" } } });
  assert.equal(f.status, "failed");
  assert.equal(f.reason, "The marble never rings the middle bell.");
  assert.equal(classifyAdena({ code: 2000, status: "failure", type: "WALLET_LOCKED" }).status, "failed");
  assert.equal(humanizeReason("insufficient coins to pay fee"), "This account doesn't have enough coins to pay the network fee.");
});

test("wallet: gnoweb fallback link is prefilled", () => {
  const net = { gnoweb: "https://onyx.testnets.gno.land", realm: "gno.land/r/g1abc/racket/v1" };
  assert.equal(
    gnowebFormUrl(net, 7, 2, "1,10,30,20,0;2,3"),
    "https://onyx.testnets.gno.land/r/g1abc/racket/v1$help&func=Build&parent=7&layout=2&ramps=1%2C10%2C30%2C20%2C0%3B2%2C3"
  );
});

test("wallet: signBuild sends the Build call with network info", async () => {
  const calls = [];
  const adena = {
    AddEstablish: async () => ({ code: 0, status: "success", type: "CONNECTION_SUCCESS" }),
    GetAccount: async () => ({ code: 0, data: { address: "g1me", coins: "5000000ugnot" } }),
    DoContract: async (tx) => (calls.push(tx), { code: 0, status: "success", data: { hash: "h" } }),
  };
  const net = { realm: "gno.land/r/x/racket/v1", chainId: "onyx-1", rpc: "https://rpc", label: "Onyx" };
  const r = await signBuild({ adena, net, parent: 4, layout: 1, rampsText: "1,10,30,20,0" });
  assert.equal(r.status, "success");
  const m = calls[0].messages[0];
  assert.equal(m.type, "/vm.m_call");
  assert.equal(m.value.func, "Build");
  assert.deepEqual(m.value.args, ["4", "1", "1,10,30,20,0"]);
  assert.equal(m.value.send, "");
  assert.deepEqual(calls[0].networkInfo, { chainId: "onyx-1", rpcUrl: "https://rpc" });
});

test("wallet: user cancel is reported as cancelled", async () => {
  const adena = {
    AddEstablish: async () => ({ code: 0, status: "success" }),
    GetAccount: async () => ({ data: { address: "g1me", coins: "0ugnot" } }),
    DoContract: async () => ({ code: 4000, status: "failure", type: "TRANSACTION_REJECTED" }),
  };
  const r = await signBuild({ adena, net: { realm: "r", chainId: "c", rpc: "u" }, parent: 1, rampsText: "x" });
  assert.equal(r.status, "cancelled");
});

import { parseRun, parseQevalString, toBase64, fromBase64 } from "../js/chain.js";

test("chain: parses a qeval string with Go escapes into Run lines", () => {
  const raw = '("2|1|2|2|g1abc|39365,398,265,542|301|1|5,61,29,68,1;33,20,61,13,0|3\\n1|0|1|1|g1def|52731,213,-532,655|274|0|33,62,54,67,1|2\\n" string)';
  const text = parseQevalString(raw);
  const rooms = parseRun(text);
  assert.equal(rooms.length, 2);
  assert.equal(rooms[0].id, 2);
  assert.deepEqual(rooms[0].exit, [39365, 398, 265, 542]);
  assert.deepEqual(rooms[0].ramps[0], [5, 61, 29, 68, 1]);
  assert.deepEqual(rooms[0].children, [3]);
  assert.equal(rooms[0].layout, 1);
  assert.deepEqual(rooms[0].bells, bellsFor(1, 1));
  assert.deepEqual(rooms[1].exit, [52731, 213, -532, 655]);
  assert.equal(fromBase64(toBase64("héllo")), "héllo");
});

test("chain: room 0 has no ramps or builder", () => {
  const [r] = parseRun("0|0|0|0||51200,0,0,0|0|0||1");
  assert.deepEqual(r.ramps, []);
  assert.equal(r.builder, "");
  assert.deepEqual(r.children, [1]);
});

import { LESSON, STEPS, createGuide } from "../js/guide.js";

test("preview: no ramps ring nothing, then each step rings one more bell", () => {
  const rung = STEPS.map((s) => simulate(LESSON.start, s.ramps, { bells: LESSON.bells }).rings.filter((r) => r >= 0).length);
  assert.deepEqual(rung, [0, 1, 2, 3, 3]);
  assert.ok(STEPS.every((s) => s.ramps.every((r) => !rampProblem(r))));
});

test("preview: its board never counts as the visitor's own ramps", () => {
  const node = () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, children: [], append() {}, addEventListener() {}, focus() {} });
  globalThis.document = { getElementById: node, createElement: node };
  globalThis.requestAnimationFrame = () => {};
  const openWhenDrawn = [];
  const builder = { open: () => openWhenDrawn.push(guide.open), lesson: () => openWhenDrawn.push(guide.open) };
  const guide = createGuide({ builder, onStart() {}, onEnd() {}, onWin() {} });
  guide.start(0);
  assert.deepEqual(openWhenDrawn, [true, true]);
  guide.stop();
  assert.equal(guide.open, false);
  delete globalThis.document;
});
