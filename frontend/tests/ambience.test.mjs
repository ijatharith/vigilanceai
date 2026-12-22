import assert from "node:assert/strict";
import test from "node:test";
import { AMBIENCE_GAIN, bedFor, createAmbience, createPlanner } from "../src/siege/ambience.js";

// Seeded random so plans are repeatable.
function seeded(seed = 7) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const isCricket = p => p.wave === "sine" && p.f >= 4000 && p.f <= 5200 && !p.to;
const isPop = p => p.noise === "highpass";
const isBird = p => p.wave === "sine" && p.f >= 1400 && p.f <= 4600 && p.to > 0;

test("ambience is much softer than the alert sounds", () => {
  assert.ok(AMBIENCE_GAIN > 0 && AMBIENCE_GAIN <= 0.15 / 2);
});

test("night is crickets and torch crackle, nothing else", () => {
  const parts = createPlanner("night", seeded(), 0).until(30);
  assert.ok(parts.filter(isCricket).length >= 40, "crickets chirp all the time");
  assert.ok(parts.filter(isPop).length >= 20, "torches crackle");
  assert.deepEqual(parts.filter(p => !isCricket(p) && !isPop(p)), []);
});

test("day is birdsong, no crickets or crackle", () => {
  const parts = createPlanner("dusk", seeded(), 0).until(60);
  assert.ok(parts.filter(isBird).length >= 10, "birds sing");
  assert.deepEqual(parts.filter(p => !isBird(p)), []);
});

test("every planned sound is short, quiet and inside the asked window", () => {
  for (const theme of ["night", "dusk"]) {
    const planner = createPlanner(theme, seeded(3), 5);
    const parts = planner.until(25);
    for (const p of parts) {
      assert.ok(p.at >= 5 && p.at < 25, `${theme} part at ${p.at}`);
      assert.ok(p.dur > 0 && p.dur < 0.5, `${theme} dur ${p.dur}`);
      assert.ok(p.vol > 0 && p.vol <= 0.5, `${theme} vol ${p.vol}`);
      assert.ok(p.pan >= -1 && p.pan <= 1, `${theme} pan ${p.pan}`);
    }
  }
});

test("planning in steps gives the same sounds as planning at once", () => {
  for (const theme of ["night", "dusk"]) {
    const whole = createPlanner(theme, seeded(11), 0).until(20);
    const stepped = createPlanner(theme, seeded(11), 0);
    const parts = [...stepped.until(4), ...stepped.until(4), ...stepped.until(12.5), ...stepped.until(20)];
    assert.deepEqual(parts, whole);
  }
});

test("night bed is a low torch rumble, day bed is wind that gusts", () => {
  const night = bedFor("night"), day = bedFor("dusk");
  assert.equal(night.filter, "lowpass");
  assert.ok(night.f <= 400);
  assert.equal(day.filter, "bandpass");
  assert.ok(day.lfo.rate < 0.2 && day.lfo.depth > 0, "wind rises and falls slowly");
  assert.deepEqual(bedFor("something else"), night);
});

// A fake Web Audio context that enforces the same rules a browser does.
class RecordingCtx {
  constructor() {
    this.state = "running"; this.currentTime = 0; this.sampleRate = 8000; this.destination = {};
    this.started = []; this.stopped = []; this.loops = 0;
  }
  param() {
    const p = {value: 0};
    p.setValueAtTime = v => { if (!Number.isFinite(v)) throw new RangeError("bad value"); };
    p.linearRampToValueAtTime = (v, t) => { if (!Number.isFinite(v) || !Number.isFinite(t)) throw new RangeError("bad linear ramp"); };
    p.exponentialRampToValueAtTime = (v, t) => { if (!(v > 0) || !Number.isFinite(t)) throw new RangeError("bad ramp"); };
    p.cancelScheduledValues = () => {};
    return p;
  }
  node() { return {connect() {}, disconnect() {}}; }
  createGain() { return {...this.node(), gain: this.param()}; }
  createBiquadFilter() { return {...this.node(), type: "", frequency: this.param(), Q: this.param()}; }
  createStereoPanner() { return {...this.node(), pan: this.param()}; }
  createBuffer(_c, length) { if (!(length > 0)) throw new RangeError("bad length"); return {getChannelData: () => new Float32Array(length)}; }
  source() {
    const ctx = this;
    return {...this.node(),
      start(t = 0) { if (!(t >= 0)) throw new RangeError("bad start"); ctx.started.push(t); if (this.loop) ctx.loops++; },
      stop(t = 0) { if (!(t >= 0)) throw new RangeError("bad stop"); ctx.stopped.push(t); if (this.loop) ctx.loops--; }};
  }
  createOscillator() { return {...this.source(), type: "", frequency: this.param()}; }
  createBufferSource() { return {...this.source(), buffer: null, loop: false}; }
}

function harness({stored = null, active = true, Ctx = RecordingCtx} = {}) {
  const store = new Map(stored ? [["fortress-ambience", stored]] : []);
  const storage = {getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v)};
  let ctx = null, tick = null;
  class Made extends Ctx { constructor() { super(); ctx = this; } }
  const timers = {set: fn => { tick = fn; return 1; }, clear: () => { tick = null; }};
  const amb = createAmbience({AudioCtx: Made, storage, random: seeded(), isActive: () => active, timers});
  return {amb, store, ctx: () => ctx, advance(seconds) { ctx.currentTime += seconds; tick?.(); }, ticking: () => tick !== null};
}

test("plays when on, unmuted and visible, and keeps scheduling as time passes", () => {
  const h = harness();
  h.amb.update({theme: "night", muted: false, hidden: false});
  assert.equal(h.amb.playing(), true);
  assert.equal(h.ctx().loops, 1, "one torch bed loop");
  const before = h.ctx().started.length;
  h.advance(5);
  assert.ok(h.ctx().started.length > before + 10, "crickets keep coming");
});

test("muted, hidden or switched off means silence", () => {
  for (const state of [{muted: true, hidden: false}, {muted: false, hidden: true}]) {
    const h = harness();
    h.amb.update({theme: "night", ...state});
    assert.equal(h.amb.playing(), false);
    assert.equal(h.ctx(), null, "no audio context made");
  }
  const off = harness({stored: "off"});
  assert.equal(off.amb.enabled(), false);
  off.amb.update({theme: "night", muted: false, hidden: false});
  assert.equal(off.amb.playing(), false);
});

test("muting or hiding the tab stops a playing ambience", () => {
  const h = harness();
  h.amb.update({theme: "night", muted: false, hidden: false});
  h.amb.update({theme: "night", muted: true, hidden: false});
  assert.equal(h.amb.playing(), false);
  assert.equal(h.ticking(), false);
  h.advance(5);
  assert.equal(h.ctx().loops, 0, "torch bed stopped after the fade");
});

test("switching lighting crossfades to the other soundscape", () => {
  const h = harness();
  h.amb.update({theme: "night", muted: false, hidden: false});
  h.amb.update({theme: "dusk", muted: false, hidden: false});
  assert.equal(h.amb.playing(), true);
  assert.equal(h.ctx().loops, 1, "the old bed stops as the new one starts");
  assert.ok(h.ctx().stopped.some(t => t > 0), "old bed fades out rather than cutting off");
});

test("the on/off choice is remembered", () => {
  const h = harness();
  h.amb.setEnabled(false, {theme: "night", muted: false, hidden: false});
  assert.equal(h.store.get("fortress-ambience"), "off");
  assert.equal(h.amb.playing(), false);
  h.amb.setEnabled(true, {theme: "night", muted: false, hidden: false});
  assert.equal(h.store.get("fortress-ambience"), "on");
  assert.equal(h.amb.playing(), true);
});

test("waits for a click before starting, instead of queueing sound", () => {
  class Locked extends RecordingCtx { constructor() { super(); this.state = "suspended"; } resume() { this.state = "running"; return Promise.resolve(); } }
  const h = harness({Ctx: Locked, active: false});
  h.amb.update({theme: "night", muted: false, hidden: false});
  assert.equal(h.amb.playing(), false);
  assert.equal(h.ctx().started.length, 0);
});

test("a broken or missing AudioContext never throws", () => {
  class Broken { constructor() { throw new Error("no audio"); } }
  const broken = createAmbience({AudioCtx: Broken, storage: null});
  broken.update({theme: "night", muted: false, hidden: false});
  assert.equal(broken.playing(), false);
  const none = createAmbience({AudioCtx: undefined, storage: null});
  none.update({theme: "dusk", muted: false, hidden: false});
  none.setEnabled(false, {});
  assert.equal(none.playing(), false);
});
