# Fortress Sound Effects Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Play a short 8-bit sound for each Fortress case event, with a mute button in the top bar, without changing any existing behaviour.

**Architecture:** A new `frontend/src/siege/sound.js` holds pure decision functions (which sound for which event) and a small Web Audio engine. `frontend/src/siege/main.jsx` gets one-line `play(...)` calls next to existing success/error paths, a case-list diff inside `refresh`, and one speaker button.

**Tech Stack:** React 19 (JSX, ESM, `"type": "module"`), Web Audio API, `node --test` for unit tests, Vite build.

**Spec:** `docs/superpowers/specs/2026-12-22-fortress-sound-design.md`

## Global Constraints

- Work only in worktree `C:\Users\Izzat\Documents\Vigil-wt\fortress-sound`, branch `feat/fortress-sound`. Do not push, do not deploy to VM101.
- No change to backend, API calls, scene animation, or layout other than adding the speaker button. Existing lines in `main.jsx` may only gain added statements; no existing logic is removed or reordered.
- No audio files, no new npm dependencies.
- Sound plays only after a successful API response, except the error buzz.
- First case-list load after sign-in is silent.
- Mute is stored in `localStorage` key `fortress-sound` (`"off"` = muted; anything else = on). Default on, master gain `0.15`.
- Every sound call is wrapped so an exception never reaches the UI.

## Review Focus

1. Signing out and back in must not replay sounds for every existing case (the diff baseline resets to "first load").
2. Several cases arriving in one poll play each sound name at most once, not a pile-up.
3. A browser with no `AudioContext`, or a `localStorage` that throws (private mode), must leave the page fully working and silent/default-on.
4. When muted, nothing plays — including the error buzz and the draft-ready chime.
5. A stale `/cases` response discarded by the existing `listRequest` guard must not feed the diff.

---

### Task 1: Sound module (decisions + engine)

**Files:**
- Create: `frontend/src/siege/sound.js`
- Test: `frontend/tests/sound.test.mjs`

**Interfaces:**
- Produces:
  - `soundEvents(prev: Case[] | null, next: Case[], me: {id, role} | null) => string[]` — `Case` has `id, status, priority, owner_id`.
  - `actionSound(action: string, payload?: object) => string | null`
  - `draftFinished(prev: {id, draft_pending} | null, next: {id, draft_pending} | null) => boolean`
  - `createSound({AudioCtx?, storage?} = {}) => {play(name: string): void, muted(): boolean, setMuted(value: boolean): void}` — defaults `AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext`, `storage = globalThis.localStorage`.
  - Sound names: `horn, dragon, sword, shimmer, chime, click, clang, rattle, fanfare, victory, buzz, bell`.

- [ ] **Step 1: Write the failing tests** in `frontend/tests/sound.test.mjs` (import from `../src/siege/sound.js`):

```js
const me = {id: "m1", role: "reviewer"};
const c = (id, status, priority = "High", owner_id = "m2") => ({id, status, priority, owner_id});

test("first load is silent", () => assert.deepEqual(soundEvents(null, [c("a","New")], me), []));
test("new High case horns, new Critical case roars", () =>
  assert.deepEqual(soundEvents([], [c("a","New"), c("b","New","Critical")], me).sort(), ["dragon","horn"]));
test("many new cases play each sound once", () =>
  assert.deepEqual(soundEvents([], [c("a","New"), c("b","New"), c("d","New")], me), ["horn"]));
test("new case already Resolved is silent", () => assert.deepEqual(soundEvents([], [c("a","Resolved")], me), []));
test("case reaching Awaiting Review rings for a reviewer who is not the owner", () =>
  assert.deepEqual(soundEvents([c("a","In Investigation")], [c("a","Awaiting Review")], me), ["bell"]));
test("no bell for the owner or an analyst", () => {
  assert.deepEqual(soundEvents([c("a","In Investigation","High","m1")], [c("a","Awaiting Review","High","m1")], {id:"m1",role:"admin"}), []);
  assert.deepEqual(soundEvents([c("a","In Investigation")], [c("a","Awaiting Review")], {id:"m1",role:"analyst"}), []);
});
test("no bell when already Awaiting Review", () =>
  assert.deepEqual(soundEvents([c("a","Awaiting Review")], [c("a","Awaiting Review")], me), []));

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

test("draftFinished only on pending -> done for the same case", () => {
  assert.equal(draftFinished({id:"a",draft_pending:true}, {id:"a",draft_pending:false}), true);
  assert.equal(draftFinished({id:"a",draft_pending:true}, {id:"b",draft_pending:false}), false);
  assert.equal(draftFinished({id:"a",draft_pending:false}, {id:"a",draft_pending:false}), false);
  assert.equal(draftFinished(null, {id:"a",draft_pending:false}), false);
});

test("engine without AudioContext or with throwing storage never throws", () => {
  const bad = {getItem(){throw new Error("x")}, setItem(){throw new Error("x")}};
  const s = createSound({AudioCtx: undefined, storage: bad});
  assert.equal(s.muted(), false);
  s.play("horn"); s.setMuted(true); assert.equal(s.muted(), true);
});
test("mute persists to storage and blocks playback", () => {
  const store = new Map(); const storage = {getItem:k=>store.get(k) ?? null, setItem:(k,v)=>store.set(k,v)};
  let made = 0; class FakeCtx { constructor(){ made++; } }
  const s = createSound({AudioCtx: FakeCtx, storage});
  s.setMuted(true); assert.equal(store.get("fortress-sound"), "off");
  s.play("buzz"); assert.equal(made, 0);
  assert.equal(createSound({AudioCtx: FakeCtx, storage}).muted(), true);
});
```

- [ ] **Step 2: Run to verify failure**

Run (in `frontend/`): `node --test tests/sound.test.mjs`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `frontend/src/siege/sound.js`**

- `soundEvents`: return `[]` when `prev` is null; otherwise build a `Set` of names — unseen non-Resolved ids add `dragon` (priority `"Critical"`) or `horn`; ids whose previous status was not `"Awaiting Review"` and next is, with `owner_id !== me.id` and `me.role` in `admin`/`reviewer`, add `bell`. Return `[...set]`.
- `createSound`: read `storage.getItem("fortress-sound") === "off"` inside try/catch (default unmuted); `setMuted` writes `"off"`/`"on"` inside try/catch. The `AudioContext` is created lazily on the first unmuted `play` and resumed (`ctx.resume()`) each call; the whole of `play` is in try/catch. A master `GainNode` at `0.15`.
- Each sound is a short (< 1 s) recipe of square/triangle oscillator notes with exponential gain decay, plus a white-noise `AudioBufferSourceNode` through a lowpass/bandpass filter for `dragon`, `rattle`, `clang`, `sword`. Tones are the builder's call; aim for 8-bit: horn low (~110–147 Hz) square; dragon noise sweep down; sword rising noise swish; shimmer quick high arpeggio; chime two bell notes; click 5 ms tick; clang metallic two-tone + noise burst; rattle 4 noise taps; fanfare C-E-G-C; victory longer rising jingle; buzz ~90 Hz square 0.25 s; bell repeated ~880 Hz triangle.

- [ ] **Step 4: Run tests**

Run: `node --test tests/sound.test.mjs`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/siege/sound.js frontend/tests/sound.test.mjs
git commit -m "feat(fortress): 8-bit sound engine and event rules"
```

### Task 2: Wire sounds and the mute button into Fortress

**Files:**
- Modify: `frontend/src/siege/main.jsx`

**Interfaces:**
- Consumes: `soundEvents`, `actionSound`, `draftFinished`, `createSound` from Task 1.

- [ ] **Step 1: Install existing deps** — `npm ci` in `frontend/` (no new packages).

- [ ] **Step 2: Add wiring** (additions only):
  - Module level: `const sound = createSound();`
  - State: `const [muted, setMutedState] = useState(() => sound.muted());` and a ref `lastCases = useRef(null)`, `lastSelected = useRef(null)`.
  - In `refresh`, inside the existing `if (listRequest.current === id)` branch: `for (const n of soundEvents(lastCases.current, next.cases, session)) sound.play(n); lastCases.current = next.cases;` (`refresh` must read the current session via a ref, `sessionRef`, kept in sync by an effect, since `refresh` is memoised with `[]`).
  - Reset `lastCases.current = null` wherever the session becomes null (the 401 branch, `logout`) and when a session is set.
  - In `perform`, after the successful `await api(...)`: `const s = actionSound(action, payload); if (s) sound.play(s);` In its `catch`: `sound.play("buzz");`
  - `catch` blocks of `fixture`, `deleteDemoCase`, `clearDemoCases`: add `sound.play("buzz");`
  - Effect on `selected`: if `draftFinished(lastSelected.current, selected) && selected.owner_id === session?.id` play `chime`; then `lastSelected.current = selected`.
  - Header: after the lighting button, `<button className="icon" aria-label={muted?"Turn sound on":"Mute sound"} aria-pressed={muted} onClick={()=>{sound.setMuted(!muted); setMutedState(!muted);}}><Icon name={muted?"mute":"sound"} size={16}/></button>`
  - `Icon`: add `case "sound"` (speaker with waves) and `case "mute"` (speaker with an X), stroke-only 24×24 paths matching the others.

- [ ] **Step 3: Verify nothing else changed**

Run: `git diff --stat HEAD -- frontend/src/siege/main.jsx` and `git diff HEAD -- frontend/src/siege/main.jsx | grep '^-[^-]'`
Expected: only `main.jsx` touched; the second command prints no removed lines, or only lines that were split to insert a statement (each must reappear unchanged as a `+` line).

- [ ] **Step 4: Run all frontend checks**

Run (in `frontend/`): `node --test tests/sound.test.mjs tests/presentation.test.mjs && npm run build`
Expected: all tests pass; build succeeds and emits `dist/siege.html` plus `assets/siege-*.js`.

- [ ] **Step 5: Manual check in a browser** — run the siege backend locally against SQLite (`SIEGE_DATABASE_URL=sqlite:///./siege-local.db`, `uvicorn app.siege.api:application --factory` from `backend/`) with Vite dev proxying `/api/siege`, join with the bootstrap token, add a Critical demo case, claim, investigate, save, submit; confirm each sound and that mute silences them. If the backend cannot start locally, record that and rely on Step 4.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/siege/main.jsx
git commit -m "feat(fortress): play sounds on case events with a mute toggle"
```
