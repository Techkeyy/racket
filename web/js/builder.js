// The room editor: draw planks, see the marble's predicted path after every change.
import { simulate, S, RULES, plankLen2, plankProblem, encodePlanks } from "./marble.js";
import { runBells, BELL_RULES } from "./bells.js";
import { THEME, drawPlank, drawBell, drawMarble, pathPoint, plankLenUnits, prefersReducedMotion, lighten } from "./draw.js";

const STEPS_PER_SEC = 90;
const STUCK_VIEW_STEPS = 330;
const END_HIT_PX = 18;
const BODY_HIT_PX = 13;

const clampI = (v, a, b) => Math.max(a, Math.min(b, v));

/** Plain-language status for the current planks and simulation. Pure, so it is tested. */
export function statusFor(planks, sim) {
  const n = planks.length;
  if (n === 0) return { tone: "idle", ready: false, text: "Drag anywhere to draw your first plank. The marble is waiting." };
  const r = sim.reason;
  if (r === "stuck") return { tone: "warn", ready: false, text: "The marble gets stuck here. Change a plank so it can roll on." };
  if (r === "escaped") return { tone: "warn", ready: false, text: "The marble flies out of the top of the room. Tilt a plank to catch it." };
  const missed = r.match(/^missed plank (\d+)$/);
  if (missed) return { tone: "warn", ready: false, text: `Plank ${missed[1]} isn't touched yet. Move it into the marble's path.`, missed: Number(missed[1]) - 1 };
  if (n < RULES.minPlanks) {
    const need = RULES.minPlanks - n;
    return { tone: "idle", ready: false, text: `Good. Add ${need} more plank${need > 1 ? "s" : ""} (a room needs 3 to 8).` };
  }
  return { tone: "ok", ready: true, text: "It works. Add it to the run." };
}

/** The same for a room with bells: ring them all, then leave through the bottom. */
export function bellStatusFor(planks, sim) {
  const total = sim.rings.length;
  if (!planks.length) return { tone: "idle", ready: false, text: "Ring all three bells. Drag anywhere to draw a ramp that steers the marble." };
  if (sim.solved) return { tone: "ok", ready: true, text: `All ${total} bells! That's a working room.` };
  const rung = `${sim.rung} of ${total} bells rung.`;
  if (sim.reason === "stuck") return { tone: "warn", ready: false, text: `${rung} The marble gets stuck, so tilt a ramp more.` };
  if (sim.reason === "escaped") return { tone: "warn", ready: false, text: `${rung} The marble flies out of the top.` };
  return { tone: "idle", ready: false, text: `${rung} Steer the marble into the ${sim.rung ? "rest" : "first one"}.` };
}

export function createBuilder(canvas, { sound, onChange, onNote }) {
  const ctx = canvas.getContext("2d");
  let cssW = 1;
  let cssH = 1;
  let dpr = 1;
  let open = false;
  let planks = [];
  let sel = -1;
  let start = [51200, 0, 0, 0];
  let color = THEME.accent;
  let undoStack = [];
  let sim = null;
  let animT = 0;
  let animEnd = 0;
  let nextHit = 0;
  let bells = [];
  let ringOrder = []; // [step, bell] in the order they ring
  let nextRing = 0;
  const ringAt = new Map(); // bell -> when it last rang, for the swing
  const maxPlanks = () => (bells.length ? BELL_RULES.maxPlanks : RULES.maxPlanks);
  const tooMany = () => (bells.length ? `${maxPlanks()} ramps is the most. Tap one and delete it to make room.` : "Eight planks is the most. Select one and delete it to make room.");
  const status = () => (bells.length ? bellStatusFor(planks, sim) : statusFor(planks, sim));
  let hold = 0;
  let last = 0;
  let raf = 0;
  let drag = null;
  let ghostT = 0;
  let touchedOnce = false;
  let justAdded = -1;
  let justAddedAt = 0;
  const reduced = prefersReducedMotion();

  const scale = () => cssW / 100;

  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    cssW = Math.max(1, r.width);
    cssH = Math.max(1, r.height);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    render(performance.now());
  }
  new ResizeObserver(resize).observe(canvas);

  // ---- state ----

  function recompute() {
    sim = bells.length ? runBells(start, planks, bells) : simulate(start, planks, { track: true });
    ringOrder = (sim.rings || []).map((s, i) => [s, i]).filter(([s]) => s >= 0).sort((a, b) => a[0] - b[0]);
    nextRing = 0;
    ringAt.clear();
    const stuck = sim.reason === "stuck";
    animEnd = stuck ? Math.min(STUCK_VIEW_STEPS, sim.steps) : sim.steps;
    animT = 0;
    nextHit = 0;
    hold = 0;
    emit();
  }

  function emit() {
    onChange && onChange(getState());
  }

  function getState() {
    return {
      planks: planks.map((p) => p.slice()),
      selected: sel,
      sim,
      status: status(),
      canUndo: undoStack.length > 0,
      text: encodePlanks(planks),
    };
  }

  function pushUndo(snapshot) {
    undoStack.push(snapshot || JSON.stringify(planks));
    if (undoStack.length > 60) undoStack.shift();
  }

  // ---- geometry ----

  function endFor(fix, tx, ty, minLen) {
    tx = clampI(tx, 0, RULES.xMax);
    ty = clampI(ty, RULES.yMin, RULES.yMax);
    let dx = tx - fix[0];
    let dy = ty - fix[1];
    let len = Math.hypot(dx, dy);
    if (len < 1e-6) {
      dx = 1;
      dy = 0;
      len = 1;
    }
    const ux = dx / len;
    const uy = dy / len;
    const L0 = clampI(len, minLen, RULES.maxLen);
    for (const dir of [1, -1]) {
      for (let k = 0; k < 90; k++) {
        const L = k % 2 ? L0 + Math.ceil(k / 2) * 0.25 : L0 - (k / 2) * 0.25;
        const x = Math.round(fix[0] + ux * dir * L);
        const y = Math.round(fix[1] + uy * dir * L);
        if (x < 0 || x > RULES.xMax || y < RULES.yMin || y > RULES.yMax) continue;
        const l2 = (x - fix[0]) ** 2 + (y - fix[1]) ** 2;
        if (l2 > RULES.maxLen ** 2) continue;
        if (l2 < minLen * minLen) continue;
        return [x, y];
      }
    }
    return null;
  }

  function toUnits(e) {
    const r = canvas.getBoundingClientRect();
    const s = r.width / 100;
    return { u: (e.clientX - r.left) / s, v: (e.clientY - r.top) / s, s };
  }

  function segDistPx(p, u, v, s) {
    const ax = p[0] * s;
    const ay = p[1] * s;
    const bx = p[2] * s;
    const by = p[3] * s;
    const px = u * s;
    const py = v * s;
    const ex = bx - ax;
    const ey = by - ay;
    const l2 = ex * ex + ey * ey || 1;
    const t = clampI(((px - ax) * ex + (py - ay) * ey) / l2, 0, 1);
    return Math.hypot(px - (ax + ex * t), py - (ay + ey * t));
  }

  function hitTest(u, v, s) {
    const endDist = (p, which) => Math.hypot((p[which * 2] - u) * s, (p[which * 2 + 1] - v) * s);
    // ends first, so a short plank can still be grabbed by its end
    let best = null;
    planks.forEach((p, i) => {
      for (const which of [0, 1]) {
        const d = endDist(p, which);
        const reach = i === sel ? END_HIT_PX + 8 : END_HIT_PX;
        if (d <= reach && (!best || d < best.d)) best = { mode: "end", idx: i, which, d };
      }
    });
    if (best) return best;
    planks.forEach((p, i) => {
      const d = segDistPx(p, u, v, s);
      if (d <= BODY_HIT_PX && (!best || d < best.d)) best = { mode: "move", idx: i, d };
    });
    return best;
  }

  // ---- pointer ----

  canvas.addEventListener("pointerdown", (e) => {
    if (!open) return;
    e.preventDefault();
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(e.pointerId);
    touchedOnce = true;
    const { u, v, s } = toUnits(e);
    const hit = hitTest(u, v, s);
    const before = JSON.stringify(planks);
    if (hit) {
      sel = hit.idx;
      drag = { ...hit, before, x0: u, y0: v, orig: planks[hit.idx].slice(), changed: false };
      emit();
    } else {
      drag = { mode: "new", x0: u, y0: v, px: e.clientX, py: e.clientY, before, started: false };
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!open || !drag) return;
    const { u, v, s } = toUnits(e);
    if (drag.mode === "new") {
      if (!drag.started) {
        if (Math.hypot(e.clientX - drag.px, e.clientY - drag.py) < 7) return;
        if (planks.length >= maxPlanks()) {
          drag = null;
          onNote && onNote(tooMany());
          return;
        }
        drag.started = true;
        drag.fix = [clampI(Math.round(drag.x0), 0, RULES.xMax), clampI(Math.round(drag.y0), RULES.yMin, RULES.yMax)];
        planks.push([drag.fix[0], drag.fix[1], drag.fix[0], drag.fix[1], 0]);
        drag.idx = planks.length - 1;
        sel = drag.idx;
      }
      const end = endFor(drag.fix, u, v, 0);
      if (end) planks[drag.idx] = [drag.fix[0], drag.fix[1], end[0], end[1], 0];
      drag.changed = true;
      livePreview();
    } else if (drag.mode === "end") {
      const p = drag.orig;
      const fixIdx = drag.which === 0 ? 1 : 0;
      const fix = [p[fixIdx * 2], p[fixIdx * 2 + 1]];
      const end = endFor(fix, u, v, RULES.minLen);
      if (end) {
        const np = p.slice();
        np[drag.which * 2] = end[0];
        np[drag.which * 2 + 1] = end[1];
        planks[drag.idx] = np;
        drag.changed = true;
        livePreview();
      }
    } else if (drag.mode === "move") {
      const p = drag.orig;
      const moved = Math.hypot((u - drag.x0) * s, (v - drag.y0) * s);
      if (!drag.changed && moved < 5) return;
      const dxMin = -Math.min(p[0], p[2]);
      const dxMax = RULES.xMax - Math.max(p[0], p[2]);
      const dyMin = RULES.yMin - Math.min(p[1], p[3]);
      const dyMax = RULES.yMax - Math.max(p[1], p[3]);
      const dx = clampI(Math.round(u - drag.x0), dxMin, dxMax);
      const dy = clampI(Math.round(v - drag.y0), dyMin, dyMax);
      planks[drag.idx] = [p[0] + dx, p[1] + dy, p[2] + dx, p[3] + dy, p[4]];
      drag.changed = true;
      livePreview();
    }
  });

  let liveRaf = 0;
  function livePreview() {
    if (liveRaf) return;
    liveRaf = requestAnimationFrame(() => {
      liveRaf = 0;
      recompute();
    });
  }

  function finish(e) {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.mode === "new") {
      if (!d.started) {
        // a tap on empty space clears the selection
        if (sel !== -1) {
          sel = -1;
          emit();
        }
        return;
      }
      const p = planks[d.idx];
      if (!p || plankLen2(p) < RULES.minLen ** 2) {
        planks.splice(d.idx, 1);
        sel = -1;
        recompute();
        onNote && onNote("That one is too short. Drag a bit farther.");
        return;
      }
      pushUndo(d.before);
      justAdded = d.idx;
      justAddedAt = performance.now();
      notePlay(p);
      recompute();
      return;
    }
    if (d.changed) {
      pushUndo(d.before);
      recompute();
    } else if (d.mode === "move" || d.mode === "end") {
      emit(); // a tap just selects
    }
  }
  canvas.addEventListener("pointerup", finish);
  canvas.addEventListener("pointercancel", finish);

  canvas.addEventListener("keydown", (e) => {
    if (!open) return;
    const step = e.shiftKey ? 5 : 1;
    if (e.key === "[" || e.key === "]") {
      if (!planks.length) return;
      sel = (sel + (e.key === "]" ? 1 : -1) + planks.length) % planks.length;
      emit();
      e.preventDefault();
    } else if (e.key === "Delete" || e.key === "Backspace") {
      remove();
      e.preventDefault();
    } else if (sel >= 0 && e.key.startsWith("Arrow")) {
      const p = planks[sel];
      const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
      const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
      const cdx = clampI(dx, -Math.min(p[0], p[2]), RULES.xMax - Math.max(p[0], p[2]));
      const cdy = clampI(dy, RULES.yMin - Math.min(p[1], p[3]), RULES.yMax - Math.max(p[1], p[3]));
      if (!cdx && !cdy) return;
      pushUndo();
      planks[sel] = [p[0] + cdx, p[1] + cdy, p[2] + cdx, p[3] + cdy, p[4]];
      recompute();
      e.preventDefault();
    } else if (e.key === "Escape" && sel !== -1) {
      sel = -1;
      emit();
    }
  });

  function notePlay(p) {
    sound && sound.on && sound.play(plankLenUnits(p), p[4], 900);
  }

  // ---- commands ----

  function remove() {
    if (sel < 0) return;
    pushUndo();
    planks.splice(sel, 1);
    sel = -1;
    recompute();
  }
  function setKind(k) {
    if (sel < 0 || planks[sel][4] === k) return;
    pushUndo();
    planks[sel][4] = k;
    notePlay(planks[sel]);
    recompute();
  }
  function undo() {
    if (!undoStack.length) return;
    planks = JSON.parse(undoStack.pop());
    sel = -1;
    recompute();
  }

  /** Places one plank the marble will actually hit, found by searching with the simulator. */
  function hint() {
    if (planks.length >= RULES.maxPlanks) return { ok: false, text: "Eight planks is the most. Delete one first." };
    const base = simulate(start, planks, { track: true });
    const pts = [];
    for (let k = 0; k < base.path.length; k += 2) {
      const y = base.path[k + 1] / S;
      if (y > 14 && y < 60) pts.push([base.path[k] / S, y]);
    }
    if (!pts.length) pts.push([start[0] / S, 30]);
    let fallback = null;
    for (let tries = 0; tries < 600; tries++) {
      const [cx, cy] = pts[Math.floor(Math.random() * pts.length)];
      const steep = tries > 300;
      const ang = (Math.random() - 0.5) * (steep ? 2.0 : 1.1);
      const len = 10 + Math.floor(Math.random() * 18);
      const mx = cx + (Math.random() - 0.5) * len * 0.5;
      const my = cy + 3.2 + Math.random() * 2.5;
      const dir = Math.random() < 0.5 ? 1 : -1;
      const p = [
        Math.round(mx - (Math.cos(ang) * len * dir) / 2),
        Math.round(my - (Math.sin(ang) * len) / 2),
        Math.round(mx + (Math.cos(ang) * len * dir) / 2),
        Math.round(my + (Math.sin(ang) * len) / 2),
        Math.random() < 0.2 ? 1 : 0,
      ];
      if (plankProblem(p)) continue;
      const r = simulate(start, [...planks, p]);
      const idx = planks.length;
      if (!r.touched[idx]) continue;
      if (r.ok) {
        fallback = { p, ok: true };
        break;
      }
      if (!fallback && r.reason !== "stuck" && r.reason !== "escaped") fallback = { p, ok: false };
    }
    if (!fallback) return { ok: false, text: "No good spot found. Try moving a plank, then ask again." };
    pushUndo();
    planks.push(fallback.p);
    sel = planks.length - 1;
    justAdded = sel;
    justAddedAt = performance.now();
    notePlay(fallback.p);
    recompute();
    return { ok: true, text: "Placed a plank the marble will hit. Drag it to make it yours." };
  }

  // ---- drawing ----

  function render(now) {
    if (!sim) return;
    const s = scale();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = THEME.paper;
    ctx.fillRect(0, 0, cssW, cssH);
    ctx.save();
    ctx.setTransform(dpr * s, 0, 0, dpr * s, 0, 0);
    // rails where planks cannot go: the top and bottom strips
    ctx.fillStyle = "rgba(35,28,20,.045)";
    ctx.fillRect(0, 0, 100, RULES.yMin);
    ctx.fillRect(0, RULES.yMax, 100, 75 - RULES.yMax);
    ctx.strokeStyle = "rgba(35,28,20,.06)";
    ctx.lineWidth = 0.12;
    ctx.beginPath();
    for (let u = 10; u < 100; u += 10) {
      ctx.moveTo(u, 0);
      ctx.lineTo(u, 75);
    }
    for (let v = 10; v < 75; v += 10) {
      ctx.moveTo(0, v);
      ctx.lineTo(100, v);
    }
    ctx.stroke();
    ctx.strokeStyle = "rgba(35,28,20,.22)";
    ctx.lineWidth = 0.18;
    ctx.setLineDash([1.2, 1]);
    ctx.beginPath();
    ctx.moveTo(0, RULES.yMin);
    ctx.lineTo(100, RULES.yMin);
    ctx.moveTo(0, RULES.yMax);
    ctx.lineTo(100, RULES.yMax);
    ctx.stroke();
    ctx.setLineDash([]);

    const st = status();
    // predicted path as a dotted trail
    const lastIdx = animEnd;
    ctx.fillStyle = "rgba(35,28,20,.55)";
    for (let k = 3; k <= lastIdx; k += 3) {
      const x = sim.path[k * 2] / S;
      const y = sim.path[k * 2 + 1] / S;
      ctx.beginPath();
      ctx.arc(x, y, 0.48, 0, 7);
      ctx.fill();
    }
    bells.forEach((b, i) => {
      const age = ringAt.has(i) ? (now - ringAt.get(i)) / 1000 : 9;
      drawBell(ctx, b, { lit: sim.rings[i] >= 0, swing: reduced ? 0 : Math.exp(-age * 3) * Math.sin(age * 22) * 0.5, flash: Math.exp(-age * 4) });
    });
    // planks
    planks.forEach((p, i) => {
      const missed = st.missed === i;
      const fresh = i === justAdded ? Math.max(0, 1 - (now - justAddedAt) / 600) : 0;
      drawPlank(ctx, p, color, { selected: i === sel, flash: fresh, alpha: missed ? 0.9 : 1 });
      if (missed) {
        ctx.strokeStyle = THEME.accent;
        ctx.lineWidth = 0.4;
        ctx.setLineDash([1, 0.8]);
        ctx.beginPath();
        ctx.arc((p[0] + p[2]) / 2, (p[1] + p[3]) / 2, plankLenUnits(p) / 2 + 2.6, 0, 7);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    });
    // stuck / escaped marker
    if (sim.reason === "stuck" || sim.reason === "escaped") {
      const [ex, ey] = pathPoint(sim.path, animEnd);
      const cx = clampI(ex, 3, 97);
      const cy = clampI(ey, 4, 72);
      ctx.strokeStyle = THEME.accent;
      ctx.lineWidth = 0.75;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(cx - 2.4, cy - 2.4);
      ctx.lineTo(cx + 2.4, cy + 2.4);
      ctx.moveTo(cx + 2.4, cy - 2.4);
      ctx.lineTo(cx - 2.4, cy + 2.4);
      ctx.stroke();
    }
    // where the marble comes in
    ctx.fillStyle = THEME.ink2;
    ctx.beginPath();
    const sx = start[0] / S;
    ctx.moveTo(sx - 2, 1);
    ctx.lineTo(sx + 2, 1);
    ctx.lineTo(sx, 3);
    ctx.fill();
    // marble
    const [mx, my] = pathPoint(sim.path, Math.min(animT, animEnd));
    drawMarble(ctx, mx, my, 3);
    ctx.restore();

    // selected handles and plank numbers, in pixels so they stay a touch-friendly size
    planks.forEach((p, i) => {
      const cx = ((p[0] + p[2]) / 2) * s;
      const cy = ((p[1] + p[3]) / 2) * s;
      const len = Math.hypot(p[2] - p[0], p[3] - p[1]) || 1;
      const nx = (-(p[3] - p[1]) / len) * s;
      const ny = ((p[2] - p[0]) / len) * s;
      const side = ny > 0 || (ny === 0 && nx > 0) ? -1 : 1; // badge sits above the plank
      const bx = cx + nx * side * 0.0 + (nx / s) * side * 13;
      const by = cy + (ny / s) * side * 13;
      const missed = st.missed === i;
      ctx.beginPath();
      ctx.arc(bx, by, 10, 0, 7);
      ctx.fillStyle = missed ? THEME.accent : i === sel ? THEME.ink : "#fff";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = missed ? THEME.accent : i === sel ? THEME.ink : color;
      ctx.stroke();
      ctx.fillStyle = missed || i === sel ? "#fff" : THEME.ink;
      ctx.font = '700 12px ui-sans-serif, "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(i + 1), bx, by + 0.5);
      if (i === sel) {
        for (const which of [0, 1]) {
          const hx = p[which * 2] * s;
          const hy = p[which * 2 + 1] * s;
          ctx.beginPath();
          ctx.arc(hx, hy, 9, 0, 7);
          ctx.fillStyle = "#fff";
          ctx.fill();
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = THEME.ink;
          ctx.stroke();
        }
      }
    });

    if (!planks.length && !touchedOnce) drawGhost(s, now);
  }

  function drawGhost(s, now) {
    const t = reduced ? 1 : ((now / 1000) % 3.2) / 2.2;
    const prog = Math.min(1, t);
    const ax = 22 * s;
    const ay = 30 * s;
    const bx = 62 * s;
    const by = 42 * s;
    const ex = ax + (bx - ax) * prog;
    const ey = ay + (by - ay) * prog;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = Math.max(4, 1.4 * s);
    ctx.lineCap = "round";
    ctx.setLineDash([9, 8]);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "rgba(35,28,20,.12)";
    ctx.beginPath();
    ctx.arc(ex, ey, 17, 0, 7);
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = THEME.ink;
    ctx.beginPath();
    ctx.arc(ex, ey, 17, 0, 7);
    ctx.stroke();
    ctx.fillStyle = THEME.ink;
    ctx.font = '700 17px ui-sans-serif, "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(bells.length ? "Drag to draw a ramp" : "Drag to draw a plank", 50 * s, 58 * s);
    ctx.restore();
  }

  function frame(now) {
    raf = 0;
    if (!open) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!reduced) {
      if (animT < animEnd) {
        const t0 = animT;
        animT += dt * STEPS_PER_SEC;
        while (sim.hits[nextHit] && sim.hits[nextHit][0] <= animT && sim.hits[nextHit][0] <= animEnd) {
          const [, pi, impact] = sim.hits[nextHit++];
          const p = planks[pi];
          if (p && sound) sound.play(plankLenUnits(p), p[4], impact);
        }
        while (ringOrder[nextRing] && ringOrder[nextRing][0] <= animT) {
          ringAt.set(ringOrder[nextRing][1], now);
          sound && sound.bell(nextRing++);
        }
      } else {
        hold += dt;
        if (hold > 0.9) {
          animT = 0;
          nextHit = 0;
          nextRing = 0;
          hold = 0;
        }
      }
    } else {
      animT = animEnd;
    }
    render(now);
    raf = requestAnimationFrame(frame);
  }

  return {
    open(opts) {
      start = opts.start;
      bells = opts.bells || [];
      planks = (opts.planks || []).map((p) => p.slice());
      color = opts.color || THEME.accent;
      sel = -1;
      undoStack = [];
      touchedOnce = planks.length > 0 || opts.ghost === false;
      justAdded = -1;
      open = true;
      resize();
      recompute();
      last = performance.now();
      if (!raf) raf = requestAnimationFrame(frame);
    },
    close() {
      open = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    },
    getState,
    undo,
    remove,
    setKind,
    hint,
    resize,
  };
}
