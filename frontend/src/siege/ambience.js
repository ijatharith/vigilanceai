// Soft background sound for the fortress map, made live with Web Audio (no audio files).
// Night: crickets and crackling torches. Day (the "dusk" lighting): birdsong and wind.
// A continuous "bed" (torch rumble or wind) plays under short sounds that a planner places at random times.
// Like sound.js, nothing here may ever throw into the UI.

export const AMBIENCE_GAIN = 0.05;   // alert sounds use 0.15
const STORAGE_KEY = "fortress-ambience";
const LOOKAHEAD = 1;                 // seconds of sound planned ahead of the clock
const TICK_MS = 250;
const FADE_IN = 2.5, FADE_OUT = 1.2, CROSSFADE = 3;

const between = (random, lo, hi) => lo + random() * (hi - lo);
const whole = (random, lo, hi) => Math.floor(between(random, lo, hi + 1));
const sine = (f, at, dur, vol, pan, to) => ({wave: "sine", f, to, at, dur, vol, pan});
const pop = (f, at, dur, vol, pan) => ({noise: "highpass", f, at, dur, vol, pan});

// A voice makes one kind of sound (one cricket, the torches, one bird) at random gaps.
function cricket(f, pan, gapLo, gapHi, volLo, volHi) {
  return {
    gap: r => between(r, gapLo, gapHi),
    emit: (r, t) => {
      const vol = between(r, volLo, volHi), pitch = f + between(r, -40, 40);
      return Array.from({length: whole(r, 2, 4)}, (_, i) => sine(pitch, t + i * 0.05, 0.03, vol, pan));
    },
  };
}

const torches = {
  // Crackle comes in little bursts with quiet spells between.
  gap: r => (r() < 0.3 ? between(r, 0.03, 0.12) : between(r, 0.15, 0.9)),
  emit: (r, t) => [pop(between(r, 1800, 4500), t, between(r, 0.008, 0.035), between(r, 0.08, 0.3), between(r, -0.3, 0.3))],
};

const songbird = {
  gap: r => between(r, 3, 8),
  emit: (r, t) => {
    const pan = between(r, -0.8, 0.8), parts = [];
    let at = t;
    for (let i = whole(r, 2, 5); i > 0; i--) {
      const f = between(r, 2400, 4200), dur = between(r, 0.06, 0.15);
      parts.push(sine(f, at, dur, between(r, 0.12, 0.25), pan, f * between(r, 0.75, 1.35)));
      at += dur + between(r, 0.04, 0.1);
    }
    return parts;
  },
};

const whistler = {
  gap: r => between(r, 5, 12),
  emit: (r, t) => {
    const f = between(r, 1500, 2200), dur = between(r, 0.18, 0.3), pan = between(r, -0.6, 0.6), vol = between(r, 0.1, 0.18);
    return [sine(f, t, dur, vol, pan, f * 1.15), sine(f, t + dur + 0.12, dur, vol, pan, f * 0.9)];
  },
};

const VOICES = {
  night: () => [cricket(4400, -0.5, 0.7, 1.5, 0.18, 0.28), cricket(4800, 0.55, 0.9, 1.9, 0.15, 0.25),
    cricket(4100, 0.1, 1.2, 2.4, 0.08, 0.12), torches],
  dusk: () => [songbird, whistler],
};

/** Places short sounds from `start` on. until(t) returns, in time order, every sound starting before t not returned already. */
export function createPlanner(theme, random = Math.random, start = 0) {
  const voices = (VOICES[theme] || VOICES.night)().map(voice => ({voice, next: start + voice.gap(random) * random()}));
  let pending = [], seq = 0;
  return {
    until(t) {
      for (;;) {
        const due = voices.reduce((a, b) => (b.next < a.next ? b : a));
        if (due.next >= t) break;
        for (const part of due.voice.emit(random, due.next)) pending.push({part, seq: seq++});
        due.next += due.voice.gap(random);
      }
      const ready = pending.filter(p => p.part.at < t).sort((a, b) => a.part.at - b.part.at || a.seq - b.seq);
      pending = pending.filter(p => p.part.at >= t);
      return ready.map(p => p.part);
    },
  };
}

const BEDS = {
  night: {filter: "lowpass", f: 320, q: 0.7, vol: 0.35, lfo: {rate: 0.35, depth: 0.08}},                    // torch rumble, flickering
  dusk: {filter: "bandpass", f: 450, q: 0.6, vol: 0.55, lfo: {rate: 0.07, depth: 0.3}, sweep: {rate: 0.05, depth: 250}}, // wind gusts
};

/** The continuous sound under the theme. */
export function bedFor(theme) {
  return BEDS[theme] || BEDS.night;
}

function noiseBuffer(ctx, seconds) {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

// Freeze a fading value where it is now, so the next fade starts from there instead of jumping.
function hold(param, t) {
  if (param.cancelAndHoldAtTime) return param.cancelAndHoldAtTime(t);
  const value = param.value;
  param.cancelScheduledValues?.(t);
  param.setValueAtTime(value, t);
}

function wobble(ctx, rate, depth, target, at) {
  const osc = ctx.createOscillator(), amount = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(rate, at);
  amount.gain.setValueAtTime(depth, at);
  osc.connect(amount);
  amount.connect(target);
  osc.start(at);
  return osc;
}

function playBed(ctx, out, spec, noise, at, fade) {
  const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
  source.buffer = noise;
  source.loop = true;
  filter.type = spec.filter;
  filter.frequency.setValueAtTime(spec.f, at);
  filter.Q?.setValueAtTime(spec.q, at);
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(spec.vol, at + fade);
  source.connect(filter);
  filter.connect(gain);
  gain.connect(out);
  source.start(at);
  const extras = [wobble(ctx, spec.lfo.rate, spec.lfo.depth, gain.gain, at)];
  if (spec.sweep) extras.push(wobble(ctx, spec.sweep.rate, spec.sweep.depth, filter.frequency, at));
  return {
    stop(when) {
      const now = ctx.currentTime;
      hold(gain.gain, now);
      gain.gain.linearRampToValueAtTime(0, when);
      for (const node of [source, ...extras]) node.stop(when + 0.05);
    },
  };
}

function playPart(ctx, out, part, noise) {
  const begin = Math.max(part.at, ctx.currentTime), end = begin + part.dur;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, begin);
  gain.gain.linearRampToValueAtTime(part.vol, begin + Math.min(0.012, part.dur / 4));
  gain.gain.exponentialRampToValueAtTime(0.001, end);
  let node = gain;
  if (ctx.createStereoPanner) {
    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(part.pan, begin);
    gain.connect(panner);
    node = panner;
  }
  node.connect(out);
  let source, freq;
  if (part.noise) {
    source = ctx.createBufferSource();
    source.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = part.noise;
    freq = filter.frequency;
    source.connect(filter);
    filter.connect(gain);
  } else {
    source = ctx.createOscillator();
    source.type = part.wave;
    freq = source.frequency;
    source.connect(gain);
  }
  freq.setValueAtTime(part.f, begin);
  if (part.to) freq.exponentialRampToValueAtTime(part.to, end);
  source.start(begin);
  source.stop(end + 0.02);
}

/** Background sound engine. Call update({theme, muted, hidden}) whenever any of them change, and after the first click. */
export function createAmbience({
  AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext,
  storage = globalThis.localStorage,
  random = Math.random,
  isActive = () => globalThis.navigator?.userActivation?.isActive ?? true,
  timers = {set: (fn, ms) => setInterval(fn, ms), clear: id => clearInterval(id)},
} = {}) {
  let enabled = true;
  try { enabled = storage?.getItem(STORAGE_KEY) !== "off"; } catch { enabled = true; }
  let ctx = null, master = null, noise = null, bed = null, planner = null, timer = null, theme = "night", playing = false;

  function tick() {
    try {
      if (!planner) return;
      for (const part of planner.until(ctx.currentTime + LOOKAHEAD)) playPart(ctx, master, part, noise);
    } catch { /* decoration only */ }
  }

  function start() {
    if (!AudioCtx) return;
    if (!ctx) {
      ctx = new AudioCtx();
      master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);
      noise = noiseBuffer(ctx, 2);
    }
    if (ctx.state === "suspended") {
      if (!isActive()) return; // wait for a click rather than queue sound
      ctx.resume?.()?.catch?.(() => {});
    }
    const t = ctx.currentTime;
    hold(master.gain, t);
    master.gain.linearRampToValueAtTime(AMBIENCE_GAIN, t + FADE_IN);
    bed = playBed(ctx, master, bedFor(theme), noise, t, FADE_IN);
    planner = createPlanner(theme, random, t + 0.05);
    timer = timers.set(tick, TICK_MS);
    playing = true;
    tick();
  }

  function stop() {
    playing = false;
    if (timer !== null) timers.clear(timer);
    timer = null;
    planner = null;
    if (!ctx) return;
    const t = ctx.currentTime;
    hold(master.gain, t);
    master.gain.linearRampToValueAtTime(0, t + FADE_OUT);
    bed?.stop(t + FADE_OUT);
    bed = null;
  }

  function switchTo(next) {
    const t = ctx.currentTime;
    bed?.stop(t + CROSSFADE);
    bed = playBed(ctx, master, bedFor(next), noise, t, CROSSFADE);
    planner = createPlanner(next, random, t + 0.05);
  }

  function update({theme: next = theme, muted = false, hidden = false} = {}) {
    try {
      if (!(enabled && !muted && !hidden)) {
        if (playing) stop();
        theme = next;
        return;
      }
      if (!playing) {
        theme = next;
        start();
      } else if (next !== theme) {
        theme = next;
        switchTo(next);
      }
    } catch {
      playing = false;
    }
  }

  return {
    update,
    playing: () => playing,
    enabled: () => enabled,
    setEnabled(value, state = {}) {
      enabled = Boolean(value);
      try { storage?.setItem(STORAGE_KEY, enabled ? "on" : "off"); } catch { /* private mode */ }
      update(state);
    },
  };
}
