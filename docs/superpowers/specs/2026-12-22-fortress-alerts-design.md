# Fortress alerts — design

## Intent
An SSH attack case should never sit unnoticed because nobody had the castle open. This adds three things on top of the sound effects (`feat/fortress-sound`, live on VM101): a count in the tab title, desktop notifications while the tab is in the background, repeating reminders for unclaimed High and Critical cases, and a text pop-up for every sound. The pop-ups make the sounds accessible to muted and deaf users and to screen readers. Izzat approved it on 2026-12-22. The rule is "5 and 5 min repeating", using the existing Fortress theme.

## Goals
1. **Tab title.** `(N) Vigilance Fortress` while N > 0, otherwise `Vigilance Fortress`. For admins and analysts, N is cases with status `New`. For reviewers, N is cases `Awaiting Review` that they don't own. It resets on sign-out.
2. **Desktop notifications.** A bell button in the top bar, beside the speaker, asks for browser permission on click. Notifications appear only when the tab isn't focused (`document.hidden || !document.hasFocus()`).
   - The same events as the sounds: new case, case ready for your review, draft ready, reminder.
   - Clicking a notification focuses the tab and opens the case.
   - On/off is stored in `localStorage` under `fortress-notify`.
   - If the browser blocked permission, the button is disabled and its title says "Blocked in browser settings". If the browser has no Notification API, the button is hidden.
3. **Reminders.** Critical and High cases still `New` remind at 5 minutes after the case's `first` time, then every 5 minutes until claimed. Only admins and analysts get them, because reviewers can't claim.
   - A reminder plays the case's sound again (dragon or horn), shows a pop-up, and sends a notification when the tab is in the background.
   - Several due at the same moment give one sound per priority, one pop-up and one notification ("3 cases still unclaimed").
   - When the page loads, reminders already due are counted as seen, so opening the page is quiet. The next one comes at the next 5-minute mark.
   - Mute silences reminder sounds only. Pop-ups and notifications still show.
4. **Pop-ups.** A small toast in the bottom-right corner for every sound, captioned with what made it, for example "Sword drawn — you claimed the case on lab-gateway-01". Each one fades after 4 seconds, at most 3 show at once, and an `aria-live="polite"` region announces them. They show even when muted. The error buzz gets no pop-up, because the existing error banner already says it.

## Non-goals / anti-goals
- No backend, API, scene or layout changes beyond the bell button and the toast area.
- No service worker or push. Notifications only work while a Fortress tab is open somewhere.
- No new npm dependencies.
- No deploying or pushing to Majdi's branch. Work lives on `feat/fortress-alerts`, branched from `feat/fortress-sound` at `8437e24`.

## Approaches
1. **Do it all in the page with the browser's own Notification API (picked).** Small, frontend only, and it reuses the 5-second case poll that already exists.
2. Web Push through a service worker. It works with the tab closed, but needs backend keys and endpoints and a much bigger change.
3. Reminders worked out on the server. Every browser would agree on the timing, but it changes Majdi's backend. Counting from `first` already gives every browser the same timing, apart from clock differences.

## Pop-up text (caption — message)
| Event | Text |
|---|---|
| New High | War horn — new High case on {endpoint} from {ip} |
| New Critical | Dragon roar — new Critical case on {endpoint} from {ip} |
| Ready for your review | Bell — case on {endpoint} is ready for your review |
| Claim | Sword drawn — you claimed the case on {endpoint} |
| Investigate | Shimmer — AI draft started |
| Draft ready | Chime — draft ready on {endpoint} |
| Save / comment / refresh | Click — draft saved / comment added / evidence refreshed |
| Submit | Cage clang — submitted for review |
| Request changes | Rattle — changes requested |
| Approve | Fanfare — draft approved |
| Resolve | Victory — case resolved |
| Reminder (one) | Reminder — {priority} case on {endpoint} unclaimed for {minutes} min |
| Reminder (several) | Reminder — {n} cases still unclaimed |

`{endpoint}` is `endpoint_name`. `{ip}` is `source_ip`, or "unknown source" when it's missing.

## Theme
The toast and bell button reuse the existing styles: the `glass` panel (`--glass-bg`, `--border-glass`), `--text-primary` and `--text-secondary`, `--accent` for the caption, and the same `.icon` button class as the pause, lighting and speaker buttons. Stroke-only 24×24 bell icons match the other icons.

## Builder's calls
- Pure rules in a new `frontend/src/siege/alerts.js`, unit-tested with `node --test`:
  - `caseEvents(prev, next, me)`, the richer version that `soundEvents` is now derived from
  - `dueReminders(cases, nowMs, me, seen)`
  - `tabTitle(cases, me)`
  - `toastText(event)`
  - `shouldNotify(...)`
- Toast component and styles in `main.jsx` and `siege.css`, additions only.
- Demo cases start 4 minutes in the past, so their first reminder comes about 1 minute after creation. That's handy for demos.
- Reminder timing uses the browser clock against the server's `first` time. A clock difference between the laptop and VM101 shifts reminders by that amount, which is accepted.
