const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const source = fs.readFileSync(path.join(__dirname, "../openfront-audio-notifications.user.js"), "utf8");
const code = source.replace("  loadSettings();\n  createPanel();", `
  window.__audioTest = { SOUNDS, GameUpdateType, UnitType, MessageType, PlayerType };
  loadSettings();
  createPanel();`);
assert.notEqual(code, source, "test hook must be injected");

const flushAsync = () => new Promise((resolve) => setImmediate(resolve));

// Default troop counts avoid triggering capacity and weak-neighbor alerts.
function player(id, smallID, options = {}) {
  return {
    data: {
      id, smallID, type: "HUMAN", alive: true, spawned: true, troops: 50, alliances: [], units: [],
      incomingAttacks: [], outgoingAttacks: [], gold: 0,
      prices: { City: 125_000, "Hydrogen Bomb": 5_000_000, MIRV: 25_000_000, "Missile Silo": 1_000_000 },
      priceQueries: 0, ...options,
    },
    gold() { return BigInt(this.data.gold); },
    inDoomsdayClock() { return this.data.doomsdayTicks !== undefined; },
    doomsdayClockTicks() { return this.data.doomsdayTicks ?? 0; },
    async buildables(tile, units) {
      this.data.priceQueries++;
      return units.map((type) => ({ type, cost: BigInt(this.data.prices[type]), canBuild: false }));
    },
    id() { return this.data.id; },
    smallID() { return this.data.smallID; },
    type() { return this.data.type; },
    isAlive() { return this.data.alive; },
    hasSpawned() { return this.data.spawned; },
    troops() { return this.data.troops; },
    incomingAttacks() { return this.data.incomingAttacks; },
    outgoingAttacks() { return this.data.outgoingAttacks; },
    alliances() { return this.data.alliances; },
    isDisconnected() { return this.data.disconnected ?? false; },
    isTraitor() { return this.data.traitor ?? false; },
    isOnSameTeam(other) { return this.data.team !== undefined && this.data.team === other?.data.team; },
    isFriendly(other) { return this.isOnSameTeam(other) || this.data.alliances.some((a) => a.other === other.id()); },
    units(type) { return this.data.units.filter((u) => u.type() === type); },
    async borderTiles() { return { borderTiles: new Set(this.data.borderTiles ?? []) }; },
  };
}

function makeGame(players, options = {}) {
  const units = new Map();
  return {
    tick: 1000, spawn: false, replay: false, catchingUp: false, nativeCalls: 0,
    elapsed: 0, maxTimerValue: null, spawnTurns: 300, randomSpawn: false, spectator: false, gameType: "Public",
    disabledUnits: [], rankedType: undefined,
    elapsedGameSeconds() { return this.elapsed; },
    tileOwners: options.tileOwners ?? [],
    myPlayer: () => players[0],
    players: () => players,
    player(id) {
      const found = players.find((p) => p.id() === id);
      if (!found) throw new Error(`player id ${id} not found`);
      return found;
    },
    playerBySmallID(id) {
      const found = players.find((p) => p.smallID() === id);
      if (!found) throw new Error(`small id ${id} not found`);
      return found;
    },
    unit: (id) => units.get(id),
    ticks() { return this.tick; },
    inSpawnPhase() { return this.spawn; },
    isCatchingUp() { return this.catchingUp; },
    gameID: () => "game-1",
    isLand: () => true,
    ownerID(tile) { return this.tileOwners[tile] ?? 0; },
    neighbors: (tile) => [tile - 1, tile + 1],
    config() {
      const game = this;
      return {
        isReplay: () => game.replay,
        allianceExtensionPromptOffset: () => 300,
        maxTroops: () => 100,
        numSpawnPhaseTurns: () => game.spawnTurns,
        isRandomSpawn: () => game.randomSpawn,
        isIntentionalSpectator: () => game.spectator,
        isUnitDisabled: (type) => game.disabledUnits.includes(type),
        doomsdayClockConfig: () => ({ enabled: true, warnSeconds: 30 }),
        gameConfig: () => ({ maxTimerValue: game.maxTimerValue, gameType: game.gameType, rankedType: game.rankedType }),
      };
    },
    update(data) {
      this.nativeCalls++;
      for (const u of data.updates?.[1] ?? []) {
        units.set(u.id, { type: () => u.unitType, owner: () => players.find((p) => p.smallID() === u.ownerID) });
      }
      return "native-result";
    },
  };
}

// Sounds that ship off; the harness turns them on unless a test asks for the defaults.
const OFF_BY_DEFAULT = [
  "landAttack", "enemyMissileSiloIncrease", "rivalMirvSoon", "rivalMirvReady",
  "allyTargetRequest", "canAffordHydrogen",
];

function harness(t, { recordSounds = true, audioState = "running", savedSettings, defaults = false, gameSettings = {}, roster } = {}) {
  if (!defaults) {
    const on = Object.fromEntries(OFF_BY_DEFAULT.map((key) => [key, true]));
    savedSettings = { ...savedSettings, sounds: { ...on, ...savedSettings?.sounds } };
  }
  const dom = new JSDOM("<control-panel></control-panel>", { url: "https://openfront.io/", runScripts: "outside-only" });
  const w = dom.window;
  let now = 100000;
  w.Date.now = () => now;
  const intervals = new Set();
  w.setInterval = (callback) => { intervals.add(callback); return callback; };
  w.clearInterval = (callback) => intervals.delete(callback);
  const warnings = [];
  w.console.warn = (...args) => warnings.push(args);
  const tones = [];
  const param = () => ({ setValueAtTime() {}, exponentialRampToValueAtTime() {} });
  w.AudioContext = class {
    constructor() { this.state = audioState; this.currentTime = 0; this.sampleRate = 8000; }
    createOscillator() {
      const tone = {};
      return {
        frequency: {
          setValueAtTime(hz) { tone.hz = hz; },
          exponentialRampToValueAtTime(hz) { tone.endHz = hz; },
        },
        connect() {},
        start(time) { tone.type = this.type; tone.start = time; tones.push(tone); },
        stop(time) { tone.stop = time; },
      };
    }
    createGain() { return { gain: param(), connect() {} }; }
    createBuffer(channels, length) { return { getChannelData: () => new Float32Array(length) }; }
    createBufferSource() { return { connect() {}, start() {}, stop() {} }; }
    createBiquadFilter() { return { frequency: param(), connect() {} }; }
    createConvolver() { return { connect() {} }; }
    async resume() { this.state = "running"; }
    async close() { this.state = "closed"; }
  };
  const me = player("me", 1, { borderTiles: [1] });
  const enemy = player("enemy", 2);
  const other = player("other", 3);
  const players = roster?.(me, enemy, other) ?? [me, enemy, other];
  // The enemy starts between us and the third player.
  const game = makeGame(players, { tileOwners: [0, 1, 2, 3] });
  const originalUpdate = game.update;
  w.document.querySelector("control-panel").game = game;
  if (savedSettings) w.localStorage.setItem("ofio-audio-notifications-settings", JSON.stringify(savedSettings));
  for (const [key, value] of Object.entries(gameSettings)) w.localStorage.setItem(key, value);
  const menu = {};
  w.GM_registerMenuCommand = (label, run) => Object.assign(menu, { label, run });
  w.GM_unregisterMenuCommand = () => {};
  w.eval(recordSounds ? code : source);
  const api = w.__audioTest;
  const heard = [];
  if (recordSounds) for (const key of Object.keys(api.SOUNDS)) api.SOUNDS[key] = () => heard.push(key);
  t.after(() => {
    w.OpenFrontAudioNotifications?.destroy();
    dom.window.close();
  });
  const h = {
    w, api, menu, game, me, enemy, other, players, tones, heard, warnings, originalUpdate,
    advance: (ms) => { now += ms; },
    update: (updates = {}) => game.update({ updates }),
    poll: () => intervals.forEach((callback) => callback()),
  };
  // Establish alert baselines before injecting events.
  h.update();
  return h;
}

const incoming = (messageType, unitID, playerID = 1) => ({ type: 14, messageType, unitID, playerID });
const unit = (id, unitType, rest = {}) => ({ type: 1, id, unitType, ownerID: 1, isActive: true, ...rest });
const silo = (level = 1, underConstruction = false) => ({
  type: () => "Missile Silo", level: () => level, isUnderConstruction: () => underConstruction, isActive: () => true,
});

function readEnum(file, name) {
  const text = fs.readFileSync(file, "utf8");
  const body = text.match(new RegExp(`export enum ${name} \\{([^}]*)\\}`))?.[1];
  assert.ok(body, `${name} not found in ${file}`);
  const values = {};
  let next = 0;
  for (const line of body.replace(/\/\/.*$/gm, "").split(",")) {
    const match = line.trim().match(/^(\w+)(?:\s*=\s*(.+))?$/);
    if (!match) continue;
    if (match[2] === undefined) values[match[1]] = next++;
    else if (/^\d+$/.test(match[2])) next = (values[match[1]] = Number(match[2])) + 1;
    else values[match[1]] = JSON.parse(match[2]);
  }
  return values;
}

test("enum copies match the OpenFront engine source", (t) => {
  const engineApi = path.join(__dirname, "../../../packages/engine-api/src/game");
  if (!fs.existsSync(engineApi)) return t.skip("OpenFront checkout not found");
  const h = harness(t);
  const sources = {
    GameUpdateType: path.join(engineApi, "GameUpdates.ts"),
    UnitType: path.join(engineApi, "GameTypes.ts"),
    MessageType: path.join(engineApi, "GameTypes.ts"),
    PlayerType: path.join(engineApi, "GameTypes.ts"),
  };
  for (const [name, file] of Object.entries(sources)) {
    const upstream = readEnum(file, name);
    for (const [key, value] of Object.entries(h.api[name])) {
      assert.equal(value, upstream[key], `${name}.${key}`);
    }
  }
});

test("every configurable sound previews, even with alerts off; volume 0 is silent", (t) => {
  const h = harness(t, { recordSounds: false });
  const doc = h.w.document;
  doc.querySelector("#ofio-audio-master-toggle").click();
  // Indeterminate boxes need two clicks to turn off.
  for (const toggle of doc.querySelectorAll("input[data-sound]:checked")) {
    while (toggle.checked) toggle.click();
  }
  const saved = JSON.parse(h.w.localStorage.getItem("ofio-audio-notifications-settings"));
  assert.equal(saved.enabled, false);
  assert.ok(Object.values(saved.sounds).every((enabled) => !enabled));
  const buttons = [...doc.querySelectorAll("button[data-sound]")];
  assert.deepEqual(new Set(buttons.map((b) => b.dataset.sound)), new Set(Object.keys(saved.sounds)));
  for (const button of buttons) {
    const before = h.tones.length;
    button.click();
    assert.ok(h.tones.length > before, button.dataset.sound);
  }
  const volume = doc.querySelector("#ofio-audio-volume");
  volume.value = "0";
  volume.dispatchEvent(new h.w.Event("input"));
  const before = h.tones.length;
  buttons[0].click();
  assert.equal(h.tones.length, before);
  assert.deepEqual(h.warnings, []);
});

test("threats map to OpenFront message types, sound together and deduplicate unit IDs", (t) => {
  const h = harness(t);
  // Message type 6 is a detonation.
  h.update({ 14: [incoming(6, 98), incoming(4, 99, 2)] });
  assert.deepEqual(h.heard, []);
  const events = [4, 5, 7, 8].map((type, i) => incoming(type, i));
  assert.equal(h.update({ 14: events }), "native-result");
  assert.deepEqual(h.heard, ["mirv", "nuke", "hydrogenBomb", "navalInvasion"]);
  h.advance(1000);
  h.update({ 14: events });
  assert.equal(h.heard.length, 4);
});

test("naval invasion is silent for a tribe's boat and sounds for a human's or a Nation's", (t) => {
  const h = harness(t);
  const boat = (id, ownerID) => unit(id, "Transport", { ownerID, pos: 5, targetTile: 9 });
  h.enemy.data.type = "BOT";
  h.update({ 1: [boat(10, 2)], 14: [incoming(8, 10)] });
  assert.deepEqual(h.heard, []);
  h.advance(1000);
  h.update({ 1: [boat(11, 2)] });
  h.update({ 14: [incoming(8, 11)] });
  assert.deepEqual(h.heard, []);
  h.other.data.type = "NATION";
  h.update({ 1: [boat(12, 3)], 14: [incoming(8, 12)] });
  assert.deepEqual(h.heard, ["navalInvasion"]);
  h.enemy.data.type = "HUMAN";
  h.advance(1000);
  h.update({ 1: [boat(13, 2)], 14: [incoming(8, 13)] });
  assert.deepEqual(h.heard, ["navalInvasion", "navalInvasion"]);
  h.other.data.type = "BOT";
  h.advance(1000);
  h.update({ 1: [boat(14, 3), boat(15, 2)], 14: [incoming(8, 14), incoming(8, 15)] });
  assert.equal(h.heard.length, 3);
  h.advance(1000);
  h.update({ 1: [unit(16, "Atom Bomb", { ownerID: 3 })], 14: [incoming(5, 16)] });
  assert.deepEqual(h.heard.slice(3), ["nuke"]);
  assert.deepEqual(h.warnings, []);
});

test("the last five seconds sound once each, hold while paused, and require a time limit", (t) => {
  const h = harness(t);
  h.game.maxTimerValue = 10;
  const at = (elapsed, expected = []) => {
    h.game.elapsed = elapsed;
    h.advance(100);
    h.update();
    assert.deepEqual(h.heard.splice(0), expected, `elapsed ${elapsed}`);
  };
  at(593.9);
  at(594.9);
  for (let second = 595; second < 600; second++) {
    at(second, ["matchCountdown"]);
    for (let tenth = 1; tenth < 10; tenth++) at(second + tenth / 10);
    if (second === 598) {
      for (let paused = 0; paused < 30; paused++) at(598.9);
    }
  }
  at(600);
  at(600.5);

  const untimed = harness(t);
  for (const elapsed of [55, 56, 57, 58, 59, 595, 596, 597, 598, 599]) {
    untimed.game.elapsed = elapsed;
    untimed.advance(1000);
    untimed.update();
  }
  assert.deepEqual(untimed.heard, []);
});

test("each countdown second plays its note of the preview at once, and the note ends within that second", (t) => {
  const h = harness(t, { recordSounds: false });
  h.game.maxTimerValue = 1;
  for (const elapsed of [55, 56, 57, 58, 59]) { h.game.elapsed = elapsed; h.advance(1000); h.update(); }
  const live = h.tones.splice(0);
  assert.ok(live.every(({ start, stop }) => start === 0 && stop > start && stop < 1));
  h.w.document.querySelector('.ofio-audio-preview-btn[data-sound="matchCountdown"]').click();
  const preview = h.tones.splice(0);
  assert.deepEqual([...new Set(preview.map((tone) => tone.start))], [0, 1, 2, 3, 4], "the preview plays one note per second");
  assert.deepEqual(live.map((tone) => tone.hz), preview.map((tone) => tone.hz), "the game plays the previewed notes in order");
});

test("final countdown stops once a winner is declared and is not played late", async (t) => {
  const h = harness(t);
  h.game.maxTimerValue = 1;
  h.game.elapsed = 57;
  h.update();
  assert.deepEqual(h.heard, ["matchCountdown"]);
  h.game.elapsed = 58;
  h.advance(1000);
  h.update({ 12: [{ type: 12, winner: ["player", 2] }] });
  h.game.elapsed = 59;
  h.advance(1000);
  h.update();
  assert.equal(h.heard.length, 1);

  const locked = harness(t, { audioState: "suspended" });
  locked.game.maxTimerValue = 1;
  locked.game.elapsed = 57;
  locked.update();
  locked.advance(1000);
  locked.w.document.dispatchEvent(new locked.w.Event("pointerdown"));
  await flushAsync();
  assert.deepEqual(locked.heard, []);
});

test("repeated alerts during a cooldown play once when it expires", (t) => {
  const h = harness(t);
  h.update({ 14: [incoming(5, 1)] });
  h.advance(100);
  h.update({ 14: [incoming(5, 2), incoming(5, 3)] });
  assert.deepEqual(h.heard, ["nuke"]);
  h.advance(400);
  h.poll();
  assert.deepEqual(h.heard, ["nuke", "nuke"]);
  h.advance(1000);
  h.poll();
  assert.deepEqual(h.heard, ["nuke", "nuke"]);
});

test("alliance requests and replies can sound together, and requests from Nations are silent", (t) => {
  const h = harness(t);
  h.update({
    5: [{ recipientID: 1, requestorID: 2 }],
    6: [{ request: { requestorID: 1, recipientID: 3 }, accepted: true }, { request: { requestorID: 1, recipientID: 2 }, accepted: false }],
  });
  assert.deepEqual(h.heard, ["allianceRequest", "allianceRequestAccepted", "allianceRequestRejected"]);
  h.other.data.type = "NATION";
  h.advance(1000);
  h.update({ 5: [{ recipientID: 1, requestorID: 3 }] });
  assert.equal(h.heard.length, 3);
});

test("quick chat and emoji sound for humans, not for Nations or our own messages", (t) => {
  const h = harness(t);
  h.other.data.type = "NATION";
  h.update({
    4: [{ playerID: 1, isFrom: true, recipient: "other" }, { playerID: 1, isFrom: false, recipient: "enemy" }],
    11: [{ emoji: { recipientID: 1, senderID: 1 } }, { emoji: { recipientID: 1, senderID: 3 } }],
  });
  assert.deepEqual(h.heard, []);
  h.update({ 4: [{ playerID: 1, isFrom: true, recipient: "enemy" }] });
  h.advance(1000);
  h.update({ 11: [{ emoji: { recipientID: 1, senderID: 2 } }] });
  assert.deepEqual(h.heard, ["chat", "chat"]);
});

function playGameAlertEvents(h) {
  h.me.data.alliances = [{ id: 7, other: "other", expiresAt: h.game.tick + 299 }];
  h.update({
    4: [{ playerID: 1, isFrom: true, recipient: "enemy" }],
    5: [{ recipientID: 1, requestorID: 2 }],
    6: [{ request: { requestorID: 1, recipientID: 3 }, accepted: true }, { request: { requestorID: 1, recipientID: 2 }, accepted: false }],
    7: [{ traitorID: 3, betrayedID: 1 }],
    14: [incoming(4, 1), incoming(5, 2), incoming(7, 3), incoming(8, 4)],
  });
}
const GAME_ALERT_KEYS = [
  "mirv", "nuke", "hydrogenBomb", "chat", "allianceRequest",
  "allianceRequestAccepted", "allianceRequestRejected", "allianceExpiringSoon", "betrayed",
];

test("userscript cues play when OpenFront's Master or Alerts volume is zero", (t) => {
  for (const gameSettings of [
    {}, // Web Master defaults to zero without saved volumes.
    { "settings.audio.master": "0.5", "settings.audio.alerts": "0" },
    { "settings.audio.master": "0" },
    { "settings.soundEffectsVolume": "0" }, // Legacy Alerts volume fallback.
  ]) {
    const h = harness(t, { gameSettings });
    playGameAlertEvents(h);
    assert.deepEqual(new Set(h.heard), new Set([...GAME_ALERT_KEYS, "navalInvasion"]), JSON.stringify(gameSettings));
  }
});

test("audible built-in alerts suppress duplicate userscript cues", (t) => {
  for (const [gameSettings, desktop] of [
    [{ "settings.audio.master": "0.5" }, false],
    [{ "settings.backgroundMusicVolume": "0.3" }, false], // A saved volume makes web Master default above zero.
    [{}, true], // Desktop defaults to audible.
  ]) {
    const h = harness(t, { gameSettings });
    if (desktop) h.w.openfrontDesktop = {};
    playGameAlertEvents(h);
    // OpenFront has no naval warning audio.
    assert.deepEqual(h.heard, ["navalInvasion"], JSON.stringify(gameSettings));
  }
});

test("with built-in alerts audible, checkboxes cycle from indeterminate to always on to off", (t) => {
  const audible = { "settings.audio.master": "0.5" };
  const h = harness(t, { gameSettings: audible, savedSettings: { withGameAlert: ["nuke", "landAttack"] } });
  const doc = h.w.document;
  const box = (key) => doc.querySelector(`input[data-sound="${key}"]`);
  const warned = (key) => !box(key).closest("label").querySelector(".ofio-audio-game-dup").hidden;
  const mixed = [...doc.querySelectorAll("input[data-sound]")].filter((input) => input.indeterminate);
  assert.deepEqual(new Set(mixed.map((input) => input.dataset.sound)), new Set(GAME_ALERT_KEYS.filter((key) => key !== "nuke")));
  assert.equal(doc.querySelectorAll(".ofio-audio-game-dup").length, GAME_ALERT_KEYS.length);
  assert.ok(warned("mirv") && !warned("nuke"));
  assert.ok(box("nuke").checked && !box("nuke").indeterminate);
  playGameAlertEvents(h);
  assert.deepEqual(h.heard, ["nuke", "navalInvasion"]);

  const saved = () => JSON.parse(h.w.localStorage.getItem("ofio-audio-notifications-settings"));
  box("betrayed").click();
  assert.ok(box("betrayed").checked && !box("betrayed").indeterminate && !warned("betrayed"));
  assert.deepEqual(saved().withGameAlert, ["nuke", "betrayed"]);
  h.advance(1000);
  h.update({ 7: [{ traitorID: 2, betrayedID: 1 }] });
  assert.deepEqual(h.heard.slice(2), ["betrayed"]);

  box("betrayed").click();
  assert.ok(!box("betrayed").checked && !box("betrayed").indeterminate && !warned("betrayed"));
  assert.equal(saved().sounds.betrayed, false);
  box("betrayed").click();
  assert.ok(box("betrayed").indeterminate && warned("betrayed"));
  assert.equal(saved().sounds.betrayed, true);
  assert.deepEqual(saved().withGameAlert, ["nuke"]);

  box("navalInvasion").click();
  assert.ok(!box("navalInvasion").checked && !box("navalInvasion").indeterminate);

  const fresh = harness(t, { gameSettings: audible, defaults: true });
  const freshMixed = [...fresh.w.document.querySelectorAll("input[data-sound]")].filter((input) => input.indeterminate);
  assert.equal(freshMixed.length, GAME_ALERT_KEYS.length);
});

test("alert checkboxes follow OpenFront's Alerts volume", (t) => {
  const h = harness(t, { defaults: true, gameSettings: { "settings.audio.master": "1", "settings.audio.alerts": "0" } });
  const doc = h.w.document;
  const box = (key) => doc.querySelector(`input[data-sound="${key}"]`);
  const warned = (key) => !box(key).closest("label").querySelector(".ofio-audio-game-dup").hidden;
  for (const key of GAME_ALERT_KEYS) {
    assert.ok(box(key).checked && !box(key).indeterminate && !warned(key), key);
  }
  box("chat").click();
  assert.ok(!box("chat").checked && !box("chat").indeterminate);
  box("chat").click();
  assert.ok(box("chat").checked && !box("chat").indeterminate && !warned("chat"));
  assert.deepEqual(JSON.parse(h.w.localStorage.getItem("ofio-audio-notifications-settings")).withGameAlert, []);

  h.w.localStorage.setItem("settings.audio.alerts", "0.6");
  h.poll();
  assert.ok(box("chat").indeterminate && warned("chat"));
  h.w.localStorage.setItem("settings.audio.alerts", "0");
  h.poll();
  assert.ok(box("chat").checked && !box("chat").indeterminate && !warned("chat"));
});

test("live mixer audibility takes priority over saved settings", (t) => {
  for (const [volume, expected] of [[0.4, ["nuke"]], [0, ["nuke"]], [0.4, []]]) {
    const h = harness(t, { gameSettings: { "settings.audio.master": "1" } });
    const audible = expected.length === 0;
    h.w.OpenFrontAPI = { soundManager: { mixer: { isAudible: () => audible, volumeFor: () => volume } } };
    h.update({ 14: [incoming(5, 1)] });
    assert.deepEqual(h.heard, expected);
  }
});

test("userscript cues play when OpenFront mutes Alerts in the background", (t) => {
  const muted = { "settings.audio.master": "1", "settings.audio.muteOnBlur": "true", "settings.audio.alertsWhenUnfocused": "false" };
  for (const [gameSettings, focused, expected] of [
    [muted, false, ["nuke"]],
    [muted, true, []],
    [{ ...muted, "settings.audio.alertsWhenUnfocused": "true" }, false, []],
    [{ ...muted, "settings.audio.muteOnBlur": "false" }, false, []],
  ]) {
    const h = harness(t, { gameSettings });
    h.w.document.hasFocus = () => focused;
    Object.defineProperty(h.w.document, "hidden", { configurable: true, get: () => !focused });
    h.update({ 14: [incoming(5, 1)] });
    assert.deepEqual(h.heard, expected, JSON.stringify({ gameSettings, focused }));
  }
});

test("userscript cues still play for emoji with Emojis off and requests from current allies", (t) => {
  const h = harness(t, { gameSettings: { "settings.audio.master": "1", "settings.emojis": "false" } });
  h.enemy.isAlliedWith = (other) => other === h.me;
  h.update({ 5: [{ recipientID: 1, requestorID: 2 }], 11: [{ emoji: { recipientID: 1, senderID: 3 } }] });
  assert.deepEqual(h.heard, ["chat", "allianceRequest"]);
  h.advance(1000);
  h.update({ 4: [{ playerID: 1, isFrom: true, recipient: "other" }], 11: [{ emoji: { recipientID: 1, senderID: 3 } }] });
  assert.deepEqual(h.heard, ["chat", "allianceRequest"]);
});

test("alliance expiry warns once per expiry tick for a given partner ID", (t) => {
  const h = harness(t);
  h.me.data.alliances = [{ id: 7, other: "enemy", expiresAt: h.game.tick + 299 }];
  h.update();
  h.advance(2000);
  h.update();
  assert.deepEqual(h.heard, ["allianceExpiringSoon"]);
  h.me.data.alliances = [{ id: 7, other: "enemy", expiresAt: h.game.tick + 250 }];
  h.update();
  assert.deepEqual(h.heard, ["allianceExpiringSoon", "allianceExpiringSoon"]);
  assert.deepEqual(h.warnings, []);
});

test("betrayal alerts distinguish a break against us from a land neighbor's break with someone else", async (t) => {
  const h = harness(t);
  h.update({ 7: [{ traitorID: 3, betrayedID: 1 }, { traitorID: 3, betrayedID: 2 }] });
  await flushAsync();
  assert.deepEqual(h.heard, ["betrayed"]);
  h.advance(600);
  h.update({ 7: [{ traitorID: 2, betrayedID: 3 }] });
  await flushAsync();
  assert.deepEqual(h.heard, ["betrayed", "neighborBetrayal"]);
  h.advance(600);
  h.update({ 7: [{ traitorID: 1, betrayedID: 2 }] });
  await flushAsync();
  assert.equal(h.heard.length, 2);
});

test("breaking an alliance with a traitor or a disconnected player is not a betrayal", async (t) => {
  const h = harness(t);
  h.me.data.traitor = true;
  h.update({ 7: [{ traitorID: 3, betrayedID: 1 }] });
  h.me.data.traitor = false;
  h.other.data.disconnected = true;
  h.advance(600);
  h.update({ 7: [{ traitorID: 2, betrayedID: 3 }] });
  await flushAsync();
  assert.deepEqual(h.heard, []);
});

test("boat arrival sounds for a landing only, not for sunk, recalled or moving boats", (t) => {
  const h = harness(t);
  h.update({ 1: [
    unit(1, "Transport", { pos: 5, targetTile: 9 }),
    unit(2, "Transport", { isActive: false, pos: 5, targetTile: 9 }),
    unit(3, "Transport", { isActive: false, pos: 9, targetTile: 9, transportShipState: { isRetreating: true } }),
    unit(4, "Transport", { isActive: false, pos: 9, targetTile: 9, ownerID: 2 }),
  ] });
  assert.deepEqual(h.heard, []);
  h.update({ 1: [unit(5, "Transport", { isActive: false, pos: 9, targetTile: 9, transportShipState: { isRetreating: false } })] });
  assert.deepEqual(h.heard, ["boatArrival"]);
});

test("neighbor disconnect spaces the ally disconnect notes farther apart", (t) => {
  const h = harness(t, { recordSounds: false });
  const preview = (key) => {
    h.w.document.querySelector(`button[data-sound="${key}"]`).click();
    return h.tones.splice(0);
  };
  const ally = preview("allyDisconnected");
  assert.deepEqual(ally.map(({ hz }) => hz), [660, 520, 390]);
  assert.deepEqual(ally.map(({ start }) => start), [0, 0.14, 0.28]);
  const neighbor = preview("neighborDisconnected");
  assert.deepEqual(neighbor.map(({ start }) => Math.round(start * 1000) / 1000), [0, 0.19, 0.38]);
  assert.deepEqual(neighbor.map(({ type, hz, endHz, start, stop }) => ({ type, hz, endHz, length: stop - start })),
    ally.map(({ type, hz, endHz, start, stop }) => ({ type, hz, endHz, length: stop - start })));
});

test("lifting an embargo reverses the order of the two notes and the click", (t) => {
  const h = harness(t, { recordSounds: false });
  const preview = (key) => {
    h.w.document.querySelector(`button[data-sound="${key}"]`).click();
    return h.tones.splice(0);
  };
  const notes = (tones) => tones.filter((tone) => tone.type === "triangle" && tone.hz > 200).map(({ hz }) => hz);
  const latch = (tones) => tones.find((tone) => tone.type === "square");
  const embargo = preview("embargo");
  const lifted = preview("embargoLifted");
  assert.deepEqual(notes(embargo), [659, 440]);
  assert.deepEqual(notes(lifted), [440, 659]);
  assert.equal(latch(embargo).start, Math.max(...embargo.map(({ start }) => start)));
  assert.equal(latch(lifted).start, 0);
});

test("disconnect alerts distinguish a distant ally from a land neighbor", async (t) => {
  const h = harness(t);
  h.me.data.alliances = [{ id: 1, other: "other", expiresAt: h.game.tick + 10000 }];
  h.other.data.disconnected = true;
  h.advance(1000);
  h.update();
  assert.deepEqual(h.heard, ["allyDisconnected"]);
  h.me.data.alliances = [];
  h.enemy.data.disconnected = true;
  h.advance(1000);
  h.update();
  await flushAsync();
  assert.deepEqual(h.heard, ["allyDisconnected", "neighborDisconnected"]);
});

test("warship combat needs an enemy warship target, even one killed in the same batch", (t) => {
  const h = harness(t);
  h.update({ 1: [unit(1, "Warship", { targetUnitId: 2 }), unit(2, "Trade Ship", { ownerID: 2 })] });
  assert.deepEqual(h.heard, []);
  h.update({ 1: [unit(1, "Warship", { targetUnitId: 3 }), unit(3, "Warship", { ownerID: 2, isActive: false })] });
  assert.deepEqual(h.heard, ["warshipCombat"]);
});

test("trade ship capture sounds once per ship", (t) => {
  const h = harness(t);
  const captured = unit(1, "Trade Ship", { ownerID: 2, lastOwnerID: 1 });
  h.update({ 1: [captured] });
  h.advance(1000);
  h.update({ 1: [captured] });
  assert.deepEqual(h.heard, ["tradeShipCaptured"]);
});

test("troop capacity uses config.maxTroops and sounds on rising levels only", (t) => {
  const h = harness(t);
  h.w.document.querySelector('input[data-sound="troopCapacityWarning"]').click();
  h.me.data.troops = 70;
  h.update();
  h.me.data.troops = 90;
  h.update();
  h.advance(5000);
  h.me.data.troops = 70;
  h.update();
  assert.deepEqual(h.heard, ["troopCapacityWarning", "troopCapacityCritical"]);
});

test("silo lead counts levels and allies, ignores teammates and requires a new lead", (t) => {
  const h = harness(t);
  h.me.data.alliances = [{ id: 1, other: "enemy", expiresAt: h.game.tick + 10000 }];
  h.me.data.team = h.other.data.team = "red";
  h.other.data.units = [silo(5)];
  h.advance(1000);
  h.update();
  assert.deepEqual(h.heard, [], "a teammate's silos do not count");
  h.enemy.data.units = [silo(2)];
  h.advance(1000);
  h.update();
  assert.deepEqual(h.heard, ["enemyMissileSiloIncrease"], "an ally's silos count");
  h.enemy.data.units = [silo(2), silo(1, true)];
  h.advance(2100);
  h.update();
  assert.equal(h.heard.length, 2, "a silo under construction counts as one level");
  h.other.data.team = undefined;
  h.advance(2000);
  h.update();
  assert.equal(h.heard.length, 2, "a player joining the population (level 5) sets the lead silently");
  h.enemy.data.units = [silo(4), silo(1)];
  h.advance(2000);
  h.update();
  assert.equal(h.heard.length, 2, "a tie with the leader is silent");
  h.enemy.data.units = [silo(4), silo(2)];
  h.advance(2000);
  h.update();
  assert.equal(h.heard.length, 3, "an upgrade past the leader sounds");
});

const oneVsOne = (me, enemy) => [me, enemy, player("tribe", 3, { type: "BOT" })];
function twoVsTwo(me, enemy, other) {
  me.data.team = "red";
  enemy.data.team = other.data.team = "blue";
  return [me, enemy, other, player("teammate", 4, { team: "red" })];
}

test("1v1 plays two chimes 500 ms apart for two silos in one update", (t) => {
  const h = harness(t, { roster: oneVsOne });
  h.enemy.data.units = [silo(1, true), silo(1, true)];
  h.advance(100); h.update();
  assert.deepEqual(h.heard, ["enemyMissileSiloIncrease"]);
  h.advance(499); h.poll();
  assert.equal(h.heard.length, 1);
  h.advance(1); h.poll();
  assert.deepEqual(h.heard, ["enemyMissileSiloIncrease", "enemyMissileSiloIncrease"]);
  h.enemy.data.units = [silo(), silo()];
  h.advance(1000); h.update();
  assert.equal(h.heard.length, 2, "completion adds no chimes");
});

test("1v1 queues silo chimes during cooldown", (t) => {
  const h = harness(t, { roster: oneVsOne });
  for (const level of [1, 2, 3]) {
    h.enemy.data.units = [silo(level)];
    h.advance(100); h.update();
  }
  assert.equal(h.heard.length, 1);
  h.advance(300); h.update();
  assert.equal(h.heard.length, 2);
  h.advance(500); h.update();
  h.advance(500); h.update();
  assert.equal(h.heard.length, 3);
});

test("2v2 tracks the highest individual silo total", (t) => {
  const h = harness(t, { roster: twoVsTwo });
  h.players[3].data.units = [silo(8)];
  h.enemy.data.units = [silo()];
  h.other.data.units = [silo()];
  h.advance(100); h.update();
  h.advance(500); h.update();
  assert.deepEqual(h.heard, ["enemyMissileSiloIncrease"], "simultaneous first silos");
  h.enemy.data.units = [silo(3)];
  h.advance(100); h.update();
  h.other.data.units = [silo(3)];
  h.advance(500); h.update();
  h.advance(500); h.update();
  assert.equal(h.heard.length, 3, "two chimes for the increase, none for the tie");
});

test("3v3 keeps its silo timing with two survivors", (t) => {
  const h = harness(t, { roster: (...players) => [
    ...twoVsTwo(...players), player("red3", 5, { team: "red" }), player("blue3", 6, { team: "blue" }),
  ] });
  for (const p of h.players.slice(2)) p.data.alive = false;
  h.enemy.data.units = [silo(2)];
  h.advance(100); h.update();
  assert.equal(h.heard.length, 0);
  h.advance(900); h.update();
  assert.equal(h.heard.length, 1);
  h.enemy.data.units = [silo(3)];
  h.advance(1000); h.update();
  assert.equal(h.heard.length, 1, "two-second cooldown");
  h.advance(1000); h.poll();
  assert.equal(h.heard.length, 2);
});

test("1v1 catch-up clears queued chimes and resets the silo baseline", (t) => {
  const h = harness(t, { roster: oneVsOne });
  h.enemy.data.units = [silo(2)];
  h.advance(100); h.update();
  h.game.catchingUp = true;
  h.enemy.data.units = [silo(5)];
  h.advance(100); h.update();
  h.game.catchingUp = false;
  h.advance(100); h.update();
  h.advance(500); h.poll();
  assert.equal(h.heard.length, 1);
  h.enemy.data.units = [silo(6)];
  h.advance(100); h.update();
  assert.equal(h.heard.length, 2);
});

test("a four-player free-for-all clears queued 1v1 chimes and restores default timing", (t) => {
  const h = harness(t, { roster: oneVsOne });
  h.enemy.data.units = [silo(2)];
  h.advance(100); h.update();
  assert.equal(h.heard.length, 1);
  const players = [1, 2, 3, 4].map((id) => player(String(id), id));
  const next = makeGame(players);
  h.w.document.querySelector("control-panel").game = next;
  h.poll();
  next.update({ updates: {} });
  players[1].data.units = [silo(2)];
  h.advance(500); next.update({ updates: {} });
  assert.equal(h.heard.length, 1);
  h.advance(500); next.update({ updates: {} });
  h.advance(500); h.poll();
  assert.equal(h.heard.length, 2);
});

// The defender has 50 troops.
function landAttackHarness(t) {
  const h = harness(t);
  const variants = [];
  h.api.SOUNDS.landAttack = (variant) => variants.push(variant);
  const attack = (id, attackerID, troops, retreating = false) => ({ id, attackerID, targetID: 1, troops, retreating });
  const wait = (seconds) => { h.game.tick += seconds * 10; h.advance(seconds * 1000); };
  const attackOn = (targetID) => [{ id: "ours", attackerID: 1, targetID, troops: 5, retreating: false }];
  return { h, variants, attack, wait, attackOn, attacks: h.me.data.incomingAttacks };
}

test("land attack uses the alert frame's troop threshold, cooldown and retaliation window", (t) => {
  const { h, variants, attack, wait, attackOn, attacks } = landAttackHarness(t);
  h.other.data.type = "BOT";
  attacks.push(attack("a", 3, 30), attack("b", 2, 30, true), attack("c", 2, 9));
  h.update();
  assert.deepEqual(variants, [], "tribal, retreating and undersized attacks are silent");
  attacks.push(attack("d", 2, 10));
  h.update();
  wait(2);
  h.update();
  assert.deepEqual(variants, ["attack"], "an attack at the 20% threshold sounds once");
  h.other.data.type = "NATION";
  wait(10);
  attacks.push(attack("e", 3, 20));
  h.update();
  assert.equal(variants.length, 1, "an attack inside the frame's 15 s cooldown stays silent");
  wait(5);
  attacks.push(attack("f", 3, 20));
  h.update();
  assert.equal(variants.length, 2);
  wait(20);
  h.me.data.outgoingAttacks = attackOn(3);
  attacks.push(attack("g", 3, 20));
  h.update();
  assert.equal(variants.length, 2, "an attack within 15 s of ours on that player is retaliation");
  h.me.data.outgoingAttacks = [];
  wait(20);
  h.update({ 7: [{ traitorID: 2, betrayedID: 1 }] });
  wait(5);
  attacks.push(attack("h", 2, 20));
  h.update();
  assert.equal(variants.length, 2, "betrayal starts the same cooldown");
  wait(11);
  attacks.push(attack("i", 2, 20));
  h.update();
  assert.deepEqual(variants, ["attack", "attack", "attack"]);
  h.me.data.alliances = [{ id: 1, other: "enemy", expiresAt: h.game.tick + 10000 }];
  wait(20);
  attacks.push(attack("j", 2, 20));
  h.update();
  assert.equal(variants.length, 3, "an ally's attack is silent");
});

test("a heavy land attack bypasses both alert windows once per attacker", (t) => {
  const { h, variants, attack, wait, attackOn, attacks } = landAttackHarness(t);
  attacks.push(attack("a", 2, 20));
  h.update();
  wait(2);
  attacks.push(attack("b", 3, 49));
  h.update();
  assert.deepEqual(variants, ["attack"], "below our troops, the frame's cooldown holds");
  wait(2);
  attacks.push(attack("c", 3, 50));
  h.update();
  assert.deepEqual(variants, ["attack", "heavy"]);
  // Reinforcing the attack gives it a new ID.
  attacks.splice(attacks.findIndex((a) => a.id === "c"), 1, attack("c2", 3, 70));
  wait(2);
  h.update();
  assert.equal(variants.length, 2, "reinforcements cannot bypass the cooldown again");
  h.me.data.outgoingAttacks = attackOn(2);
  attacks.push(attack("d", 2, 50));
  wait(2);
  h.update();
  assert.deepEqual(variants, ["attack", "heavy", "heavy"], "retaliation does not silence a heavy attack");
  for (let i = attacks.length - 1; i >= 0; i--) if (attacks[i].attackerID === 3) attacks.splice(i, 1);
  wait(2);
  h.update();
  attacks.push(attack("e", 3, 50));
  wait(2);
  h.update();
  assert.deepEqual(variants, ["attack", "heavy", "heavy", "heavy"], "after their attacks end, a new heavy one sounds");
});

test("renewal requests, sunk warships and sunk boats come from display events addressed to us", (t) => {
  const h = harness(t);
  const display = (messageType, message, extra = {}) => ({ type: 3, messageType, message, playerID: 1, ...extra });
  h.other.data.type = "NATION";
  h.update({ 3: [
    display(21, "events_display.wants_to_renew_alliance", { focusPlayerID: 3 }),
    display(21, "events_display.wants_to_renew_alliance", { focusPlayerID: 2, playerID: 3 }),
    display(12, "events_display.trade_ship_captured", { params: { name: "Enemy" } }),
    display(12, "events_display.unit_voluntarily_deleted"),
    display(12, "events_display.unit_destroyed", { params: { unit: "unit_type.warship" }, playerID: 2 }),
  ] });
  assert.deepEqual(h.heard, [], "a Nation's renewal, others' messages, captures and deletions are silent");
  h.update({ 3: [
    display(21, "events_display.wants_to_renew_alliance", { focusPlayerID: 2 }),
    display(12, "events_display.unit_destroyed", { params: { unit: "unit_type.warship" } }),
    display(12, "events_display.unit_destroyed", { params: { unit: "unit_type.boat" } }),
  ] });
  assert.deepEqual(h.heard, ["allianceRenewRequest", "warshipDestroyed", "boatSunk"]);
});

test("both gold alerts open with two coins and MIRV ends with a higher coin and a gold bar", (t) => {
  const h = harness(t, { recordSounds: false });
  const preview = (key) => {
    h.w.document.querySelector(`button[data-sound="${key}"]`).click();
    return h.tones.splice(0);
  };
  const hydrogen = preview("canAffordHydrogen");
  assert.ok(hydrogen.every((tone) => tone.type === "sine"));
  assert.deepEqual(hydrogen.map(({ hz, start }) => [Math.round(hz), start]), [
    [1760, 0], [4858, 0], [9504, 0],
    [2349, 0.09], [6483, 0.09], [12685, 0.09],
  ]);
  const mirv = preview("canAffordMirv");
  assert.deepEqual(mirv.slice(0, hydrogen.length), hydrogen);
  const end = (tones) => Math.max(...tones.map((tone) => tone.stop));
  assert.ok(end(mirv) > end(hydrogen) + 0.5);
  assert.deepEqual(mirv.filter((tone) => tone.start === 0.4).map(({ hz }) => Math.round(hz)), [3136, 8655, 523, 1255, 2040],
    "the final coin’s second overtone exceeds the 15 kHz cutoff");
});

test("ally target requests repeat the low Quick Chat note and lengthen the high note", (t) => {
  const h = harness(t, { recordSounds: false });
  const preview = (key) => {
    h.w.document.querySelector(`button[data-sound="${key}"]`).click();
    return h.tones.splice(0);
  };
  const [low, high] = preview("chat");
  const doubleTap = preview("allyTargetRequest");
  assert.deepEqual(doubleTap, [
    low,
    { ...low, start: 0.067, stop: 0.067 + 0.05 + 0.01 },
    { ...high, start: 0.136, stop: 0.136 + 0.083 + 0.01 },
  ]);
});

test("target marks distinguish teammate requests, marks against us and unrelated marks", (t) => {
  const h = harness(t);
  h.update({ 10: [{ playerID: 2, targetID: 3 }, { playerID: 1, targetID: 2 }] });
  assert.deepEqual(h.heard, []);
  h.me.data.team = h.other.data.team = "red";
  h.update({ 10: [{ playerID: 3, targetID: 2 }] });
  assert.deepEqual(h.heard, ["allyTargetRequest"]);
  h.advance(1000);
  h.update({ 10: [{ playerID: 2, targetID: 1 }, { playerID: 3, targetID: 1 }] });
  h.advance(1000);
  h.poll();
  assert.deepEqual(h.heard, ["allyTargetRequest", "targeted"]);
});

test("Doomsday Clock: the warning sounds when we are flagged, the decay bell once the warn window is over", (t) => {
  const h = harness(t);
  const at = (ticks) => { h.me.data.doomsdayTicks = ticks; h.advance(1000); h.update(); };
  at(0);
  at(150);
  at(299); // last tick before decay
  assert.deepEqual(h.heard, ["doomsdayWarning"]);
  at(300);
  at(900);
  assert.deepEqual(h.heard, ["doomsdayWarning", "doomsdayDecay"]);
  at(undefined);
  h.advance(5000);
  at(0);
  assert.equal(h.heard.length, 3, "reentering the warning period sounds again");
  assert.equal(h.heard[2], "doomsdayWarning");

  const late = harness(t);
  late.me.data.doomsdayTicks = 600;
  late.update();
  assert.deepEqual(late.heard, ["doomsdayDecay"]);
});

test("with a silo, gold alerts trigger at the bomb price and rearm below 80%", async (t) => {
  const h = harness(t);
  h.me.data.units = [silo()];
  const gold = (amount) => { h.me.data.gold = amount; h.advance(100); h.update(); };
  h.me.data.gold = 6_000_000;
  h.update();
  assert.deepEqual(h.heard, [], "no price is known until the worker answers");
  await flushAsync();
  const initialQuoteRequests = h.me.data.priceQueries;
  gold(6_000_000);
  assert.deepEqual(h.heard, [], "gold we already held when the price arrived is the baseline");
  gold(3_999_999);
  gold(4_999_999);
  assert.deepEqual(h.heard, []);
  gold(5_000_000);
  assert.deepEqual(h.heard, ["canAffordHydrogen"]);
  h.advance(3000);
  gold(4_000_000); // Exactly 80% keeps the alert latched.
  gold(5_100_000);
  assert.equal(h.heard.length, 1);
  gold(3_999_999);
  gold(5_000_000);
  assert.deepEqual(h.heard, ["canAffordHydrogen", "canAffordHydrogen"]);
  gold(25_000_000);
  assert.deepEqual(h.heard.slice(2), ["canAffordMirv"]);
  assert.equal(h.me.data.priceQueries, initialQuoteRequests, "game ticks reuse the current worker quotes");
});

test("without a silo, gold alerts trigger and rearm against the combined cost", async (t) => {
  const h = harness(t);
  const gold = (amount) => { h.me.data.gold = amount; h.update(); };
  await flushAsync();
  h.me.data.prices["Missile Silo"] = 2_000_000;
  h.advance(5000);
  h.update();
  await flushAsync();
  gold(6_999_999);
  assert.deepEqual(h.heard, []);
  gold(7_000_000);
  assert.deepEqual(h.heard, ["canAffordHydrogen"]);
  h.advance(3000);
  gold(5_600_000);
  gold(7_000_000);
  assert.equal(h.heard.length, 1, "exactly 80% does not reset the alert");
  gold(5_599_999);
  gold(7_000_000);
  gold(26_999_999);
  assert.deepEqual(h.heard, ["canAffordHydrogen", "canAffordHydrogen"]);
  gold(27_000_000);
  assert.deepEqual(h.heard.slice(2), ["canAffordMirv"]);
  h.advance(3000);
  gold(21_600_000);
  gold(27_000_000);
  assert.equal(h.heard.length, 3, "exactly 80% does not reset the MIRV alert");
  gold(21_599_999);
  gold(27_000_000);
  assert.deepEqual(h.heard.slice(3), ["canAffordMirv"]);
});

test("gold alerts omit silo cost from construction until the last silo is lost", async (t) => {
  const h = harness(t);
  await flushAsync();
  h.update();
  h.me.data.units = [silo(1, true)];
  h.me.data.gold = 5_000_000;
  h.update();
  assert.deepEqual(h.heard, ["canAffordHydrogen"]);
  h.me.data.units[0].isActive = () => false;
  h.me.data.gold = 25_000_000;
  h.update();
  assert.equal(h.heard.length, 1);
  h.me.data.gold = 26_000_000;
  h.update();
  assert.deepEqual(h.heard.slice(1), ["canAffordMirv"]);
});

test("gold alerts require an enabled, quoted silo when you lack one", async (t) => {
  const h = harness(t);
  h.game.disabledUnits = ["Missile Silo"];
  await flushAsync();
  h.update();
  h.me.data.gold = 30_000_000;
  h.update();
  assert.deepEqual(h.heard, []);

  const buildables = h.me.buildables.bind(h.me);
  h.me.buildables = (tile, types) => buildables(tile, types.filter((type) => type !== "Missile Silo"));
  h.advance(5000);
  h.update();
  await flushAsync();
  h.game.disabledUnits = [];
  h.me.data.gold = 0;
  h.update();
  h.me.data.gold = 30_000_000;
  h.update();
  assert.deepEqual(h.heard, [], "a missing quote cannot reuse the previous silo price");

  h.me.data.units = [silo()];
  h.me.data.gold = 0;
  h.update();
  h.me.data.gold = 25_000_000;
  h.update();
  assert.deepEqual(h.heard, ["canAffordHydrogen", "canAffordMirv"]);
});

const city = (level = 1, underConstruction = false) => ({
  type: () => "City", level: () => level, isUnderConstruction: () => underConstruction, isActive: () => true,
});

// EngineConfig charges the same for a city upgrade and a new city.
function buildCities(h, levels) {
  h.me.data.units = [...h.me.data.units.filter((u) => u.type() !== "City"), ...(levels ? [city(levels)] : [])];
  h.me.data.prices.City = Math.min(1_000_000, 125_000 * 2 ** levels);
}

async function rankedHarness(t, options) {
  const h = harness(t, options);
  h.game.rankedType = "1v1";
  // The second update sees the asynchronous price quote.
  const step = async () => { h.advance(1000); h.update(); await flushAsync(); h.update(); };
  const gold = async (amount) => { h.me.data.gold = amount; await step(); };
  await step();
  return { h, step, gold, heard: () => h.heard.splice(0) };
}

test("early build alerts cover the first three city levels and the first silo", async (t) => {
  const { h, gold, heard } = await rankedHarness(t);
  for (const [levels, price] of [[0, 125_000], [1, 250_000], [2, 500_000]]) {
    buildCities(h, levels);
    await gold(price - 1);
    assert.deepEqual(heard(), [], `one gold short of city level ${levels + 1}`);
    await gold(price);
    assert.deepEqual(heard(), ["canAffordFirstBuilds"], `city level ${levels + 1}`);
    await gold(price + 1000);
    assert.deepEqual(heard(), [], "no repeat while affordable");
  }
  buildCities(h, 3);
  await gold(999_999);
  assert.deepEqual(heard(), []);
  await gold(1_000_000);
  assert.deepEqual(heard(), ["canAffordFirstBuilds"], "first silo");
  h.me.data.units.push(silo(1, true));
  await gold(0);
  await gold(3_000_000);
  assert.deepEqual(heard(), [], "no alert for a fourth city level or second silo");
  h.me.data.units.pop();
  await gold(0);
  await gold(3_000_000);
  assert.deepEqual(heard(), [], "replacement silo");
  assert.deepEqual(h.warnings, []);
});

test("a city purchase immediately refreshes the price and checks leftover gold", async (t) => {
  const { h, heard } = await rankedHarness(t);
  h.me.data.gold = 200_000;
  h.advance(100);
  h.update();
  assert.deepEqual(heard(), ["canAffordFirstBuilds"]);
  h.advance(1500);
  buildCities(h, 1);
  const queries = h.me.data.priceQueries;
  h.update();
  h.update();
  assert.equal(h.me.data.priceQueries, queries + 1, "one request before the five-second refresh");
  await flushAsync();
  h.update();
  assert.deepEqual(heard(), [], "200K falls short of the new 250K price");
  h.me.data.gold = 600_000;
  h.update();
  assert.deepEqual(heard(), ["canAffordFirstBuilds"]);
  h.advance(1500);
  buildCities(h, 2);
  h.update();
  await flushAsync();
  h.update();
  assert.deepEqual(heard(), ["canAffordFirstBuilds"], "leftover gold covers the third level");
});

test("early build alerts rearm below 80% of the price and skip replacement cities", async (t) => {
  const { h, gold, heard } = await rankedHarness(t);
  await gold(125_000);
  assert.equal(heard().length, 1);
  await gold(100_000);
  await gold(125_000);
  assert.deepEqual(heard(), [], "exactly 80% does not reset the alert");
  await gold(99_999);
  await gold(125_000);
  assert.equal(heard().length, 1);
  buildCities(h, 2);
  await gold(0);
  buildCities(h, 1);
  await gold(0);
  await gold(300_000);
  assert.deepEqual(heard(), [], "replacing the lost second level");
});

test("early build alerts ignore starting balances, infinite gold and disabled units", async (t) => {
  const rich = harness(t);
  rich.game.rankedType = "2v2";
  rich.me.data.gold = 2_000_000;
  for (let i = 0; i < 3; i++) { rich.advance(1000); rich.update(); await flushAsync(); }
  assert.deepEqual(rich.heard, []);

  const unlimited = harness(t);
  await flushAsync();
  unlimited.game.rankedType = "1v1";
  for (const type of Object.keys(unlimited.me.data.prices)) unlimited.me.data.prices[type] = 0;
  for (const amount of [0, 125_000, 2_000_000]) {
    unlimited.me.data.gold = amount;
    unlimited.advance(5000);
    unlimited.update();
    await flushAsync();
    unlimited.update();
  }
  assert.deepEqual(unlimited.heard, []);

  const { h, gold, heard } = await rankedHarness(t);
  h.game.disabledUnits = ["City", "Missile Silo"];
  await gold(2_000_000);
  assert.deepEqual(heard(), []);
});

test("early build alerts default to ranked 1v1 and 2v2 and remember changes", async (t) => {
  const crossed = async (rankedType, options) => {
    const { h, gold, heard } = await rankedHarness(t, options);
    h.game.rankedType = rankedType;
    await gold(0);
    await gold(125_000);
    return { h, sounds: heard(), gold, heard };
  };
  for (const queue of ["1v1", "2v2"]) {
    assert.deepEqual((await crossed(queue, { defaults: true })).sounds, ["canAffordFirstBuilds"], queue);
  }
  for (const queue of [undefined, "ffa", "clanwars"]) {
    assert.deepEqual((await crossed(queue)).sounds, [], String(queue));
  }

  const { h, gold, heard } = await crossed(undefined);
  const box = h.w.document.querySelector("#ofio-first-builds-ranked-only");
  assert.equal(box.checked, true);
  box.click();
  await gold(130_000);
  assert.deepEqual(heard(), [], "opting out sets a new baseline");
  await gold(0);
  await gold(125_000);
  assert.deepEqual(heard(), ["canAffordFirstBuilds"]);
  const saved = JSON.parse(h.w.localStorage.getItem("ofio-audio-notifications-settings"));
  assert.equal(saved.firstBuildsRankedOnly, false);
  const again = await crossed(undefined, { savedSettings: { firstBuildsRankedOnly: false } });
  assert.equal(again.h.w.document.querySelector("#ofio-first-builds-ranked-only").checked, false);
  assert.deepEqual(again.sounds, ["canAffordFirstBuilds"]);
});

test("the early build preview plays a higher second note 50 ms later", (t) => {
  const h = harness(t, { recordSounds: false });
  h.w.document.querySelector('button[data-sound="canAffordFirstBuilds"]').click();
  const base = (start) => Math.min(...h.tones.filter((tone) => tone.start === start).map((tone) => tone.hz));
  assert.deepEqual([...new Set(h.tones.map((tone) => tone.start))], [0, 0.05]);
  assert.ok(Math.abs(base(0) - 3080) < 10 && Math.abs(base(0.05) - 3720) < 10);
  assert.ok(h.tones.every((tone) => tone.type === "sine" && tone.stop < 0.45));
});

test("can afford follows the MIRV price as it rises, and is silent for a disabled unit", async (t) => {
  const h = harness(t);
  h.me.data.units = [silo()];
  const gold = (amount) => { h.me.data.gold = amount; h.advance(100); h.update(); };
  await flushAsync();
  gold(0);
  gold(30_000_000);
  assert.deepEqual(h.heard, ["canAffordHydrogen", "canAffordMirv"]);
  h.me.data.prices.MIRV = 40_000_000;
  h.advance(5000);
  h.update();
  await flushAsync();
  gold(30_000_000);
  gold(40_000_000);
  assert.deepEqual(h.heard.slice(2), ["canAffordMirv"]);

  const disabled = harness(t);
  disabled.game.disabledUnits = ["MIRV", "Hydrogen Bomb"];
  await flushAsync();
  disabled.update();
  disabled.me.data.gold = disabled.enemy.data.gold = 50_000_000;
  disabled.advance(2000);
  disabled.update();
  assert.deepEqual(disabled.heard, []);
});

test("rival MIRV: a rival's gold sounds at the chosen share of the price, then at the price", async (t) => {
  const h = harness(t);
  const scan = () => { h.advance(1000); h.update(); };
  h.other.data.gold = 30_000_000;
  await flushAsync();
  scan();
  assert.deepEqual(h.heard, [], "gold a rival already held is the baseline");
  h.enemy.data.gold = 22_499_999;
  scan();
  assert.deepEqual(h.heard, []);
  h.enemy.data.gold = 22_500_000; // default 90% warning threshold
  scan();
  assert.deepEqual(h.heard, ["rivalMirvSoon"]);
  h.enemy.data.gold = 20_500_000; // above the warning's reset threshold
  scan();
  h.enemy.data.gold = 23_000_000;
  scan();
  assert.equal(h.heard.length, 1, "hovering at the threshold does not repeat");
  h.enemy.data.gold = 25_000_000;
  scan();
  assert.deepEqual(h.heard, ["rivalMirvSoon", "rivalMirvReady"]);
  h.enemy.data.gold = 23_000_000; // above the full-price alert's reset threshold
  scan();
  h.enemy.data.gold = 26_000_000;
  scan();
  assert.equal(h.heard.length, 2);
  h.enemy.data.gold = 20_000_000; // Below both rival MIRV reset thresholds.
  h.advance(5000);
  scan();
  h.enemy.data.gold = 25_000_000;
  scan();
  assert.deepEqual(h.heard.slice(2), ["rivalMirvReady"], "full price takes priority");
});

test("rival MIRV counts allies, ignores teammates, Nations and the disconnected, and follows the setting", async (t) => {
  const h = harness(t);
  const scan = () => { h.advance(1000); h.update(); };
  await flushAsync();
  scan();
  const crossPrice = () => {
    h.other.data.gold = 0;
    scan();
    h.other.data.gold = 30_000_000;
    scan();
    assert.deepEqual(h.heard, []);
  };
  h.me.data.team = h.other.data.team = "red";
  crossPrice();
  h.other.data.team = undefined;
  h.other.data.type = "NATION";
  crossPrice();
  h.other.data.type = "HUMAN";
  h.other.data.disconnected = true;
  crossPrice();
  h.other.data.disconnected = false;
  scan();
  assert.deepEqual(h.heard, [], "a reconnecting player's gold is the baseline");

  h.me.data.alliances = [{ id: 1, other: "enemy", expiresAt: h.game.tick + 10000 }];
  const input = h.w.document.querySelector("#ofio-rival-mirv-percent");
  assert.equal(input.value, "90");
  input.value = "60";
  input.dispatchEvent(new h.w.Event("change"));
  h.enemy.data.gold = 15_000_000;
  scan();
  assert.deepEqual(h.heard, ["rivalMirvSoon"], "the selected threshold applies to allies");
  input.value = "20";
  input.dispatchEvent(new h.w.Event("change"));
  assert.equal(input.value, "50");
  assert.equal(JSON.parse(h.w.localStorage.getItem("ofio-audio-notifications-settings")).rivalMirvSoonPercent, 50);

  const saved = harness(t, { savedSettings: { rivalMirvSoonPercent: 90 } });
  assert.equal(saved.w.document.querySelector("#ofio-rival-mirv-percent").value, "90");
});

test("defaults: quieter alerts start off and the rival MIRV warning starts at 90%", (t) => {
  const h = harness(t, { defaults: true });
  const doc = h.w.document;
  for (const key of [...OFF_BY_DEFAULT, "troopCapacityWarning"]) {
    assert.equal(doc.querySelector(`input[data-sound="${key}"]`).checked, false, key);
  }
  assert.equal(doc.querySelector('input[data-sound="mirv"]').checked, true);
  assert.equal(doc.querySelector("#ofio-rival-mirv-percent").value, "90");
});

test("resizing the window while the panel is hidden or cramped keeps its place", (t) => {
  const open = (gameSettings) => {
    const h = harness(t, { gameSettings });
    const panel = h.w.document.getElementById("ofio-audio-panel");
    // jsdom has no layout. A hidden element measures as zero, as in a browser.
    panel.getBoundingClientRect = () => {
      const shown = panel.style.display !== "none";
      const width = shown ? 200 : 0;
      const left = !shown ? 0 : panel.style.left ? parseFloat(panel.style.left) : h.w.innerWidth - width - 4;
      return { left, top: shown ? parseFloat(panel.style.top || "64") : 0, width, height: shown ? 100 : 0 };
    };
    const resize = (width, height) => {
      Object.assign(h.w, { innerWidth: width, innerHeight: height });
      h.w.dispatchEvent(new h.w.Event("resize"));
    };
    return { h, panel, resize, place: () => [panel.style.left, panel.style.top, panel.style.right] };
  };

  const dragged = open({ "ofio-audio-notifications-position": JSON.stringify({ x: 600, y: 300 }) });
  dragged.resize(1024, 768);
  assert.deepEqual(dragged.place(), ["600px", "300px", "auto"]);
  assert.equal(dragged.h.menu.label, "Hide Audio Panel");
  dragged.h.menu.run();
  dragged.resize(1000, 700);
  dragged.h.menu.run();
  assert.deepEqual(dragged.place(), ["600px", "300px", "auto"]);
  dragged.h.menu.run();
  dragged.resize(500, 700);
  dragged.h.menu.run();
  assert.deepEqual(dragged.place(), ["300px", "300px", "auto"], "showing it again fits it to the new window");
  dragged.resize(0, 0);
  assert.deepEqual(dragged.place(), ["0px", "0px", "auto"]);
  dragged.resize(1024, 768);
  assert.deepEqual(dragged.place(), ["600px", "300px", "auto"], "it returns once there is room");

  const untouched = open();
  untouched.h.menu.run();
  untouched.resize(1000, 700);
  untouched.h.menu.run();
  untouched.resize(900, 700);
  assert.deepEqual(untouched.place(), ["", "", ""], "a panel never dragged stays at the top right");
});

test("donations to us sound with their kind; Nations' donations are silent", (t) => {
  const h = harness(t);
  const kinds = [];
  h.api.SOUNDS.donationReceived = (kind) => kinds.push(kind);
  h.other.data.type = "NATION";
  h.update({ 23: [
    { donationType: "troops", senderId: "other", recipientId: "me", amount: 10n },
    { donationType: "gold", senderId: "me", recipientId: "enemy", amount: 10n },
  ] });
  assert.deepEqual(kinds, []);
  h.update({ 23: [{ donationType: "gold", senderId: "enemy", recipientId: "me", amount: 10n }] });
  h.advance(1000);
  h.update({ 23: [{ donationType: "troops", senderId: "enemy", recipientId: "me", amount: 10n }] });
  assert.deepEqual(kinds, ["gold", "troops"]);
});

test("embargo alerts track eligible starts against us and sound once when lifted", (t) => {
  const h = harness(t);
  const event = (kind, playerID, embargoedID = 1) => ({ event: kind, playerID, embargoedID });
  h.other.data.type = "NATION";
  h.me.data.outgoingAttacks = [{ id: "x", attackerID: 1, targetID: 2, troops: 5, retreating: false }];
  h.update({ 20: [event("start", 2), event("start", 3), event("start", 1, 2)] });
  h.me.data.outgoingAttacks = [];
  h.advance(2000);
  h.update({ 20: [event("stop", 2), event("stop", 3), event("stop", 1, 2)] });
  assert.deepEqual(h.heard, []);
  h.game.tick += 610; // Past the 600-tick embargo window.
  h.update({ 20: [event("start", 2)] });
  assert.deepEqual(h.heard, ["embargo"]);
  h.advance(2000);
  h.update({ 20: [event("stop", 2)] });
  assert.deepEqual(h.heard, ["embargo", "embargoLifted"]);
  h.advance(2000);
  h.update({ 20: [event("stop", 2)] });
  assert.deepEqual(h.heard, ["embargo", "embargoLifted"]);
});

test("embargoes from a recent attack target stay silent for 600 ticks", (t) => {
  const h = harness(t);
  const start = { event: "start", playerID: 2, embargoedID: 1 };
  const wait = (seconds) => { h.game.tick += seconds * 10; h.advance(seconds * 1000); };
  h.me.data.outgoingAttacks = [{ id: "x", attackerID: 1, targetID: 2, troops: 5, retreating: false }];
  h.update();
  h.me.data.outgoingAttacks = [];
  wait(30);
  h.update({ 20: [start] });
  assert.deepEqual(h.heard, []);
  wait(31);
  h.update({ 20: [start] });
  assert.deepEqual(h.heard, ["embargo"]);
});

test("weak neighbor warns across new borders at 15% or less and resets above 20%", async (t) => {
  const h = harness(t);
  const scan = async (ms = 1000) => { h.advance(ms); h.update(); await flushAsync(); };
  h.other.data.troops = 10; // initially outside our border
  h.enemy.data.troops = 16;
  await scan();
  assert.deepEqual(h.heard, []);
  h.enemy.data.troops = 15;
  await scan();
  assert.deepEqual(h.heard, ["weakNeighbor"]);
  h.enemy.data.troops = 19;
  await scan();
  h.enemy.data.troops = 12;
  await scan();
  assert.equal(h.heard.length, 1, "no repeat below the 20% recovery line");
  h.enemy.data.troops = 21;
  await scan();
  h.enemy.data.troops = 14;
  await scan();
  assert.equal(h.heard.length, 2, "recovering above 20% re-arms it");
  h.game.tileOwners[0] = 3; // the weak player now borders us
  await scan(5000);
  assert.equal(h.heard.length, 3);
});

test("weak neighbor counts Nations and ignores tribes and allies", async (t) => {
  const h = harness(t);
  const scan = async () => { h.advance(1000); h.update(); await flushAsync(); };
  h.enemy.data.type = "BOT";
  h.enemy.data.troops = 5;
  await scan();
  h.enemy.data.type = "NATION";
  h.me.data.alliances = [{ id: 1, other: "enemy", expiresAt: h.game.tick + 10000 }];
  await scan();
  assert.deepEqual(h.heard, []);
  h.me.data.alliances = [];
  await scan();
  assert.deepEqual(h.heard, ["weakNeighbor"]);
});

test("attacking a weak neighbor suppresses the alert until recovery", async (t) => {
  const h = harness(t);
  const scan = async (seconds = 1) => { h.game.tick += seconds * 10; h.advance(seconds * 1000); h.update(); await flushAsync(); };
  h.me.data.outgoingAttacks = [{ id: "a", attackerID: 1, targetID: 2, troops: 50, retreating: false }];
  await scan();
  h.enemy.data.troops = 10;
  await scan();
  h.me.data.outgoingAttacks = [];
  await scan(20);
  assert.deepEqual(h.heard, [], "suppression outlasts the retaliation window");
  h.enemy.data.troops = 21;
  await scan();
  h.enemy.data.troops = 10;
  await scan();
  assert.deepEqual(h.heard, ["weakNeighbor"]);

  const late = harness(t);
  const lateScan = async () => { late.game.tick += 10; late.advance(1000); late.update(); };
  late.enemy.data.troops = 10;
  lateScan();
  late.me.data.outgoingAttacks = [{ id: "a", attackerID: 1, targetID: 2, troops: 50, retreating: false }];
  late.update();
  await flushAsync();
  assert.deepEqual(late.heard, [], "an attack during the border query suppresses the pending alert");
});

function inSpawnPhase(h) {
  h.game.spawn = true;
  h.me.data.spawned = false;
  h.me.data.alive = false;
}

test("spawn reminder sounds once with three seconds left", (t) => {
  const h = harness(t);
  inSpawnPhase(h);
  const at = (tick) => { h.game.tick = tick; h.advance(100); h.update(); };
  at(269); // 3.1 seconds left
  assert.deepEqual(h.heard, []);
  at(270);
  at(271);
  at(290);
  assert.deepEqual(h.heard, ["spawnReminder"]);
  h.poll();
  assert.equal(h.w.document.getElementById("ofio-audio-status").textContent, "Spawn phase · alerts start when it ends");
});

test("the spawn reminder still sounds after choosing a spot", (t) => {
  const h = harness(t);
  inSpawnPhase(h);
  h.me.data.spawned = true;
  h.game.tick = 280;
  h.update();
  assert.deepEqual(h.heard, ["spawnReminder"]);
});

test("spawn reminder is silent in random-spawn, singleplayer, spectator and replay games", (t) => {
  for (const setup of [
    (h) => { h.game.randomSpawn = true; },
    (h) => { h.game.gameType = "Singleplayer"; },
    (h) => { h.game.spectator = true; },
    (h) => { h.game.replay = true; },
    (h) => { h.game.myPlayer = () => null; },
  ]) {
    const h = harness(t);
    inSpawnPhase(h);
    setup(h);
    h.game.tick = 280;
    h.update();
    assert.deepEqual(h.heard, [], setup.toString());
  }
});

test("unlocking audio after the spawn phase skips the queued reminder", async (t) => {
  const h = harness(t, { audioState: "suspended" });
  inSpawnPhase(h);
  h.game.tick = 280;
  h.update();
  h.poll();
  assert.match(h.w.document.getElementById("ofio-audio-status").textContent, /^Spawn phase · click/);
  h.game.spawn = false;
  h.w.document.dispatchEvent(new h.w.Event("pointerdown"));
  await flushAsync();
  assert.deepEqual(h.heard, []);
});

test("preview buttons play attack and donation variants, and related cues, differently", (t) => {
  const h = harness(t, { recordSounds: false });
  const preview = ([key, label = ""]) => {
    const buttons = [...h.w.document.querySelectorAll(`button[data-sound="${key}"]`)];
    const button = buttons.find((b) => b.textContent.includes(label));
    assert.ok(button, `missing preview for ${key} ${label}`);
    const before = h.tones.length;
    button.click();
    return h.tones.slice(before).map(({ hz, start, stop }) => [hz, start, stop]);
  };
  for (const [a, b] of [
    [["landAttack", "Attack"], ["landAttack", "Heavy"]],
    [["donationReceived", "Troops"], ["donationReceived", "Gold"]],
    [["warshipDestroyed"], ["boatSunk"]],
    [["allianceRequest"], ["allianceExpiringSoon"]],
  ]) {
    assert.notDeepEqual(preview(a), preview(b), `${a.join(" ")} vs ${b.join(" ")}`);
  }
});

test("incoming threats stay silent in replays, spectator mode, spawn phase and catch-up", (t) => {
  const h = harness(t);
  let id = 0;
  for (const setup of [
    () => { h.game.replay = true; },
    () => { h.game.spawn = true; h.game.spawnTurns = h.game.tick + 100; },
    () => { h.me.data.alive = false; },
    () => { h.game.catchingUp = true; h.enemy.data.units = [silo(4)]; },
  ]) {
    setup();
    const before = h.game.nativeCalls;
    h.update({ 14: [incoming(5, id++)] });
    assert.equal(h.game.nativeCalls, before + 1, "each paused update still reaches the game once");
    h.game.replay = h.game.spawn = h.game.catchingUp = false;
    h.me.data.alive = true;
  }
  h.advance(1000);
  h.update();
  assert.deepEqual(h.heard, [], "silos built during catch-up become the baseline");
});

test("a user gesture unlocks audio and plays the pending alert", async (t) => {
  const h = harness(t, { audioState: "suspended" });
  h.update({ 14: [incoming(5, 1)] });
  assert.deepEqual(h.heard, []);
  assert.match(h.w.document.getElementById("ofio-audio-status").textContent, /enable audio/);
  h.w.document.dispatchEvent(new h.w.Event("pointerdown"));
  await flushAsync();
  assert.deepEqual(h.heard, ["nuke"]);
  h.poll();
  assert.equal(h.w.document.getElementById("ofio-audio-status").textContent, "Game connected");
});

test("a stale queued alert is dropped once audio unlocks", async (t) => {
  const h = harness(t, { audioState: "suspended" });
  h.update({ 14: [incoming(5, 1)] });
  h.advance(11000);
  h.w.document.dispatchEvent(new h.w.Event("keydown"));
  await flushAsync();
  assert.equal(h.w.OpenFrontAudioNotifications.status().audioState, "running");
  assert.deepEqual(h.heard, []);
});

test("a new GameView is hooked, the old one restored; destroy cleans up", (t) => {
  const h = harness(t);
  const next = makeGame(h.players);
  const nextUpdate = next.update;
  h.w.document.querySelector("control-panel").game = next;
  h.poll();
  assert.equal(h.game.update, h.originalUpdate);
  next.update({ updates: { 14: [incoming(4, 1)] } });
  assert.deepEqual(h.heard, ["mirv"]);
  h.w.OpenFrontAudioNotifications.destroy();
  assert.equal(next.update, nextUpdate);
  assert.equal(h.w.document.getElementById("ofio-audio-panel"), null);
  assert.equal(h.w.OpenFrontAudioNotifications, undefined);
});

test("saved settings: Neighbor Betrayal inherits the old Betrayed choice", (t) => {
  const h = harness(t, { savedSettings: { sounds: { betrayed: false } } });
  const doc = h.w.document;
  assert.equal(doc.querySelector('input[data-sound="neighborBetrayal"]').checked, false);
  assert.equal(doc.querySelector('input[data-sound="neighborDisconnected"]').checked, true);
});

test("native effects filter forwards selected cues and unrelated events, then restores stock playback", (t) => {
  const h = harness(t);
  const events = [];
  class Bus {
    emit(event) {
      assert.equal(this, bus);
      events.push(event);
      return "delivered";
    }
  }
  const bus = new Bus();
  const panel = h.w.document.querySelector("control-panel");
  panel.eventBus = bus;
  const filter = h.w.document.querySelector("#ofio-filter-game-effects");
  assert.equal(filter.checked, false);
  assert.equal(bus.emit({ effect: "build-city" }), "delivered");
  filter.click();
  assert.equal(bus.emit({ effect: "build-city" }), undefined);
  assert.deepEqual(events, [{ effect: "build-city" }], "only the unfiltered event reached the bus");
  for (const event of [{ effect: "ka-ching" }, { effect: "nuke-warning" }, { intent: "spawn" }]) {
    assert.equal(bus.emit(event), "delivered");
    assert.equal(events.at(-1), event);
  }
  h.w.document.querySelector('[data-game-effect="build-city"]').click();
  assert.equal(bus.emit({ effect: "build-city" }), "delivered");
  const saved = JSON.parse(h.w.localStorage.getItem("ofio-audio-notifications-settings"));
  assert.equal(saved.filterGameEffects, true);
  assert.deepEqual(new Set(saved.selectedGameEffects), new Set(["ka-ching", "build-city"]));
  const transport = { effect: "transport-ship" };
  filter.click();
  assert.equal(bus.emit(transport), "delivered");
  filter.click();
  assert.equal(bus.emit(transport), undefined);
  panel.game = null;
  h.poll();
  assert.equal(bus.emit(transport), "delivered");
  Bus.prototype.emit = () => "updated game handler";
  assert.equal(bus.emit(transport), "updated game handler");
});

test("native filter follows the injected mixer and releases it on teardown", (t) => {
  const h = harness(t, {savedSettings: {filterGameEffects: true, selectedGameEffects: []}});
  const calls = [];
  const mixer = {play(cue) { calls.push(cue); }};
  h.w.OpenFrontAPI = { gameView: h.game, soundManager: {mixer} };
  h.poll();
  mixer.play("ka-ching");
  mixer.play("transport-ship");
  mixer.play("message");
  assert.deepEqual(calls, ["message"]);
  h.w.document.querySelector('[data-game-effect="ka-ching"]').click();
  mixer.play("ka-ching");
  assert.deepEqual(calls, ["message", "ka-ching"]);
  h.w.OpenFrontAudioNotifications.destroy();
  mixer.play("transport-ship");
  assert.deepEqual(calls, ["message", "ka-ching", "transport-ship"]);
});

test("native previews use the game recording and panel volume without enabling the effect", (t) => {
  const h = harness(t, { savedSettings: { enabled: false, filterGameEffects: true, volume: 35 } });
  const played = [];
  const playing = new Set();
  h.w.Audio = class {
    async play() { playing.add(this); played.push([this.src, this.volume]); }
    pause() { playing.delete(this); }
  };
  h.w.BOOTSTRAP_CONFIG = { cdnBase: "https://cdn.example/game_assets/", assetManifest: {
    "sounds/effects/build-city.mp3": "/_assets/sounds/effects/build-city.hash.mp3",
  } };
  const doc = h.w.document;
  for (const input of doc.querySelectorAll("[data-game-effect]")) {
    assert.ok(doc.querySelector(`[data-preview-effect="${input.dataset.gameEffect}"]`));
  }
  assert.equal(doc.querySelector('[data-preview-effect="game-start-alert"]'), null);
  doc.querySelector('[data-preview-effect="build-city"]').click();
  doc.querySelector('[data-preview-effect="ka-ching"]').click();
  assert.deepEqual(played, [
    ["https://cdn.example/game_assets/_assets/sounds/effects/build-city.hash.mp3", .35],
    ["/sounds/effects/ka-ching.mp3", .35],
  ]);
  assert.deepEqual([...playing].map((audio) => audio.src), ["/sounds/effects/ka-ching.mp3"]);
  assert.equal(doc.querySelector('[data-game-effect="build-city"]').checked, false);
  h.w.OpenFrontAudioNotifications.destroy();
  assert.equal(playing.size, 0);
});

test("the human conquest ka-ching setting persists and works with the filter on or off", (t) => {
  const h = harness(t);
  const events = [];
  class PlaySoundEffectEvent { constructor(effect) { this.effect = effect; } }
  const bus = { emit(event) { events.push(event); return "delivered"; } };
  h.w.document.querySelector("control-panel").eventBus = bus;
  const kaChing = h.w.document.querySelector("#ofio-human-conquest-ka-ching");
  assert.equal(kaChing.checked, false);
  bus.emit(new PlaySoundEffectEvent("conquered"));
  assert.equal(events.at(-1).effect, "conquered");

  kaChing.click();
  const original = new PlaySoundEffectEvent("conquered");
  assert.equal(bus.emit(original), "delivered");
  assert.equal(events.at(-1).effect, "ka-ching");
  assert.ok(events.at(-1) instanceof PlaySoundEffectEvent);
  assert.equal(original.effect, "conquered");
  bus.emit(new PlaySoundEffectEvent("build-city"));
  assert.equal(events.at(-1).effect, "build-city");
  assert.equal(JSON.parse(h.w.localStorage.getItem("ofio-audio-notifications-settings")).humanConquestKaChing, true);

  h.w.document.querySelector("#ofio-filter-game-effects").click();
  const count = events.length;
  bus.emit(new PlaySoundEffectEvent("conquered"));
  assert.equal(events.length, count, "selecting ka-ching alone leaves human conquest muted");
  h.w.document.querySelector('[data-game-effect="conquered"]').click();
  bus.emit(new PlaySoundEffectEvent("conquered"));
  assert.equal(events.at(-1).effect, "ka-ching");

  h.w.document.querySelector("#ofio-filter-game-effects").click();
  kaChing.click();
  bus.emit(new PlaySoundEffectEvent("conquered"));
  assert.equal(events.at(-1).effect, "conquered");
});

test("the mixer and preview use the saved human conquest cue", (t) => {
  const h = harness(t, { savedSettings: { humanConquestKaChing: true } });
  const calls = [];
  const mixer = { play(cue) { calls.push(cue); } };
  h.w.OpenFrontAPI = { gameView: h.game, soundManager: { mixer } };
  h.poll();
  mixer.play("conquered");
  mixer.play("build-city");
  assert.deepEqual(calls, ["ka-ching", "build-city"]);
  const played = [];
  h.w.Audio = class { async play() { played.push(this.src); } pause() {} };
  h.w.document.querySelector('[data-preview-effect="conquered"]').click();
  assert.deepEqual(played, ["/sounds/effects/ka-ching.mp3"]);
});
