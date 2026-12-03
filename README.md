# OpenFront.io - Audio Notifications (Userscript)

Plays lightweight (generated) audio alerts for important OpenFront.io events, so you don’t miss threats, messages, or key state changes while multitasking.

## Filter built-in sound effects

Enable **Audio → ⚙ → Built-in Sound Effects → Play selected game effects only**, then select the sounds to keep under **Choose effects**. Only **Conquer a tribe or Nation (ka-ching)** is preselected. Turn off the filter to restore all effects.

Under **Choose effects**, check **ka-ching** beside **Conquer a human player** to replace the battle cue in matches and **▶** previews, even with the filter off. If filtering, also select **Conquer a human player** for in-game playback.

The filter affects only OpenFront’s **Sound Effects** channel. To hear effects in a match, set **Master Volume** and **Sound Effects** above zero in **Settings → Audio**. The userscript’s master switch controls its alerts. Its volume slider controls alerts and **▶** previews.

## What it notifies you about

### Incoming threats

- **MIRV**, **Nuke**, **Hydrogen Bomb** — can sound alongside OpenFront’s incoming strike warning.
- **Naval Invasion** — incoming transports, except those sent by tribes.
- **Land Attack** — off by default. New hostile land attacks, including transport landings, even with the visual alert frame off. Tribes and retreating attacks are silent.

  - **Attack** — a rising two-tone sweep for attacks with at least 20% of your troop count. A qualifying attack or betrayal against you starts a 15-second cooldown. Your own attack on that player opens a separate 15-second retaliation window that renews while your attack continues.
  - **Heavy** — a double sweep for attacks matching or exceeding your troop count. The first heavy attack from each attacker bypasses both windows. This exception resets when their attacks on you end.

- **Targeted by a Player** — a radar ping with an echo.

Silo and rival MIRV alerts track living, connected humans outside your team, including allies.

- **Silo Lead Increased** — off by default. A rival’s combined silo levels exceed the previous lead. A silo under construction counts as one level. Joining or reconnecting alone is silent.
- **Rival Nears MIRV Price** — off by default. Two faint sweeps at the share you set beside the checkbox (50–95%, default 90%).
- **Rival Can Afford MIRV** — off by default. Three sweeps over a low note at full price. This alert takes priority if rivals cross both thresholds in the same scan.

Both MIRV alerts compare rivals’ gold with your quoted price, regardless of silo ownership. The standard price rises with each MIRV launch. A rival’s first balance after joining or reconnecting sets a silent baseline. Their alert level drops only below 90% of its threshold.

### Communication

- **Quick Chat & Emoji** — direct messages to you, except those from Nations.
- **Ally Target Request** — off by default. When an ally or teammate marks someone else, the Quick Chat notes play low, low, high.

### Troop management

- **Capacity Warning (65%)** — off by default.
- **Capacity Critical (82%)** — troop income is severely reduced

### Gold

- **Can Afford Hydrogen Bomb** — off by default. Two coin tones, low then high.
- **Can Afford MIRV** — the pair plays twice, followed by a higher coin tone over a ringing gold bar.

Each unit’s first valid quote is silent. The alert sounds when your gold reaches the price and resets below 90% of the current price. All gold alerts skip disabled units and nonpositive prices.

### Alliance events

- **Alliance Request** — incoming requests from living players other than Nations.
- **Renewal Requested** — the first three notes of **Request Accepted** when a human ally requests renewal first.
- **Request Accepted / Rejected**
- **Expiring Soon** — the request knock with a quieter echo on entering the renewal window (normally the last 30 seconds).
- **Alliance Ended**
- **Betrayed You** — two low pulses.
- **Neighbor Betrayal** — one low pulse when a land neighbor betrays someone else. Both betrayal alerts skip breaks with a traitor or disconnected player.
- **Ally Disconnected** — three descending notes for allies and teammates.
- **Neighbor Disconnected** — the same notes, slower, for other players who share a land border with you.

### Ships

- **Boat Arrival** — your transport lands at its destination. Recalls are silent.
- **Boat Sunk** — three descending bubbles for your transport.
- **Warship Combat** — your warship targets an enemy warship.
- **Warship Destroyed** — five descending bubbles for your warship.
- **Trade Ship Captured**

### Game events

- **Donation Received** — a rising arpeggio for troops, an octave higher for gold. Nations’ donations are silent.
- **Embargo Against You** — two falling notes, then a click. Skips Nations and players you’re attacking, who can embargo you automatically.
- **Embargo Lifted** — a click, then two rising notes. Only embargoes that qualified for **Embargo Against You** count, even if that alert was muted.
- **Weak Neighbor (≤15%)** — a hostile human or Nation becomes weak at ≤15% of troop capacity and recovers above 20%. The trill sounds once when you share a land border, even if the border forms later. If they’re weak during the 15-second retaliation window for your attack on them (see **Land Attack**), the alert stays silent until recovery.
- **Doomsday Clock Warning** — a tick-tock when the game flags your side for holding too little land.
- **Doomsday Troop Decay** — a deep bell when the warning period ends.
- **Spawn Reminder (3s)** — a tick-tock if you still need to spawn in the last three seconds. Skips singleplayer, random-spawn and tutorial games.
- **Final Countdown (5s)** — four descending notes (A, G, F, E) in timed matches, then an A octave with one second left.

## In-game panel

The script adds a draggable **🔊 Audio** panel:

- Master enable/disable toggle
- Volume slider
- Preview buttons (▶) for all sounds, including variants
- Status line (waiting for game, alerts paused, audio locked)
- Minimize / expand
- Remembers settings + panel position

<p>
  <img src="assets/screenshots/audio-panel-01-sound-effects-and-threats.png" width="220" alt="Audio panel settings: volume, built-in sound effects filter and incoming threats">
  <img src="assets/screenshots/audio-panel-02-rivals-communication-troops-and-gold.png" width="220" alt="Audio panel settings: rival alerts, communication, troop management and gold">
  <img src="assets/screenshots/audio-panel-03-alliance-events.png" width="220" alt="Audio panel settings: alliance events">
  <img src="assets/screenshots/audio-panel-04-ships-and-game-events.png" width="220" alt="Audio panel settings: ships and game events">
</p>

### Tampermonkey menu command
Use Tampermonkey’s menu for the page to quickly:
- **Show Audio Panel / Hide Audio Panel**

## Notes / behavior

- Click or press a key on the page to unlock the Web Audio alerts.
- Each alert type has its own cooldown and queues at most one sound. Queued sounds expire after 10 seconds, except spawn reminders (3 seconds) and countdown notes (0.5 seconds).
- Alerts pause during replays, while spectating or dead, and during catch-up. Only the Spawn Reminder can sound during the spawn phase.
- Changes to OpenFront’s engine enums or the `GameView` on `<control-panel>` can interrupt alerts.
- `window.OpenFrontAudioNotifications.status()` reports the game connection and audio state. `window.OpenFrontAudioNotifications.destroy()` stops the script and removes the panel.

## Tests

Run from this directory with `jsdom` installed (an OpenFront development dependency). The enum test skips if `../../packages/engine-api/src/game` is missing.

```bash
node --test tests/openfront-audio-notifications.test.cjs
```

## Install

### From GitHub (recommended)

1. Install a userscript manager:
   - Tampermonkey (Chrome/Edge) or Violentmonkey (Firefox)
2. Open [openfront-audio-notifications.user.js](https://raw.githubusercontent.com/antigrid/openfront-audio-notifications/main/openfront-audio-notifications.user.js) and click **Install**. Your userscript manager checks this address for updates.

### Manual install (developer)

1. Open the `.user.js` file in your browser
2. Click **Install**
3. Reload OpenFront

## Supported sites

- `https://*.openfront.io/*`
- `https://*.openfront.dev/*`

## License

[MIT](LICENSE)
