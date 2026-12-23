// ==UserScript==
// @name         OpenFront.io - Audio Notifications
// @namespace    https://github.com/antigrid/openfront-audio-notifications
// @version      0.1.3
// @description  Adds configurable audio alerts for OpenFront.io events (threats, messages, alliance/game status changes, and other in-game notifications).
// @author       antigrid (Discord: webdev.js)
// @match        https://*.openfront.io/*
// @match        https://*.openfront.dev/*
// @icon         https://cdnjs.cloudflare.com/ajax/libs/twemoji/14.0.2/svg/1f50a.svg
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @grant        unsafeWindow
// @run-at       document-idle
// @noframes
// @license      MIT
// @homepageURL  https://github.com/antigrid/openfront-audio-notifications
// @supportURL   https://github.com/antigrid/openfront-audio-notifications/issues
// @updateURL    https://raw.githubusercontent.com/antigrid/openfront-audio-notifications/main/openfront-audio-notifications.user.js
// @downloadURL  https://raw.githubusercontent.com/antigrid/openfront-audio-notifications/main/openfront-audio-notifications.user.js
// ==/UserScript==

(function () {
  "use strict";

  const pageWindow = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;
  if (pageWindow.OpenFrontAudioNotifications) return;

  const CONFIG = {
    STORAGE_KEY: "ofio-audio-notifications-settings",
    POSITION_STORAGE_KEY: "ofio-audio-notifications-position",
    VISIBILITY_STORAGE_KEY: "ofio-audio-notifications-visibility",
    DEFAULT_VOLUME: 100,
    DEFAULT_ENABLED: true,
    DEFAULT_PANEL_VISIBLE: true,
  };

  // Effects-channel cue IDs from OpenFront's src/client/sound/Sounds.ts.
  const gameEffects = new Map([
    ["ka-ching", "Conquer a tribe or Nation (ka-ching)"],
    ["conquered", "Conquer a human player"],
    ["spawn", "Choose a spawn"], ["game-start", "Spawn phase ends"],
    ["victory", "Victory"], ["defeat", "Defeat"],
    ["build-city", "Build a city"], ["build-factory", "Build a factory"],
    ["build-port", "Build a port"], ["build-defense-post", "Build a defense post"],
    ["silo-built", "Build a missile silo"], ["sam-built", "Build a SAM launcher"],
    ["build-train-station", "Add a train station"], ["build-warship", "Build a warship"],
    ["transport-ship", "Transport sets out"],
    ["atom-launch", "Atom bomb launches"], ["hydrogen-launch", "Hydrogen bomb launches"],
    ["mirv-launch", "MIRV launches"], ["atom-hit", "Atom bomb or MIRV warhead hits"],
    ["hydrogen-hit", "Hydrogen bomb hits"],
  ]);

  const SOUND_CATEGORIES = [
    {
      name: "Incoming Threats",
      sounds: [
        { key: "mirv", label: "MIRV", gameAlert: true },
        { key: "nuke", label: "Nuke", gameAlert: true },
        { key: "hydrogenBomb", label: "Hydrogen Bomb", gameAlert: true },
        { key: "navalInvasion", label: "Naval Invasion" },
        { key: "landAttack", label: "Land Attack", variants: [["attack", "Attack"], ["heavy", "Heavy"]] },
        { key: "targeted", label: "Targeted by a Player" },
        { key: "enemyMissileSiloIncrease", label: "Silo Lead Increased" },
        { key: "rivalMirvSoon", label: "Rival Nears MIRV Price" },
        { key: "rivalMirvReady", label: "Rival Can Afford MIRV" },
      ],
    },
    {
      name: "Communication",
      sounds: [
        { key: "chat", label: "Quick Chat & Emoji", gameAlert: true },
        { key: "allyTargetRequest", label: "Ally Target Request" },
      ],
    },
    {
      name: "Troop Management",
      sounds: [
        { key: "troopCapacityWarning", label: "Capacity Warning (65%)" },
        { key: "troopCapacityCritical", label: "Capacity Critical (82%)" },
      ],
    },
    {
      name: "Gold",
      sounds: [
        { key: "canAffordFirstBuilds", label: "Can Afford First Cities & Silo" },
        { key: "canAffordHydrogen", label: "Can Afford Hydrogen Bomb" },
        { key: "canAffordMirv", label: "Can Afford MIRV" },
      ],
    },
    {
      name: "Alliance Events",
      sounds: [
        { key: "allianceRequest", label: "Alliance Request", gameAlert: true },
        { key: "allianceRenewRequest", label: "Renewal Requested" },
        { key: "allianceRequestAccepted", label: "Request Accepted", gameAlert: true },
        { key: "allianceRequestRejected", label: "Request Rejected", gameAlert: true },
        { key: "allianceExpiringSoon", label: "Expiring Soon", gameAlert: true },
        { key: "allianceEnded", label: "Alliance Ended" },
        { key: "betrayed", label: "Betrayed You", gameAlert: true },
        { key: "neighborBetrayal", label: "Neighbor Betrayal" },
        { key: "allyDisconnected", label: "Ally Disconnected" },
        { key: "neighborDisconnected", label: "Neighbor Disconnected" },
      ],
    },
    {
      name: "Ships",
      sounds: [
        { key: "boatArrival", label: "Boat Arrival" },
        { key: "boatSunk", label: "Boat Sunk" },
        { key: "warshipCombat", label: "Warship Combat" },
        { key: "warshipDestroyed", label: "Warship Destroyed" },
        { key: "tradeShipCaptured", label: "Trade Ship Captured" },
      ],
    },
    {
      name: "Game Events",
      sounds: [
        { key: "donationReceived", label: "Donation Received", variants: [["troops", "Troops"], ["gold", "Gold"]] },
        { key: "embargo", label: "Embargo Against You" },
        { key: "embargoLifted", label: "Embargo Lifted" },
        { key: "weakNeighbor", label: "Weak Neighbor (≤15%)" },
        { key: "doomsdayWarning", label: "Doomsday Clock Warning" },
        { key: "doomsdayDecay", label: "Doomsday Troop Decay" },
        { key: "spawnReminder", label: "Spawn Reminder (3s)" },
        { key: "matchCountdown", label: "Final Countdown (5s)" },
      ],
    },
  ];

  // Built-in counterparts come from SoundEffectController and EventsDisplay.
  const GAME_ALERT_SOUNDS = new Set(SOUND_CATEGORIES.flatMap((category) => category.sounds)
    .filter((sound) => sound.gameAlert).map((sound) => sound.key));

  const GAME_DUP_TOOLTIP = "OpenFront is already playing its own sound for this, so this alert stays quiet. Click to hear both.";

  function soundState(key) {
    if (!panelState.sounds[key]) return "off";
    return GAME_ALERT_SOUNDS.has(key) && !panelState.withGameAlert.has(key) ? "auto" : "on";
  }

  // Auto appears checked when game alerts are muted, so a click turns it off.
  function nextSoundState(key, gameAudible) {
    const state = soundState(key);
    if (state === "off") return "auto";
    return state === "auto" && gameAudible ? "on" : "off";
  }

  function showSoundState(toggle, gameAudible) {
    const state = soundState(toggle.dataset.sound);
    const mixed = state === "auto" && gameAudible;
    toggle.checked = state !== "off";
    toggle.indeterminate = mixed;
    const warning = toggle.closest("label")?.querySelector(".ofio-audio-game-dup");
    if (warning) warning.hidden = !mixed;
  }

  let shownGameAudible = null;
  function refreshGameAlertBoxes() {
    const gameAudible = gameAlertsAudible();
    if (gameAudible === shownGameAudible) return;
    shownGameAudible = gameAudible;
    document.querySelectorAll("#ofio-audio-panel .ofio-audio-sound-toggle").forEach((toggle) => {
      if (GAME_ALERT_SOUNDS.has(toggle.dataset.sound)) showSoundState(toggle, gameAudible);
    });
  }

  const RIVAL_MIRV_SOON_PERCENT = { default: 90, min: 50, max: 95 };

  function clampRivalMirvSoonPercent(value) {
    const percent = Math.round(Number(value));
    if (!Number.isFinite(percent)) return RIVAL_MIRV_SOON_PERCENT.default;
    return Math.max(RIVAL_MIRV_SOON_PERCENT.min, Math.min(RIVAL_MIRV_SOON_PERCENT.max, percent));
  }

  let panelState = {
    enabled: CONFIG.DEFAULT_ENABLED,
    volume: CONFIG.DEFAULT_VOLUME,
    minimized: false,
    settingsOpen: false,
    panelVisible: true,
    filterGameEffects: false,
    selectedGameEffects: new Set(["ka-ching"]),
    humanConquestKaChing: false,
    // Opt-ins to play alongside built-in alerts.
    withGameAlert: new Set(),
    rivalMirvSoonPercent: RIVAL_MIRV_SOON_PERCENT.default,
    firstBuildsRankedOnly: true,
    sounds: {
      mirv: true,
      nuke: true,
      hydrogenBomb: true,
      navalInvasion: true,
      landAttack: false,
      targeted: true,
      enemyMissileSiloIncrease: false,
      rivalMirvSoon: false,
      rivalMirvReady: false,
      chat: true,
      allyTargetRequest: false,
      troopCapacityWarning: false,
      troopCapacityCritical: true,
      canAffordFirstBuilds: true,
      canAffordHydrogen: false,
      canAffordMirv: true,
      allianceRequest: true,
      allianceRequestAccepted: true,
      allianceRequestRejected: true,
      allianceRenewRequest: true,
      allianceExpiringSoon: true,
      allianceEnded: true,
      betrayed: true,
      neighborBetrayal: true,
      allyDisconnected: true,
      neighborDisconnected: true,
      boatArrival: true,
      boatSunk: true,
      warshipCombat: true,
      warshipDestroyed: true,
      tradeShipCaptured: true,
      donationReceived: true,
      embargo: true,
      embargoLifted: true,
      weakNeighbor: true,
      doomsdayWarning: true,
      doomsdayDecay: true,
      spawnReminder: true,
      matchCountdown: true,
    },
  };

  function loadSettings() {
    try {
      const saved = localStorage.getItem(CONFIG.STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        panelState.enabled = parsed.enabled ?? CONFIG.DEFAULT_ENABLED;
        panelState.volume = Math.max(0, Math.min(100, parsed.volume ?? CONFIG.DEFAULT_VOLUME));
        panelState.minimized = parsed.minimized ?? false;
        panelState.settingsOpen = parsed.settingsOpen ?? false;
        panelState.filterGameEffects = parsed.filterGameEffects === true;
        panelState.humanConquestKaChing = parsed.humanConquestKaChing === true;
        panelState.firstBuildsRankedOnly = parsed.firstBuildsRankedOnly !== false;
        if (Array.isArray(parsed.withGameAlert)) {
          panelState.withGameAlert = new Set(parsed.withGameAlert.filter((key) => GAME_ALERT_SOUNDS.has(key)));
        }
        if (parsed.rivalMirvSoonPercent !== undefined) {
          panelState.rivalMirvSoonPercent = clampRivalMirvSoonPercent(parsed.rivalMirvSoonPercent);
        }
        if (Array.isArray(parsed.selectedGameEffects)) {
          panelState.selectedGameEffects = new Set(parsed.selectedGameEffects.filter(key => gameEffects.has(key)));
        }
        if (parsed.sounds) {
          Object.keys(panelState.sounds).forEach((key) => {
            if (typeof parsed.sounds[key] === "boolean") {
              panelState.sounds[key] = parsed.sounds[key];
            }
          });
          // Older settings used one switch for both betrayal alerts.
          if (typeof parsed.sounds.neighborBetrayal !== "boolean" &&
            typeof parsed.sounds.betrayed === "boolean") {
            panelState.sounds.neighborBetrayal = parsed.sounds.betrayed;
          }
        }
      }
      panelState.panelVisible = loadPanelVisibility();
    } catch (_) {}
  }

  function saveSettings() {
    try {
      localStorage.setItem(
        CONFIG.STORAGE_KEY,
        JSON.stringify({
          enabled: panelState.enabled,
          volume: panelState.volume,
          minimized: panelState.minimized,
          settingsOpen: panelState.settingsOpen,
          sounds: panelState.sounds,
          filterGameEffects: panelState.filterGameEffects,
          selectedGameEffects: [...panelState.selectedGameEffects],
          humanConquestKaChing: panelState.humanConquestKaChing,
          withGameAlert: [...panelState.withGameAlert],
          rivalMirvSoonPercent: panelState.rivalMirvSoonPercent,
          firstBuildsRankedOnly: panelState.firstBuildsRankedOnly,
        }),
      );
    } catch (_) {}
  }

  function loadPanelPosition() {
    try {
      const saved = localStorage.getItem(CONFIG.POSITION_STORAGE_KEY);
      if (!saved) return null;
      const parsed = JSON.parse(saved);
      if (typeof parsed?.x !== "number" || typeof parsed?.y !== "number") return null;
      return { x: parsed.x, y: parsed.y };
    } catch (_) {
      return null;
    }
  }

  function savePanelPosition(x, y) {
    try {
      localStorage.setItem(CONFIG.POSITION_STORAGE_KEY, JSON.stringify({ x, y }));
    } catch (_) {}
  }

  function loadPanelVisibility() {
    try {
      const saved = localStorage.getItem(CONFIG.VISIBILITY_STORAGE_KEY);
      if (saved !== null) {
        return saved === "true";
      }
      return CONFIG.DEFAULT_PANEL_VISIBLE;
    } catch (_) {
      return CONFIG.DEFAULT_PANEL_VISIBLE;
    }
  }

  function savePanelVisibility(visible) {
    try {
      localStorage.setItem(CONFIG.VISIBILITY_STORAGE_KEY, String(visible));
    } catch (_) {}
  }

  let menuCommandId = null;

  function registerMenuCommand() {
    if (typeof GM_registerMenuCommand !== "function") return;
    if (menuCommandId !== null) {
      try {
        GM_unregisterMenuCommand(menuCommandId);
      } catch (_) {}
    }

    const menuLabel = panelState.panelVisible ? "Hide Audio Panel" : "Show Audio Panel";
    menuCommandId = GM_registerMenuCommand(menuLabel, togglePanelVisibility);
  }

  function togglePanelVisibility() {
    panelState.panelVisible = !panelState.panelVisible;
    savePanelVisibility(panelState.panelVisible);
    applyPanelVisibility();
    registerMenuCommand();
  }

  function applyPanelVisibility() {
    const panel = document.getElementById("ofio-audio-panel");
    if (panel) {
      panel.style.display = panelState.panelVisible ? "" : "none";
      restorePanelPosition(panel);
    }
  }

  function clampPanelPosition(panel, x, y) {
    const rect = panel.getBoundingClientRect();
    const maxX = Math.max(0, window.innerWidth - rect.width);
    const maxY = Math.max(0, window.innerHeight - rect.height);
    return {
      x: Math.min(Math.max(0, x), maxX),
      y: Math.min(Math.max(0, y), maxY),
    };
  }

  function isSoundEnabled(soundKey) {
    return panelState.enabled && panelState.sounds[soundKey];
  }

  // From GameUpdates.ts and GameTypes.ts in OpenFront's packages/engine-api/src/game.
  const GameUpdateType = {
    Unit: 1,
    DisplayEvent: 3,
    DisplayChatEvent: 4,
    AllianceRequest: 5,
    AllianceRequestReply: 6,
    BrokeAlliance: 7,
    AllianceExpired: 8,
    TargetPlayer: 10,
    Emoji: 11,
    Win: 12,
    UnitIncoming: 14,
    EmbargoEvent: 20,
    DonateEvent: 23,
  };

  const UnitType = {
    TransportShip: "Transport",
    TradeShip: "Trade Ship",
    Warship: "Warship",
    City: "City",
    MissileSilo: "Missile Silo",
    HydrogenBomb: "Hydrogen Bomb",
    MIRV: "MIRV",
  };

  const MessageType = {
    MIRV_INBOUND: 4,
    NUKE_INBOUND: 5,
    HYDROGEN_BOMB_INBOUND: 7,
    NAVAL_INVASION_INBOUND: 8,
    UNIT_DESTROYED: 12,
    RENEW_ALLIANCE: 21,
  };

  const PlayerType = {
    // OpenFront calls bots "tribes".
    Bot: "BOT",
    Human: "HUMAN",
    Nation: "NATION",
  };

  const TROOP_CAPACITY_WARNING_THRESHOLD = 0.65;
  const TROOP_CAPACITY_CRITICAL_THRESHOLD = 0.82;

  // Alliance expiring prompt offset in ticks (30 seconds = 300 ticks at 10 ticks/sec)
  const ALLIANCE_EXTENSION_PROMPT_OFFSET = 300;

  let audioContext = null;

  function getAudioContext() {
    if (!audioContext) {
      audioContext = new (window.AudioContext || window.webkitAudioContext)();
    }
    return audioContext;
  }

  function playTone({
    type = "sine",
    startFreq,
    endFreq,
    volume = 0.12,
    duration = 0.1,
    delay = 0,
    attack = 0.004,
    release = 0.04,
    ignoreSettings = false,
  }) {
    try {
      if (!ignoreSettings) {
        volume = volume * (panelState.volume / 100);
      }

      if (volume <= 0) return;
      const ctx = getAudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = type;
      osc.connect(gain);
      gain.connect(ctx.destination);

      const startTime = ctx.currentTime + delay;
      const endTime = startTime + Math.max(0.001, duration);

      osc.frequency.setValueAtTime(Math.max(1, startFreq || 440), startTime);
      const targetEnd = endFreq ?? startFreq;
      if (targetEnd && targetEnd !== startFreq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(1, targetEnd), endTime);
      }

      const a = Math.min(attack, duration * 0.4);
      const r = Math.min(release, duration * 0.7);

      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), startTime + a);
      gain.gain.setValueAtTime(Math.max(0.0002, volume), Math.max(startTime + a, endTime - r));
      gain.gain.exponentialRampToValueAtTime(0.0001, endTime);

      osc.start(startTime);
      osc.stop(endTime + 0.01);
    } catch (_) {}
  }

  function playClick({ freq = 900, volume = 0.1, duration = 0.045, delay = 0 }) {
    playTone({
      type: "square",
      startFreq: freq,
      endFreq: freq * 0.985,
      volume,
      duration,
      delay,
      attack: 0.002,
      release: 0.02,
    });
  }

  function burst({ count = 3, interval = 0.06, fn }) {
    for (let i = 0; i < count; i++) fn(i, i * interval);
  }

  function playAllianceAcceptance(count) {
    burst({
      count,
      interval: 0.055,
      fn: (i, delay) =>
        playTone({
          type: "triangle",
          startFreq: 260 + i * 140,
          endFreq: 260 + i * 140 * 1.06,
          volume: 0.09,
          duration: 0.05,
          delay,
          attack: 0.002,
          release: 0.03,
        }),
    });
  }

  function bubbles(freqs, volume) {
    freqs.forEach((freq, i) => playTone({
      type: "sine", startFreq: freq, endFreq: freq * 1.35, volume, duration: 0.07, delay: i * 0.11,
    }));
  }

  // Short, inharmonic overtones mimic a struck coin.
  function playCoin(freq, delay = 0, volume = 0.09) {
    playTone({ type: "sine", startFreq: freq, volume, duration: 0.14, delay, attack: 0.001, release: 0.13 });
    playTone({ type: "sine", startFreq: freq * 2.76, volume: volume * 0.45, duration: 0.07, delay, attack: 0.001, release: 0.065 });
    if (freq * 5.4 < 15000) {
      playTone({ type: "sine", startFreq: freq * 5.4, volume: volume * 0.2, duration: 0.035, delay, attack: 0.001, release: 0.03 });
    }
  }

  // [frequency ratio, relative gain, fraction of ring time]
  const COIN_OVERTONES = [[1, 1, 1], [1.73, 0.5, 0.8], [2.33, 0.6, 0.65], [3.91, 0.35, 0.42], [4.11, 0.3, 0.38], [6.3, 0.15, 0.22]];
  const COIN_ECHO_LEVEL = 0.12;
  let coinEffects = null;

  function getCoinEffects(ctx) {
    if (coinEffects?.ctx === ctx) return coinEffects;
    const noiseBuffer = (seconds, levelAt) => {
      const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * seconds), ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * levelAt(i / data.length);
      return buffer;
    };
    const echo = ctx.createGain();
    const room = ctx.createConvolver();
    echo.gain.value = COIN_ECHO_LEVEL;
    room.buffer = noiseBuffer(0.35, (position) => (1 - position) ** 4);
    echo.connect(room);
    room.connect(ctx.destination);
    coinEffects = { ctx, echo, click: noiseBuffer(0.05, () => 1) };
    return coinEffects;
  }

  function playStruckCoin(freq, delay = 0, volume = 0.09, ring = 0.35) {
    volume = volume * (panelState.volume / 100);
    if (volume <= 0) return;
    try {
      const ctx = getAudioContext();
      const { echo, click } = getCoinEffects(ctx);
      const start = ctx.currentTime + delay;
      const strike = (source, output, level, duration) => {
        const gain = ctx.createGain();
        // Guard against a full-volume click before the gain envelope takes effect.
        gain.gain.value = 0;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, level), start + 0.001);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
        output.connect(gain);
        gain.connect(ctx.destination);
        gain.connect(echo);
        source.start(start);
        source.stop(start + duration + 0.01);
      };
      for (const [ratio, level, share] of COIN_OVERTONES) {
        if (freq * ratio > 16000) continue;
        // Slight detuning gives the coin its shimmer.
        for (const detune of [0.999, 1.001]) {
          const osc = ctx.createOscillator();
          osc.type = "sine";
          osc.frequency.setValueAtTime(freq * ratio * detune, start);
          strike(osc, osc, volume * level * 0.5, ring * share);
        }
      }
      const contact = ctx.createBufferSource();
      const highpass = ctx.createBiquadFilter();
      contact.buffer = click;
      highpass.type = "highpass";
      highpass.frequency.value = 5500;
      contact.connect(highpass);
      strike(contact, highpass, volume * 0.8, 0.008);
    } catch (_) {}
  }

  function playGoldBar(freq, delay = 0, volume = 0.11) {
    playTone({ type: "sine", startFreq: freq, volume, duration: 0.42, delay, attack: 0.002, release: 0.4 });
    playTone({ type: "sine", startFreq: freq * 2.4, volume: volume * 0.35, duration: 0.22, delay, attack: 0.002, release: 0.2 });
    playTone({ type: "sine", startFreq: freq * 3.9, volume: volume * 0.18, duration: 0.12, delay, attack: 0.002, release: 0.11 });
  }

  function playDisconnect(spacing) {
    const note = (start, end, volume, delay, duration, release) => playTone({
      type: "sine", startFreq: start, endFreq: end,
      volume, delay, duration, attack: 0.003, release,
    });
    note(660, 620, 0.1, 0, 0.12, 0.08);
    note(520, 480, 0.09, spacing, 0.12, 0.08);
    note(390, 350, 0.08, spacing * 2, 0.15, 0.1);
  }

  const SOUNDS = {
    mirv() {
      for (let i = 0; i < 5; i++) {
        playTone({
          type: "sawtooth",
          startFreq: 2000 - i * 200,
          endFreq: 300 - i * 20,
          volume: 0.15,
          duration: 0.4,
          delay: i * 0.12,
        });
      }
    },
    nuke() {
      playTone({ type: "triangle", startFreq: 1800, endFreq: 120, volume: 0.25, duration: 1 });
    },
    hydrogenBomb() {
      playTone({ type: "sine", startFreq: 1500, endFreq: 100, volume: 0.3, duration: 0.8 });
      playTone({ type: "sawtooth", startFreq: 100, endFreq: 50, volume: 0.2, duration: 0.8 });
    },
    navalInvasion() {
      playTone({ type: "triangle", startFreq: 260, volume: 0.3, duration: 0.5 });
    },
    enemyMissileSiloIncrease() {
      playTone({
        type: "sine",
        startFreq: 440,
        endFreq: 660,
        volume: 0.14,
        duration: 0.12,
        attack: 0.008,
        release: 0.06,
      });
      playTone({
        type: "sine",
        startFreq: 550,
        endFreq: 880,
        volume: 0.12,
        duration: 0.14,
        delay: 0.1,
        attack: 0.008,
        release: 0.08,
      });
      playTone({
        type: "triangle",
        startFreq: 660,
        endFreq: 990,
        volume: 0.1,
        duration: 0.16,
        delay: 0.22,
        attack: 0.008,
        release: 0.1,
      });
    },
    chat() {
      playTone({ type: "sine", startFreq: 740, volume: 0.12, duration: 0.05 });
      playTone({ type: "sine", startFreq: 988, volume: 0.1, duration: 0.06, delay: 0.06 });
    },
    troopCapacityWarning() {
      playClick({ freq: 900, volume: 0.15, duration: 0.06, delay: 0.0 });
      playClick({ freq: 1050, volume: 0.16, duration: 0.06, delay: 0.1 });
      playClick({ freq: 1200, volume: 0.17, duration: 0.06, delay: 0.2 });
    },
    troopCapacityCritical() {
      playClick({ freq: 900, volume: 0.16, duration: 0.06, delay: 0.0 });
      playClick({ freq: 1050, volume: 0.17, duration: 0.06, delay: 0.1 });
      playClick({ freq: 1350, volume: 0.18, duration: 0.06, delay: 0.2 });
    },
    allianceRequest() {
      playTone({
        type: "sine",
        startFreq: 520,
        endFreq: 520,
        volume: 0.075,
        duration: 0.12,
        attack: 0.004,
        release: 0.11,
      });
      playTone({
        type: "sine",
        startFreq: 1040,
        endFreq: 1040,
        volume: 0.045,
        duration: 0.18,
        delay: 0.02,
        attack: 0.004,
        release: 0.16,
      });
    },
    allianceExpiringSoon() {
      playTone({
        type: "sine",
        startFreq: 520,
        endFreq: 520,
        volume: 0.075,
        duration: 0.12,
        attack: 0.004,
        release: 0.11,
      });
      playTone({
        type: "sine",
        startFreq: 1040,
        endFreq: 1040,
        volume: 0.045,
        duration: 0.18,
        delay: 0.02,
        attack: 0.004,
        release: 0.16,
      });
      playTone({
        type: "sine",
        startFreq: 520,
        endFreq: 520,
        volume: 0.045,
        duration: 0.12,
        delay: 0.3,
        attack: 0.004,
        release: 0.11,
      });
      playTone({
        type: "sine",
        startFreq: 1040,
        endFreq: 1040,
        volume: 0.027,
        duration: 0.18,
        delay: 0.32,
        attack: 0.004,
        release: 0.16,
      });
    },
    allianceRequestAccepted() {
      playAllianceAcceptance(5);
    },
    allianceRequestRejected() {
      burst({
        count: 5,
        interval: 0.07,
        fn: (i, d) => {
          const base = 980 - i * 150;
          const wobble = i % 2 === 0 ? 1 : 0.97;

          playTone({
            type: "triangle",
            startFreq: base * wobble,
            endFreq: base * 0.9,
            volume: 0.085,
            duration: 0.055,
            delay: d,
            attack: 0.002,
            release: 0.035,
          });
        },
      });
    },
    allianceEnded() {
      for (let i = 0; i < 3; i++) {
        playClick({ freq: 600 - i * 50, volume: 0.13, duration: 0.05, delay: i * 0.35 });
      }
    },
    betrayed() {
      playTone({
        type: "sine",
        startFreq: 80,
        volume: 0.3,
        duration: 0.08,
      });
      playTone({
        type: "sine",
        startFreq: 80,
        volume: 0.3,
        duration: 0.08,
        delay: 0.12,
      });
    },
    neighborBetrayal() {
      playTone({
        type: "sine",
        startFreq: 80,
        volume: 0.3,
        duration: 0.08,
      });
    },
    allyDisconnected() {
      playDisconnect(0.14);
    },
    neighborDisconnected() {
      playDisconnect(0.19);
    },
    boatArrival() {
      playTone({
        type: "sine",
        startFreq: 1568,
        endFreq: 1660,
        volume: 0.09,
        duration: 0.06,
        attack: 0.002,
        release: 0.05,
      });
      playTone({
        type: "sine",
        startFreq: 2093,
        endFreq: 1976,
        volume: 0.07,
        duration: 0.07,
        delay: 0.03,
        attack: 0.002,
        release: 0.06,
      });
    },
    tradeShipCaptured() {
      burst({
        count: 1,
        interval: 0.08,
        fn: (i, d) =>
          playTone({
            type: "sawtooth",
            startFreq: 200 + i * 30,
            endFreq: 180 + i * 30,
            volume: 0.08,
            duration: 0.05,
            delay: d,
            attack: 0.002,
            release: 0.03,
          }),
      });
    },
    warshipCombat() {
      burst({
        count: 3,
        interval: 0.08,
        fn: (i, d) =>
          playTone({
            type: "sawtooth",
            startFreq: 200 + i * 30,
            endFreq: 180 + i * 30,
            volume: 0.08,
            duration: 0.05,
            delay: d,
            attack: 0.002,
            release: 0.03,
          }),
      });
    },
    warshipDestroyed() {
      bubbles([620, 500, 400, 310, 240], 0.13);
    },
    boatSunk() {
      bubbles([700, 540, 410], 0.1);
    },
    targeted() {
      playTone({ type: "sine", startFreq: 1320, volume: 0.15, duration: 0.3, attack: 0.002, release: 0.26 });
      playTone({ type: "sine", startFreq: 1320, volume: 0.06, duration: 0.3, delay: 0.28, attack: 0.002, release: 0.26 });
    },
    doomsdayWarning() {
      [1000, 800, 1000, 800].forEach((freq, i) => playTone({
        type: "square", startFreq: freq, volume: 0.09, duration: 0.03, delay: i * 0.25,
      }));
    },
    doomsdayDecay() {
      playTone({ type: "sine", startFreq: 110, volume: 0.3, duration: 1.1, attack: 0.005, release: 0.9 });
      playTone({ type: "sine", startFreq: 220, volume: 0.14, duration: 0.9, attack: 0.005, release: 0.7 });
      playTone({ type: "sine", startFreq: 262, volume: 0.07, duration: 0.7, attack: 0.005, release: 0.55 });
    },
    canAffordFirstBuilds() {
      playStruckCoin(3080, 0, 0.0875, 0.28);
      playStruckCoin(3720, 0.05, 0.094, 0.36);
    },
    canAffordHydrogen() {
      playCoin(1760);
      playCoin(2349, 0.09);
    },
    canAffordMirv() {
      playCoin(1760);
      playCoin(2349, 0.09);
      playCoin(1760, 0.22, 0.08);
      playCoin(2349, 0.31, 0.085);
      playCoin(3136, 0.4);
      playGoldBar(523, 0.4, 0.12);
    },
    rivalMirvSoon() {
      playTone({ type: "sawtooth", startFreq: 2000, endFreq: 300, volume: 0.05, duration: 0.25 });
      playTone({ type: "sawtooth", startFreq: 1800, endFreq: 280, volume: 0.05, duration: 0.25, delay: 0.14 });
    },
    rivalMirvReady() {
      playTone({ type: "sawtooth", startFreq: 2000, endFreq: 300, volume: 0.09, duration: 0.3 });
      playTone({ type: "sawtooth", startFreq: 1800, endFreq: 280, volume: 0.09, duration: 0.3, delay: 0.13 });
      playTone({ type: "sawtooth", startFreq: 1600, endFreq: 260, volume: 0.09, duration: 0.3, delay: 0.26 });
      playTone({ type: "sine", startFreq: 110, volume: 0.2, duration: 0.6, delay: 0.3, attack: 0.02, release: 0.3 });
    },
    landAttack(variant) {
      const heavy = variant === "heavy";
      const duration = heavy ? 0.55 : 0.2;
      const release = heavy ? 0.4 : 0.14;
      [[82, 0.08], [123, 0.06], [165, 0.045]].forEach(([freq, volume]) => playTone({
        type: "sawtooth", startFreq: freq, volume, duration, attack: 0.006, release,
      }));
      playTone({ type: "sine", startFreq: 41, volume: heavy ? 0.2 : 0.12, duration, attack: 0.006, release });
    },
    allianceRenewRequest() {
      playAllianceAcceptance(3);
    },
    allyTargetRequest() {
      playTone({ type: "sine", startFreq: 740, volume: 0.12, duration: 0.05 });
      playTone({ type: "sine", startFreq: 740, volume: 0.12, duration: 0.05, delay: 0.067 });
      playTone({ type: "sine", startFreq: 988, volume: 0.1, duration: 0.083, delay: 0.136, release: 0.05 });
    },
    donationReceived(kind) {
      const notes = kind === "gold" ? [1047, 1319, 1568] : [523, 659, 784];
      notes.forEach((freq, i) => playTone({
        type: "triangle", startFreq: freq, duration: i === 2 ? 0.14 : 0.06, delay: i * 0.07, release: i === 2 ? 0.1 : 0.04,
      }));
    },
    // The clicks mimic a latch closing and opening.
    embargo() {
      playTone({ type: "triangle", startFreq: 659, volume: 0.12, duration: 0.09, attack: 0.003, release: 0.05 });
      playTone({ type: "triangle", startFreq: 440, volume: 0.12, duration: 0.1, delay: 0.1, attack: 0.003, release: 0.06 });
      playTone({ type: "square", startFreq: 180, endFreq: 170, volume: 0.06, duration: 0.03, delay: 0.22, attack: 0.001, release: 0.02 });
      playTone({ type: "triangle", startFreq: 110, volume: 0.16, duration: 0.09, delay: 0.22, attack: 0.002, release: 0.08 });
    },
    embargoLifted() {
      playTone({ type: "square", startFreq: 180, endFreq: 190, volume: 0.06, duration: 0.03, attack: 0.001, release: 0.02 });
      playTone({ type: "triangle", startFreq: 110, volume: 0.12, duration: 0.06, attack: 0.002, release: 0.05 });
      playTone({ type: "triangle", startFreq: 440, volume: 0.12, duration: 0.09, delay: 0.1, attack: 0.003, release: 0.05 });
      playTone({ type: "triangle", startFreq: 659, volume: 0.12, duration: 0.15, delay: 0.2, attack: 0.003, release: 0.1 });
      playTone({ type: "sine", startFreq: 1319, volume: 0.03, duration: 0.15, delay: 0.2, attack: 0.003, release: 0.12 });
    },
    weakNeighbor() {
      for (let i = 0; i < 6; i++) {
        playTone({ type: "triangle", startFreq: i % 2 ? 554 : 523, duration: 0.045, delay: i * 0.05, attack: 0.003, release: 0.02 });
      }
    },
    spawnReminder() {
      [0, 0.25, 0.5, 0.75].forEach((delay, i) => playClick({ freq: i % 2 ? 1100 : 1500, volume: 0.07, duration: 0.03, delay }));
    },
    // Omit the second to preview the full countdown.
    matchCountdown(second) {
      const steps = { 5: 880, 4: 784, 3: 698, 2: 659 };
      const seconds = second >= 1 && second <= 5 ? [second] : [5, 4, 3, 2, 1];
      seconds.forEach((s, delay) => {
        if (s === 1) {
          playTone({ type: "triangle", startFreq: 440, volume: 0.24, duration: 0.8, delay, release: 0.45 });
          playTone({ type: "triangle", startFreq: 220, volume: 0.3, duration: 0.8, delay, release: 0.45 });
        } else {
          playTone({ type: "triangle", startFreq: steps[s], volume: 0.22, duration: 0.14, delay });
        }
      });
    },
  };

  const pendingSounds = new Map();
  const lastSoundTimes = new Map();
  const PENDING_SOUND_MAX_AGE_MS = 10000;

  // After catch-up, each population scan rebuilds its baseline silently.
  let resyncing = false;

  function requestSound(key, cooldown = 500, { maxAge = PENDING_SOUND_MAX_AGE_MS, variant, count } = {}) {
    if (resyncing || !isSoundEnabled(key)) return;
    const pending = pendingSounds.get(key);
    if (pending) {
      if (count !== undefined) pending.remaining += count;
      return;
    }
    pendingSounds.set(key, { queuedAt: Date.now(), cooldown, maxAge, variant, remaining: count ?? 1 });
  }

  const GAME_AUDIO_CHANNELS = ["master", "music", "effects", "alerts", "ambience", "interface"];
  const GAME_AUDIO_KEYS = ["settings.backgroundMusicVolume", "settings.soundEffectsVolume",
    ...GAME_AUDIO_CHANNELS.map((channel) => `settings.audio.${channel}`)];

  function gameSetting(key) {
    try {
      return pageWindow.localStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  // Without the live mixer, infer audibility from UserSettings.audioVolume
  // and AudioMixer.focusFactor.
  function gameAlertsAudible() {
    try {
      const mixer = pageWindow.OpenFrontAPI?.soundManager?.mixer;
      if (typeof mixer?.isAudible === "function" && typeof mixer.volumeFor === "function") {
        return mixer.isAudible("alerts") && mixer.volumeFor("alerts") > 0;
      }
    } catch (_) {}
    const read = (key, fallback) => {
      const value = parseFloat(gameSetting(key) || "");
      return Number.isNaN(value) ? fallback : value;
    };
    const audible = (value) => Number.isFinite(value) && value > 0;
    const chosenBefore = GAME_AUDIO_KEYS.some((key) => gameSetting(key) !== null);
    const masterDefault = pageWindow.openfrontDesktop !== undefined || chosenBefore ? 0.9 : 0;
    if (!audible(read("settings.audio.master", masterDefault)) ||
      !audible(read("settings.audio.alerts", read("settings.soundEffectsVolume", 0.8)))) return false;
    if (!document.hidden && document.hasFocus()) return true;
    return gameSetting("settings.audio.muteOnBlur") !== "true" ||
      gameSetting("settings.audio.alertsWhenUnfocused") !== "false";
  }

  // Pass gamePlays = false when OpenFront skips the cue for this event.
  function requestAlertSound(key, cooldown, gamePlays = true) {
    if (gamePlays && GAME_ALERT_SOUNDS.has(key) && !panelState.withGameAlert.has(key) &&
      gameAlertsAudible()) return;
    requestSound(key, cooldown);
  }

  function isReplay(game) {
    try {
      return Boolean(game?.config?.()?.isReplay?.());
    } catch (_) {
      return false;
    }
  }

  function isCatchingUp(game) {
    try {
      return Boolean(game?.isCatchingUp?.());
    } catch (_) {
      return false;
    }
  }

  function canNotify(game) {
    return !destroyed && game != null && game === activeGame && !isReplay(game) &&
      !isCatchingUp(game) && !game.inSpawnPhase?.() && Boolean(game.myPlayer?.()?.isAlive?.());
  }

  function canPlay(key, game) {
    return key === "spawnReminder" ? canRemindSpawn(game) : canNotify(game);
  }

  function flushSounds() {
    const now = Date.now();
    for (const [key, pending] of pendingSounds) {
      if (!isSoundEnabled(key) || now - pending.queuedAt > pending.maxAge || !canPlay(key, activeGame)) {
        pendingSounds.delete(key);
        continue;
      }
      if (now - (lastSoundTimes.get(key) ?? -Infinity) < pending.cooldown) continue;
      try {
        if (getAudioContext().state !== "running") continue;
        SOUNDS[key](pending.variant);
        lastSoundTimes.set(key, now);
        if (--pending.remaining <= 0) pendingSounds.delete(key);
      } catch (error) {
        console.warn("[OpenFront Audio] Could not play", key, error);
      }
    }
  }

  // GameView.player() and playerBySmallID() throw for unknown IDs.
  function lookupPlayer(game, id) {
    try {
      if (typeof id === "string") return game.player?.(id) ?? null;
      if (typeof id === "number") return game.playerBySmallID?.(id) ?? null;
    } catch (_) {}
    return null;
  }

  function isNation(game, id) {
    return lookupPlayer(game, id)?.type?.() === PlayerType.Nation;
  }

  function unitOwner(game, updates, unitID) {
    const update = (updates?.[GameUpdateType.Unit] ?? []).find((u) => u.id === unitID);
    if (update) return lookupPlayer(game, update.ownerID);
    try {
      return game.unit?.(unitID)?.owner?.() ?? null;
    } catch (_) {
      return null;
    }
  }

  const threatState = { processedUnitIds: new Set() };

  function handleIncomingThreats(game, updates) {
    const me = game.myPlayer();
    const soundByMessage = {
      [MessageType.MIRV_INBOUND]: "mirv",
      [MessageType.NUKE_INBOUND]: "nuke",
      [MessageType.HYDROGEN_BOMB_INBOUND]: "hydrogenBomb",
      [MessageType.NAVAL_INVASION_INBOUND]: "navalInvasion",
    };
    for (const event of updates?.[GameUpdateType.UnitIncoming] ?? []) {
      if (event.playerID !== me.smallID()) continue;
      const key = soundByMessage[event.messageType];
      if (!key || threatState.processedUnitIds.has(event.unitID)) continue;
      threatState.processedUnitIds.add(event.unitID);
      // An unknown owner must not silence an incoming transport warning.
      if (key === "navalInvasion" &&
        unitOwner(game, updates, event.unitID)?.type?.() === PlayerType.Bot) continue;
      requestAlertSound(key);
    }
    if (threatState.processedUnitIds.size > 100) {
      threatState.processedUnitIds = new Set([...threatState.processedUnitIds].slice(-50));
    }
  }

  // The regular alert uses the cutoff and timing from src/client/hud/layers/AlertFrame.ts.
  const ALERT_FRAME_MIN_SHARE = 1 / 5;
  const ALERT_FRAME_WINDOW_TICKS = 150;
  const HEAVY_ATTACK_SHARE = 1;
  // Manual embargoes and automatic ones from AttackExecution send identical events.
  const EXPECTED_EMBARGO_TICKS = 600;
  const landAttackState = {
    seen: new Set(), frameTick: null, ourAttackTicks: new Map(), lastAttackTicks: new Map(), heavyAttackers: new Set(),
  };

  function attackedRecently(game, id) {
    const startedAt = landAttackState.ourAttackTicks.get(id);
    return startedAt !== undefined && game.ticks() - startedAt < ALERT_FRAME_WINDOW_TICKS;
  }

  function handleLandAttackNotifications(game, updates) {
    const state = landAttackState;
    const me = game.myPlayer();
    const tick = game.ticks();
    // An ongoing attack renews the retaliation window.
    for (const attack of me.outgoingAttacks?.() ?? []) {
      if (attack.targetID === 0) continue;
      state.lastAttackTicks.set(attack.targetID, tick);
      if (attack.retreating) continue;
      const startedAt = state.ourAttackTicks.get(attack.targetID);
      if (startedAt === undefined || tick - startedAt >= ALERT_FRAME_WINDOW_TICKS) state.ourAttackTicks.set(attack.targetID, tick);
    }
    for (const [id, startedAt] of state.ourAttackTicks) {
      if (tick - startedAt > ALERT_FRAME_WINDOW_TICKS) state.ourAttackTicks.delete(id);
    }
    for (const [id, lastAt] of state.lastAttackTicks) {
      if (tick - lastAt > EXPECTED_EMBARGO_TICKS) state.lastAttackTicks.delete(id);
    }
    if ((updates?.[GameUpdateType.BrokeAlliance] ?? []).some((event) => event.betrayedID === me.smallID())) {
      state.frameTick = tick;
    }
    const inCooldown = state.frameTick !== null && tick - state.frameTick < ALERT_FRAME_WINDOW_TICKS;
    const myTroops = me.troops();
    const seen = new Set();
    const attackers = new Set();
    let variant = null;
    for (const attack of me.incomingAttacks?.() ?? []) {
      seen.add(attack.id);
      attackers.add(attack.attackerID);
      if (state.seen.has(attack.id) || attack.retreating) continue;
      const attacker = lookupPlayer(game, attack.attackerID);
      if (attacker?.type?.() === PlayerType.Bot || (attacker && me.isFriendly?.(attacker))) continue;
      const retaliation = attackedRecently(game, attack.attackerID);
      const frame = !inCooldown && !retaliation && attack.troops >= myTroops * ALERT_FRAME_MIN_SHARE;
      if (frame) state.frameTick = tick;
      const heavy = attack.troops >= myTroops * HEAVY_ATTACK_SHARE;
      // Reinforcements get new attack IDs, so track the heavy alert exception by attacker.
      const newHeavy = heavy && !state.heavyAttackers.has(attack.attackerID);
      if (heavy) state.heavyAttackers.add(attack.attackerID);
      if (frame || newHeavy) variant = heavy ? "heavy" : variant ?? "attack";
    }
    state.seen = seen;
    for (const id of state.heavyAttackers) if (!attackers.has(id)) state.heavyAttackers.delete(id);
    if (variant === null) return;
    const pending = pendingSounds.get("landAttack");
    if (pending) {
      if (variant === "heavy") pending.variant = "heavy";
    } else {
      requestSound("landAttack", 1000, { variant });
    }
  }

  function handleDisplayEventNotifications(game, updates) {
    const id = game.myPlayer().smallID();
    for (const event of updates?.[GameUpdateType.DisplayEvent] ?? []) {
      if (event.playerID !== id) continue;
      if (event.messageType === MessageType.RENEW_ALLIANCE) {
        // For renewals, focusPlayerID identifies the requesting ally.
        const type = lookupPlayer(game, event.focusPlayerID)?.type?.();
        if (type !== PlayerType.Nation && type !== PlayerType.Bot) requestSound("allianceRenewRequest", 300);
      } else if (event.messageType === MessageType.UNIT_DESTROYED && event.message === "events_display.unit_destroyed") {
        // Captures and voluntary deletions share this message type.
        const unit = event.params?.unit;
        if (unit === "unit_type.warship") requestSound("warshipDestroyed", 300);
        else if (unit === "unit_type.boat") requestSound("boatSunk", 300);
      }
    }
  }

  function handleTargetNotifications(game, updates) {
    const me = game.myPlayer();
    for (const event of updates?.[GameUpdateType.TargetPlayer] ?? []) {
      if (event.playerID === me.smallID()) continue;
      if (event.targetID === me.smallID()) {
        requestSound("targeted", 1000);
        continue;
      }
      const requester = lookupPlayer(game, event.playerID);
      if (requester && me.isFriendly?.(requester)) requestSound("allyTargetRequest", 1000);
    }
  }

  function handleDonationNotifications(game, updates) {
    const me = game.myPlayer();
    for (const event of updates?.[GameUpdateType.DonateEvent] ?? []) {
      // DonateEvent uses string player IDs.
      if (event.recipientId !== me.id() || event.senderId === me.id() || isNation(game, event.senderId)) continue;
      requestSound("donationReceived", 300, { variant: event.donationType === "gold" ? "gold" : "troops" });
    }
  }

  // A qualifying start counts for the lift alert even when its sound is muted.
  const embargoState = { announced: new Set() };

  function handleEmbargoNotifications(game, updates) {
    const me = game.myPlayer();
    const id = me.smallID();
    for (const event of updates?.[GameUpdateType.EmbargoEvent] ?? []) {
      if (event.embargoedID !== id || event.playerID === id) continue;
      if (event.event === "stop") {
        if (embargoState.announced.delete(event.playerID)) requestSound("embargoLifted", 1000);
        continue;
      }
      if (event.event !== "start") continue;
      if (isNation(game, event.playerID)) continue;
      // handleLandAttackNotifications must run first to catch attacks in this update.
      const lastAttackAt = landAttackState.lastAttackTicks.get(event.playerID);
      if (lastAttackAt !== undefined && game.ticks() - lastAttackAt <= EXPECTED_EMBARGO_TICKS) continue;
      embargoState.announced.add(event.playerID);
      requestSound("embargo", 1000);
    }
  }

  const SPAWN_REMINDER_SECONDS = 3;
  const spawnReminderState = { done: false };

  function canRemindSpawn(game) {
    if (destroyed || game == null || game !== activeGame || isReplay(game) || isCatchingUp(game) ||
      !game.inSpawnPhase?.()) return false;
    const config = game.config?.();
    const gameConfig = config?.gameConfig?.();
    // Singleplayer has no spawn deadline.
    if (config?.isRandomSpawn?.() || config?.isIntentionalSpectator?.() ||
      gameConfig?.gameType === "Singleplayer" || gameConfig?.tutorial === true) return false;
    // Warn of match start even after the player picks a spawn.
    return game.myPlayer?.() != null;
  }

  function handleSpawnReminder(game) {
    if (spawnReminderState.done || !canRemindSpawn(game)) return;
    const end = game.config().numSpawnPhaseTurns?.();
    const ticks = game.ticks?.();
    // OpenFront runs ten ticks per game second.
    if (!Number.isFinite(end) || !Number.isFinite(ticks) || end - ticks > SPAWN_REMINDER_SECONDS * 10) return;
    spawnReminderState.done = true;
    requestSound("spawnReminder", 0, { maxAge: 3000 });
  }

  function handleChatNotifications(game, updates) {
    const id = game.myPlayer().smallID();
    const chat = updates?.[GameUpdateType.DisplayChatEvent] ?? [];
    const emoji = updates?.[GameUpdateType.Emoji] ?? [];
    // For incoming quick chats, recipient is the sender's string ID.
    const chatHeard = chat.some((event) => event.playerID === id && event.isFrom && !isNation(game, event.recipient));
    const emojiHeard = emoji.some((event) => event.emoji?.recipientID === id && event.emoji?.senderID !== id &&
      !isNation(game, event.emoji?.senderID));
    // OpenFront's own cue skips emoji when its Emojis setting is off.
    if (chatHeard || emojiHeard) {
      requestAlertSound("chat", 300, chatHeard || gameSetting("settings.emojis") !== "false");
    }
  }

  function handleAllianceRequestNotifications(game, updates) {
    const id = game.myPlayer().smallID();
    for (const event of updates?.[GameUpdateType.AllianceRequest] ?? []) {
      const requester = lookupPlayer(game, event.requestorID);
      if (event.recipientID === id && event.requestorID !== id && !isNation(game, event.requestorID) &&
        requester?.isAlive?.()) {
        // OpenFront skips the knock for renewal requests.
        requestAlertSound("allianceRequest", 300, !requester.isAlliedWith?.(game.myPlayer()));
      }
    }
    for (const event of updates?.[GameUpdateType.AllianceRequestReply] ?? []) {
      if (event.request?.requestorID === id && event.request.recipientID !== id) {
        requestAlertSound(event.accepted ? "allianceRequestAccepted" : "allianceRequestRejected", 300);
      }
    }
  }

  const troopCapacityState = { lastLevel: 0 };

  function handleTroopCapacityNotifications(game) {
    const me = game.myPlayer();
    const troops = me.troops?.();
    const maxTroops = game.config?.()?.maxTroops?.(me);
    if (!Number.isFinite(troops) || !Number.isFinite(maxTroops) || maxTroops <= 0) return;
    const ratio = troops / maxTroops;
    const level = ratio >= TROOP_CAPACITY_CRITICAL_THRESHOLD ? 2 :
      ratio >= TROOP_CAPACITY_WARNING_THRESHOLD ? 1 : 0;
    if (level < 2) pendingSounds.delete("troopCapacityCritical");
    if (level !== 1) pendingSounds.delete("troopCapacityWarning");
    if (level > troopCapacityState.lastLevel) {
      requestSound(level === 2 ? "troopCapacityCritical" : "troopCapacityWarning", 5000);
    }
    troopCapacityState.lastLevel = level;
  }

  // Renewals change the expiry but keep the partner ID.
  const allianceExpiringState = { notifiedExpiries: new Map() };

  function handleAllianceExpiringNotifications(game) {
    const alliances = game.myPlayer().alliances?.() ?? [];
    const ticks = game.ticks?.();
    if (!Number.isFinite(ticks)) return;
    const configuredOffset = game.config?.()?.allianceExtensionPromptOffset?.();
    const offset = Number.isFinite(configuredOffset) ? configuredOffset : ALLIANCE_EXTENSION_PROMPT_OFFSET;
    const activePartners = new Set();
    for (const alliance of alliances) {
      activePartners.add(alliance.other);
      if (!Number.isFinite(alliance.expiresAt) || alliance.expiresAt <= ticks) continue;
      if (alliance.expiresAt > ticks + offset) continue;
      // AllianceView.other is a string PlayerID.
      if (!lookupPlayer(game, alliance.other)?.isAlive?.()) continue;
      if (allianceExpiringState.notifiedExpiries.get(alliance.other) === alliance.expiresAt) continue;
      allianceExpiringState.notifiedExpiries.set(alliance.other, alliance.expiresAt);
      requestAlertSound("allianceExpiringSoon", 1000);
    }
    for (const partner of allianceExpiringState.notifiedExpiries.keys()) {
      if (!activePartners.has(partner)) allianceExpiringState.notifiedExpiries.delete(partner);
    }
  }

  function handleAllianceEndedNotifications(game, updates) {
    const id = game.myPlayer().smallID();
    for (const event of updates?.[GameUpdateType.AllianceExpired] ?? []) {
      const other = event.player1ID === id ? event.player2ID : event.player2ID === id ? event.player1ID : null;
      if (other !== null && lookupPlayer(game, other)?.isAlive?.()) requestSound("allianceEnded");
    }
  }

  const BORDER_ALERT_MAX_AGE_MS = 10000;
  const borderAlertState = { pending: new Map(), request: null, nextQueryAt: 0 };

  function queueBorderAlert(sound, id) {
    if (resyncing || !isSoundEnabled(sound)) return;
    let ids = borderAlertState.pending.get(sound);
    if (!ids) borderAlertState.pending.set(sound, ids = new Map());
    ids.set(id, { at: Date.now() });
  }

  function handleBetrayalNotifications(game, updates) {
    const me = game.myPlayer();
    if (me.isDisconnected?.()) return;
    for (const event of updates?.[GameUpdateType.BrokeAlliance] ?? []) {
      if (event.traitorID === me.smallID()) continue;
      // BrokeAlliance also covers penalty-free breaks.
      const betrayed = lookupPlayer(game, event.betrayedID);
      if (betrayed?.isTraitor?.() || betrayed?.isDisconnected?.()) continue;
      if (event.betrayedID === me.smallID()) {
        requestAlertSound("betrayed", 300);
      } else {
        queueBorderAlert("neighborBetrayal", event.traitorID);
      }
    }
  }

  async function checkBorderAlerts(game) {
    const state = borderAlertState;
    if (!canNotify(game)) {
      state.pending.clear();
      state.request = null;
      return;
    }
    const now = Date.now();
    for (const [sound, ids] of state.pending) {
      for (const [id, event] of ids) {
        if (!isSoundEnabled(sound) || now - event.at > BORDER_ALERT_MAX_AGE_MS) ids.delete(id);
      }
      if (!ids.size) state.pending.delete(sound);
    }
    const me = game.myPlayer();
    if (state.request || !state.pending.size || now < state.nextQueryAt ||
      typeof me.borderTiles !== "function" || typeof game.neighbors !== "function" ||
      typeof game.ownerID !== "function" || typeof game.isLand !== "function") return;

    const request = {
      game,
      events: new Map([...state.pending].map(([sound, ids]) => [sound, new Map(ids)])),
    };
    state.request = request;
    state.nextQueryAt = now + 500;
    try {
      const result = await me.borderTiles();
      if (state.request !== request || !canNotify(game) || game.myPlayer() !== me) return;
      const tiles = result?.borderTiles;
      if (!tiles || typeof tiles[Symbol.iterator] !== "function") return;
      const landNeighbors = new Set();
      for (const tile of tiles) {
        // Tile ownership can change while the worker computes the border.
        if (!game.isLand(tile) || game.ownerID(tile) !== me.smallID()) continue;
        for (const neighbor of game.neighbors(tile)) {
          if (game.isLand(neighbor)) landNeighbors.add(game.ownerID(neighbor));
        }
      }
      let heard = false;
      for (const [sound, events] of request.events) {
        const pending = state.pending.get(sound);
        const nearby = [];
        for (const [id, event] of events) {
          if (pending?.get(id) === event) pending.delete(id);
          if (!landNeighbors.has(id) || Date.now() - event.at > BORDER_ALERT_MAX_AGE_MS) continue;
          if (borderAlertSkip[sound]?.(game, id)) borderAlertHeard[sound]?.([id]);
          else nearby.push(id);
        }
        if (pending && !pending.size) state.pending.delete(sound);
        if (nearby.length && isSoundEnabled(sound)) {
          requestSound(sound, 300);
          borderAlertHeard[sound]?.(nearby);
          heard = true;
        }
      }
      if (heard) flushSounds();
    } catch (error) {
      if (state.request === request && !failedHandlers.has(checkBorderAlerts)) {
        failedHandlers.add(checkBorderAlerts);
        console.warn("[OpenFront Audio] Could not check neighboring players", error);
      }
    } finally {
      if (state.request === request) state.request = null;
    }
  }

  function handleBoatArrivalNotifications(game, updates) {
    const id = game.myPlayer().smallID();
    for (const unit of updates?.[GameUpdateType.Unit] ?? []) {
      // Landings can omit reachedTarget, and recalls can end on the target tile.
      const landed = unit.reachedTarget || (unit.targetTile != null && unit.pos === unit.targetTile);
      if (unit.unitType === UnitType.TransportShip && unit.ownerID === id &&
        !unit.isActive && landed && !unit.transportShipState?.isRetreating) {
        requestSound("boatArrival", 300);
      }
    }
  }

  const disconnectedState = { notifiedDisconnected: new Set() };

  function handleDisconnectedNotifications(game) {
    const me = game.myPlayer();
    const disconnected = new Set();
    for (const player of game.players?.() ?? []) {
      const id = player.smallID();
      if (id === me.smallID() || !player.isAlive?.() || !player.isDisconnected?.()) continue;
      disconnected.add(id);
      if (disconnectedState.notifiedDisconnected.has(id)) continue;
      if (me.isFriendly?.(player)) requestSound("allyDisconnected");
      else queueBorderAlert("neighborDisconnected", id);
    }
    disconnectedState.notifiedDisconnected = disconnected;
  }

  const tradeShipCapturedState = { notifiedCapturedShips: new Set() };

  function handleTradeShipCapturedNotifications(game, updates) {
    const id = game.myPlayer().smallID();
    for (const unit of updates?.[GameUpdateType.Unit] ?? []) {
      if (unit.unitType !== UnitType.TradeShip) continue;
      if (unit.lastOwnerID === id && unit.ownerID !== id &&
        !tradeShipCapturedState.notifiedCapturedShips.has(unit.id)) {
        tradeShipCapturedState.notifiedCapturedShips.add(unit.id);
        requestSound("tradeShipCaptured");
      }
      if (!unit.isActive || unit.ownerID === id) tradeShipCapturedState.notifiedCapturedShips.delete(unit.id);
    }
  }

  const warshipCombatState = { notifiedWarships: new Set() };

  function handleWarshipCombatNotifications(game, updates) {
    const id = game.myPlayer().smallID();
    const units = updates?.[GameUpdateType.Unit] ?? [];
    for (const unit of units) {
      if (unit.unitType !== UnitType.Warship) continue;
      if (!unit.isActive || unit.ownerID !== id) {
        warshipCombatState.notifiedWarships.delete(unit.id);
        continue;
      }
      // isInCombat also covers firing on transports and pursuing trade ships.
      let target;
      if (unit.targetUnitId != null) {
        target = units.find((u) => u.id === unit.targetUnitId);
        if (!target) {
          const view = game.unit?.(unit.targetUnitId);
          if (view) target = { unitType: view.type?.(), ownerID: view.owner?.()?.smallID?.() };
        }
      }
      // A warship sunk this tick still counts as a combat target.
      const combat = target?.unitType === UnitType.Warship && target.ownerID != null && target.ownerID !== id;
      if (combat && !warshipCombatState.notifiedWarships.has(unit.id)) {
        warshipCombatState.notifiedWarships.add(unit.id);
        requestSound("warshipCombat", 1000);
      } else if (!combat) warshipCombatState.notifiedWarships.delete(unit.id);
    }
  }

  // Match GameRightSidebar's timer so the last note starts with one second left.
  const MATCH_COUNTDOWN_SECONDS = 5;
  const matchCountdownState = { lastSecond: null, over: false };

  function handleMatchCountdownNotifications(game, updates) {
    if ((updates?.[GameUpdateType.Win] ?? []).length) matchCountdownState.over = true;
    if (matchCountdownState.over) return;
    const minutes = game.config?.()?.gameConfig?.()?.maxTimerValue;
    const elapsed = game.elapsedGameSeconds?.();
    if (!Number.isFinite(minutes) || minutes <= 0 || !Number.isFinite(elapsed)) return;
    const remaining = minutes * 60 - Math.floor(elapsed);
    if (remaining < 1 || remaining > MATCH_COUNTDOWN_SECONDS) return;
    if (remaining === matchCountdownState.lastSecond) return;
    matchCountdownState.lastSecond = remaining;
    requestSound("matchCountdown", 300, { maxAge: 500, variant: remaining });
  }

  // An ally outside our team can break the alliance.
  function isHumanRival(me, player) {
    return player.type?.() === PlayerType.Human && Boolean(player.isAlive?.()) && !player.isDisconnected?.() &&
      player.smallID() !== me.smallID() && !me.isOnSameTeam?.(player);
  }

  // PlayerView.totalUnitLevels() skips construction, unlike PlayerImpl.unitsOwned().
  function ownedLevels(player, type) {
    return (player.units?.(type) ?? [])
      .filter((u) => u.isActive?.() !== false)
      .reduce((total, u) => total + (u.isUnderConstruction?.() ? 1 : (u.level?.() ?? 1)), 0);
  }

  const enemyMissileSiloState = { lastMaxLevels: null, lastCounts: new Map(), duelRivals: null };

  // GameView retains eliminated players and updates cached PlayerViews in place.
  function startingDuelRivals(me, players) {
    const humans = players.filter((p) => p.type?.() === PlayerType.Human);
    const rivals = humans.filter((p) => p.smallID() !== me.smallID() && !me.isOnSameTeam?.(p));
    if (humans.length === 2 && rivals.length === 1) return rivals;
    if (humans.length === 4 && rivals.length === 2 && rivals[0].isOnSameTeam?.(rivals[1])) return rivals;
    return null;
  }

  function handleEnemyMissileSiloNotifications(game) {
    const me = game.myPlayer();
    const state = enemyMissileSiloState;
    const players = state.duelRivals ?? game.players?.() ?? [];
    if (state.lastMaxLevels === null) state.duelRivals = startingDuelRivals(me, players);
    const counts = new Map();
    let maxLevels = 0;
    // A returning rival can set the lead without building a silo.
    let priorLead = state.lastMaxLevels ?? 0;
    for (const player of players) {
      if (!isHumanRival(me, player)) continue;
      const count = ownedLevels(player, UnitType.MissileSilo);
      const id = player.smallID();
      counts.set(id, count);
      maxLevels = Math.max(maxLevels, count);
      priorLead = Math.max(priorLead, Math.min(count, state.lastCounts.get(id) ?? count));
    }
    if (state.lastMaxLevels !== null && maxLevels > priorLead) {
      if (state.duelRivals) {
        // Leave a gap between 380 ms chimes.
        requestSound("enemyMissileSiloIncrease", 500, { count: maxLevels - priorLead });
      } else {
        requestSound("enemyMissileSiloIncrease", 2000);
      }
    }
    state.lastMaxLevels = maxLevels;
    state.lastCounts = counts;
  }

  // Recheck unannounced weak players because land borders can move.
  const WEAK_NEIGHBOR_RATIO = 0.15;
  const WEAK_NEIGHBOR_RECOVERED_RATIO = 0.2;
  const WEAK_NEIGHBOR_RECHECK_MS = 5000;
  const weakNeighborState = { weak: new Map(), heard: new Set() };
  const borderAlertHeard = {
    weakNeighbor: (ids) => ids.forEach((id) => weakNeighborState.heard.add(id)),
  };
  // An attack can start while the border query is pending.
  const borderAlertSkip = {
    weakNeighbor: attackedRecently,
  };

  function handleWeakNeighborNotifications(game) {
    const me = game.myPlayer();
    const config = game.config?.();
    const now = Date.now();
    const weak = new Map();
    for (const player of game.players?.() ?? []) {
      const type = player.type?.();
      const id = player.smallID();
      if ((type !== PlayerType.Human && type !== PlayerType.Nation) || id === me.smallID() ||
        !player.isAlive?.() || me.isFriendly?.(player)) continue;
      const troops = player.troops?.();
      const max = config?.maxTroops?.(player);
      if (!Number.isFinite(troops) || !Number.isFinite(max) || max <= 0) continue;
      const wasWeak = weakNeighborState.weak.has(id);
      if (troops / max > (wasWeak ? WEAK_NEIGHBOR_RECOVERED_RATIO : WEAK_NEIGHBOR_RATIO)) continue;
      let askedAt = weakNeighborState.weak.get(id) ?? -Infinity;
      // Suppress the alert until recovery, even after the retaliation window expires.
      if (resyncing || attackedRecently(game, id)) weakNeighborState.heard.add(id);
      if (!weakNeighborState.heard.has(id) && now - askedAt >= WEAK_NEIGHBOR_RECHECK_MS) {
        queueBorderAlert("weakNeighbor", id);
        askedAt = now;
      }
      weak.set(id, askedAt);
    }
    weakNeighborState.weak = weak;
    for (const id of weakNeighborState.heard) if (!weak.has(id)) weakNeighborState.heard.delete(id);
  }

  const doomsdayState = { lastLevel: 0 };

  function handleDoomsdayNotifications(game) {
    const me = game.myPlayer();
    const flagged = Boolean(me.inDoomsdayClock?.());
    const warnSeconds = game.config?.()?.doomsdayClockConfig?.()?.warnSeconds;
    const ticks = me.doomsdayClockTicks?.();
    const draining = flagged && Number.isFinite(warnSeconds) && Number.isFinite(ticks) &&
      Math.floor(ticks / 10) >= warnSeconds;
    const level = draining ? 2 : flagged ? 1 : 0;
    if (level < 2) pendingSounds.delete("doomsdayDecay");
    if (level !== 1) pendingSounds.delete("doomsdayWarning");
    if (level > doomsdayState.lastLevel) requestSound(level === 2 ? "doomsdayDecay" : "doomsdayWarning", 5000);
    doomsdayState.lastLevel = level;
  }

  // Each MIRV launch raises the standard price. Infinite gold sets prices to zero and silences gold alerts.
  const PRICE_REFRESH_MS = 5000;
  const PRICE_SOUNDS = ["canAffordFirstBuilds", "canAffordHydrogen", "canAffordMirv", "rivalMirvSoon", "rivalMirvReady"];
  const priceState = {
    prices: new Map(), request: null, nextAt: 0,
    askedAtCities: null,
  };

  async function refreshPrices(game) {
    const state = priceState;
    const me = game.myPlayer();
    const now = Date.now();
    if (state.request || typeof me.buildables !== "function" || !PRICE_SOUNDS.some(isSoundEnabled)) return;
    const cities = ownedLevels(me, UnitType.City);
    if (now < state.nextAt && (cities === state.askedAtCities || !wantsFirstBuilds(game))) return;
    const request = {};
    state.request = request;
    state.nextAt = now + PRICE_REFRESH_MS;
    state.askedAtCities = cities;
    try {
      const units = await me.buildables(undefined, [UnitType.City, UnitType.HydrogenBomb, UnitType.MIRV, UnitType.MissileSilo]);
      if (state.request !== request || game !== activeGame) return;
      state.prices.clear();
      for (const unit of units ?? []) {
        const price = Number(unit?.cost ?? NaN);
        if (Number.isFinite(price)) state.prices.set(unit.type, price);
      }
    } catch (error) {
      if (state.request === request && !failedHandlers.has(refreshPrices)) {
        failedHandlers.add(refreshPrices);
        console.warn("[OpenFront Audio] Could not read prices", error);
      }
    } finally {
      if (state.request === request) state.request = null;
    }
  }

  function quotedPrice(game, type) {
    if (game.config?.()?.isUnitDisabled?.(type)) return null;
    const price = priceState.prices.get(type);
    return price >= 0 ? price : null;
  }

  // Avoid repeat alerts when gold fluctuates around a threshold.
  const GOLD_REARM_RATIO = 0.8;
  const RIVAL_MIRV_REARM_RATIO = 0.9;
  const CAN_AFFORD_SOUNDS = [[UnitType.HydrogenBomb, "canAffordHydrogen"], [UnitType.MIRV, "canAffordMirv"]];
  const canAffordState = { reached: new Map() };

  function handleCanAffordNotifications(game) {
    const me = game.myPlayer();
    const gold = Number(me.gold?.());
    if (!Number.isFinite(gold)) return;
    // A silo under construction has already been paid for.
    const hasSilo = me.units?.(UnitType.MissileSilo)?.some((u) => u.isActive?.() !== false);
    const siloCost = hasSilo ? 0 : quotedPrice(game, UnitType.MissileSilo);
    for (const [type, sound] of CAN_AFFORD_SOUNDS) {
      const price = quotedPrice(game, type);
      if (!price || siloCost === null) {
        canAffordState.reached.delete(type);
        continue;
      }
      const was = canAffordState.reached.get(type);
      const total = price + siloCost;
      const reached = gold >= (was ? total * GOLD_REARM_RATIO : total);
      // The first balance with a valid total sets a silent baseline.
      if (was === false && reached) requestSound(sound, 2000);
      canAffordState.reached.set(type, reached);
    }
  }

  // Cities and upgrades share a price that doubles from 125K up to 1M.
  const THIRD_CITY_PRICE = 500_000;
  const RANKED_QUEUES = new Set(["1v1", "2v2"]);
  const firstBuildState = { cityPrice: null, topCityPrice: 0, cityReached: undefined, siloReached: undefined, hadSilo: false };

  function wantsFirstBuilds(game) {
    return isSoundEnabled("canAffordFirstBuilds") && (!panelState.firstBuildsRankedOnly ||
      RANKED_QUEUES.has(game.config?.()?.gameConfig?.()?.rankedType));
  }

  function handleFirstBuildNotifications(game) {
    const state = firstBuildState;
    const me = game.myPlayer();
    if (ownedLevels(me, UnitType.MissileSilo) > 0) state.hadSilo = true;
    if (!wantsFirstBuilds(game)) {
      state.cityPrice = null;
      state.siloReached = undefined;
      return;
    }
    const gold = Number(me.gold?.());
    if (!Number.isFinite(gold)) return;
    const covers = (price, was) => gold >= (was ? price * GOLD_REARM_RATIO : price);
    let sound = false;

    const cityPrice = quotedPrice(game, UnitType.City);
    if (cityPrice) {
      if (cityPrice !== state.cityPrice) {
        // The first quote is silent. Leftover gold can trigger the next city alert.
        state.cityReached = state.cityPrice === null ? undefined : false;
        state.cityPrice = cityPrice;
        state.topCityPrice = Math.max(state.topCityPrice, cityPrice);
      }
      const reached = covers(cityPrice, state.cityReached);
      // A lower price can mean replacing a lost city.
      if (state.cityReached === false && reached && cityPrice <= THIRD_CITY_PRICE &&
        cityPrice === state.topCityPrice) sound = true;
      state.cityReached = reached;
    }

    const siloPrice = !state.hadSilo && quotedPrice(game, UnitType.MissileSilo);
    if (siloPrice) {
      const reached = covers(siloPrice, state.siloReached);
      if (state.siloReached === false && reached) sound = true;
      state.siloReached = reached;
    }
    if (sound) requestSound("canAffordFirstBuilds", 1000);
  }

  const rivalMirvState = { levels: null };

  function handleRivalMirvNotifications(game) {
    const price = quotedPrice(game, UnitType.MIRV);
    if (!price) {
      rivalMirvState.levels = null;
      return;
    }
    const me = game.myPlayer();
    const soon = panelState.rivalMirvSoonPercent / 100;
    const levels = new Map();
    let rose = 0;
    for (const player of game.players?.() ?? []) {
      if (!isHumanRival(me, player)) continue;
      const ratio = Number(player.gold?.()) / price;
      if (!Number.isFinite(ratio)) continue;
      const id = player.smallID();
      // New and returning rivals establish a silent baseline.
      const last = rivalMirvState.levels?.get(id);
      let level = ratio >= 1 ? 2 : ratio >= soon ? 1 : 0;
      if (last > level && ratio >= (last === 2 ? 1 : soon) * RIVAL_MIRV_REARM_RATIO) level = last;
      levels.set(id, level);
      if (level > last) rose = Math.max(rose, level);
    }
    rivalMirvState.levels = levels;
    if (rose === 2) requestSound("rivalMirvReady", 5000);
    else if (rose === 1) requestSound("rivalMirvSoon", 5000);
  }

  // Throttle scans because PlayerView.units() filters each owner's units.
  const POPULATION_SCAN_MS = 1000;
  const populationScanState = { nextAt: new Map(), all: new Set(), resync: new Set() };

  function throttledPopulationScan(handler, everyUpdate) {
    populationScanState.all.add(handler);
    // Keep the handler's name for failure logging.
    return {
      [handler.name](game, updates) {
        const now = Date.now();
        const resync = populationScanState.resync.delete(handler);
        if (!resync && !everyUpdate?.() && now < (populationScanState.nextAt.get(handler) ?? 0)) return;
        populationScanState.nextAt.set(handler, now + POPULATION_SCAN_MS);
        resyncing = resync;
        try {
          handler(game, updates);
        } finally {
          resyncing = false;
        }
      },
    }[handler.name];
  }

  const notificationHandlers = [
    handleIncomingThreats,
    handleLandAttackNotifications,
    handleDisplayEventNotifications,
    handleTargetNotifications,
    handleDonationNotifications,
    handleEmbargoNotifications,
    handleChatNotifications,
    handleAllianceRequestNotifications,
    handleTroopCapacityNotifications,
    handleAllianceExpiringNotifications,
    handleAllianceEndedNotifications,
    handleBetrayalNotifications,
    handleBoatArrivalNotifications,
    throttledPopulationScan(handleDisconnectedNotifications),
    handleTradeShipCapturedNotifications,
    handleWarshipCombatNotifications,
    handleMatchCountdownNotifications,
    throttledPopulationScan(handleEnemyMissileSiloNotifications, () => enemyMissileSiloState.duelRivals !== null),
    throttledPopulationScan(handleWeakNeighborNotifications),
    handleDoomsdayNotifications,
    refreshPrices,
    handleCanAffordNotifications,
    handleFirstBuildNotifications,
    throttledPopulationScan(handleRivalMirvNotifications),
  ];

  let activeGame = null;
  let restoreGameUpdate = null;
  let destroyed = false;
  let statusText = "Waiting for game…";
  const failedHandlers = new Set();

  function setStatus(message) {
    statusText = message;
    const status = document.getElementById("ofio-audio-status");
    if (status && status.textContent !== message) status.textContent = message;
  }

  function resetNotificationState() {
    pendingSounds.clear();
    lastSoundTimes.clear();
    threatState.processedUnitIds.clear();
    landAttackState.seen.clear();
    landAttackState.frameTick = null;
    landAttackState.ourAttackTicks.clear();
    landAttackState.lastAttackTicks.clear();
    landAttackState.heavyAttackers.clear();
    embargoState.announced.clear();
    spawnReminderState.done = false;
    weakNeighborState.weak.clear();
    weakNeighborState.heard.clear();
    borderAlertState.pending.clear();
    borderAlertState.request = null;
    borderAlertState.nextQueryAt = 0;
    troopCapacityState.lastLevel = 0;
    allianceExpiringState.notifiedExpiries.clear();
    disconnectedState.notifiedDisconnected.clear();
    tradeShipCapturedState.notifiedCapturedShips.clear();
    warshipCombatState.notifiedWarships.clear();
    matchCountdownState.lastSecond = null;
    matchCountdownState.over = false;
    enemyMissileSiloState.lastMaxLevels = null;
    enemyMissileSiloState.lastCounts.clear();
    enemyMissileSiloState.duelRivals = null;
    doomsdayState.lastLevel = 0;
    priceState.prices.clear();
    priceState.request = null;
    priceState.nextAt = 0;
    priceState.askedAtCities = null;
    canAffordState.reached.clear();
    Object.assign(firstBuildState, { cityPrice: null, topCityPrice: 0, cityReached: undefined, siloReached: undefined, hadSilo: false });
    rivalMirvState.levels = null;
    populationScanState.nextAt.clear();
    populationScanState.resync.clear();
    failedHandlers.clear();
  }

  function runHandler(handler, game, updates) {
    try {
      handler(game, updates);
    } catch (error) {
      if (!failedHandlers.has(handler)) {
        failedHandlers.add(handler);
        console.warn("[OpenFront Audio]", handler.name, error);
      }
    }
  }

  function findGame() {
    const game = document.querySelector("control-panel")?.game;
    return typeof game?.update === "function" && typeof game.myPlayer === "function" ? game : null;
  }

  function hookGameUpdates(game) {
    const hadOwnUpdate = Object.prototype.hasOwnProperty.call(game, "update");
    const originalUpdate = game.update;
    const wrappedUpdate = function (viewData, ...rest) {
      const result = originalUpdate.call(this, viewData, ...rest);
      runHandler(handleSpawnReminder, this, viewData?.updates);
      if (!canNotify(this)) {
        if (this === activeGame && isCatchingUp(this)) {
          for (const handler of populationScanState.all) populationScanState.resync.add(handler);
        }
        flushSounds();
        void checkBorderAlerts(this);
        return result;
      }
      for (const handler of notificationHandlers) runHandler(handler, this, viewData?.updates);
      void checkBorderAlerts(this);
      flushSounds();
      return result;
    };
    game.update = wrappedUpdate;
    restoreGameUpdate = () => {
      if (game.update !== wrappedUpdate) return;
      if (hadOwnUpdate) game.update = originalUpdate;
      else delete game.update;
    };
  }

  function gameStatus(game) {
    if (!game) return "Waiting for game…";
    if (isReplay(game)) return "Replay · alerts paused";
    if (game.inSpawnPhase?.()) {
      return audioContext?.state !== "running" ? "Spawn phase · click or press a key to enable audio" :
        "Spawn phase · alerts start when it ends";
    }
    if (!game.myPlayer?.()?.isAlive?.()) return "Spectating · alerts paused";
    if (isCatchingUp(game)) return "Catching up · alerts paused";
    if (audioContext?.state !== "running") return "Game connected · click or press a key to enable audio";
    return "Game connected";
  }

  let filterTarget = null;
  let releaseFilter = null;

  function syncGameEffectFilter(game) {
    // FrontPilot plays effects through SoundManager directly, bypassing the event bus.
    const runner = pageWindow.OpenFrontAPI;
    const mixer = game && runner?.gameView === game ? runner.soundManager?.mixer : null;
    const panel = document.querySelector("control-panel");
    const bus = game && panel?.game === game ? panel.eventBus : null;
    const useMixer = typeof mixer?.play === "function";
    const hooked = panelState.filterGameEffects || panelState.humanConquestKaChing;
    const target = hooked && game ? (useMixer ? mixer : bus) : null;
    if (target === filterTarget) return;
    releaseFilter?.();
    filterTarget = null;
    releaseFilter = null;
    const method = useMixer ? "play" : "emit";
    if (typeof target?.[method] !== "function") return;
    const original = target[method];
    const own = Object.hasOwn(target, method);
    let active = true;
    function filtered(...args) {
      const cue = useMixer ? args[0] : args[0]?.effect;
      if (!active || !gameEffects.has(cue)) return original.apply(this, args);
      // Keep human conquest independently selectable when it uses ka-ching.
      if (panelState.filterGameEffects && !panelState.selectedGameEffects.has(cue)) return;
      if (cue === "conquered" && panelState.humanConquestKaChing) {
        // The bus looks up listeners by event.constructor.
        args[0] = useMixer ? "ka-ching" : Object.assign(Object.create(Object.getPrototypeOf(args[0])), args[0], { effect: "ka-ching" });
      }
      return original.apply(this, args);
    }
    target[method] = filtered;
    filterTarget = target;
    releaseFilter = () => {
      active = false;
      if (target[method] !== filtered) return;
      if (own) target[method] = original;
      else delete target[method];
    };
  }

  function refreshGame() {
    if (destroyed) return;
    const game = findGame();
    if (game !== activeGame) {
      restoreGameUpdate?.();
      restoreGameUpdate = null;
      resetNotificationState();
      activeGame = game;
      if (game) hookGameUpdates(game);
    }
    syncGameEffectFilter(game);
    refreshGameAlertBoxes();
    void checkBorderAlerts(game);
    flushSounds();
    let status;
    try {
      status = gameStatus(game);
    } catch (_) {
      status = "Game connected";
    }
    setStatus(status);
  }

  let gamePreview;
  function previewGameEffect(key) {
    const path = `sounds/effects/${key}.mp3`;
    const config = pageWindow.BOOTSTRAP_CONFIG;
    const asset = config?.assetManifest?.[path];
    gamePreview ??= new Audio();
    gamePreview.src = asset ? (config.cdnBase || "").replace(/\/+$/, "") + asset : "/" + path;
    gamePreview.volume = panelState.volume / 100;
    void gamePreview.play().catch(error => {
      if (error.name !== "AbortError") console.warn("[OpenFront Audio] Preview failed", key, error);
    });
  }

  function createPanel() {
    if (document.getElementById("ofio-audio-panel")) return;

    const panel = document.createElement("div");
    panel.id = "ofio-audio-panel";

    const generateSoundToggles = () => {
      const tooltipBySoundKey = {
        mirv: "Incoming MIRV.",
        nuke: "Incoming atom bomb.",
        hydrogenBomb: "Incoming hydrogen bomb.",
        navalInvasion: "A transport ship is heading for your land. Boats sent by tribes are silent.",
        landAttack: "New attacks with at least 20% of your troop count can sound even with the visual frame off. Regular alerts wait 15 seconds after a qualifying attack or betrayal and skip players you recently attacked. Heavy attacks (your troop count or more) sound twice. Each attacker's first heavy attack skips both waits. Another can sound when both waits clear, or sooner if all their attacks on you ended in between. Tribes are silent.",
        allyTargetRequest: "A teammate or ally marked a player to attack.",
        allianceRenewRequest: "Your ally clicked Renew and is waiting for you. Nations and tribes are silent.",
        boatSunk: "Your transport ship was destroyed at sea: three bubbles, sinking. Landed and recalled ships are silent.",
        warshipDestroyed: "Your warship was destroyed: five bubbles, sinking.",
        targeted: "A player marked you as a target: a radar ping and its echo.",
        rivalMirvSoon: "A connected human who is not your teammate (allies included) has gold at the share of the current MIRV price set here, 50 to 95%: a faint echo of the MIRV alarm. Once per rival, until their gold falls below 90% of that amount.",
        rivalMirvReady: "A connected human who is not your teammate (allies included) has enough gold for a MIRV at its current price, which rises with every MIRV launched. Gold only: they may have no silo. Rivals who already had the gold when you joined are silent.",
        canAffordFirstBuilds: "Your gold covers your 1st, 2nd or 3rd city (125K, 250K, 500K) or your first missile silo (1M). Repeats for the same build only after your gold falls below 80% of its price. Silent with infinite gold.",
        canAffordHydrogen: "Your gold covers a hydrogen bomb plus a missile silo if you don't own one. Repeats only after your gold falls below 80% of the total.",
        canAffordMirv: "Your gold covers a MIRV plus a missile silo if you don't own one. Each MIRV launch raises the MIRV price. Repeats only after your gold falls below 80% of the total.",
        doomsdayWarning: "Doomsday Clock games: your side fell below the required share of the map and the countdown to decay started (tick-tock).",
        doomsdayDecay: "Doomsday Clock games: the countdown ran out and your troops are draining (a deep bell).",
        donationReceived: "A player sent you troops or gold; gold plays an octave higher. Nations are silent.",
        embargo: "A human player stopped trading with you. Nations are silent, and so is the automatic embargo from a player you are attacking.",
        embargoLifted: "A human player who embargoed you trades with you again (the embargo sound in reverse). Nations are silent, and so is the end of the automatic embargo from a player you attacked.",
        weakNeighbor: "A human or Nation sharing a land border with you is at or below 15% of their max troops. Once per player, until they recover above 20%. Silent for players you attacked in the last 15 seconds.",
        spawnReminder: "Three seconds before the spawn phase ends, whether or not you have chosen a spawn. Not in singleplayer or random-spawn games.",
        matchCountdown: "In a match with a time limit, a falling note at 5, 4, 3 and 2 seconds before time runs out, then a low octave on the last second. Preview plays the whole countdown.",
        enemyMissileSiloIncrease: "Tracks the highest individual silo total among connected human rivals, including allies outside your team. Each silo under construction counts as one level. In 1v1 and 2v2, each level added to the lead plays a separate chime. Ties and reconnects are silent.",
        chat: "Directed quick chat and emoji from other players. Nations are silent.",
        allianceRequest: "Incoming alliance requests. Requests from Nations are silent.",
        allianceRequestAccepted: "A player accepts your alliance request.",
        allianceRequestRejected: "A player rejects your alliance request.",
        allianceExpiringSoon: "The Alliance Request knock with a quieter echo, when an alliance is about to expire.",
        betrayed: "Alerts when another player betrays you. Your own betrayals are silent.",
        neighborBetrayal: "A shorter alert when a player sharing a land border with you betrays someone else.",
        neighborDisconnected: "Alerts when a player sharing a land border with you disconnects. Teammates and allies use Ally Disconnected instead.",
        boatArrival: "Your transport ship landed. Sunk and recalled ships are silent.",
        troopCapacityWarning:
          "Notifies when troop capacity reaches 65%. At this threshold, your troop income rate begins to decrease, making it an optimal time to expand territory or launch attacks.",
        troopCapacityCritical:
          "Notifies when troop capacity reaches 82%. At this threshold, your troop income rate is severely reduced, indicating you should expand territory or attack to avoid wasting potential troop growth.",
      };

      return SOUND_CATEGORIES.map(
        (category) => `
        <div class="ofio-audio-category">
          <div class="ofio-audio-category-title">${category.name}</div>
          ${category.sounds
            .map((sound) => {
              const tooltip = tooltipBySoundKey[sound.key];
              const tooltipAttr = tooltip ? ` title="${tooltip}"` : "";
              const control = sound.key === "canAffordFirstBuilds" ? `
              <label class="ofio-audio-inline-option" title="Play this alert only in ranked 1v1 and 2v2 matches"><input type="checkbox" id="ofio-first-builds-ranked-only" ${panelState.firstBuildsRankedOnly ? "checked" : ""}>Ranked only</label>` : sound.key !== "rivalMirvSoon" ? "" : `
              <input type="number" class="ofio-audio-percent" id="ofio-rival-mirv-percent" min="${RIVAL_MIRV_SOON_PERCENT.min}" max="${RIVAL_MIRV_SOON_PERCENT.max}" step="5" value="${panelState.rivalMirvSoonPercent}" title="Share of the MIRV price that sounds this alert" aria-label="Share of the MIRV price, in percent" /><span class="ofio-audio-percent-sign">%</span>`;
              return `
            <div class="ofio-audio-sound-row">
              <label class="ofio-audio-toggle-label"${tooltipAttr}>
                <input type="checkbox" class="ofio-audio-sound-toggle" data-sound="${sound.key}" ${panelState.sounds[sound.key] ? "checked" : ""} />
                <span>${sound.label}</span>${sound.gameAlert ? `
                <span class="ofio-audio-game-dup" title="${GAME_DUP_TOOLTIP}" aria-label="${GAME_DUP_TOOLTIP}" hidden>⚠️</span>` : ""}
              </label>${control}
              ${sound.variants ? sound.variants.map(([variant, name]) =>
                `<button type="button" class="ofio-audio-preview-btn" data-sound="${sound.key}" data-variant="${variant}" title="Preview: ${name}">▶ ${name}</button>`).join("") :
                `<button type="button" class="ofio-audio-preview-btn" data-sound="${sound.key}" title="Preview">▶</button>`}
            </div>
          `;
            })
            .join("")}
        </div>
      `,
      ).join("");
    };

    panel.innerHTML = `
      <style>
        #ofio-audio-panel {
          position: fixed;
          top: 64px;
          right: 4px;
          background: rgba(31, 41, 55, 0.8);
          border-radius: 8px;
          padding: 8px 12px 8px 18px;
          z-index: 10000;
          font-family: system-ui, -apple-system, sans-serif;
          font-size: 13px;
          color: #e5e7eb;
          backdrop-filter: blur(8px);
          display: flex;
          flex-direction: column;
          gap: 8px;
          box-sizing: border-box;
          min-width: 180px;
        }
        #ofio-audio-panel .ofio-audio-status {
          contain: inline-size;
        }
        #ofio-audio-panel.ofio-dragging {
          user-select: none;
          cursor: grabbing;
        }
        #ofio-audio-panel.ofio-minimized {
          min-width: auto;
          padding: 8px 12px 8px 18px;
        }
        #ofio-audio-panel.ofio-minimized .ofio-audio-header,
        #ofio-audio-panel.ofio-minimized .ofio-audio-status,
        #ofio-audio-panel.ofio-minimized .ofio-audio-settings {
          display: none !important;
        }
        #ofio-audio-panel .ofio-audio-minimized-view {
          display: none;
        }
        #ofio-audio-panel.ofio-minimized .ofio-audio-minimized-view {
          display: flex;
          align-items: center;
          justify-content: center;
        }
        #ofio-audio-panel .ofio-audio-restore-btn {
          background: transparent;
          border: none;
          font-size: 13px;
          cursor: pointer;
          padding: 2px 4px;
          opacity: 0.9;
          transition: opacity 0.15s, transform 0.15s;
        }
        #ofio-audio-panel .ofio-audio-restore-btn:hover {
          opacity: 1;
          transform: scale(1.1);
        }
        #ofio-audio-panel .ofio-audio-restore-btn.is-muted {
          opacity: 0.5;
        }
        #ofio-audio-panel .ofio-drag-handle {
          position: absolute;
          left: 0;
          top: 0;
          bottom: 0;
          width: 12px;
          cursor: grab;
          border-right: 1px solid rgba(75, 85, 99, 0.6);
        }
        #ofio-audio-panel .ofio-drag-handle::after {
          content: "";
          position: absolute;
          left: 3px;
          top: 50%;
          width: 4px;
          height: 16px;
          transform: translateY(-50%);
          border-radius: 999px;
          background: rgba(229, 231, 235, 0.6);
          box-shadow: 0 -6px 0 rgba(229, 231, 235, 0.6), 0 6px 0 rgba(229, 231, 235, 0.6);
        }
        #ofio-audio-panel .ofio-audio-header {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        #ofio-audio-panel .ofio-audio-title {
          display: flex;
          align-items: center;
          gap: 6px;
          font-weight: 600;
        }
        #ofio-audio-panel .ofio-audio-title input[type="checkbox"] {
          width: 16px;
          height: 16px;
          cursor: pointer;
        }
        #ofio-audio-panel .ofio-audio-controls {
          margin-left: auto;
          display: flex;
          align-items: center;
          gap: 6px;
        }
        #ofio-audio-panel .ofio-audio-btn {
          padding: 4px;
          border: 1px solid #4b5563;
          border-radius: 4px;
          background: #374151;
          color: #e5e7eb;
          font-size: 12px;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          width: 24px;
          height: 24px;
        }
        #ofio-audio-panel .ofio-audio-btn:hover {
          background: #4b5563;
        }
        #ofio-audio-panel .ofio-audio-btn.is-active {
          border-color: #7dd3fc;
          box-shadow: 0 0 0 1px rgba(125, 211, 252, 0.6);
        }
        #ofio-audio-panel .ofio-audio-volume {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        #ofio-audio-panel .ofio-audio-volume input[type="range"] {
          flex: 1;
          accent-color: #7dd3fc;
          -webkit-appearance: none;
          appearance: none;
          height: 4px;
          background: transparent;
        }
        #ofio-audio-panel .ofio-audio-volume input[type="range"]::-webkit-slider-runnable-track {
          height: 4px;
          background: #4b5563;
          border-radius: 999px;
        }
        #ofio-audio-panel .ofio-audio-volume input[type="range"]::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          width: 14px;
          height: 14px;
          margin-top: -5px;
          border-radius: 50%;
          background: #e5e7eb;
          border: 1px solid #9ca3af;
        }
        #ofio-audio-panel .ofio-audio-volume input[type="range"]::-moz-range-track {
          height: 4px;
          background: #4b5563;
          border-radius: 999px;
        }
        #ofio-audio-panel .ofio-audio-volume input[type="range"]::-moz-range-thumb {
          width: 14px;
          height: 14px;
          border-radius: 50%;
          background: #e5e7eb;
          border: 1px solid #9ca3af;
        }
        #ofio-audio-panel .ofio-audio-volume-value {
          min-width: 36px;
          text-align: right;
          font-variant-numeric: tabular-nums;
          font-size: 12px;
        }
        #ofio-audio-panel .ofio-audio-settings {
          display: none;
          flex-direction: column;
          gap: 8px;
          padding-top: 8px;
          border-top: 1px solid rgba(75, 85, 99, 0.6);
          max-height: 300px;
          overflow-y: auto;
        }
        #ofio-audio-panel .ofio-audio-settings.is-open {
          display: flex;
        }
        #ofio-audio-panel .ofio-audio-category {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        #ofio-audio-panel .ofio-audio-category-title {
          font-size: 11px;
          font-weight: 600;
          color: #9ca3af;
          text-transform: uppercase;
          letter-spacing: 0.5px;
        }
        #ofio-audio-panel .ofio-audio-sound-row {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 2px 0;
        }
        #ofio-audio-panel .ofio-audio-toggle-label {
          display: flex;
          align-items: center;
          gap: 6px;
          cursor: pointer;
          flex: 1;
        }
        #ofio-audio-panel .ofio-audio-toggle-label input[type="checkbox"] {
          width: 14px;
          height: 14px;
          cursor: pointer;
        }
        #ofio-audio-panel .ofio-audio-toggle-label span {
          font-size: 12px;
        }
        #ofio-audio-panel .ofio-audio-game-dup {
          font-size: 11px;
        }
        #ofio-audio-panel .ofio-audio-percent {
          width: 42px;
          padding: 1px 2px 1px 4px;
          border: 1px solid #4b5563;
          border-radius: 4px;
          background: #374151;
          color: #e5e7eb;
          font-size: 11px;
        }
        #ofio-audio-panel .ofio-audio-percent-sign {
          margin-left: -5px;
          font-size: 11px;
          color: #9ca3af;
        }
        #ofio-audio-panel .ofio-audio-inline-option {
          display: flex;
          align-items: center;
          gap: 4px;
          font-size: 11px;
          color: #9ca3af;
          white-space: nowrap;
          cursor: pointer;
        }
        #ofio-audio-panel .ofio-audio-inline-option input[type="checkbox"] {
          width: 14px;
          height: 14px;
          margin: 0;
          cursor: pointer;
        }
        #ofio-audio-panel .ofio-audio-preview-btn {
          padding: 2px 6px;
          border: 1px solid #4b5563;
          border-radius: 4px;
          background: #374151;
          color: #e5e7eb;
          font-size: 10px;
          cursor: pointer;
        }
        #ofio-audio-panel .ofio-audio-preview-btn:hover {
          background: #4b5563;
        }
      </style>
      <div class="ofio-drag-handle" title="Drag panel"></div>
      <div class="ofio-audio-minimized-view">
        <button type="button" class="ofio-audio-restore-btn" id="ofio-audio-restore" title="Expand Audio Panel">${panelState.enabled ? "🔊" : "🔇"}</button>
      </div>
      <div class="ofio-audio-header">
        <div class="ofio-audio-title">
          <input type="checkbox" id="ofio-audio-master-toggle" ${panelState.enabled ? "checked" : ""} title="Enable/Disable all sounds" />
          <span>🔊 Audio</span>
        </div>
        <div class="ofio-audio-controls">
          <button type="button" class="ofio-audio-btn" id="ofio-audio-minimize" title="Minimize">−</button>
          <button type="button" class="ofio-audio-btn" id="ofio-audio-settings-toggle" title="Settings">⚙</button>
        </div>
      </div>
      <div class="ofio-audio-status" id="ofio-audio-status" style="font-size:11px;color:#9ca3af" role="status">${statusText}</div>
      <div class="ofio-audio-settings" id="ofio-audio-settings">
        <div class="ofio-audio-volume">
          <span>🔉</span>
          <input type="range" id="ofio-audio-volume" min="0" max="100" value="${panelState.volume}" />
          <span class="ofio-audio-volume-value" id="ofio-audio-volume-value">${panelState.volume}%</span>
        </div>
        <div class="ofio-audio-category">
          <div class="ofio-audio-category-title">Built-in Sound Effects</div>
          <label class="ofio-audio-toggle-label"><input type="checkbox" id="ofio-filter-game-effects" ${panelState.filterGameEffects ? "checked" : ""}>Play selected game effects only</label>
          <details><summary>Choose effects</summary>
            <p>Set Master Volume and Sound Effects above zero in OpenFront to hear your choices.</p>
            ${[...gameEffects].map(([key, label]) => `<div class="ofio-audio-sound-row">
              <label class="ofio-audio-toggle-label"><input type="checkbox" data-game-effect="${key}" ${panelState.selectedGameEffects.has(key) ? "checked" : ""}>${label}</label>
              ${key === "conquered" ? `<label class="ofio-audio-inline-option" title="Play ka-ching instead of the battle cue. Works with the filter on or off."><input type="checkbox" id="ofio-human-conquest-ka-ching" aria-label="Play ka-ching when you conquer a human player" ${panelState.humanConquestKaChing ? "checked" : ""}>ka-ching</label>` : ""}
              <button type="button" class="ofio-audio-preview-btn" data-preview-effect="${key}" title="Preview ${label}" aria-label="Preview ${label}">▶</button>
            </div>`).join("")}
          </details>
        </div>
        ${generateSoundToggles()}
      </div>
    `;

    const appendPanel = () => {
      document.body.appendChild(panel);
      restorePanelPosition(panel);
      attachDragHandlers(panel);
      attachPanelEventListeners(panel);

      if (panelState.minimized) {
        panel.classList.add("ofio-minimized");
      }

      if (panelState.settingsOpen) {
        document.getElementById("ofio-audio-settings")?.classList.add("is-open");
        document.getElementById("ofio-audio-settings-toggle")?.classList.add("is-active");
      }
    };

    if (document.body) {
      appendPanel();
    } else {
      document.addEventListener("DOMContentLoaded", appendPanel, { once: true });
    }
  }

  // Always starts from the place the user chose, so a window that was briefly too small does not
  // move the panel for good. A panel that was never dragged keeps its CSS position.
  function restorePanelPosition(panel) {
    // A hidden panel measures as 0×0 and is placed when shown.
    if (!panelState.panelVisible) return;
    const saved = loadPanelPosition();
    if (!saved) return;
    const clamped = clampPanelPosition(panel, saved.x, saved.y);
    panel.style.left = `${clamped.x}px`;
    panel.style.top = `${clamped.y}px`;
    panel.style.right = "auto";
  }

  function attachDragHandlers(panel) {
    const handle = panel.querySelector(".ofio-drag-handle");
    if (!handle) return;

    let isDragging = false;
    let offsetX = 0;
    let offsetY = 0;

    const onMouseMove = (event) => {
      if (!isDragging) return;
      const nextX = event.clientX - offsetX;
      const nextY = event.clientY - offsetY;
      const clamped = clampPanelPosition(panel, nextX, nextY);
      panel.style.left = `${clamped.x}px`;
      panel.style.top = `${clamped.y}px`;
      panel.style.right = "auto";
    };

    const onMouseUp = () => {
      if (!isDragging) return;
      isDragging = false;
      panel.classList.remove("ofio-dragging");
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
      const rect = panel.getBoundingClientRect();
      savePanelPosition(rect.left, rect.top);
    };

    handle.addEventListener("mousedown", (event) => {
      if (event.button !== 0) return;
      const rect = panel.getBoundingClientRect();
      offsetX = event.clientX - rect.left;
      offsetY = event.clientY - rect.top;
      panel.style.left = `${rect.left}px`;
      panel.style.top = `${rect.top}px`;
      panel.style.right = "auto";
      isDragging = true;
      panel.classList.add("ofio-dragging");
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
      event.preventDefault();
    });

    window.addEventListener("resize", () => restorePanelPosition(panel));
  }

  function attachPanelEventListeners(panel) {
    const masterToggle = document.getElementById("ofio-audio-master-toggle");
    const volumeSlider = document.getElementById("ofio-audio-volume");
    const volumeValue = document.getElementById("ofio-audio-volume-value");
    const minimizeBtn = document.getElementById("ofio-audio-minimize");
    const settingsToggle = document.getElementById("ofio-audio-settings-toggle");
    const settingsSection = document.getElementById("ofio-audio-settings");

    const restoreBtn = document.getElementById("ofio-audio-restore");

    masterToggle?.addEventListener("change", (e) => {
      panelState.enabled = e.target.checked;
      if (restoreBtn) {
        restoreBtn.textContent = panelState.enabled ? "🔊" : "🔇";
        restoreBtn.classList.toggle("is-muted", !panelState.enabled);
      }
      saveSettings();
    });

    restoreBtn?.addEventListener("click", () => {
      panelState.minimized = false;
      panel.classList.remove("ofio-minimized");
      saveSettings();
    });

    volumeSlider?.addEventListener("input", (e) => {
      panelState.volume = parseInt(e.target.value, 10);
      if (volumeValue) volumeValue.textContent = `${panelState.volume}%`;
      saveSettings();
    });

    minimizeBtn?.addEventListener("click", () => {
      panelState.minimized = !panelState.minimized;
      panel.classList.toggle("ofio-minimized", panelState.minimized);
      saveSettings();
    });

    settingsToggle?.addEventListener("click", () => {
      panelState.settingsOpen = !panelState.settingsOpen;
      settingsSection?.classList.toggle("is-open", panelState.settingsOpen);
      settingsToggle.classList.toggle("is-active", panelState.settingsOpen);
      saveSettings();
    });

    panel.querySelector("#ofio-filter-game-effects").addEventListener("change", (event) => {
      panelState.filterGameEffects = event.target.checked;
      syncGameEffectFilter(findGame());
      saveSettings();
    });
    panel.querySelector("#ofio-human-conquest-ka-ching").addEventListener("change", (event) => {
      panelState.humanConquestKaChing = event.target.checked;
      syncGameEffectFilter(findGame());
      saveSettings();
    });
    panel.querySelectorAll("[data-game-effect]").forEach((input) => {
      input.addEventListener("change", () => {
        const key = input.dataset.gameEffect;
        if (input.checked) panelState.selectedGameEffects.add(key);
        else panelState.selectedGameEffects.delete(key);
        saveSettings();
      });
    });

    panel.querySelectorAll(".ofio-audio-sound-toggle").forEach((toggle) => {
      toggle.addEventListener("change", (e) => {
        const soundKey = e.target.dataset.sound;
        if (soundKey && panelState.sounds.hasOwnProperty(soundKey)) {
          if (GAME_ALERT_SOUNDS.has(soundKey)) {
            const gameAudible = gameAlertsAudible();
            const next = nextSoundState(soundKey, gameAudible);
            panelState.sounds[soundKey] = next !== "off";
            if (next === "on") panelState.withGameAlert.add(soundKey);
            else panelState.withGameAlert.delete(soundKey);
            showSoundState(toggle, gameAudible);
          } else {
            panelState.sounds[soundKey] = e.target.checked;
          }
          saveSettings();
        }
      });
    });
    shownGameAudible = null;
    refreshGameAlertBoxes();

    panel.querySelector("#ofio-rival-mirv-percent")?.addEventListener("change", (event) => {
      panelState.rivalMirvSoonPercent = clampRivalMirvSoonPercent(event.target.value);
      event.target.value = panelState.rivalMirvSoonPercent;
      saveSettings();
    });

    panel.querySelector("#ofio-first-builds-ranked-only")?.addEventListener("change", (event) => {
      panelState.firstBuildsRankedOnly = event.target.checked;
      saveSettings();
    });

    panel.querySelectorAll(".ofio-audio-preview-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const effect = btn.dataset.previewEffect;
        if (effect === "conquered" && panelState.humanConquestKaChing) return previewGameEffect("ka-ching");
        if (effect) return previewGameEffect(effect);
        const soundKey = btn.dataset.sound;
        if (soundKey && SOUNDS[soundKey]) {
          SOUNDS[soundKey](btn.dataset.variant);
        }
      });
    });
  }

  function unlockAudio() {
    try {
      const context = getAudioContext();
      if (context.state !== "running") void context.resume().then(flushSounds).catch(() => {});
    } catch (_) {}
  }

  let gamePoll;
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    gamePreview?.pause();
    syncGameEffectFilter(null);
    resetNotificationState();
    clearInterval(gamePoll);
    restoreGameUpdate?.();
    restoreGameUpdate = null;
    activeGame = null;
    document.removeEventListener("pointerdown", unlockAudio, true);
    document.removeEventListener("keydown", unlockAudio, true);
    if (menuCommandId !== null && typeof GM_unregisterMenuCommand === "function") {
      try {
        GM_unregisterMenuCommand(menuCommandId);
      } catch (_) {}
    }
    document.getElementById("ofio-audio-panel")?.remove();
    if (audioContext) void audioContext.close().catch(() => {});
    delete pageWindow.OpenFrontAudioNotifications;
  }

  loadSettings();
  createPanel();
  applyPanelVisibility();
  registerMenuCommand();
  document.addEventListener("pointerdown", unlockAudio, true);
  document.addEventListener("keydown", unlockAudio, true);
  pageWindow.OpenFrontAudioNotifications = {
    status: () => ({
      connected: !!activeGame,
      gameID: activeGame?.gameID?.() ?? null,
      message: statusText,
      enabled: panelState.enabled,
      volume: panelState.volume,
      audioState: audioContext?.state ?? "locked",
    }),
    destroy,
  };
  gamePoll = setInterval(refreshGame, 250);
  refreshGame();
})();
