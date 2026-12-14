import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { simulate, checksum, encodePlanks, decodePlanks, plankProblem } from "../js/marble.js";

const here = dirname(fileURLToPath(import.meta.url));
const vectors = JSON.parse(readFileSync(join(here, "../../testdata/vectors.json"), "utf8"));

test("vectors file has 160 cases", () => assert.equal(vectors.length, 160));

vectors.forEach((v, i) => {
  test(`vector ${i}: ${v.reason || "ok"}`, () => {
    const r = simulate(v.start, v.planks, { track: true });
    assert.equal(r.ok, v.ok, "ok");
    assert.equal(r.reason, v.reason, "reason");
    assert.deepEqual(r.exit, v.exit, "exit");
    assert.equal(r.steps, v.steps, "steps");
    assert.equal(checksum(r.samples), v.checksum, "checksum");
    assert.equal(r.hits.length, v.hits, "hit count");
    assert.equal(r.path.length, 2 * (r.steps + 1), "path length");
  });
});

test("plank wire format round trips", () => {
  const s = "12,20,60,30,0;40,50,80,44,1";
  assert.equal(encodePlanks(decodePlanks(s)), s);
  assert.equal(decodePlanks(""). length, 0);
});

test("plank rules", () => {
  assert.equal(plankProblem([12, 20, 60, 30, 0]), "");
  assert.match(plankProblem([12, 20, 14, 20, 0]), /short/);
  assert.match(plankProblem([0, 20, 100, 20, 0]), /long/);
  assert.match(plankProblem([12, 5, 40, 20, 0]), /high|low/);
});

import { noteIndexForLength, volumeForImpact, plankFreq, midiForIndex } from "../js/sound.js";

test("sound: longer planks are lower, notes stay on the pentatonic scale", () => {
  assert.ok(plankFreq(60, 0) < plankFreq(8, 0));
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
  const sim = (reason) => ({ reason });
  const P = [[10, 20, 30, 25, 0]];
  assert.match(statusFor([], sim("")).text, /Drag anywhere/);
  assert.match(statusFor([P[0], P[0], P[0]], sim("stuck")).text, /stuck/);
  assert.match(statusFor([P[0], P[0], P[0]], sim("escaped")).text, /top/);
  const m = statusFor([P[0], P[0], P[0]], sim("missed plank 3"));
  assert.match(m.text, /Plank 3 isn't touched yet/);
  assert.equal(m.missed, 2);
  assert.match(statusFor([P[0]], sim("")).text, /Add 2 more planks/);
  const ok = statusFor([P[0], P[0], P[0]], sim(""));
  assert.equal(ok.ready, true);
  assert.match(ok.text, /It works. Add it to the run/);
});

import { classifyAdena, humanizeReason, gnowebFormUrl, signBuild } from "../js/wallet.js";

test("wallet: cancel, failure and success are told apart", () => {
  assert.equal(classifyAdena({ code: 4000, status: "failure", type: "TRANSACTION_REJECTED" }).status, "cancelled");
  assert.equal(classifyAdena({ code: 0, status: "success", type: "TRANSACTION_SUCCESS", data: { hash: "x" } }).status, "success");
  const f = classifyAdena({ code: 4001, status: "failure", type: "TRANSACTION_FAILED", data: { error: { message: "panic: missed plank 2" } } });
  assert.equal(f.status, "failed");
  assert.equal(f.reason, "Plank 2 isn't touched by the marble.");
  assert.equal(classifyAdena({ code: 2000, status: "failure", type: "WALLET_LOCKED" }).status, "failed");
  assert.equal(humanizeReason("insufficient coins to pay fee"), "This account doesn't have enough coins to pay the network fee.");
});

test("wallet: gnoweb fallback link is prefilled", () => {
  const net = { gnoweb: "https://onyx.testnets.gno.land", realm: "gno.land/r/g1abc/racket/v0" };
  assert.equal(
    gnowebFormUrl(net, 7, "1,10,30,20,0;2,3"),
    "https://onyx.testnets.gno.land/r/g1abc/racket/v0$help&func=Build&parent=7&planks=1%2C10%2C30%2C20%2C0%3B2%2C3"
  );
});

test("wallet: signBuild sends the Build call with network info", async () => {
  const calls = [];
  const adena = {
    AddEstablish: async () => ({ code: 0, status: "success", type: "CONNECTION_SUCCESS" }),
    GetAccount: async () => ({ code: 0, data: { address: "g1me", coins: "5000000ugnot" } }),
    DoContract: async (tx) => (calls.push(tx), { code: 0, status: "success", data: { hash: "h" } }),
  };
  const net = { realm: "gno.land/r/x/racket/v0", chainId: "onyx-1", rpc: "https://rpc", label: "Onyx" };
  const r = await signBuild({ adena, net, parent: 4, planksText: "1,10,30,20,0" });
  assert.equal(r.status, "success");
  const m = calls[0].messages[0];
  assert.equal(m.type, "/vm.m_call");
  assert.equal(m.value.func, "Build");
  assert.deepEqual(m.value.args, ["4", "1,10,30,20,0"]);
  assert.equal(m.value.send, "");
  assert.deepEqual(calls[0].networkInfo, { chainId: "onyx-1", rpcUrl: "https://rpc" });
});

test("wallet: user cancel is reported as cancelled", async () => {
  const adena = {
    AddEstablish: async () => ({ code: 0, status: "success" }),
    GetAccount: async () => ({ data: { address: "g1me", coins: "0ugnot" } }),
    DoContract: async () => ({ code: 4000, status: "failure", type: "TRANSACTION_REJECTED" }),
  };
  const r = await signBuild({ adena, net: { realm: "r", chainId: "c", rpc: "u" }, parent: 1, planksText: "x" });
  assert.equal(r.status, "cancelled");
});

import { parseRun, parseQevalString, toBase64, fromBase64 } from "../js/chain.js";

test("chain: parses a qeval string with Go escapes into Run lines", () => {
  const raw = '("2|1|2|2|g1abc|39365,398,265,542|301|5,61,29,68,1;33,20,61,13,0|3\\n1|0|1|1|g1def|52731,213,-532,655|274|33,62,54,67,1|2\\n" string)';
  const text = parseQevalString(raw);
  const rooms = parseRun(text);
  assert.equal(rooms.length, 2);
  assert.equal(rooms[0].id, 2);
  assert.deepEqual(rooms[0].exit, [39365, 398, 265, 542]);
  assert.deepEqual(rooms[0].planks[0], [5, 61, 29, 68, 1]);
  assert.deepEqual(rooms[0].children, [3]);
  assert.deepEqual(rooms[1].exit, [52731, 213, -532, 655]);
  assert.equal(fromBase64(toBase64("héllo")), "héllo");
});

test("chain: room 0 has no planks or builder", () => {
  const [r] = parseRun("0|0|0|0||51200,0,0,0|0||1");
  assert.deepEqual(r.planks, []);
  assert.equal(r.builder, "");
  assert.deepEqual(r.children, [1]);
});
