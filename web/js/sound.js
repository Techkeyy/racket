// Every hit plays a note. Wood is marimba-like, springs are brighter.
// Pitch comes from plank length (longer is lower), snapped to a pentatonic scale,
// so any room sounds musical. Volume comes from impact. Tiny hits are silent.

const PENTA = [0, 2, 4, 7, 9]; // C major pentatonic, in semitones
const OCTAVES = 3;
const NOTE_COUNT = PENTA.length * OCTAVES; // 15 notes, C4 up to A6
const BASE_MIDI = 60;
const SILENT_BELOW = 130; // impact (1/1024 unit per step)
const LOUD_AT = 1500;

/** Index into the pentatonic ladder for a plank length in units (8..60). Longer is lower. */
export function noteIndexForLength(len) {
  const t = Math.min(1, Math.max(0, (60 - len) / 52));
  return Math.round(t * (NOTE_COUNT - 1));
}

export function midiForIndex(i) {
  const oct = Math.floor(i / PENTA.length);
  return BASE_MIDI + oct * 12 + PENTA[i % PENTA.length];
}

export function freqForMidi(m) {
  return 440 * Math.pow(2, (m - 69) / 12);
}

/** Volume 0..1 from impact, 0 when too small to hear. */
export function volumeForImpact(impact) {
  if (impact < SILENT_BELOW) return 0;
  const t = Math.min(1, impact / LOUD_AT);
  return 0.08 + 0.92 * Math.pow(t, 0.7);
}

export function plankFreq(len, kind) {
  let i = noteIndexForLength(len);
  if (kind === 1) i = Math.min(NOTE_COUNT + 2, i + 5); // springs ring an octave higher
  return freqForMidi(midiForIndex(i));
}

export function createSound() {
  let ctx = null;
  let master = null;
  let on = false;
  let voices = 0;
  const listeners = new Set();

  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 6;
    master = ctx.createGain();
    master.gain.value = 0.55;
    master.connect(comp);
    comp.connect(ctx.destination);
    return ctx;
  }

  function partial(type, freq, peak, decay, when, glideFrom) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(glideFrom || freq, when);
    if (glideFrom) o.frequency.exponentialRampToValueAtTime(freq, when + 0.03);
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(peak, when + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    o.connect(g);
    g.connect(master);
    o.start(when);
    o.stop(when + decay + 0.05);
    return o;
  }

  function play(len, kind, impact) {
    if (!on || !ctx) return;
    const vol = volumeForImpact(impact);
    if (vol === 0 || voices > 14) return;
    if (ctx.state === "suspended") ctx.resume();
    const f = plankFreq(len, kind);
    const t = ctx.currentTime + 0.005;
    const low = Math.min(1.6, Math.max(0.6, 440 / f)); // lower notes ring a little longer
    let last;
    if (kind === 1) {
      // spring: bright, bell-like, with a quick upward chirp
      partial("triangle", f, 0.5 * vol, 0.55 * low, t, f * 0.92);
      partial("sine", f * 3, 0.22 * vol, 0.28, t);
      last = partial("sine", f * 5.4, 0.12 * vol, 0.16, t);
    } else {
      // wood: marimba bar, a fundamental plus a quickly dying overtone near 4x
      partial("sine", f, 0.62 * vol, 0.42 * low, t);
      last = partial("sine", f * 3.95, 0.24 * vol, 0.09, t);
    }
    voices++;
    last.onended = () => voices--;
  }

  /** A bell. The first, second and third rung climb a chord, so a solved room sounds solved. */
  function bell(order) {
    if (!on || !ctx) return;
    if (ctx.state === "suspended") ctx.resume();
    const f = [1046.5, 1318.5, 1568][order % 3];
    const t = ctx.currentTime + 0.005;
    partial("sine", f, 0.42, 1.5, t);
    partial("sine", f * 2.76, 0.16, 0.7, t);
    partial("sine", f * 5.4, 0.07, 0.3, t);
  }

  return {
    get on() {
      return on;
    },
    supported() {
      return !!(window.AudioContext || window.webkitAudioContext);
    },
    /** Must be called from a user gesture the first time. */
    set(next) {
      if (next && !ensure()) return false;
      on = next;
      if (on && ctx.state === "suspended") ctx.resume();
      listeners.forEach((fn) => fn(on));
      return on;
    },
    toggle() {
      return this.set(!on);
    },
    onChange(fn) {
      listeners.add(fn);
    },
    play,
    bell,
  };
}
