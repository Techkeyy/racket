// The room editor: draw ramps, see the marble's predicted path after every change.
import { S, RULES, rampLen2, encodeRamps } from "./marble.js";
import { runRoom } from "./bells.js";
import { createFx } from "./fx.js";
import { THEME, drawRamp, drawBell, drawMarble, pathPoint, rampLenUnits, prefersReducedMotion, lighten, SKINS } from "./draw.js";

const STEPS_PER_SEC = 90;
const STUCK_VIEW_STEPS = 330;
const END_HIT_PX = 18;
const BODY_HIT_PX = 13;

const clampI = (v, a, b) => Math.max(a, Math.min(b, v));

/** Plain-language status for the current ramps and simulation. Pure, so it is tested. */
export function statusFor(ramps, sim) {
  const total = sim.rings.length;
  const rung = sim.rings.filter((s) => s >= 0).length;
  if (!ramps.length) return { tone: "idle", ready: false, title: "Ring all three bells", text: "Drag anywhere in the room to draw a ramp. Steer the marble into every bell, then out of the bottom." };
  if (sim.ok) return { tone: "good", ready: true, title: "It rings!", text: `All ${total} bells, and out of the bottom.` };
  const title = `${rung} of ${total} bells`;
  if (sim.reason === "stuck") return { tone: "bad", ready: false, title, text: "The marble gets stuck here. Tilt a ramp more so it rolls on." };
  if (sim.reason === "escaped") return { tone: "bad", ready: false, title, text: "The marble flies out of the top. Catch it lower, or use less spring." };
  return { tone: "idle", ready: false, title, text: rung ? "Getting there. Steer the marble into the bells that are still pale." : "Not one yet. Put a ramp in the marble's path and tilt it toward a bell." };
}

export function createBuilder(canvas, { sound, onChange, onNote, onRing }) {
  const ctx = canvas.getContext("2d");
  let cssW = 1;
  let cssH = 1;
  let dpr = 1;
  let open = false;
  let ramps = [];
  let sel = -1;
  let start = [51200, 0, 0, 0];
  let color = THEME.accent;
  let skin = SKINS[0];
  let lamp = 0; // 0 dark, 1 every bell has rung: the board lights up bell by bell
  let undoStack = [];
  let sim = null;
  let animT = 0;
  let animEnd = 0;
  let nextHit = 0;
  let bells = [];
  let ringOrder = []; // [step, bell] in the order they ring
  let nextRing = 0;
  const ringAt = new Map(); // bell -> when it last rang, for the swing
  const fx = createFx();
  let hold = 0;
  let last = 0;
  let raf = 0;
  let drag = null;
  let ghostT = 0;
  let touchedOnce = false;
  let locked = false; // the preview is drawing, so the visitor's hands are off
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
    // a ramp that has only just been started can have no length yet, and the physics cannot divide by that
    sim = runRoom(start, ramps.filter((p) => rampLen2(p) > 0), bells);
    ringOrder = sim.rings
      .map((s, i) => [s, i]).filter(([s]) => s >= 0).sort((a, b) => a[0] - b[0]);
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
      ramps: ramps.map((p) => p.slice()),
      selected: sel,
      sim,
      status: statusFor(ramps, sim),
      canUndo: undoStack.length > 0,
      text: encodeRamps(ramps),
    };
  }

  function pushUndo(snapshot) {
    undoStack.push(snapshot || JSON.stringify(ramps));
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

  /** Where a new ramp ends. A clear drag always gets at least the shortest ramp; a nudge stays short and is dropped. */
  function newEnd(d, u, v) {
    const [fx, fy] = d.fix;
    const dx = clampI(u, 0, RULES.xMax) - fx;
    const dy = clampI(v, RULES.yMin, RULES.yMax) - fy;
    if (Math.hypot(u - d.x0, v - d.y0) >= RULES.minLen / 2 && Math.hypot(dx, dy) >= 1) {
      const end = endFor(d.fix, u, v, RULES.minLen);
      if (end && (end[0] - fx) * dx + (end[1] - fy) * dy > 0) return end; // never flip it away from the hand
    }
    return endFor(d.fix, u, v, 0);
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
    // ends first, so a short ramp can still be grabbed by its end
    let best = null;
    ramps.forEach((p, i) => {
      for (const which of [0, 1]) {
        const d = endDist(p, which);
        const reach = i === sel ? END_HIT_PX + 8 : END_HIT_PX;
        if (d <= reach && (!best || d < best.d)) best = { mode: "end", idx: i, which, d };
      }
    });
    if (best) return best;
    ramps.forEach((p, i) => {
      const d = segDistPx(p, u, v, s);
      if (d <= BODY_HIT_PX && (!best || d < best.d)) best = { mode: "move", idx: i, d };
    });
    return best;
  }

  // ---- pointer ----

  canvas.addEventListener("pointerdown", (e) => {
    if (!open || locked) return;
    e.preventDefault();
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(e.pointerId);
    touchedOnce = true;
    onNote && onNote(""); // whatever the last message said, this is a new try
    const { u, v, s } = toUnits(e);
    const hit = hitTest(u, v, s);
    const before = JSON.stringify(ramps);
    if (hit) {
      sel = hit.idx;
      drag = { ...hit, before, x0: u, y0: v, orig: ramps[hit.idx].slice(), changed: false };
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
        if (ramps.length >= RULES.maxRamps) {
          drag = null;
          onNote && onNote(`${RULES.maxRamps} ramps is the most. Tap one and delete it to make room.`);
          return;
        }
        drag.started = true;
        drag.fix = [clampI(Math.round(drag.x0), 0, RULES.xMax), clampI(Math.round(drag.y0), RULES.yMin, RULES.yMax)];
        ramps.push([drag.fix[0], drag.fix[1], drag.fix[0], drag.fix[1], 0]);
        drag.idx = ramps.length - 1;
        sel = drag.idx;
      }
      const end = newEnd(drag, u, v);
      if (end) ramps[drag.idx] = [drag.fix[0], drag.fix[1], end[0], end[1], 0];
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
        ramps[drag.idx] = np;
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
      ramps[drag.idx] = [p[0] + dx, p[1] + dy, p[2] + dx, p[3] + dy, p[4]];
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
      const p = ramps[d.idx];
      if (!p || rampLen2(p) < RULES.minLen ** 2) {
        ramps.splice(d.idx, 1);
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
    if (!open || locked) return;
    const step = e.shiftKey ? 5 : 1;
    if (e.key === "[" || e.key === "]") {
      if (!ramps.length) return;
      sel = (sel + (e.key === "]" ? 1 : -1) + ramps.length) % ramps.length;
      emit();
      e.preventDefault();
    } else if (e.key === "Delete" || e.key === "Backspace") {
      remove();
      e.preventDefault();
    } else if (sel >= 0 && e.key.startsWith("Arrow")) {
      const p = ramps[sel];
      const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
      const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
      const cdx = clampI(dx, -Math.min(p[0], p[2]), RULES.xMax - Math.max(p[0], p[2]));
      const cdy = clampI(dy, RULES.yMin - Math.min(p[1], p[3]), RULES.yMax - Math.max(p[1], p[3]));
      if (!cdx && !cdy) return;
      pushUndo();
      ramps[sel] = [p[0] + cdx, p[1] + cdy, p[2] + cdx, p[3] + cdy, p[4]];
      recompute();
      e.preventDefault();
    } else if (e.key === "Escape" && sel !== -1) {
      e.preventDefault(); // the first Escape lets go of the ramp, the next one leaves the room
      sel = -1;
      emit();
    }
  });

  function notePlay(p) {
    sound && sound.on && sound.play(rampLenUnits(p), p[4], 900);
  }

  // ---- commands ----

  function remove() {
    if (sel < 0) return;
    pushUndo();
    ramps.splice(sel, 1);
    sel = -1;
    recompute();
  }
  function setKind(k) {
    if (sel < 0 || ramps[sel][4] === k) return;
    pushUndo();
    ramps[sel][4] = k;
    notePlay(ramps[sel]);
    recompute();
  }
  function undo() {
    if (!undoStack.length) return;
    ramps = JSON.parse(undoStack.pop());
    sel = -1;
    recompute();
  }

  // ---- drawing ----

  function render(now) {
    if (!sim) return;
    const s = scale();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const want = sim.rings.filter((r) => r >= 0).length / Math.max(1, sim.rings.length);
    lamp += (want - lamp) * (reduced ? 1 : 0.09);
    ctx.fillStyle = skin.board;
    ctx.fillRect(0, 0, cssW, cssH);
    const glow = ctx.createRadialGradient(cssW / 2, -cssH * 0.1, 0, cssW / 2, -cssH * 0.1, cssW * 0.85);
    glow.addColorStop(0, lighten(skin.board, 0.6));
    glow.addColorStop(1, skin.board + "00");
    ctx.globalAlpha = 0.58 * (1 - lamp);
    ctx.fillStyle = skin.wall;
    ctx.fillRect(0, 0, cssW, cssH);
    ctx.globalAlpha = 0.12 + 0.6 * lamp;
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, cssW, cssH);
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.setTransform(dpr * s, 0, 0, dpr * s, 0, 0);
    // newsprint dots, and the strips where ramps cannot go
    ctx.fillStyle = "rgba(255,255,255,.2)";
    ctx.beginPath();
    for (let v = 5; v < 75; v += 5) for (let u = v % 10 ? 5 : 2.5; u < 100; u += 5) (ctx.moveTo(u + 0.22, v), ctx.arc(u, v, 0.22, 0, 7));
    ctx.fill();
    ctx.fillStyle = "rgba(21,18,14,.24)";
    ctx.fillRect(0, 0, 100, RULES.yMin);
    ctx.fillRect(0, RULES.yMax, 100, 75 - RULES.yMax);
    // predicted path as a dotted trail
    const lastIdx = animEnd;
    ctx.fillStyle = sim.ok ? "#FFC21A" : "rgba(255,249,234,.88)";
    for (let k = 3; k <= lastIdx; k += 3) {
      const x = sim.path[k * 2] / S;
      const y = sim.path[k * 2 + 1] / S;
      ctx.beginPath();
      ctx.arc(x, y, 0.52, 0, 7);
      ctx.fill();
    }
    bells.forEach((b, i) => {
      const age = ringAt.has(i) ? (now - ringAt.get(i)) / 1000 : 9;
      drawBell(ctx, b, { lit: sim.rings[i] >= 0, swing: reduced ? 0 : Math.exp(-age * 3) * Math.sin(age * 22) * 0.5, flash: Math.exp(-age * 4) });
    });
    // ramps
    ramps.forEach((p, i) => {
      const fresh = i === justAdded ? Math.max(0, 1 - (now - justAddedAt) / 600) : 0;
      drawRamp(ctx, p, color, { selected: i === sel, flash: fresh });
    });
    // stuck / escaped marker
    if (sim.reason === "stuck" || sim.reason === "escaped") {
      const [ex, ey] = pathPoint(sim.path, animEnd);
      const cx = clampI(ex, 3, 97);
      const cy = clampI(ey, 4, 72);
      ctx.strokeStyle = "#FFF9EA";
      ctx.lineWidth = 1;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(cx - 2.4, cy - 2.4);
      ctx.lineTo(cx + 2.4, cy + 2.4);
      ctx.moveTo(cx + 2.4, cy - 2.4);
      ctx.lineTo(cx - 2.4, cy + 2.4);
      ctx.stroke();
    }
    // where the marble comes in
    ctx.fillStyle = "#FFC21A";
    ctx.beginPath();
    const sx = start[0] / S;
    ctx.moveTo(sx - 2, 1);
    ctx.lineTo(sx + 2, 1);
    ctx.lineTo(sx, 3);
    ctx.fill();
    // marble
    const [mx, my] = pathPoint(sim.path, Math.min(animT, animEnd));
    drawMarble(ctx, mx, my, 3);
    fx.draw(ctx, now);
    ctx.restore();

    // selected handles and ramp numbers, in pixels so they stay a touch-friendly size
    ramps.forEach((p, i) => {
      const cx = ((p[0] + p[2]) / 2) * s;
      const cy = ((p[1] + p[3]) / 2) * s;
      const len = Math.hypot(p[2] - p[0], p[3] - p[1]) || 1;
      const nx = (-(p[3] - p[1]) / len) * s;
      const ny = ((p[2] - p[0]) / len) * s;
      const side = ny > 0 || (ny === 0 && nx > 0) ? -1 : 1; // badge sits above the ramp
      const bx = cx + nx * side * 0.0 + (nx / s) * side * 13;
      const by = cy + (ny / s) * side * 13;
      ctx.beginPath();
      ctx.arc(bx, by, 10, 0, 7);
      ctx.fillStyle = i === sel ? THEME.ink : "#fff";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = i === sel ? THEME.ink : color;
      ctx.stroke();
      ctx.fillStyle = i === sel ? "#fff" : THEME.ink;
      ctx.font = '700 12px "Inter", system-ui, sans-serif';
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

    if (!ramps.length && !touchedOnce) drawGhost(s, now);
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
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = Math.max(5, 1.5 * s);
    ctx.lineCap = "round";
    ctx.setLineDash([9, 8]);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "rgba(255,255,255,.25)";
    ctx.beginPath();
    ctx.arc(ex, ey, 17, 0, 7);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#FFF9EA";
    ctx.beginPath();
    ctx.arc(ex, ey, 17, 0, 7);
    ctx.stroke();
    ctx.fillStyle = "#FFF9EA";
    ctx.font = '700 17px "Inter", system-ui, sans-serif';
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("Drag to draw a ramp", 3 * s, 71.6 * s); // below the ramps and bells, so it never covers one
    ctx.restore();
  }

  function frame(now) {
    raf = 0;
    if (!open) return;
    raf = requestAnimationFrame(frame); // booked first, so one bad frame can never freeze the room
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!reduced) {
      if (animT < animEnd) {
        const t0 = animT;
        animT += dt * STEPS_PER_SEC;
        while (sim.hits[nextHit] && sim.hits[nextHit][0] <= animT && sim.hits[nextHit][0] <= animEnd) {
          const [, pi, impact] = sim.hits[nextHit++];
          const p = ramps[pi];
          if (p && sound) sound.play(rampLenUnits(p), p[4], impact);
          if (p) fx.ramp(...pathPoint(sim.path, sim.hits[nextHit - 1][0]), p[4], impact);
        }
        while (ringOrder[nextRing] && ringOrder[nextRing][0] <= animT) {
          const bell = ringOrder[nextRing][1];
          ringAt.set(bell, now);
          fx.bell(...bells[bell]);
          onRing && onRing(bell);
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
  }

  return {
    open(opts) {
      start = opts.start;
      bells = opts.bells;
      fx.clear();
      ramps = (opts.ramps || []).map((p) => p.slice());
      color = opts.color || THEME.accent;
      skin = opts.skin || SKINS[0];
      sel = -1;
      undoStack = [];
      touchedOnce = ramps.length > 0 || opts.ghost === false;
      locked = !!opts.locked;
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
    /** Puts these ramps on the board during the preview. */
    lesson(next, selected = -1) {
      ramps = next.map((p) => p.slice());
      sel = selected;
      recompute();
    },
    /** Stops the marble (and its sound) while the editor is off screen. */
    setActive(on) {
      if (!sim || on === open) return;
      open = on;
      last = performance.now();
      if (on && !raf) raf = requestAnimationFrame(frame);
    },
    resize,
  };
}
