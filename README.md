# OpenFront.io Audio Notifications

Hear when a nuke is headed your way, an ally needs an answer, or your transport reaches shore. Pick the alerts you care about in the **🔊 Audio** panel and keep your eyes on the map.

## Get started

1. Install a userscript manager in your browser, such as Tampermonkey for Chrome or Edge, or Violentmonkey for Firefox.
2. On the [Greasy Fork listing](https://greasyfork.org/en/scripts/563151-openfront-io-audio-notifications), click **Install this script** and confirm in your userscript manager.
3. Open or reload [OpenFront](https://openfront.io) and click anywhere on the page to unlock sound. The script also works on openfront.dev.
4. In the **🔊 Audio** panel, click **⚙** and press **▶** beside an alert to hear it. Use the checkboxes to choose your alerts and the slider to set their volume.

Uncheck the box beside **🔊 Audio** to mute all script alerts. Use **−** to tuck the panel away while alerts keep playing. You can also drag the panel out of the way. Your choices and panel position are saved.

## What can I listen for?

| In the panel | What you can hear |
| --- | --- |
| Incoming Threats | A nuke or naval invasion is headed for you, or another player marks you as a target. Turn on **Land Attack** for landings and land attacks with at least 20% of your troop count. A heavier sound means the incoming force matches or outnumbers your troops. |
| Communication | Someone sends you a Quick Chat message or emoji. Turn on **Ally Target Request** to hear when an ally marks a target. |
| Troop Management | Your troops reach 82% of capacity and troop growth slows. Turn on **Capacity Warning (65%)** for an earlier heads-up. |
| Gold | You can afford a MIRV or, if enabled, a hydrogen bomb. Both alerts include the cost of a silo if you need one. Early city and silo alerts are on by default in ranked 1v1 and 2v2. |
| Alliance Events | Someone requests an alliance or renewal, your alliance is about to expire, or an ally betrays you or disconnects. |
| Ships | Your transport lands or sinks, your warship engages another warship or is destroyed, or someone captures your trade ship. |
| Game Events | You receive a donation, a neighbor becomes weak, or a player places or lifts an embargo against you. The spawn reminder sounds with three seconds left, even if you’ve picked a spot. Timed matches have a five-second countdown. |

**Incoming Threats → Silo Lead Increased** totals each connected human rival’s silo levels, counting one per silo under construction. Turn it on to hear when the highest total rises. In matches that start as 1v1 or 2v2, the script checks every update (about 100 ms) and plays one chime per level gained, at least half a second apart. If both opponents start their first silo together, you hear one chime. Other matches use one-second checks and a two-second cooldown.

Want advance warning about another player’s MIRV? Under **Incoming Threats**, turn on **Rival Nears MIRV Price** and choose a percentage (90% by default). **Rival Can Afford MIRV** sounds when a rival has enough gold to cover your quoted MIRV price, even if they have no silo.

**Can Afford First Cities & Silo** plays a two-coin clink when you can afford one of your first three city levels (125K, 250K, 500K) or your first missile silo (1M). City upgrades count toward those levels. Uncheck **Ranked only** to include other matches. Infinite gold silences the alert.

## Make the game quieter

**What does ⚠️ mean?** A **⚠️** beside an alert means OpenFront’s own alert sound takes priority. Leave it that way for one cue, or click the checkbox to hear both. If you mute **Alerts** in OpenFront, the script can still play the alerts you’ve enabled.

**Only want certain game effects?** In **⚙ → Built-in Sound Effects**, turn on **Play selected game effects only**. The only effect selected at first is the *ka-ching* for conquering a tribe or Nation. Open **Choose effects** to keep more sounds, or turn the filter off to hear them all again.

To hear *ka-ching* when you conquer a human player, check **ka-ching** beside **Conquer a human player**. If the filter is on, check **Conquer a human player** too.

## If you don’t hear anything

- **Try a preview.** Click the game page, open **🔊 Audio → ⚙**, turn up the slider, and press **▶**. For alerts during play, also check that the box beside **🔊 Audio** and the alert you want are both on.
- **Check which volume you’re changing.** The panel slider controls script alerts and previews. For built-in effects during a match, open OpenFront’s **Settings → Audio** and turn up both **Master Volume** and **Sound Effects**.
- **Check the match.** Alerts pause while you’re spectating, dead, watching a replay, or catching up after a reconnect. During spawn selection, only the spawn reminder can play.
- **Can’t find the panel?** Click the small speaker icon if you minimized it. If you hid it, open Tampermonkey’s menu on the game page and choose **Show Audio Panel**.

<details>
<summary>See the in-game panel</summary>

<p>
  <img src="https://raw.githubusercontent.com/antigrid/openfront-audio-notifications/main/assets/screenshots/audio-panel-01-sound-effects-and-threats.png" width="220" alt="Volume, built-in sound effects and incoming threats">
  <img src="https://raw.githubusercontent.com/antigrid/openfront-audio-notifications/main/assets/screenshots/audio-panel-02-rivals-communication-troops-and-gold.png" width="220" alt="Rival alerts, communication, troops and gold">
  <img src="https://raw.githubusercontent.com/antigrid/openfront-audio-notifications/main/assets/screenshots/audio-panel-03-alliance-events.png" width="220" alt="Alliance alerts">
  <img src="https://raw.githubusercontent.com/antigrid/openfront-audio-notifications/main/assets/screenshots/audio-panel-04-ships-and-game-events.png" width="220" alt="Ship alerts and game events">
</p>

</details>

[MIT License](https://github.com/antigrid/openfront-audio-notifications/blob/main/LICENSE)
