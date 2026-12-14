// "Fool the referee": five rooms under the drop, sent to the realm's own Check. Nothing is signed or stored.
import { bellsFor } from "./bells.js";
import { decodeRamps } from "./marble.js";
import { roomThumb, stamp } from "./svg.js";
import { SKINS } from "./draw.js";
import { humanizeReason } from "./wallet.js";

const LAYOUT = 2;
const CASES = [
  { name: "An honest room", ramps: "26,27,40,38,0;49,52,67,48,1" },
  { name: "Skips a bell", ramps: "26,27,40,38,0;49,52,67,48,0" },
  { name: "Traps the marble", ramps: "48,37,60,46,0;60,46,81,36,0" },
  { name: "Ramp through the wall", ramps: "26,27,40,38,0;80,52,120,48,0" },
  { name: "Seven ramps", ramps: "5,20,20,24,0;5,30,20,34,0;5,40,20,44,0;5,50,20,54,0;80,20,95,24,0;80,30,95,34,0;80,40,95,44,0" },
];

export function createReferee({ backend, where }) {
  const $ = (id) => document.getElementById(id);
  const box = $("refCases");
  let seq = 0;
  CASES.forEach((c, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "case";
    b.setAttribute("aria-pressed", "false");
    b.append(roomThumb({ bells: bellsFor(0, LAYOUT), ramps: decodeRamps(c.ramps), builder: "case" + i, entry: [51200], skin: SKINS[i] }));
    const s = document.createElement("span");
    s.textContent = c.name;
    b.append(s);
    b.addEventListener("click", () => ask(c, b));
    box.append(b);
  });

  async function ask(c, btn) {
    const mine = ++seq;
    box.querySelectorAll(".case").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
    const v = $("refVerdict");
    const say = (tone, title, body, mark) => {
      v.className = "verdict " + tone;
      v.textContent = "";
      const h = document.createElement("p");
      h.className = "vh";
      h.textContent = title;
      const p = document.createElement("p");
      p.textContent = body;
      v.append(h, p);
      if (mark) v.append(mark);
    };
    $("refCall").textContent = `Check(0, ${LAYOUT}, "${c.ramps}")`;
    $("refAnswer").textContent = "...";
    say("wait", `Asking ${where}`, "The realm is rolling the marble through this room.");
    const t0 = performance.now();
    try {
      const answer = (await backend.check(0, LAYOUT, c.ramps)).trim();
      if (mine !== seq) return;
      const ms = Math.round(performance.now() - t0);
      $("refAnswer").textContent = `"${answer}"`;
      const ok = answer === "ok";
      say(ok ? "good" : "bad", ok ? "The room stands" : "Refused", `${ok ? "All three bells rang and the marble left through the bottom." : humanizeReason(answer)} Answered in ${ms} ms.`, stamp(ok ? "PASSED" : "REFUSED", ok ? "good" : "bad"));
    } catch (e) {
      if (mine !== seq) return;
      $("refAnswer").textContent = "no answer";
      say("bad", "No answer", `${where} did not reply, so there is no verdict. Try again in a moment.`);
    }
  }
}
export { CASES, LAYOUT };
