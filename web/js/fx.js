// Comic sound words on a canvas: DING when a bell rings, KLONK and BOING off the ramps.
import { THEME, prefersReducedMotion } from "./draw.js";

const WOOD = ["KLONK", "TOK", "CLACK", "BONK"];
const SPRING = ["BOING", "SPROING"];
const LIFE = 0.75;
const LOUD = 420; // softer hits stay silent on screen

export function createFx() {
  const list = [];
  const off = prefersReducedMotion();
  let n = 0;
  const add = (x, y, word, fill, size) => {
    if (off) return;
    list.push({ x, y, word, fill, size, tilt: ((n++ * 37) % 24) / 60 - 0.2, t: performance.now() });
    if (list.length > 7) list.shift();
  };
  return {
    bell: (x, y) => add(x + (x > 80 ? -9 : 9), Math.max(7, y - 8), "DING!", "#FFD23F", 9.5),
    ramp(x, y, kind, impact) {
      if (impact < LOUD) return;
      const words = kind ? SPRING : WOOD;
      add(Math.max(9, Math.min(91, x + 8)), Math.max(6, y - 6), words[n % words.length], kind ? "#FF8A66" : "#FFFDF6", 6 + Math.min(2.5, impact / 800));
    },
    clear: () => (list.length = 0),
    draw(ctx, now) {
      for (let i = list.length - 1; i >= 0; i--) {
        const f = list[i];
        const age = (now - f.t) / 1000;
        if (age > LIFE) {
          list.splice(i, 1);
          continue;
        }
        const pop = age < 0.09 ? (age / 0.09) * 1.2 : 1 + 0.2 * Math.max(0, 1 - (age - 0.09) / 0.12);
        ctx.save();
        ctx.globalAlpha = Math.min(1, (LIFE - age) / 0.2);
        ctx.translate(f.x, f.y);
        ctx.rotate(f.tilt);
        ctx.scale((f.size / 10) * pop, (f.size / 10) * pop);
        ctx.beginPath();
        for (let k = 0; k < 24; k++) {
          const a = (Math.PI * k) / 12;
          const r = k % 2 ? 7.2 : 10 + ((k * 5) % 7) / 4;
          ctx.lineTo(r * 1.15 * Math.cos(a), r * 0.68 * Math.sin(a));
        }
        ctx.closePath();
        ctx.fillStyle = f.fill;
        ctx.fill();
        ctx.lineWidth = 0.75;
        ctx.lineJoin = "round";
        ctx.strokeStyle = THEME.ink;
        ctx.stroke();
        ctx.scale(0.1, 0.1);
        ctx.fillStyle = THEME.ink;
        ctx.font = '800 36px "Inter", system-ui, sans-serif';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const w = ctx.measureText(f.word).width;
        ctx.scale(Math.min(1, 138 / w), 1);
        ctx.fillText(f.word, 0, 2);
        ctx.restore();
      }
    },
  };
}
