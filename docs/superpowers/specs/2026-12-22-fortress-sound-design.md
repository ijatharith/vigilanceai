# Fortress sound effects — design

## Intent
Make the Fortress castle view feel like a game during the demo, and draw attention when a new attack case shows up. Izzat asked for a sound on every case event (a case appears, claim, review, and so on), added to Majdi's Fortress app with nothing else changed.

## Goals
- A short 8-bit sound for each case event (table below).
- A speaker button in the top bar to mute and unmute. Each browser remembers its own setting.
- A quiet default volume.

## Non-goals / anti-goals
- No change to any existing behaviour, API, backend, scene animation or layout beyond adding the speaker button. If a sound fails, the action must still work exactly as before.
- No audio files, no new npm dependencies.
- No deploying to VM101 and no pushing to Majdi's branch. The work lives on `feat/fortress-sound`, branched from `origin/feat/fortress-soc-improvements` at `f680b68`.

## Approaches
1. **Sounds generated in the browser with the Web Audio API (picked).** Short square and noise tones fit the pixel look and need no files, licences or dependencies.
2. Recorded audio files (.wav or .mp3). Richer sound, but needs sourcing, licensing and new assets in the build.
3. A sound library such as Howler.js. Adds a dependency for little gain over plain Web Audio.

Izzat left the how to me, and I picked option 1.

## Events and sounds
| Event | Sound |
|---|---|
| New High case appears (live poll or demo) | low war horn |
| New Critical case appears | dragon roar (noise sweep) |
| Claim | sword draw (rising swish) |
| Investigate with AI started | magic shimmer |
| AI draft ready (`draft_pending` true → false) | chime |
| Save draft | soft click |
| Submit for review | cage clang |
| Request changes | rattle |
| Approve | short fanfare |
| Close & resolve | victory jingle |
| Comment | soft click |
| Any action error | low buzz |
| A case moves to Awaiting Review that I can review (not my own) | alert bell |

**Who hears what:** you hear your own clicks, every new case, and any case that reaches your review queue. You don't hear the other person's other actions.

## Rules
- Sound plays only after a successful API response, apart from the error buzz.
- New-case detection compares case ids between successive `/cases` polls. The first load after sign-in is silent, so opening the page doesn't play a burst of sounds.
- Browsers block audio until the user has clicked on the page. The audio context starts on first click. Anything that happens before that is silent, and that's accepted.
- The mute setting is stored in `localStorage` under `fortress-sound`. The default is on, at low volume.
- All sound code is wrapped so an exception can never reach the UI.

## Builder's calls
- Exact tone shapes and durations (each under 1 second).
- File layout: a new `frontend/src/siege/sound.js` holding the sound engine and a pure `soundEvents(prev, next, me)` diff function, unit-tested with `node --test`. `main.jsx` gets one-line `play(...)` calls only.
