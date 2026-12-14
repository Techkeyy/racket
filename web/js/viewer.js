// The run: one tall continuous canvas, the marble rolling through rooms built by strangers.
// Rooms are simulated client-side with marble.js from the parent's exit state.
import { simulate, S } from "./marble.js";
import { createFx } from "./fx.js";
import { THEME, drawBell, builderColor, shortAddr, drawRamp, drawMarble, pathPoint, rampLenUnits, prefersReducedMotion, skinFor } from "./draw.js";

const ROOM_H = 75;
const STEPS_PER_SEC = 70;
const LOOP_PAUSE = 45; // steps of rest at the bottom before replaying
const MAX_COL = 540; // widest the 100 unit column gets, in px

export function createViewer(canvas, { sound, onFocus, onFollowChange, onSelect, onSlot }) {
  const ctx = canvas.getContext("2d");
  let cssW = 0;
  let cssH = 0;
  let dpr = 1;
  let rooms = []; // oldest first
  let segs = []; // one per room, plus the empty slot at the end
  let cum = [];
  let totalSteps = 0;
  let hitEvents = [];
  let nextHit = 0;
  let T = 0;
  let playing = false;
  let follow = true;
  let camTop = 0;
  let focusIdx = -1;
  let selectedIdx = -1;
  let last = 0;
  let raf = 0;
  let firstPass = true;
  let mismatches = [];
  const reactions = new Map(); // "room:ramp" -> {t, impact}
  const ripples = [];
  const fx = createFx();
  const trail = [];
  const reduced = prefersReducedMotion();

  const metrics = () => {
    const colW = Math.min(cssW, MAX_COL);
    return { colW, colX: (cssW - colW) / 2, scale: colW / 100 };
  };

  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    cssW = Math.max(1, Math.round(r.width));
    cssH = Math.max(1, Math.round(r.height));
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    draw(performance.now());
  }
  new ResizeObserver(resize).observe(canvas);
  setTimeout(resize, 0);

  /** run: { rooms: oldest first, start: [x,y,vx,vy] the first room starts from } */
  function setRun(run) {
    rooms = run.rooms;
    segs = [];
    cum = [];
    hitEvents = [];
    mismatches = [];
    let state = run.start;
    let acc = 0;
    rooms.forEach((room, i) => {
      const sim = simulate(state, room.ramps, { track: true, bells: room.bells });
      if (!sim.ok || sim.exit.join() !== room.exit.join()) mismatches.push(room.id);
      segs.push({ room: i, sim });
      cum.push(acc);
      sim.hits.forEach(([step, ramp, impact]) => {
        const p = room.ramps[ramp];
        hitEvents.push({ t: acc + step, room: i, ramp, impact, len: rampLenUnits(p), kind: p[4], at: pathPoint(sim.path, step) });
      });
      sim.rings
        .map((step, bell) => ({ t: acc + step, room: i, bell }))
        .filter((e) => e.t >= acc)
        .sort((a, b) => a.t - b.t)
        .forEach((e, order) => hitEvents.push({ ...e, order }));
      acc += sim.steps;
      state = sim.exit;
    });
    hitEvents.sort((a, b) => a.t - b.t);
    // the empty slot where the next room goes: the marble falls straight through it
    const slot = simulate(state, [], { track: true });
    segs.push({ room: rooms.length, sim: slot });
    cum.push(acc);
    acc += slot.steps;
    totalSteps = acc;
    reactions.clear();
    ripples.length = 0;
    trail.length = 0;
    selectedIdx = -1;
    focusIdx = -1;
    follow = true;
    onFollowChange && onFollowChange(true);
    firstPass = true;
    startAt(Math.max(0, rooms.length - 4), true);
    draw(performance.now());
  }

  function startAt(roomIdx, snap) {
    T = cum[Math.min(roomIdx, cum.length - 1)] || 0;
    nextHit = hitEvents.findIndex((h) => h.t > T);
    if (nextHit < 0) nextHit = hitEvents.length;
    trail.length = 0;
    if (snap) {
      const [, wy] = marbleWorld();
      camTop = wy - viewUnits() * 0.38;
      clampCam();
    }
  }

  function segAt(t) {
    let i = segs.length - 1;
    while (i > 0 && cum[i] > t) i--;
    return i;
  }

  function marbleWorld() {
    if (!segs.length) return [50, 0, 0];
    const i = segAt(T);
    const [x, y] = pathPoint(segs[i].sim.path, T - cum[i]);
    return [x, i * ROOM_H + y, i];
  }

  const viewUnits = () => (cssH && cssW ? cssH / metrics().scale : 100);
  const worldHeight = () => (rooms.length + 1) * ROOM_H;
  function clampCam() {
    if (!Number.isFinite(camTop)) camTop = 0;
    camTop = Math.max(-3, Math.min(worldHeight() - viewUnits() + 3, camTop));
  }

  function tick(now) {
    raf = 0;
    if (!playing) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t0 = T;
    T += dt * STEPS_PER_SEC;
    while (nextHit < hitEvents.length && hitEvents[nextHit].t <= T) {
      const h = hitEvents[nextHit++];
      if (h.bell != null) {
        reactions.set(h.room + ":bell" + h.bell, { t: now });
        sound && sound.bell(h.order);
        const [bx, by] = rooms[h.room].bells[h.bell];
        fx.bell(bx, h.room * ROOM_H + by);
        continue;
      }
      reactions.set(h.room + ":" + h.ramp, { t: now, impact: h.impact });
      ripples.push({ t: now, x: h.at[0], y: h.room * ROOM_H + h.at[1], kind: h.kind });
      sound && sound.play(h.len, h.kind, h.impact);
      fx.ramp(h.at[0], h.room * ROOM_H + h.at[1], h.kind, h.impact);
    }
    if (T >= totalSteps + LOOP_PAUSE) {
      firstPass = false;
      startAt(0, true);
      last = now;
    }
    const [mx, wy, idx] = marbleWorld();
    trail.push([mx, wy, now]);
    while (trail.length && now - trail[0][2] > 260) trail.shift();
    if (follow) {
      const target = wy - viewUnits() * 0.38;
      camTop += (target - camTop) * (1 - Math.exp(-dt * 4.5));
      clampCam();
    }
    if (follow && idx !== focusIdx && idx < rooms.length) {
      focusIdx = idx;
      selectedIdx = -1;
      onFocus && onFocus(idx);
    }
    draw(now);
    raf = requestAnimationFrame(tick);
  }

  function play() {
    if (playing) return;
    playing = true;
    last = performance.now();
    if (!raf) raf = requestAnimationFrame(tick);
  }
  function pause() {
    playing = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    draw(performance.now());
  }

  // ---- drawing ----

  function draw(now) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = THEME.ink;
    ctx.fillRect(0, 0, cssW, cssH);
    if (!rooms.length && !segs.length) return;
    const { colW, colX, scale } = metrics();
    const toY = (wy) => (wy - camTop) * scale;
    const first = Math.max(0, Math.floor(camTop / ROOM_H));
    const lastRoom = Math.min(rooms.length, Math.ceil((camTop + cssH / scale) / ROOM_H));

    for (let i = first; i <= lastRoom; i++) {
      const top = toY(i * ROOM_H);
      const h = ROOM_H * scale;
      const isSlot = i === rooms.length;
      const skin = skinFor(isSlot ? (rooms.length ? rooms[i - 1].id : 0) : rooms[i].parent);
      ctx.fillStyle = isSlot ? skin.wall : skin.board;
      ctx.fillRect(colX, top, colW, h + 1);
      ctx.fillStyle = "rgba(255,255,255,.17)";
      ctx.beginPath();
      for (let v = 5; v < ROOM_H; v += 5)
        for (let u = v % 10 ? 5 : 2.5; u < 100; u += 5) {
          const x = colX + u * scale;
          const y = top + v * scale;
          ctx.moveTo(x + 1.4, y);
          ctx.arc(x, y, 1.4, 0, 7);
        }
      ctx.fill();
      // room boundary
      ctx.strokeStyle = THEME.ink;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(colX, top + 0.5);
      ctx.lineTo(colX + colW, top + 0.5);
      ctx.stroke();
      if (i === selectedIdx) {
        ctx.strokeStyle = "#FFC21A";
        ctx.lineWidth = 5;
        ctx.strokeRect(colX + 5, top + 6, colW - 10, h - 11);
      }
      if (isSlot) drawSlot(colX, top, colW, h, scale);
      else drawRoomLabel(rooms[i], colX, top, scale, i);
    }

    // ramps and marble in unit space
    ctx.save();
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * colX, dpr * (-camTop * scale));
    for (let i = first; i < Math.min(rooms.length, lastRoom + 1); i++) {
      const room = rooms[i];
      const color = builderColor(room.builder);
      ctx.save();
      ctx.translate(0, i * ROOM_H);
      room.bells.forEach((b, k) => {
        const r = reactions.get(i + ":bell" + k);
        const age = r ? (now - r.t) / 1000 : 9;
        drawBell(ctx, b, { lit: age < 4, swing: Math.exp(-age * 3) * Math.sin(age * 22) * 0.5, flash: Math.exp(-age * 4) });
      });
      room.ramps.forEach((p, k) => {
        const r = reactions.get(i + ":" + k);
        let wobble = 0;
        let flash = 0;
        let pulse = 0;
        if (r) {
          const age = (now - r.t) / 1000;
          if (age < 1.2) {
            const amp = Math.min(0.1, 0.012 + r.impact / 13000);
            const decay = Math.exp(-age * 6);
            wobble = amp * decay * Math.sin(age * 46);
            flash = Math.exp(-age * 5.5);
            pulse = 0.9 * decay * Math.abs(Math.sin(age * 34));
          } else reactions.delete(i + ":" + k);
        }
        drawRamp(ctx, p, color, { wobble, flash, pulse });
      });
      ctx.restore();
    }
    // ripples
    for (let i = ripples.length - 1; i >= 0; i--) {
      const age = (now - ripples[i].t) / 1000;
      if (age > 0.6) {
        ripples.splice(i, 1);
        continue;
      }
      ctx.strokeStyle = `rgba(255,255,255,${0.7 * (1 - age / 0.6)})`;
      ctx.lineWidth = 0.5;
      ctx.beginPath();
      ctx.arc(ripples[i].x, ripples[i].y, 3 + age * 9, 0, 7);
      ctx.stroke();
    }
    // marble and its short tail
    if (segs.length) {
      for (let i = 0; i < trail.length; i++) {
        const f = (i + 1) / trail.length;
        ctx.fillStyle = `rgba(255,255,255,${0.2 * f})`;
        ctx.beginPath();
        ctx.arc(trail[i][0], trail[i][1], 3 * f * 0.8, 0, 7);
        ctx.fill();
      }
      const [mx, wy] = marbleWorld();
      const slotRest = T >= totalSteps;
      drawMarble(ctx, mx, wy, 3, slotRest ? Math.max(0, 1 - (T - totalSteps) / LOOP_PAUSE) : 1);
    }
    fx.draw(ctx, now);
    ctx.restore();

    // walls
    ctx.fillStyle = THEME.wall;
    if (colX > 4) {
      ctx.fillRect(colX - 4, 0, 4, cssH);
      ctx.fillRect(colX + colW, 0, 4, cssH);
    }
  }

  function drawRoomLabel(room, colX, top, scale, i) {
    const y = top + 5 * scale;
    ctx.save();
    ctx.textBaseline = "middle";
    const color = builderColor(room.builder);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(colX + 16, y, 5, 0, 7);
    ctx.fill();
    ctx.fillStyle = "#FFF9EA";
    ctx.font = '700 13px "Inter", system-ui, sans-serif';
    const label = "Room " + room.id;
    ctx.fillText(label, colX + 28, y);
    const w = ctx.measureText(label).width;
    ctx.fillStyle = "#FFF9EA";
    ctx.font = '12.5px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText(shortAddr(room.builder), colX + 28 + w + 8, y);
    ctx.restore();
  }

  function drawSlot(colX, top, colW, h, scale) {
    ctx.save();
    ctx.strokeStyle = "#FFC21A";
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]);
    ctx.strokeRect(colX + 10, top + 12, colW - 20, h - 24);
    ctx.setLineDash([]);
    ctx.fillStyle = "#FFC21A";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = '700 17px "Inter", system-ui, sans-serif';
    ctx.fillText("Your room goes here", colX + colW / 2, top + h * 0.5);
    ctx.fillStyle = "#FFF9EA";
    ctx.font = '13.5px "Inter", system-ui, sans-serif';
    ctx.fillText("Tap to step inside", colX + colW / 2, top + h * 0.5 + 24);
    ctx.restore();
  }

  // ---- pointer: drag or wheel to browse, tap to select a room ----

  let drag = null;
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = { y: e.clientY, startY: e.clientY, cam: camTop, moved: false };
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.abs(dy) > 6) {
      drag.moved = true;
      setFollow(false);
    }
    if (drag.moved) {
      camTop = drag.cam - dy / metrics().scale;
      clampCam();
      if (!playing) draw(performance.now());
    }
  });
  const endDrag = (e) => {
    if (!drag) return;
    if (!drag.moved && e.type === "pointerup") {
      const rect = canvas.getBoundingClientRect();
      const wy = camTop + (e.clientY - rect.top) / metrics().scale;
      const idx = Math.floor(wy / ROOM_H);
      if (idx === rooms.length) onSlot && onSlot();
      if (idx >= 0 && idx < rooms.length) {
        selectedIdx = idx;
        onSelect && onSelect(idx);
        if (!playing) draw(performance.now());
      }
    }
    drag = null;
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  function setFollow(f) {
    if (follow === f) return;
    follow = f;
    onFollowChange && onFollowChange(f);
  }

  return {
    setRun,
    play,
    pause,
    get playing() {
      return playing;
    },
    get reducedMotion() {
      return reduced;
    },
    get mismatches() {
      return mismatches;
    },
    followMarble() {
      selectedIdx = -1;
      setFollow(true);
      const [, wy, idx] = marbleWorld();
      focusIdx = idx < rooms.length ? idx : focusIdx;
      onFocus && focusIdx >= 0 && onFocus(focusIdx);
      if (!playing) {
        camTop = wy - viewUnits() * 0.38;
        clampCam();
        draw(performance.now());
      }
    },
    /** Jump to a room and roll from there. */
    goTo(idx) {
      setFollow(true);
      startAt(idx, true);
      focusIdx = -1;
      if (!playing) draw(performance.now());
    },
    /** Start the replay at a room index (used after building so the new room is seen rolling). */
    replayFrom(idx) {
      startAt(Math.max(0, idx), true);
      follow = true;
      onFollowChange && onFollowChange(true);
      draw(performance.now());
    },
    resize,
    get roomCount() {
      return rooms.length;
    },
  };
}
