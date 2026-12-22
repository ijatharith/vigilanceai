// 8-bit sound effects for Fortress case events.
// Pure rules decide which sound an event gets; a small Web Audio engine plays it.
// Nothing here may ever throw into the UI: every browser call is guarded.

const STORAGE_KEY = "fortress-sound";
const MASTER_GAIN = 0.15;
const REVIEW_ROLES = ["admin", "reviewer"];

/** Sounds for changes between two polls of the case list. First load (prev === null) is silent. */
export function soundEvents(prev, next, me) {
  if (!prev) return [];
  const before = new Map(prev.map(item => [item.id, item]));
  const names = new Set();
  for (const item of next) {
    const old = before.get(item.id);
    if (!old) {
      if (item.status !== "Resolved") names.add(item.priority === "Critical" ? "dragon" : "horn");
    } else if (old.status !== "Awaiting Review" && item.status === "Awaiting Review"
      && me && item.owner_id !== me.id && REVIEW_ROLES.includes(me.role)) {
      names.add("bell");
    }
  }
  return [...names];
}

const ACTION_SOUNDS = {
  claim: "sword", investigate: "shimmer", save: "click", comment: "click", refresh: "click",
  submit: "clang", resolve: "victory",
};

/** Sound for a successful case action, or null. */
export function actionSound(action, payload = {}) {
  if (action === "review") return payload?.decision === "approve" ? "fanfare" : payload?.decision === "revise" ? "rattle" : null;
  return ACTION_SOUNDS[action] ?? null;
}

/** True once the case we asked to investigate shows no draft running (covers both slow cloud and instant offline drafts). */
export function draftReady(waitingId, selected) {
  return Boolean(waitingId && selected && selected.id === waitingId && !selected.draft_pending);
}

// Recipes: tone {wave, f, to?, at, dur, vol} or noise {noise: filterType, f, to?, at, dur, vol}.
// Times in seconds from the start of the sound; every sound is under one second.
const tone = (wave, f, at, dur, vol = 0.8, to) => ({wave, f, to, at, dur, vol});
const noise = (filter, f, at, dur, vol = 0.8, to) => ({noise: filter, f, to, at, dur, vol});

const RECIPES = {
  horn: [tone("square", 110, 0, 0.18, 0.7), tone("square", 147, 0.16, 0.42, 0.7, 140)],
  dragon: [noise("lowpass", 1800, 0, 0.7, 1, 180), tone("sawtooth", 160, 0, 0.6, 0.35, 55)],
  sword: [noise("bandpass", 900, 0, 0.22, 0.9, 6000), tone("triangle", 2400, 0.16, 0.18, 0.25, 2600)],
  shimmer: [523, 659, 784, 1047, 1319].map((f, i) => tone("triangle", f, i * 0.05, 0.14, 0.45)),
  chime: [tone("triangle", 1047, 0, 0.3, 0.6), tone("triangle", 1568, 0.12, 0.45, 0.55)],
  click: [tone("square", 1800, 0, 0.03, 0.5, 900)],
  clang: [tone("square", 330, 0, 0.35, 0.5, 300), tone("square", 467, 0, 0.3, 0.35, 440), noise("highpass", 2500, 0, 0.12, 0.7)],
  rattle: [0, 0.08, 0.16, 0.24].map(at => noise("bandpass", 1400, at, 0.06, 0.8)),
  fanfare: [523, 659, 784].map((f, i) => tone("square", f, i * 0.1, 0.12, 0.5)).concat(tone("square", 1047, 0.3, 0.4, 0.55)),
  victory: [392, 523, 659, 784, 659, 1047].map((f, i) => tone("square", f, i * 0.1, i === 5 ? 0.35 : 0.11, 0.45))
    .concat(tone("triangle", 523, 0.5, 0.35, 0.4)),
  buzz: [tone("square", 90, 0, 0.25, 0.6, 80)],
  bell: [tone("triangle", 880, 0, 0.25, 0.6), tone("triangle", 880, 0.28, 0.35, 0.6)],
};

function noiseBuffer(ctx, seconds) {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

function schedule(ctx, out, part, start) {
  const begin = start + part.at, end = begin + part.dur;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(part.vol, begin);
  gain.gain.exponentialRampToValueAtTime(0.001, end);
  gain.connect(out);
  let source, freqParam;
  if (part.noise) {
    source = ctx.createBufferSource();
    source.buffer = noiseBuffer(ctx, part.dur);
    const filter = ctx.createBiquadFilter();
    filter.type = part.noise;
    freqParam = filter.frequency;
    source.connect(filter);
    filter.connect(gain);
  } else {
    source = ctx.createOscillator();
    source.type = part.wave;
    freqParam = source.frequency;
    source.connect(gain);
  }
  freqParam.setValueAtTime(part.f, begin);
  if (part.to) freqParam.exponentialRampToValueAtTime(part.to, end);
  source.start(begin);
  source.stop(end + 0.02);
}

/** Sound engine. The AudioContext is made lazily on the first unmuted play. */
export function createSound({
  AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext,
  storage = globalThis.localStorage,
  // Browsers only unlock audio during a click; outside one, a locked context would queue sounds and burst them later.
  isActive = () => globalThis.navigator?.userActivation?.isActive ?? true,
} = {}) {
  let muted = false;
  try { muted = storage?.getItem(STORAGE_KEY) === "off"; } catch { muted = false; }
  let ctx = null, master = null;

  function play(name) {
    if (muted || !AudioCtx || !RECIPES[name]) return;
    try {
      if (!ctx) {
        ctx = new AudioCtx();
        master = ctx.createGain();
        master.gain.value = MASTER_GAIN;
        master.connect(ctx.destination);
      }
      if (ctx.state === "suspended") {
        if (!isActive()) return; // drop it rather than queue it
        ctx.resume?.().catch?.(() => {});
      }
      const start = ctx.currentTime + 0.01;
      for (const part of RECIPES[name]) schedule(ctx, master, part, start);
    } catch {
      // Sound is decoration; never let it break the page.
    }
  }

  return {
    play,
    muted: () => muted,
    setMuted(value) {
      muted = Boolean(value);
      try { storage?.setItem(STORAGE_KEY, muted ? "off" : "on"); } catch { /* private mode */ }
    },
  };
}
