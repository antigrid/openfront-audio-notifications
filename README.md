# OpenFront.io - Audio Notifications (Userscript)

Plays lightweight (generated) audio alerts for important OpenFront.io events, so you don’t miss threats, messages, or key state changes while multitasking.

## What it notifies you about

### Incoming threats
- **MIRV**
- **Nuke**
- **Hydrogen Bomb**
- **Naval Invasion**

### Communication
- **Chat & Emoji** (incoming)

### Troop management
- **Capacity Warning (64%)** — your troop income rate starts dropping
- **Capacity Critical (82%)** — troop income is severely reduced

### Alliance events
- **Alliance Request**
- **Request Accepted / Rejected**
- **Expiring Soon** (30 seconds before)
- **Alliance Ended**
- **Betrayed**
- **Ally Disconnected**

### Game events
- **Boat Arrival** (your transport ship arrives or is destroyed)
- **Trade Ship Captured**
- **Warship Combat** (your warship engages an active enemy warship)

## In-game panel

The script adds a draggable **🔊 Audio** panel:

- Master enable/disable toggle
- Volume slider
- Preview button (▶) for each sound
- Minimize / expand
- Remembers settings + panel position

### Tampermonkey menu command
Use Tampermonkey’s menu for the page to quickly:
- **Show Audio Panel / Hide Audio Panel**

## Notes / behavior

- Sounds are generated via the **Web Audio API** (no external audio files).
- Cooldowns are used to prevent spam during rapid event bursts.
- Some events depend on what the game sends in updates; if OpenFront changes internal event payloads, a sound may stop firing until adjusted.

## Install

### From GitHub (recommended)

1. Install a userscript manager:
   - Tampermonkey (Chrome/Edge) or Violentmonkey (Firefox)
2. Install the script:
   - `openfront-audio-notifications.user.js`

### Manual install (developer)

1. Open the `.user.js` file in your browser
2. Click **Install**
3. Reload OpenFront

## Supported sites

- `https://*.openfront.io/*`
- `https://*.openfront.dev/*`

## License

MIT
