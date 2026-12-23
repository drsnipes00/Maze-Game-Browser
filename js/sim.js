import {
  GATE_ANGLE,
  LAPS,
  PLAYER_RADIUS,
  R,
  RING_COUNT,
  SECTOR_ANGLE,
  SECTORS,
  boundaryRadius,
  angDiff,
  bfsPath,
  buildGraph,
  cellCenter,
  cellId,
  clearLine,
  clockStep,
  collectWalls,
  msUntilTurn,
  contentId,
  doorAt,
  wedgeHolds,
  getCell,
  lapFromRadius,
  lapRadii,
  localToWorldAngle,
  mod,
  normAngle,
  offsetsForStep,
  parseCellId,
  polarToXY,
  poseFromCartesian,
  sectorFromLocalAngle,
  shortestSectorDelta,
  slidePosition,
  worldPose,
} from "./world.js";

export const CATCH_RADIUS = 24;
export const WARN_RADIUS = 120;
export const TURN_DURATION_MS = 2800;
const ENEMY_SPEED = 64;
const CHASE_SPEED = 126;
export const WARDEN_SIGHT = 188;
export const WARDEN_CONE = (72 * Math.PI) / 180;
const PATH_MS = 6500;
const PATH_COOLDOWN_MS = 20000;
const STUN_MS = 4500;
const TRAP_REACH = 28;
const PLOT_REACH = 36;
const STRIKE_MS = 700;
const STRIKE_REACH = 68;
const STRIKE_SPEED = 230;
const RING3_CALL = 320;
const LURE_MS = 7000;
const LURE_TOSS = 150;
const TURN_WARN_MS = 8000;
const OIL_MS = 14000;
const OIL_SIGHT = 110;
const HEARTH_REACH = 42;
const HEARTH_BREATH = 30;

export const CHEST = { r: 32, angle: 0, reach: 28 };

export const PLOTS = [
  { id: "workshop", name: "Workshop", angle: Math.PI, r: 68 },
  { id: "lantern", name: "Lantern", angle: -0.2, r: 70 },
  { id: "trail", name: "Trail camp", angle: 2.55, r: 70 },
  { id: "map", name: "Map lodge", angle: 0.9, r: 70 },
  { id: "hearth", name: "Hearth", angle: 1.95, r: 80 },
];

export const COSTS = {
  workshop: { sap: 3, stone: 2, relics: 0 },
  lantern1: { sap: 2, stone: 1, relics: 0 },
  lantern2: { sap: 1, stone: 1, relics: 1 },
  trail1: { sap: 1, stone: 2, relics: 0 },
  trail2: { sap: 1, stone: 1, relics: 1 },
  map: { sap: 2, stone: 2, relics: 1 },
  exitKey: { sap: 3, stone: 3, relics: 1 },
  trap: { sap: 1, stone: 1, relics: 0 },
  trail3: { sap: 1, stone: 1, relics: 1 },
  lure: { sap: 0, stone: 0, relics: 1 },
  oil: { sap: 2, stone: 0, relics: 0 },
  wedge: { sap: 0, stone: 2, relics: 0 },
  hearth: { sap: 2, stone: 2, relics: 0 },
};

export const RELIC_LINES = [
  "A keeper wrote: the rings turn so the glade can forget the way out.",
  "The warden was a gardener. He agreed to walk the lock he had grown.",
  "Sap paid for the first lantern. Stone paid for the doors between rings.",
  "They sealed the arch so the turning would not spill into the trees.",
  "Scratched small: if he sees you, you were already too late to be still.",
  "The outer ring was the last promise. Beyond it, the arch and the old road.",
  "Relics are the keepers' hours, pocketed so the rings would keep their count.",
  "The glade fire is the only thing the turning does not move.",
];

export function defaultStats() {
  return {
    coneAngle: (74 * Math.PI) / 180,
    viewDistance: 250,
    brightness: 1,
    speed: 108,
    warnRadius: WARN_RADIUS,
    staminaMax: 100,
    breathMax: 100,
  };
}

export function emptyBuildings() {
  return { workshop: 0, lantern: 0, trail: 0, map: 0, hearth: 0 };
}

function saneBuildings(raw) {
  const buildings = emptyBuildings();
  if (!raw) return buildings;
  for (const id of Object.keys(buildings)) {
    const max = id === "lantern" ? 2 : id === "trail" ? 3 : 1;
    const rank = Number(raw[id]) || 0;
    buildings[id] = Math.max(0, Math.min(max, rank));
  }
  return buildings;
}

export function statsFromBuildings(buildings) {
  const stats = defaultStats();
  if (buildings.lantern >= 1) stats.coneAngle = (102 * Math.PI) / 180;
  if (buildings.lantern >= 2) stats.brightness = 1.55;
  if (buildings.trail >= 1) stats.speed = 150;
  if (buildings.trail >= 2) stats.warnRadius = 200;
  if (buildings.trail >= 3) {
    stats.staminaMax = 170;
    stats.breathMax = 170;
  }
  return stats;
}

export function sightRange(sim) {
  let base = sim.stats?.viewDistance || 250;
  if ((sim.oilUntil || 0) > (sim.now || 0)) base += OIL_SIGHT;
  if (sim.player?.place === "ring" && sim.player.ring === 2) return base * 0.62;
  return base;
}

export function canPay(inventory, cost) {
  return inventory.sap >= cost.sap && inventory.stone >= cost.stone && inventory.relics >= cost.relics;
}

export function costLabel(cost) {
  const parts = [];
  if (cost.sap) parts.push(`${cost.sap} sap`);
  if (cost.stone) parts.push(`${cost.stone} stone`);
  if (cost.relics) parts.push(`${cost.relics} relic${cost.relics === 1 ? "" : "s"}`);
  return parts.join(", ");
}

function pay(inventory, cost) {
  inventory.sap -= cost.sap;
  inventory.stone -= cost.stone;
  inventory.relics -= cost.relics;
}

export function nextOffer(buildings, id) {
  if (id === "workshop" && !buildings.workshop) {
    return { cost: COSTS.workshop, note: "The workshop stands in the grass.", rank: 1 };
  }
  if (id === "lantern" && buildings.lantern < 1) {
    return { cost: COSTS.lantern1, note: "The cone of flame widens.", rank: 1 };
  }
  if (id === "lantern" && buildings.lantern < 2) {
    return { cost: COSTS.lantern2, note: "The flame burns brighter.", rank: 2 };
  }
  if (id === "trail" && buildings.trail < 1) {
    return { cost: COSTS.trail1, note: "Your steps quicken.", rank: 1 };
  }
  if (id === "trail" && buildings.trail < 2) {
    return { cost: COSTS.trail2, note: "You hear the warden from farther away.", rank: 2 };
  }
  if (id === "trail" && buildings.trail < 3) {
    return { cost: COSTS.trail3, note: "Your breath and stamina last longer.", rank: 3 };
  }
  if (id === "map" && !buildings.map) {
    return { cost: COSTS.map, note: "The lodge opens onto the cells you have seen.", rank: 1 };
  }
  if (id === "hearth" && !buildings.hearth) {
    return { cost: COSTS.hearth, note: "The hearth is lit. Breath returns faster beside it.", rank: 1 };
  }
  return null;
}

export function hideStartedInTime(spotted, touching) {
  return !spotted && !touching;
}

export function inViewCone(from, facing, target, cone = WARDEN_CONE, range = WARDEN_SIGHT) {
  const dx = target.x - from.x;
  const dy = target.y - from.y;
  const gap = Math.hypot(dx, dy);
  if (gap > range) return false;
  if (gap < 1) return true;
  return Math.abs(angDiff(facing, Math.atan2(dy, dx))) <= cone / 2 + 1e-4;
}

function emptyKeys() {
  const keys = {};
  for (let ring = 2; ring <= RING_COUNT; ring++) keys[ring] = false;
  return keys;
}

function copyKeys(keys) {
  const next = emptyKeys();
  for (let ring = 2; ring <= RING_COUNT; ring++) next[ring] = Boolean(keys?.[ring]);
  return next;
}

function holdsKey(keys) {
  return Object.values(keys || {}).some(Boolean);
}

function saneKeys(save) {
  const keys = emptyKeys();
  if (!save) return keys;
  if (!save.v || save.v < 3) {
    keys[2] = Boolean(save.inventory?.hasKey);
    return keys;
  }
  return copyKeys(save.inventory?.keys);
}

function saneOpen(save) {
  const open = {};
  for (let ring = 2; ring <= RING_COUNT; ring++) open[ring] = false;
  if (!save) return open;
  if (!save.v || save.v < 3) {
    open[2] = Boolean(save.unlocked);
    return open;
  }
  for (let ring = 2; ring <= RING_COUNT; ring++) open[ring] = Boolean(save.open?.[ring]);
  return open;
}

function emptyInventory() {
  return { sap: 0, stone: 0, relics: 0, keys: emptyKeys(), hasExitKey: false, traps: 0, lures: 0, oils: 0, wedges: 0 };
}

function saneJournal(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const lines = [];
  for (const value of raw) {
    const index = Number(value);
    if (!Number.isInteger(index) || index < 0 || index >= RELIC_LINES.length || seen.has(index)) continue;
    seen.add(index);
    lines.push(index);
  }
  return lines;
}

export function nearChest(player) {
  if (!player || player.place !== "glade") return false;
  const here = polarToXY(player.r, player.angle);
  const spot = polarToXY(CHEST.r, CHEST.angle);
  return Math.hypot(here.x - spot.x, here.y - spot.y) < CHEST.reach;
}

function emptyChest() {
  return { sap: 0, stone: 0, relics: 0 };
}

function saneWedges(raw) {
  if (!Array.isArray(raw)) return [];
  const wedges = [];
  for (const item of raw) {
    if (!item) continue;
    const innerRing = Number(item.innerRing);
    const localRing = Number(item.localRing);
    const localSector = Number(item.localSector);
    if (!Number.isInteger(innerRing) || innerRing < 1 || innerRing >= RING_COUNT) continue;
    if (!Number.isInteger(localRing) || localRing < 1 || localRing > RING_COUNT) continue;
    if (!Number.isInteger(localSector) || localSector < 0 || localSector >= SECTORS) continue;
    const turnsLeft = Number.isFinite(item.turnsLeft) ? Math.max(0, Math.floor(item.turnsLeft)) : 0;
    wedges.push({ innerRing, localRing, localSector, untilStep: turnsLeft });
  }
  return wedges;
}

export function nearHearth(sim) {
  if (!sim?.buildings?.hearth || sim.player?.place !== "glade") return false;
  const plot = PLOTS.find((item) => item.id === "hearth");
  if (!plot) return false;
  const here = polarToXY(sim.player.r, sim.player.angle);
  const spot = polarToXY(plot.r, plot.angle);
  return Math.hypot(here.x - spot.x, here.y - spot.y) < HEARTH_REACH;
}

function saneChest(raw) {
  const chest = emptyChest();
  if (!raw) return chest;
  for (const item of ["sap", "stone", "relics"]) {
    const value = Number(raw[item]);
    chest[item] = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  }
  return chest;
}

export function transferChest(sim, item, direction) {
  if (!["sap", "stone", "relics"].includes(item)) return false;
  if (direction === "in") {
    const amount = sim.inventory[item] || 0;
    if (!amount) return false;
    sim.chest[item] += amount;
    sim.inventory[item] = 0;
  } else if (direction === "out") {
    const amount = sim.chest[item] || 0;
    if (!amount) return false;
    sim.inventory[item] += amount;
    sim.chest[item] = 0;
  } else {
    return false;
  }
  sim.dirty = true;
  return true;
}

export function nearestPlot(player) {
  if (!player || player.place !== "glade") return null;
  const here = polarToXY(player.r, player.angle);
  let best = null;
  let bestDistance = PLOT_REACH;
  for (const plot of PLOTS) {
    const spot = polarToXY(plot.r, plot.angle);
    const distance = Math.hypot(here.x - spot.x, here.y - spot.y);
    if (distance < bestDistance) {
      best = plot;
      bestDistance = distance;
    }
  }
  return best;
}

function spawnPlayer() {
  return { place: "glade", ring: 0, r: 22, angle: Math.PI / 2 };
}

function freshEnemy(world) {
  const stop = world.patrol[0];
  const next = world.patrol[1] || stop;
  const angle = (stop.sector + 0.5) * SECTOR_ANGLE;
  const nextAngle = (next.sector + 0.5) * SECTOR_ANGLE;
  const { inner, outer } = lapRadii(1, stop.lap);
  const r = (inner + outer) / 2;
  const from = polarToXY(r, localToWorldAngle(angle, 0));
  const nextRadii = lapRadii(1, next.lap);
  const to = polarToXY((nextRadii.inner + nextRadii.outer) / 2, localToWorldAngle(nextAngle, 0));
  return {
    ring: 1,
    r,
    angle,
    facing: Math.atan2(to.y - from.y, to.x - from.x),
    target: null,
    stunUntil: 0,
    strikeUntil: 0,
    strikeRecover: 0,
    interest: "",
  };
}

function sanePlayer(player) {
  if (!player || player.place !== "glade" && player.place !== "ring") return null;
  if (!Number.isFinite(player.r) || !Number.isFinite(player.angle)) return null;
  if (player.place === "ring" && (player.ring < 1 || player.ring > RING_COUNT)) return null;
  return {
    place: player.place,
    ring: player.place === "glade" ? 0 : player.ring,
    r: player.r,
    angle: player.angle,
  };
}

export function createSim(world, save) {
  const buildings = saneBuildings(save?.buildings);
  const stats = statsFromBuildings(buildings);
  const legacy = Boolean(save && save.v && save.v < 3);
  const enemy = !legacy && save?.enemy && Number.isFinite(save.enemy.r)
    ? {
        ring: save.enemy.ring >= 1 && save.enemy.ring <= RING_COUNT ? save.enemy.ring : 1,
        r: save.enemy.r,
        angle: save.enemy.angle,
        facing: Number.isFinite(save.enemy.facing) ? save.enemy.facing : GATE_ANGLE,
        target: save.enemy.target || null,
        stunUntil: 0,
        strikeUntil: 0,
        strikeRecover: 0,
        interest: "",
      }
    : freshEnemy(world);
  const inventory = emptyInventory();
  inventory.sap = save?.inventory?.sap || 0;
  inventory.stone = save?.inventory?.stone || 0;
  inventory.relics = save?.inventory?.relics || 0;
  inventory.hasExitKey = Boolean(save?.inventory?.hasExitKey);
  inventory.traps = save?.inventory?.traps || 0;
  inventory.lures = save?.inventory?.lures || 0;
  inventory.oils = save?.inventory?.oils || 0;
  inventory.wedges = save?.inventory?.wedges || 0;
  inventory.keys = saneKeys(save);
  return {
    world,
    player: (legacy ? null : sanePlayer(save?.player)) || spawnPlayer(),
    inventory,
    buildings,
    traps: Array.isArray(save?.traps)
      ? save.traps.filter((trap) => trap && Number.isFinite(trap.r) && Number.isFinite(trap.angle) && trap.ring >= 1)
      : [],
    wedges: saneWedges(save?.wedges),
    oilUntil: 0,
    now: 0,
    open: saneOpen(save),
    exitDiscovered: Boolean(save?.exitDiscovered),
    won: Boolean(save?.won),
    bags: legacy || !Array.isArray(save?.bags) ? [] : save.bags,
    seen: new Set(legacy ? [] : save?.seen || []),
    picked: new Set(legacy ? [] : save?.picked || []),
    enemy,
    stats,
    facing: GATE_ANGLE,
    debugSteps: 0,
    bagSeq: save?.bagSeq || 1,
    pathUntil: 0,
    pathCooldown: 0,
    pathPoints: null,
    invulnUntil: 0,
    note: "",
    noteUntil: 0,
    hint: "",
    nearDoor: false,
    nearPlot: null,
    hiding: false,
    hidInTime: false,
    hideJudged: false,
    danger: 0,
    hear: 0,
    elapsed: Number(save?.elapsed) || 0,
    stamina: Number.isFinite(save?.stamina)
      ? Math.min(stats.staminaMax, save.stamina)
      : Number.isFinite(save?.energy)
        ? Math.min(stats.staminaMax, save.energy)
        : stats.staminaMax,
    breath: Number.isFinite(save?.breath) ? Math.min(stats.breathMax, save.breath) : stats.breathMax,
    winded: false,
    breathless: false,
    sprinting: false,
    slowUntil: 0,
    alertUntil: 0,
    sprung: new Set(Array.isArray(save?.sprung) ? save.sprung : []),
    cue: "",
    spotEdge: false,
    wasSpotted: false,
    journal: saneJournal(save?.journal),
    chest: saneChest(save?.chest),
    chestOpen: false,
    nearChest: false,
    falls: Number.isFinite(save?.falls) && save.falls > 0 ? Math.floor(save.falls) : 0,
    lure: null,
    noise: null,
    noiseNoted: 0,
    turnWarned: false,
    lastRing: save?.player?.place === "ring" ? save.player.ring : 0,
    dirty: false,
    lastStep: null,
    frameWalls: [],
    offsets: offsetsForStep(0),
    displayOffsets: offsetsForStep(0),
    turn: null,
    turning: 0,
    turnEdge: false,
    playerMoved: false,
    foeMoved: false,
    spotted: false,
    step: 0,
  };
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2;
}

function startTurn(sim, fromOffsets, toOffsets, now) {
  const from = {};
  const delta = {};
  let any = false;
  for (let ring = 1; ring <= RING_COUNT; ring++) {
    const startVal = fromOffsets?.[ring] ?? toOffsets[ring] ?? 0;
    const d = shortestSectorDelta(startVal, toOffsets[ring] ?? 0);
    from[ring] = startVal;
    delta[ring] = d;
    if (Math.abs(d) > 1e-6) any = true;
  }
  if (!any) {
    sim.turn = null;
    sim.turning = 0;
    sim.displayOffsets = { ...toOffsets };
    return;
  }
  sim.turn = { start: now, duration: TURN_DURATION_MS, from, delta };
  sim.turnEdge = true;
}

function updateTurn(sim, now) {
  if (!sim.turn) {
    sim.displayOffsets = { ...sim.offsets };
    sim.turning = 0;
    return;
  }
  const raw = Math.max(0, Math.min(1, (now - sim.turn.start) / sim.turn.duration));
  if (raw >= 1) {
    sim.turn = null;
    sim.displayOffsets = { ...sim.offsets };
    sim.turning = 0;
    return;
  }
  const eased = easeInOutCubic(raw);
  const next = {};
  for (let ring = 1; ring <= RING_COUNT; ring++) {
    next[ring] = mod(sim.turn.from[ring] + sim.turn.delta[ring] * eased, SECTORS);
  }
  sim.displayOffsets = next;
  sim.turning = Math.sin(raw * Math.PI);
}

function clearSeamOverlap(sim) {
  const clearance = PLAYER_RADIUS + 3;
  if (sim.player.place === "glade") {
    if (sim.player.r > R.glade - clearance) sim.player.r = R.glade - clearance;
    return;
  }
  if (sim.player.place !== "ring") return;
  const inner = sim.player.ring === 1 ? R.glade : boundaryRadius(sim.player.ring - 1);
  const outer = boundaryRadius(sim.player.ring);
  if (sim.player.r < inner + clearance) sim.player.r = inner + clearance;
  else if (sim.player.ring < RING_COUNT && sim.player.r > outer - clearance) sim.player.r = outer - clearance;
}

function setNote(sim, text, now, ms = 3200) {
  sim.note = text;
  sim.noteUntil = now + ms;
}

function playerNode(player) {
  if (player.place !== "ring") return "glade";
  const sector = sectorFromLocalAngle(player.angle);
  const lap = lapFromRadius(player.ring, player.r);
  return cellId(player.ring, lap, sector);
}

function computePath(sim, offsets, visualOffsets = offsets) {
  if (sim.player.place === "glade") return null;
  const adj = buildGraph(sim.world, offsets, sim.open, sim.wedges, sim.step);
  const ids = bfsPath(adj, playerNode(sim.player), "glade");
  if (!ids) return null;
  const pose = worldPose(sim.player, visualOffsets);
  const points = [];
  for (const id of ids) {
    if (id === "glade") {
      points.push(polarToXY(R.glade - 16, GATE_ANGLE));
      points.push(polarToXY(48, GATE_ANGLE));
    } else {
      const { ring, lap, sector } = parseCellId(id);
      points.push(cellCenter(ring, lap, sector, visualOffsets[ring]));
    }
  }
  if (points.length) points[0] = { x: pose.x, y: pose.y };
  return points;
}

function nearDoorway(player, offsets, open, wedges, step) {
  if (player.place !== "ring") return null;
  const worldSector = mod(sectorFromLocalAngle(player.angle) + (offsets[player.ring] || 0), SECTORS);
  const candidates = [];
  if (player.ring < RING_COUNT && player.r > boundaryRadius(player.ring) - 46) {
    candidates.push(player.ring);
  }
  if (player.ring > 1 && player.r < boundaryRadius(player.ring - 1) + 46) {
    candidates.push(player.ring - 1);
  }
  for (const innerRing of candidates) {
    const aligned = doorAt(worldSector, offsets, innerRing);
    const wedged = wedgeHolds(wedges, offsets, innerRing, worldSector, step);
    if (!aligned && !wedged) continue;
    return { innerRing, opens: innerRing + 1, open: Boolean(open[innerRing + 1]), wedged };
  }
  return null;
}

function moveSpeed(sim, now) {
  let speed = sim.stats.speed || 108;
  if (now < sim.slowUntil) speed *= 0.45;
  if (sim.sprinting) speed *= 1.62;
  return speed;
}

function movePlayer(sim, input, dt, offsets, walls, now) {
  if (sim.won || sim.hiding) return 0;
  let mx = 0;
  let my = 0;
  if (input.up) my -= 1;
  if (input.down) my += 1;
  if (input.left) mx -= 1;
  if (input.right) mx += 1;
  const mag = Math.hypot(mx, my);
  if (mag === 0) return 0;
  const scale = (moveSpeed(sim, now) * dt) / mag;
  const pose = worldPose(sim.player, offsets);
  const next = slidePosition(pose.x, pose.y, mx * scale, my * scale, PLAYER_RADIUS, walls);
  if (!Number.isFinite(next.x) || !Number.isFinite(next.y)) return 0;
  sim.player = poseFromCartesian(next.x, next.y, offsets);
  return Math.hypot(next.x - pose.x, next.y - pose.y);
}

function takeCell(sim, cell, ring, now) {
  const id = contentId(ring, cell.lap, cell.sector);
  let gained = false;
  if (cell.sap) {
    sim.inventory.sap += cell.sap;
    cell.sap = 0;
    gained = true;
  }
  if (cell.stone) {
    sim.inventory.stone += cell.stone;
    cell.stone = 0;
    gained = true;
  }
  if (cell.relic) {
    sim.inventory.relics += 1;
    cell.relic = false;
    gained = true;
    const index = (cell.line || 0) % RELIC_LINES.length;
    if (!sim.journal.includes(index)) sim.journal.push(index);
    setNote(sim, RELIC_LINES[index], now, 5600);
  }
  if (cell.key) {
    const opens = cell.keyFor || 2;
    sim.inventory.keys[opens] = true;
    cell.key = false;
    gained = true;
    setNote(sim, `You found the gold key to ring ${opens}.`, now, 3600);
  }
  if (gained) {
    sim.picked.add(id);
    sim.dirty = true;
  }
}

function collectPickups(sim, offsets, now) {
  const player = sim.player;
  if (player.place === "ring") {
    const sector = sectorFromLocalAngle(player.angle);
    const lap = lapFromRadius(player.ring, player.r);
    const cell = getCell(sim.world, player.ring, lap, sector);
    if (cell) takeCell(sim, cell, player.ring, now);
  }
  const pose = worldPose(sim.player, offsets);
  const keep = [];
  for (const bag of sim.bags) {
    const spot = bagWorld(bag, offsets);
    if (Math.hypot(pose.x - spot.x, pose.y - spot.y) < 36) {
      sim.inventory.sap += bag.sap || 0;
      sim.inventory.stone += bag.stone || 0;
      sim.inventory.relics += bag.relics || 0;
      sim.inventory.traps += bag.traps || 0;
      sim.inventory.lures += bag.lures || 0;
      sim.inventory.oils += bag.oils || 0;
      sim.inventory.wedges += bag.wedges || 0;
      if (bag.hasKey) sim.inventory.keys[2] = true;
      if (bag.keys) {
        for (let ring = 2; ring <= RING_COUNT; ring++) {
          if (bag.keys[ring]) sim.inventory.keys[ring] = true;
        }
      }
      if (bag.hasExitKey) sim.inventory.hasExitKey = true;
      setNote(sim, "You recovered your pack.", now);
      sim.dirty = true;
    } else {
      keep.push(bag);
    }
  }
  sim.bags = keep;
}

export function bagWorld(bag, offsets) {
  if (bag.place !== "ring") return polarToXY(bag.r, bag.angle);
  const offset = offsets[bag.ring] ?? 0;
  return polarToXY(bag.r, localToWorldAngle(bag.angle, offset));
}

function dropPack(sim, now) {
  const inv = sim.inventory;
  const carried = inv.sap || inv.stone || inv.relics || holdsKey(inv.keys) || inv.hasExitKey || inv.traps || inv.lures || inv.oils || inv.wedges;
  if (carried) {
    const player = sim.player;
    sim.bags.push({
      id: `bag-${sim.bagSeq++}`,
      place: player.place,
      ring: player.ring,
      r: player.r,
      angle: player.angle,
      sap: inv.sap,
      stone: inv.stone,
      relics: inv.relics,
      keys: copyKeys(inv.keys),
      hasExitKey: inv.hasExitKey,
      traps: inv.traps,
      lures: inv.lures,
      oils: inv.oils,
      wedges: inv.wedges,
    });
    setNote(sim, "The warden's strike sends you back. Your pack was left behind.", now, 4200);
  } else {
    setNote(sim, "The warden's strike sends you back to the glade.", now, 4200);
  }
  sim.inventory = emptyInventory();
  sim.falls += 1;
  sim.chestOpen = false;
  sim.enemy.strikeUntil = 0;
  sim.enemy.strikeRecover = now + 800;
  sim.hiding = false;
  sim.hidInTime = false;
  sim.hideJudged = false;
  sim.player = spawnPlayer();
  sim.invulnUntil = now + 2500;
  sim.dirty = true;
}

function enemyNode(enemy) {
  const sector = sectorFromLocalAngle(enemy.angle);
  const lap = lapFromRadius(enemy.ring || 1, enemy.r);
  return cellId(enemy.ring || 1, lap, sector);
}

function nodeCenter(id, offsets) {
  if (id === "glade") return polarToXY(R.glade - 24, GATE_ANGLE);
  const { ring, lap, sector } = parseCellId(id);
  return cellCenter(ring, lap, sector, offsets[ring] || 0);
}

function pickPatrolTarget(sim) {
  const rings = [1];
  for (let ring = 2; ring <= RING_COUNT; ring++) if (sim.open[ring]) rings.push(ring);
  const bag = [];
  rings.forEach((ring, index) => {
    for (let n = 0; n < index + 1; n++) bag.push(ring);
  });
  const ring = bag[Math.floor(Math.random() * bag.length)];
  return {
    ring,
    lap: Math.floor(Math.random() * LAPS),
    sector: Math.floor(Math.random() * SECTORS),
  };
}

function stepEnemy(sim, dest, step, offsets, walls) {
  const pos = enemyWorld(sim, offsets);
  const dx = dest.x - pos.x;
  const dy = dest.y - pos.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.001) return dist;
  const move = Math.min(dist, step);
  const next = slidePosition(pos.x, pos.y, (dx / dist) * move, (dy / dist) * move, 11, walls);
  const pose = poseFromCartesian(next.x, next.y, offsets);
  if (pose.place !== "ring") return dist;
  if (Math.hypot(next.x - pos.x, next.y - pos.y) > 0.12) sim.foeMoved = true;
  sim.enemy.ring = pose.ring;
  sim.enemy.r = pose.r;
  sim.enemy.angle = pose.angle;
  if (move > 0.4) sim.enemy.facing = Math.atan2(dy, dx);
  return dist;
}

function striking(sim, now) {
  return Boolean(sim.enemy.strikeUntil) && now < sim.enemy.strikeUntil;
}

function patrolSpeed(sim) {
  return sim.enemy.ring === 4 ? ENEMY_SPEED * 1.55 : ENEMY_SPEED;
}

function cellOf(ring, r, angle) {
  return {
    ring,
    lap: lapFromRadius(ring, r),
    sector: sectorFromLocalAngle(angle),
  };
}

function interestGoal(sim, now) {
  if (sim.lure && now < sim.lure.until && (sim.lure.ring === 1 || sim.open[sim.lure.ring])) {
    return { ...cellOf(sim.lure.ring, sim.lure.r, sim.lure.angle), kind: "lure" };
  }
  if (sim.noise && now < sim.noise.until && (sim.noise.ring === 1 || sim.open[sim.noise.ring])) {
    return { ...cellOf(sim.noise.ring, sim.noise.r, sim.noise.angle), kind: "noise" };
  }
  const bag = [...sim.bags].reverse().find((item) => item.place === "ring" && (item.ring === 1 || sim.open[item.ring]));
  if (bag) return { ...cellOf(bag.ring, bag.r, bag.angle), kind: "bag" };
  return null;
}

function moveEnemy(sim, dt, now, chase) {
  if (now < sim.enemy.stunUntil) {
    sim.enemy.strikeUntil = 0;
    return;
  }
  const offsets = sim.offsets;
  const visOffsets = sim.displayOffsets || offsets;
  const walls = sim.frameWalls;
  const lunging = striking(sim, now);
  const speed = (lunging ? STRIKE_SPEED : chase ? CHASE_SPEED : patrolSpeed(sim)) * dt;
  let goalId = null;
  let hold = false;
  if ((chase || lunging) && sim.player.place === "ring") {
    sim.enemy.interest = "hunt";
    goalId = playerNode(sim.player);
  } else {
    const interest = interestGoal(sim, now);
    if (interest) {
      hold = true;
      sim.enemy.interest = interest.kind;
      goalId = cellId(interest.ring, interest.lap, interest.sector);
    } else {
      sim.enemy.interest = "";
      if (!sim.enemy.target) sim.enemy.target = pickPatrolTarget(sim);
      goalId = cellId(sim.enemy.target.ring, sim.enemy.target.lap, sim.enemy.target.sector);
    }
  }
  const adj = buildGraph(sim.world, offsets, sim.open, sim.wedges, sim.step);
  const path = bfsPath(adj, enemyNode(sim.enemy), goalId);
  if (!path || path.length < 2) {
    if (hold && sim.enemy.interest === "lure") {
      sim.lure = null;
      setNote(sim, "The warden finds the cracked hour.", now, 1800);
    }
    if (!hold) sim.enemy.target = pickPatrolTarget(sim);
    return;
  }
  const dest = nodeCenter(path[1], visOffsets);
  const remaining = stepEnemy(sim, dest, speed, visOffsets, walls);
  if (hold && sim.enemy.interest === "lure" && path.length <= 2 && remaining < 22) {
    sim.lure = null;
    setNote(sim, "The warden finds the cracked hour.", now, 1800);
  }
  if (!chase && !hold && path.length <= 2 && remaining < 20) sim.enemy.target = pickPatrolTarget(sim);
}

function enemyWorld(sim, offsets) {
  const ring = sim.enemy.ring || 1;
  const angle = localToWorldAngle(sim.enemy.angle, offsets[ring] || 0);
  return { ...polarToXY(sim.enemy.r, angle), angle, r: sim.enemy.r, ring };
}

export function wardenSees(sim, offsets, walls) {
  if (sim.player.place !== "ring") return false;
  if (sim.hiding && sim.hidInTime) return false;
  const foe = enemyWorld(sim, offsets);
  const player = worldPose(sim.player, offsets);
  if (!inViewCone(foe, sim.enemy.facing, player)) return false;
  return clearLine(foe.x, foe.y, player.x, player.y, walls);
}

function markSeen(sim, offsets, walls) {
  const pose = worldPose(sim.player, offsets);
  if (sim.player.place === "ring") {
    const sector = sectorFromLocalAngle(sim.player.angle);
    const lap = lapFromRadius(sim.player.ring, sim.player.r);
    sim.seen.add(contentId(sim.player.ring, lap, sector));
  }
  const half = sim.stats.coneAngle / 2;
  for (let ring = 1; ring <= RING_COUNT; ring++) {
    for (let lap = 0; lap < LAPS; lap++) {
      for (let sector = 0; sector < SECTORS; sector++) {
        const id = contentId(ring, lap, sector);
        if (sim.seen.has(id)) continue;
        const center = cellCenter(ring, lap, sector, offsets[ring]);
        const dx = center.x - pose.x;
        const dy = center.y - pose.y;
        const distance = Math.hypot(dx, dy);
        if (distance > sightRange(sim)) continue;
        if (Math.abs(angDiff(sim.facing, Math.atan2(dy, dx))) > half) continue;
        if (clearLine(pose.x, pose.y, center.x, center.y, walls)) sim.seen.add(id);
      }
    }
  }
}

function discoverExit(sim, offsets, now) {
  if (sim.exitDiscovered || !atExit(sim)) return;
  void offsets;
  sim.exitDiscovered = true;
  sim.dirty = true;
  setNote(sim, "The arch is sealed shut. It will take a crafted key.", now, 5200);
}

function atExit(sim) {
  if (sim.player.place !== "ring") return false;
  const exit = sim.world.exit;
  if (sim.player.ring !== exit.ring) return false;
  const sector = sectorFromLocalAngle(sim.player.angle);
  const lap = lapFromRadius(sim.player.ring, sim.player.r);
  return lap === exit.lap && sector === exit.sector;
}

function nextClosedRing(sim) {
  for (let ring = 2; ring <= RING_COUNT; ring++) {
    if (!sim.open[ring]) return ring;
  }
  return null;
}

function bagHoldsKey(sim, ring) {
  return sim.bags.some((bag) => bag.keys?.[ring] || (ring === 2 && bag.hasKey));
}

function exitKeyOutstanding(sim) {
  return sim.inventory.hasExitKey || sim.bags.some((bag) => bag.hasExitKey);
}

export function objectiveText(sim) {
  if (sim.won) return "The arch opens. You leave the maze.";
  if (sim.inventory.hasExitKey) return "Take the crafted key to the sealed arch.";
  if (sim.bags.some((bag) => bag.hasExitKey)) return "Your exit key lies where you fell.";
  if (sim.exitDiscovered && !sim.buildings.workshop) return "Raise a workshop in the glade, then craft the exit key.";
  if (sim.exitDiscovered) return "Craft the exit key at the workshop.";
  const closed = nextClosedRing(sim);
  if (!closed) return "Every ring is open. Find the sealed arch.";
  if (sim.inventory.keys[closed]) return `Take the gold key to a door into ring ${closed}.`;
  if (bagHoldsKey(sim, closed)) return "Your gold key lies where you fell. Recover it.";
  if (closed === 2) return "Find the gold key in the inner maze.";
  return `Find the gold key in ring ${closed - 1}.`;
}

function plotHint(plot, buildings, inventory) {
  const offer = nextOffer(buildings, plot.id);
  if (!offer) {
    if (plot.id === "workshop") return "The workshop can craft an exit key, a trap, a cracked hour, lamp oil, or a door wedge.";
    if (plot.id === "hearth") return "The hearth fills your breath.";
    return `${plot.name} is finished.`;
  }
  const affordable = canPay(inventory, offer.cost) ? "Press E." : `Needs ${costLabel(offer.cost)}.`;
  return `${plot.name}. ${affordable}`;
}

export function tryBuild(sim, now) {
  const plot = nearestPlot(sim.player);
  if (!plot) return false;
  const offer = nextOffer(sim.buildings, plot.id);
  if (!offer) {
    setNote(sim, plot.id === "workshop" ? "Use the workshop to craft." : `${plot.name} is finished.`, now, 1600);
    return true;
  }
  if (!canPay(sim.inventory, offer.cost)) {
    setNote(sim, `${plot.name} needs ${costLabel(offer.cost)}.`, now, 2400);
    return true;
  }
  pay(sim.inventory, offer.cost);
  sim.buildings[plot.id] = offer.rank;
  sim.stats = statsFromBuildings(sim.buildings);
  sim.dirty = true;
  setNote(sim, offer.note, now, 3000);
  return true;
}

export function tryCraft(sim, kind, now) {
  if (!sim.buildings.workshop || sim.won) return;
  if (kind === "exit") {
    if (exitKeyOutstanding(sim)) {
      setNote(sim, "You already have an exit key.", now, 1800);
      return;
    }
    if (!canPay(sim.inventory, COSTS.exitKey)) {
      setNote(sim, `The exit key needs ${costLabel(COSTS.exitKey)}.`, now, 2400);
      return;
    }
    pay(sim.inventory, COSTS.exitKey);
    sim.inventory.hasExitKey = true;
    setNote(sim, "You craft the exit key.", now, 2800);
  } else if (kind === "lure") {
    if (sim.inventory.lures >= 2) {
      setNote(sim, "You can carry two cracked hours.", now, 1800);
      return;
    }
    if (!canPay(sim.inventory, COSTS.lure)) {
      setNote(sim, `A cracked hour needs ${costLabel(COSTS.lure)}.`, now, 2000);
      return;
    }
    pay(sim.inventory, COSTS.lure);
    sim.inventory.lures += 1;
    setNote(sim, "You crack a keeper's hour. Throw it to draw the warden.", now, 2400);
  } else if (kind === "oil") {
    if ((sim.inventory.oils || 0) >= 2) {
      setNote(sim, "You can carry two flasks of lamp oil.", now, 1800);
      return;
    }
    if (!canPay(sim.inventory, COSTS.oil)) {
      setNote(sim, `Lamp oil needs ${costLabel(COSTS.oil)}.`, now, 2000);
      return;
    }
    pay(sim.inventory, COSTS.oil);
    sim.inventory.oils = (sim.inventory.oils || 0) + 1;
    setNote(sim, "You fill a flask of lamp oil. Press H to burn it.", now, 2400);
  } else if (kind === "wedge") {
    if ((sim.inventory.wedges || 0) >= 2) {
      setNote(sim, "You can carry two door wedges.", now, 1800);
      return;
    }
    if (!canPay(sim.inventory, COSTS.wedge)) {
      setNote(sim, `A door wedge needs ${costLabel(COSTS.wedge)}.`, now, 2000);
      return;
    }
    pay(sim.inventory, COSTS.wedge);
    sim.inventory.wedges = (sim.inventory.wedges || 0) + 1;
    setNote(sim, "You cut a door wedge. Press R in an open ring door.", now, 2400);
  } else {
    if (sim.inventory.traps >= 3) {
      setNote(sim, "You can carry three traps.", now, 1800);
      return;
    }
    if (!canPay(sim.inventory, COSTS.trap)) {
      setNote(sim, `A trap needs ${costLabel(COSTS.trap)}.`, now, 2000);
      return;
    }
    pay(sim.inventory, COSTS.trap);
    sim.inventory.traps += 1;
    setNote(sim, "You craft a stun trap.", now, 2000);
  }
  sim.dirty = true;
}

function placeTrap(sim, now) {
  if (sim.inventory.traps <= 0) {
    setNote(sim, "Craft a trap at the workshop.", now, 1800);
    return;
  }
  if (sim.player.place !== "ring") {
    setNote(sim, "Set the trap in the maze.", now, 1800);
    return;
  }
  sim.traps.push({ ring: sim.player.ring, r: sim.player.r, angle: sim.player.angle });
  sim.inventory.traps -= 1;
  sim.dirty = true;
  setNote(sim, "You set the trap.", now, 1800);
}

function springTraps(sim, now) {
  if (now < sim.enemy.stunUntil) return;
  const keep = [];
  let sprung = false;
  for (const trap of sim.traps) {
    if (sprung || trap.ring !== sim.enemy.ring) {
      keep.push(trap);
      continue;
    }
    const da = angDiff(sim.enemy.angle, trap.angle);
    const distance = Math.hypot(sim.enemy.r - trap.r, da * Math.max(sim.enemy.r, 40));
    if (distance < TRAP_REACH) {
      sim.enemy.stunUntil = now + STUN_MS;
      sprung = true;
      sim.dirty = true;
      setNote(sim, "The trap springs. The warden is held.", now, 2800);
    } else {
      keep.push(trap);
    }
  }
  sim.traps = keep;
}

function refreshStamina(sim, input, dt) {
  const max = sim.stats.staminaMax || 100;
  const moving = Boolean(input.up || input.down || input.left || input.right);
  const wantSprint = Boolean(input.sprint) && moving && !sim.hiding && !sim.won;
  if (wantSprint && !sim.winded && sim.stamina > 0) {
    sim.stamina = Math.max(0, sim.stamina - 32 * dt);
    sim.sprinting = true;
    if (sim.stamina <= 0) sim.winded = true;
  } else {
    sim.sprinting = false;
    sim.stamina = Math.min(max, sim.stamina + 14 * dt);
    if (sim.winded && sim.stamina >= max * 0.3) sim.winded = false;
  }
}

function refreshBreath(sim, dt, now) {
  const max = sim.stats.breathMax || 100;
  if (sim.hiding && !sim.breathless && sim.breath > 0) {
    sim.breath = Math.max(0, sim.breath - 24 * dt);
    if (sim.breath <= 0) {
      sim.breathless = true;
      sim.hiding = false;
      sim.hidInTime = false;
      sim.hideJudged = false;
      setNote(sim, "Your breath gives out.", now, 1800);
    }
  } else {
    const refill = nearHearth(sim) ? HEARTH_BREATH : 12;
    sim.breath = Math.min(max, sim.breath + refill * dt);
    if (sim.breathless && sim.breath >= max * 0.3) sim.breathless = false;
  }
}

function springHazard(sim, now) {
  if (!sim.sprinting || sim.player.place !== "ring") return;
  const sector = sectorFromLocalAngle(sim.player.angle);
  const lap = lapFromRadius(sim.player.ring, sim.player.r);
  const cell = getCell(sim.world, sim.player.ring, lap, sector);
  if (!cell?.hazard || cell.hazardSprung) return;
  cell.hazardSprung = true;
  sim.sprung.add(contentId(sim.player.ring, lap, sector));
  sim.dirty = true;
  if (cell.hazard === "alarm") {
    sim.alertUntil = now + 5600;
    sim.cue = "alarm";
    setNote(sim, "The trap cries out. The warden hears it.", now, 2800);
  } else {
    sim.slowUntil = now + 3400;
    sim.cue = "snare";
    setNote(sim, "A snare bites your ankle.", now, 2400);
  }
}

function shoveFromDoor(sim, now) {
  const door = nearDoorway(sim.player, sim.offsets, sim.open, sim.wedges, sim.step);
  if (!door || sim.player.place !== "ring") return false;
  if (door.wedged) return false;
  const boundary = boundaryRadius(door.innerRing);
  if (sim.player.ring === door.innerRing) sim.player.r = Math.min(sim.player.r, boundary - 62);
  else if (sim.player.ring === door.innerRing + 1) sim.player.r = Math.max(sim.player.r, boundary + 62);
  sim.cue = "shove";
  setNote(sim, "The turning door shoves you back.", now, 2200);
  return true;
}

function warnTurn(sim, now) {
  const left = msUntilTurn(now);
  if (left > TURN_WARN_MS) {
    sim.turnWarned = false;
    return;
  }
  const door = nearDoorway(sim.player, sim.offsets, sim.open, sim.wedges, sim.step);
  if (sim.turnWarned || !door || door.wedged) return;
  sim.turnWarned = true;
  sim.cue = "groan";
  setNote(sim, "The rings groan. Leave the doorway.", now, 2200);
}

function mentionRing(sim, now) {
  const ring = sim.player.place === "ring" ? sim.player.ring : 0;
  if (ring === sim.lastRing) return;
  sim.lastRing = ring;
  if (now < sim.noteUntil) return;
  if (ring === 2) setNote(sim, "The flame burns lower in this ring.", now, 2200);
  else if (ring === 3) setNote(sim, "Sound carries far in this ring.", now, 2200);
  else if (ring === 4) setNote(sim, "This ring is the warden's old patrol.", now, 2200);
}

function callFromSprint(sim, now, moved) {
  if (!sim.sprinting || moved < 0.4 || sim.player.place !== "ring" || sim.player.ring !== 3) return;
  const vis = sim.displayOffsets || sim.offsets;
  const player = worldPose(sim.player, vis);
  const foe = enemyWorld(sim, vis);
  if (Math.hypot(player.x - foe.x, player.y - foe.y) > RING3_CALL) return;
  sim.noise = { ring: sim.player.ring, r: sim.player.r, angle: sim.player.angle, until: now + 2400 };
  if (now < sim.noiseNoted) return;
  sim.noiseNoted = now + 2400;
  sim.cue = "call";
  setNote(sim, "Your sprint carries through the third ring.", now, 1800);
}

function throwLure(sim, now) {
  if (sim.inventory.lures <= 0) {
    setNote(sim, "Crack a relic hour at the workshop.", now, 1600);
    return;
  }
  if (sim.player.place !== "ring") {
    setNote(sim, "Throw it from the maze.", now, 1600);
    return;
  }
  const vis = sim.displayOffsets || sim.offsets;
  const pose = worldPose(sim.player, vis);
  const next = slidePosition(
    pose.x,
    pose.y,
    Math.cos(sim.facing) * LURE_TOSS,
    Math.sin(sim.facing) * LURE_TOSS,
    4,
    sim.frameWalls,
  );
  const landed = poseFromCartesian(next.x, next.y, vis);
  if (landed.place !== "ring") {
    setNote(sim, "The hour falls short of the maze.", now, 1400);
    return;
  }
  sim.inventory.lures -= 1;
  sim.lure = { ring: landed.ring, r: landed.r, angle: landed.angle, until: now + LURE_MS };
  sim.dirty = true;
  sim.cue = "lure";
  setNote(sim, "The cracked hour rings where it lands.", now, 1800);
}

function expireWedges(sim) {
  const keep = (sim.wedges || []).filter((wedge) => sim.step <= wedge.untilStep);
  if (keep.length !== (sim.wedges || []).length) {
    sim.wedges = keep;
    sim.dirty = true;
  } else {
    sim.wedges = keep;
  }
}

function useOil(sim, now) {
  if ((sim.inventory.oils || 0) <= 0) {
    setNote(sim, "Craft lamp oil at the workshop.", now, 1800);
    return;
  }
  sim.inventory.oils -= 1;
  sim.oilUntil = now + OIL_MS;
  sim.now = now;
  sim.dirty = true;
  setNote(sim, "The lamp oil catches. The flame reaches farther.", now, 2200);
}

function placeWedge(sim, now) {
  if ((sim.inventory.wedges || 0) <= 0) {
    setNote(sim, "Craft a door wedge at the workshop.", now, 1800);
    return;
  }
  const door = nearDoorway(sim.player, sim.offsets, sim.open, sim.wedges, sim.step);
  if (!door || !door.open) {
    setNote(sim, "Stand in an open ring door to set the wedge.", now, 2000);
    return;
  }
  if (door.wedged) {
    setNote(sim, "A wedge already holds this door.", now, 1600);
    return;
  }
  sim.wedges.push({
    innerRing: door.innerRing,
    localRing: sim.player.ring,
    localSector: sectorFromLocalAngle(sim.player.angle),
    untilStep: sim.step + 1,
  });
  sim.inventory.wedges -= 1;
  sim.dirty = true;
  sim.frameWalls = collectWalls(sim.world, sim.displayOffsets || sim.offsets, sim.open, sim.wedges, sim.step);
  setNote(sim, "The wedge holds the door through the next turn.", now, 2400);
}

function resolveStrike(sim, now, gap, seesFoe) {
  if (now < sim.enemy.stunUntil) {
    sim.enemy.strikeUntil = 0;
    return false;
  }
  if (!sim.enemy.strikeUntil || now < sim.enemy.strikeUntil) return false;
  sim.enemy.strikeUntil = 0;
  sim.enemy.strikeRecover = now + 500;
  const hidden = sim.hiding && sim.hidInTime;
  const hit = sim.player.place === "ring"
    && now >= sim.invulnUntil
    && !hidden
    && gap < STRIKE_REACH
    && (seesFoe || gap < CATCH_RADIUS);
  if (hit) {
    dropPack(sim, now);
    return true;
  }
  if (sim.player.place === "ring") setNote(sim, "The strike misses.", now, 1400);
  return false;
}

export function update(sim, input, dt, now) {
  sim.cue = "";
  sim.turnEdge = false;
  sim.playerMoved = false;
  sim.foeMoved = false;
  sim.now = now;
  const step = clockStep(now, sim.debugSteps);
  const offsets = offsetsForStep(step);
  sim.step = step;
  if (sim.lastStep == null) {
    sim.lastStep = step;
    sim.offsets = offsets;
    sim.displayOffsets = { ...offsets };
    sim.turn = null;
    sim.turning = 0;
  } else if (sim.lastStep !== step) {
    const prevDisplay = { ...(sim.displayOffsets || sim.offsets) };
    sim.offsets = offsets;
    sim.lastStep = step;
    expireWedges(sim);
    if (!shoveFromDoor(sim, now)) setNote(sim, "The rings turn.", now, 2200);
    clearSeamOverlap(sim);
    startTurn(sim, prevDisplay, sim.offsets, now);
  } else {
    sim.offsets = offsets;
  }

  if (input.debugEdge) {
    const prevDisplay = { ...(sim.displayOffsets || sim.offsets) };
    sim.debugSteps += 1;
    const jumpedStep = clockStep(now, sim.debugSteps);
    const jumped = offsetsForStep(jumpedStep);
    sim.offsets = jumped;
    sim.step = jumpedStep;
    sim.lastStep = sim.step;
    expireWedges(sim);
    if (!shoveFromDoor(sim, now)) setNote(sim, "The rings groan and turn.", now, 1800);
    clearSeamOverlap(sim);
    startTurn(sim, prevDisplay, sim.offsets, now);
  }

  expireWedges(sim);
  updateTurn(sim, now);
  const vis = sim.displayOffsets;
  const walls = collectWalls(sim.world, vis, sim.open, sim.wedges, sim.step);
  sim.frameWalls = walls;
  if (!sim.won) sim.elapsed += dt * 1000;
  if (sim.won) {
    sim.hint = "";
    sim.hiding = false;
    sim.danger = 0;
    sim.spotted = false;
    sim.pathPoints = null;
    sim.nearPlot = null;
    sim.nearDoor = null;
    return;
  }

  const pose = worldPose(sim.player, vis);
  if (input.aim) {
    const dx = input.aim.x - pose.x;
    const dy = input.aim.y - pose.y;
    if (Math.hypot(dx, dy) > 6) sim.facing = Math.atan2(dy, dx);
  }

  if (input.spaceEdge) {
    if (now < sim.pathCooldown) setNote(sim, "The guiding line is spent for a moment.", now, 1600);
    else if (sim.player.place === "glade") setNote(sim, "You are already in the glade.", now, 1600);
    else {
      const path = computePath(sim, sim.offsets, vis);
      if (!path) setNote(sim, "No path reaches the gate.", now, 1800);
      else {
        sim.pathUntil = now + PATH_MS;
        sim.pathCooldown = now + PATH_COOLDOWN_MS;
        sim.pathPoints = path;
        setNote(sim, "A blue line shows the way home.", now, 1800);
      }
    }
  }

  const holdingStill = Boolean(input.hide) && sim.player.place === "ring" && !sim.breathless && sim.breath > 0;
  const before = worldPose(sim.player, vis);
  const foeBefore = enemyWorld(sim, vis);
  const gapBefore = Math.hypot(before.x - foeBefore.x, before.y - foeBefore.y);
  const lineBefore = clearLine(before.x, before.y, foeBefore.x, foeBefore.y, walls);
  const coneBefore = inViewCone(foeBefore, sim.enemy.facing, before) && lineBefore;
  const touchingBefore = lineBefore && gapBefore < CATCH_RADIUS;
  if (holdingStill) {
    if (!sim.hideJudged) {
      sim.hidInTime = hideStartedInTime(coneBefore, touchingBefore);
      sim.hideJudged = true;
    }
  } else {
    sim.hidInTime = false;
    sim.hideJudged = false;
  }
  sim.hiding = holdingStill && sim.hidInTime;
  refreshStamina(sim, input, dt);
  refreshBreath(sim, dt, now);
  const moved = movePlayer(sim, input, dt, vis, walls, now);
  sim.playerMoved = moved > 0.12;
  if (moved > 0.4) springHazard(sim, now);
  callFromSprint(sim, now, moved);
  mentionRing(sim, now);
  collectPickups(sim, vis, now);

  sim.nearDoor = nearDoorway(sim.player, sim.offsets, sim.open, sim.wedges, sim.step);
  sim.nearPlot = nearestPlot(sim.player);
  sim.nearChest = nearChest(sim.player);
  if (!sim.nearChest) sim.chestOpen = false;
  warnTurn(sim, now);
  if (input.placeEdge) placeTrap(sim, now);
  if (input.throwEdge) throwLure(sim, now);
  if (input.oilEdge) useOil(sim, now);
  if (input.wedgeEdge) placeWedge(sim, now);
  if (input.useEdge) {
    if (sim.nearDoor && !sim.nearDoor.open && sim.inventory.keys[sim.nearDoor.opens]) {
      const opens = sim.nearDoor.opens;
      sim.open[opens] = true;
      sim.inventory.keys[opens] = false;
      sim.nearDoor = { ...sim.nearDoor, open: true };
      sim.dirty = true;
      sim.frameWalls = collectWalls(sim.world, vis, sim.open, sim.wedges, sim.step);
      setNote(sim, `The doors into ring ${opens} open.`, now, 3600);
    } else if (atExit(sim) && sim.inventory.hasExitKey) {
      sim.won = true;
      sim.inventory.hasExitKey = false;
      sim.hiding = false;
      sim.dirty = true;
      setNote(sim, "The arch opens. You leave the maze.", now, 6000);
    } else if (sim.nearPlot) {
      tryBuild(sim, now);
    } else if (sim.nearChest) {
      sim.chestOpen = !sim.chestOpen;
      setNote(sim, sim.chestOpen ? "The chest is open." : "The chest is shut.", now, 1400);
    } else if (atExit(sim)) {
      setNote(sim, "The arch is sealed. Craft a key at the workshop.", now, 2400);
    }
  }

  const stunned = now < sim.enemy.stunUntil;
  sim.spotted = !stunned && wardenSees(sim, vis, sim.frameWalls);
  sim.spotEdge = sim.spotted && !sim.wasSpotted;
  sim.wasSpotted = sim.spotted;
  const alerted = now < sim.alertUntil;
  const committed = striking(sim, now);
  moveEnemy(sim, dt, now, (sim.spotted || alerted || committed) && !stunned);
  springTraps(sim, now);
  const playerNow = worldPose(sim.player, vis);
  const foe = enemyWorld(sim, vis);
  const gap = Math.hypot(playerNow.x - foe.x, playerNow.y - foe.y);
  const seesFoe = clearLine(playerNow.x, playerNow.y, foe.x, foe.y, sim.frameWalls);
  const struck = resolveStrike(sim, now, gap, seesFoe);
  if (!struck && sim.player.place === "ring" && sim.spotted && now >= sim.invulnUntil && now >= sim.enemy.stunUntil && !striking(sim, now) && now >= (sim.enemy.strikeRecover || 0)) {
    sim.enemy.strikeUntil = now + STRIKE_MS;
    sim.cue = "strike";
    setNote(sim, "The warden strikes.", now, 1600);
  }
  sim.danger = 0;
  sim.hear = 0;
  if (!struck && sim.player.place !== "glade" && now >= sim.invulnUntil && now >= sim.enemy.stunUntil) {
    const warn = sim.stats.warnRadius || WARN_RADIUS;
    if (seesFoe && gap < CATCH_RADIUS && !(sim.hiding && sim.hidInTime)) dropPack(sim, now);
    else if (gap < warn) {
      const muffled = seesFoe ? 1 : 0.4;
      sim.hear = (1 - gap / warn) * muffled;
      if (seesFoe) {
        if (sim.spotted) sim.danger = 1;
        else sim.danger = sim.hear;
      }
    }
  }
  if (sim.spotted) sim.hear = 1;

  discoverExit(sim, vis, now);
  markSeen(sim, vis, sim.frameWalls);

  if (now < sim.pathUntil) sim.pathPoints = computePath(sim, sim.offsets, vis);
  else sim.pathPoints = null;

  sim.hint = "";
  if (sim.breathless && input.hide) sim.hint = "You need breath before you can hide.";
  else if (sim.hiding && sim.hidInTime) sim.hint = "You keep still. The warden's gaze passes.";
  else if (striking(sim, now)) sim.hint = "The warden strikes.";
  else if (sim.spotted) sim.hint = "The warden sees you.";
  else if (sim.nearDoor && !sim.nearDoor.open && sim.inventory.keys[sim.nearDoor.opens]) {
    sim.hint = `Press E to set the gold key in the door to ring ${sim.nearDoor.opens}.`;
  } else if (sim.nearDoor && !sim.nearDoor.open) sim.hint = "A barred door leads farther out.";
  else if (sim.nearDoor && sim.nearDoor.wedged) sim.hint = "The wedge holds this door through the next turn.";
  else if (sim.nearDoor) sim.hint = "An open door is in reach. Press R to set a wedge.";
  else if (nearHearth(sim) && sim.breath < (sim.stats.breathMax || 100)) sim.hint = "The hearth fills your breath.";
  else if (atExit(sim) && sim.inventory.hasExitKey) sim.hint = "Press E to open the arch.";
  else if (atExit(sim)) sim.hint = "The arch is sealed.";
  else if (sim.nearPlot) sim.hint = plotHint(sim.nearPlot, sim.buildings, sim.inventory);
  else if (sim.nearChest) sim.hint = sim.chestOpen ? "The chest holds what you leave in the glade." : "Press E to open the chest.";
  else if (sim.danger > 0) sim.hint = "Hold Ctrl to hide before he turns.";
}

export function pathReadyIn(sim, now) {
  return Math.max(0, sim.pathCooldown - now);
}

export function enemyPosition(sim) {
  return enemyWorld(sim, sim.displayOffsets || sim.offsets);
}
