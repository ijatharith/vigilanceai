import assert from "node:assert/strict";
import test from "node:test";
import { actionSound, createSound, draftReady, soundEvents } from "../src/siege/sound.js";

const me = {id: "m1", role: "reviewer"};
const c = (id, status, priority = "High", owner_id = "m2") => ({id, status, priority, owner_id});

test("first load is silent", () => assert.deepEqual(soundEvents(null, [c("a", "New")], me), []));

test("new High case horns, new Critical case roars", () =>
  assert.deepEqual(soundEvents([], [c("a", "New"), c("b", "New", "Critical")], me).sort(), ["dragon", "horn"]));

test("many new cases play each sound once", () =>
  assert.deepEqual(soundEvents([], [c("a", "New"), c("b", "New"), c("d", "New")], me), ["horn"]));

test("new case already Resolved is silent", () =>
  assert.deepEqual(soundEvents([], [c("a", "Resolved")], me), []));

test("case reaching Awaiting Review rings for a reviewer who is not the owner", () =>
  assert.deepEqual(soundEvents([c("a", "In Investigation")], [c("a", "Awaiting Review")], me), ["bell"]));

test("no bell for the owner or an analyst", () => {
  assert.deepEqual(soundEvents([c("a", "In Investigation", "High", "m1")], [c("a", "Awaiting Review", "High", "m1")], {id: "m1", role: "admin"}), []);
  assert.deepEqual(soundEvents([c("a", "In Investigation")], [c("a", "Awaiting Review")], {id: "m1", role: "analyst"}), []);
});

test("no bell when already Awaiting Review", () =>
  assert.deepEqual(soundEvents([c("a", "Awaiting Review")], [c("a", "Awaiting Review")], me), []));

test("signed-out viewer gets no bell and no crash", () =>
  assert.deepEqual(soundEvents([c("a", "In Investigation")], [c("a", "Awaiting Review")], null), []));

test("actionSound maps actions", () => {
  assert.equal(actionSound("claim"), "sword");
  assert.equal(actionSound("investigate"), "shimmer");
  assert.equal(actionSound("save"), "click");
  assert.equal(actionSound("comment"), "click");
  assert.equal(actionSound("refresh"), "click");
  assert.equal(actionSound("submit"), "clang");
  assert.equal(actionSound("review", {decision: "approve"}), "fanfare");
  assert.equal(actionSound("review", {decision: "revise"}), "rattle");
  assert.equal(actionSound("resolve"), "victory");
  assert.equal(actionSound("unknown"), null);
});

test("draftReady once the case we asked to investigate has no draft running", () => {
  assert.equal(draftReady("a", {id: "a", draft_pending: false}), true);
  assert.equal(draftReady("a", {id: "a", draft_pending: true}), false);
  assert.equal(draftReady("a", {id: "b", draft_pending: false}), false);
  assert.equal(draftReady(null, {id: "a", draft_pending: false}), false);
  assert.equal(draftReady("a", null), false);
});

test("engine without AudioContext or with throwing storage never throws", () => {
  const bad = {getItem() { throw new Error("x"); }, setItem() { throw new Error("x"); }};
  const s = createSound({AudioCtx: undefined, storage: bad});
  assert.equal(s.muted(), false);
  s.play("horn");
  s.setMuted(true);
  assert.equal(s.muted(), true);
});

test("mute persists to storage and blocks playback", () => {
  const store = new Map();
  const storage = {getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v)};
  let made = 0;
  class FakeCtx { constructor() { made++; } }
  const s = createSound({AudioCtx: FakeCtx, storage});
  s.setMuted(true);
  assert.equal(store.get("fortress-sound"), "off");
  s.play("buzz");
  assert.equal(made, 0);
  assert.equal(createSound({AudioCtx: FakeCtx, storage}).muted(), true);
});

// Mimics the Web Audio rules a real browser enforces, so a bad recipe fails here instead of going silent.
class RecordingCtx {
  constructor() { this.state = "running"; this.currentTime = 0; this.sampleRate = 8000; this.destination = {}; this.started = []; }
  param() {
    return {value: 0,
      setValueAtTime(v) { if (!Number.isFinite(v)) throw new RangeError("bad value"); },
      exponentialRampToValueAtTime(v, t) { if (!(v > 0) || !Number.isFinite(t)) throw new RangeError("bad ramp"); }};
  }
  node() { return {connect() {}}; }
  createGain() { return {...this.node(), gain: this.param()}; }
  createBiquadFilter() { return {...this.node(), type: "", frequency: this.param()}; }
  createBuffer(_c, length) { if (!(length > 0)) throw new RangeError("bad length"); return {getChannelData: () => new Float32Array(length)}; }
  source() {
    const ctx = this;
    return {...this.node(), start(t) { if (!(t >= 0)) throw new RangeError("bad start"); ctx.started.push(t); }, stop(t) { if (!(t >= 0)) throw new RangeError("bad stop"); }};
  }
  createOscillator() { return {...this.source(), type: "", frequency: this.param()}; }
  createBufferSource() { return {...this.source(), buffer: null}; }
}

test("every sound schedules at least one valid note", () => {
  const names = ["horn", "dragon", "sword", "shimmer", "chime", "click", "clang", "rattle", "fanfare", "victory", "buzz", "bell"];
  for (const name of names) {
    let made;
    class Ctx extends RecordingCtx { constructor() { super(); made = this; } }
    createSound({AudioCtx: Ctx, storage: null}).play(name);
    assert.ok(made && made.started.length > 0, `${name} started no notes`);
  }
});

test("sounds are dropped, not queued, while audio is locked before the first click", () => {
  let made;
  class Locked extends RecordingCtx { constructor() { super(); this.state = "suspended"; this.resumed = 0; made = this; } resume() { this.resumed++; return Promise.resolve(); } }
  const locked = createSound({AudioCtx: Locked, storage: null, isActive: () => false});
  locked.play("horn");
  assert.equal(made.started.length, 0);
  const clicked = createSound({AudioCtx: Locked, storage: null, isActive: () => true});
  clicked.play("horn");
  assert.ok(made.started.length > 0);
  assert.equal(made.resumed, 1);
});

test("a broken AudioContext never throws out of play", () => {
  class Broken { constructor() { throw new Error("no audio"); } }
  const s = createSound({AudioCtx: Broken, storage: null});
  s.play("horn");
  s.play("victory");
});
